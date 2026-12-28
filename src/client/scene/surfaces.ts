// How skin, cloth, leather, metal and hair catch the light. The art scripts say which of them each vertex is
// (`SURFACES` in art/kit.py). Models that don't say are drawn with the forest's plain material instead.
import * as THREE from 'three';
import { mulberry32 } from '../../core/world';

/** The attribute they say it in, as the loader names it. */
export const SURFACE = '_surface';

interface Surface {
  /** 0 is a mirror, 1 is chalk. */
  rough: number;
  metal?: number;
  /** How much of the sky it mirrors. All of it would turn dark hair and leather gray. */
  sky: number;
  /** How far the light reaches round into the shade, as it does through skin. */
  soft?: number;
  /** How brightly the edges catch the sky. */
  rim: number;
  /** How much of each pattern in the grain shows: threads, pebbles and blotches. */
  weave?: number;
  pebble?: number;
  blotch: number;
}

/** In the order of `SURFACES` in art/kit.py. */
const SURFACES: Surface[] = [
  { rough: 0.9, sky: 0.15, rim: 0.12, blotch: 0.25 }, // plain: wood, paper, mud
  { rough: 0.52, sky: 0.35, soft: 0.3, rim: 0.14, blotch: 0.16 }, // skin
  { rough: 0.95, sky: 0.1, rim: 0.25, weave: 1, blotch: 0.35 }, // cloth
  { rough: 0.5, sky: 0.25, rim: 0.1, pebble: 1, blotch: 0.55 }, // leather
  { rough: 0.42, metal: 0.9, sky: 1, rim: 0.1, blotch: 0.5 }, // metal
  { rough: 0.48, sky: 0.08, rim: 0.2, blotch: 0.3 }, // hair
  { rough: 0.12, sky: 1, rim: 0, blotch: 0 }, // gloss: eyes and gems
];

const floats = (of: (s: Surface) => number) => SURFACES.map((s) => of(s).toFixed(3)).join(', ');

/** How wide one tile of the grain is on a model, in meters, and in pixels. */
const TILE = 0.11;
const SIZE = 256;

/** Threads in red, pebbles in green, blotches in blue. It tiles. */
function makeGrain(): THREE.DataTexture {
  const rand = mulberry32(17);
  /** Smooth noise with `n` bumps across the tile. */
  const bumps = (n: number) => {
    const at = Float32Array.from({ length: n * n }, rand);
    return (x: number, y: number) => {
      const [u, v] = [(x / SIZE) * n, (y / SIZE) * n];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [s, t] = [u - i, v - j].map((k) => k * k * (3 - 2 * k));
      const get = (a: number, b: number) => at[(b % n) * n + (a % n)];
      return (get(i, j) * (1 - s) + get(i + 1, j) * s) * (1 - t) + (get(i, j + 1) * (1 - s) + get(i + 1, j + 1) * s) * t;
    };
  };
  const [broad, middling, fine] = [bumps(4), bumps(11), bumps(40)];

  const THREADS = 32;
  const tones = Float32Array.from({ length: THREADS * 2 }, () => 0.7 + 0.3 * rand());
  const weave = (x: number, y: number) => {
    const [u, v] = [(x / SIZE) * THREADS, (y / SIZE) * THREADS];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const round = (k: number) => Math.sin((k - Math.floor(k)) * Math.PI);
    // Over one, under one
    return (i + j) % 2 ? round(u) * tones[i] * (0.6 + 0.4 * round(v)) : round(v) * tones[THREADS + j] * (0.6 + 0.4 * round(u));
  };

  const CELLS = 26;
  const spots = Array.from({ length: CELLS * CELLS }, () => [rand(), rand()]);
  const pebble = (x: number, y: number) => {
    const [u, v] = [(x / SIZE) * CELLS, (y / SIZE) * CELLS];
    let [first, second] = [9, 9];
    for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++)
      for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
        const [a, b] = spots[((j + CELLS) % CELLS) * CELLS + ((i + CELLS) % CELLS)];
        const d = Math.hypot(i + a - u, j + b - v);
        if (d < first) [first, second] = [d, first];
        else if (d < second) second = d;
      }
    return Math.min(1, (second - first) * 2.2);
  };

  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0, k = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++, k += 4) {
      data[k] = weave(x, y) * 255;
      data[k + 1] = pebble(x, y) * 255;
      data[k + 2] = (broad(x, y) * 0.5 + middling(x, y) * 0.3 + fine(x, y) * 0.2) * 255;
      data[k + 3] = 255;
    }
  const t = new THREE.DataTexture(data, SIZE, SIZE);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  // From further off the patterns blur away by themselves.
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
const grain: { value: THREE.DataTexture | null } = { value: null };

const VARYINGS = /* glsl */ `
varying vec3 vRest;
varying vec3 vRestNormal;
varying vec4 vLook; // rough, metal, soft, rim
varying vec4 vGrain; // weave, pebble, blotch, and how much of the sky it mirrors
`;

const FRAGMENT = /* glsl */ `
${VARYINGS}
uniform sampler2D uGrain;

/** Leans a normal the way a surface this high (in meters) would. */
vec3 raised(vec3 n, float height, vec3 at) {
  vec3 dx = dFdx(at);
  vec3 dy = dFdy(at);
  vec3 r1 = cross(dy, n);
  vec3 r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 slope = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
  return normalize(max(abs(det), 1e-12) * n - slope);
}
`;

/** Swaps one piece of a shader for another, and says so if three has changed under us. */
function swap(shader: string, from: string, to: string) {
  if (!shader.includes(from)) throw new Error(`No "${from}" in the shader`);
  return shader.replace(from, to);
}

/** Vertex-colored material for models that say what they are made of. The grain is laid on the pose at rest, so it moves with the body. */
export function surfaceMaterial(): THREE.MeshStandardMaterial {
  grain.value ??= makeGrain();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGrain = grain;
    s.vertexShader = swap(
      s.vertexShader,
      '#include <common>',
      `#include <common>
      attribute float ${SURFACE};
      ${VARYINGS}
      const float ROUGH[${SURFACES.length}] = float[](${floats((x) => x.rough)});
      const float METAL[${SURFACES.length}] = float[](${floats((x) => x.metal ?? 0)});
      const float SKY[${SURFACES.length}] = float[](${floats((x) => x.sky)});
      const float SOFT[${SURFACES.length}] = float[](${floats((x) => x.soft ?? 0)});
      const float RIM[${SURFACES.length}] = float[](${floats((x) => x.rim)});
      const float WEAVE[${SURFACES.length}] = float[](${floats((x) => x.weave ?? 0)});
      const float PEBBLE[${SURFACES.length}] = float[](${floats((x) => x.pebble ?? 0)});
      const float BLOTCH[${SURFACES.length}] = float[](${floats((x) => x.blotch)});`,
    );
    s.vertexShader = swap(
      s.vertexShader,
      '#include <begin_vertex>',
      `#include <begin_vertex>
      int kind = int(${SURFACE} + 0.5);
      vRest = position;
      vRestNormal = normal;
      vLook = vec4(ROUGH[kind], METAL[kind], SOFT[kind], RIM[kind]);
      vGrain = vec4(WEAVE[kind], PEBBLE[kind], BLOTCH[kind], SKY[kind]);`,
    );
    const lights = swap(
      THREE.ShaderChunk.lights_physical_pars_fragment,
      'vec3 irradiance = dotNL * directLight.color;',
      `vec3 irradiance = dotNL * directLight.color;
      // Light that has been through skin comes out red, and round the corner.
      float wrapped = saturate((dot(geometryNormal, directLight.direction) + vLook.z) / (1.0 + vLook.z));
      reflectedLight.directDiffuse += max(0.0, wrapped - dotNL) * vec3(1.0, 0.42, 0.28) * step(0.001, vLook.z) * directLight.color * BRDF_Lambert(material.diffuseContribution);`,
    );
    let f = swap(s.fragmentShader, '#include <common>', `#include <common>${FRAGMENT}`);
    f = swap(f, '#include <lights_physical_pars_fragment>', lights);
    f = swap(
      f,
      '#include <color_fragment>',
      `#include <color_fragment>
      vec3 side = pow(abs(normalize(vRestNormal)), vec3(4.0));
      side /= side.x + side.y + side.z;
      vec3 at = vRest * ${(1 / TILE).toFixed(3)};
      vec3 fine = texture2D(uGrain, at.zy).rgb * side.x + texture2D(uGrain, at.xz).rgb * side.y + texture2D(uGrain, at.xy).rgb * side.z;
      // Wear, in patches a hand across
      float worn = texture2D(uGrain, (vRest.xy + vRest.zz * vec2(0.8, 0.45)) * 1.6).b;
      float mottle = (fine.b + worn - 1.0) * 1.6;
      diffuseColor.rgb *= (1.0 + vGrain.z * mottle) * (1.0 + vGrain.x * (fine.r - 0.45) * 0.4) * (1.0 + vGrain.y * (fine.g - 0.7) * 0.4);`,
    );
    f = swap(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vLook.x - vGrain.z * mottle * 0.35 + vGrain.y * (0.7 - fine.g) * 0.3, 0.08, 1.0);');
    // Metal has no color of its own but what it reflects, so ours is made brighter to be as light as it was painted.
    f = swap(f, '#include <metalnessmap_fragment>', 'float metalnessFactor = vLook.y;\ndiffuseColor.rgb *= 1.0 + 0.9 * metalnessFactor;');
    f = swap(
      f,
      '#include <normal_fragment_begin>',
      // Hair and fur are single triangles: see forestMaterial for why their normals must not flip.
      `${THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0')}
      normal = raised(normal, vGrain.x * fine.r * 0.0005 + vGrain.y * fine.g * 0.0004, -vViewPosition);`,
    );
    f = swap(
      f,
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      reflectedLight.indirectSpecular *= vGrain.w;
      reflectedLight.directSpecular *= mix(0.35, 1.0, smoothstep(0.05, 0.3, vGrain.w));
      #if NUM_HEMI_LIGHTS > 0
        // The sky behind catches on the edges, and lifts them off a dark wood.
        float edge = pow(1.0 - saturate(dot(nonPerturbedNormal, geometryViewDir)), 3.0);
        float up = saturate(0.6 + 0.6 * dot(nonPerturbedNormal, hemisphereLights[0].direction));
        reflectedLight.indirectSpecular += vLook.w * edge * up * hemisphereLights[0].skyColor * (0.01 + 0.6 * diffuseColor.rgb);
      #endif`,
    );
    s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'surfaces';
  return m;
}
