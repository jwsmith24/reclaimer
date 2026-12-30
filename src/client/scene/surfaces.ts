// How skin, cloth, leather, metal and hair catch the light. The art scripts say which of them each vertex is
// (`SURFACES` in art/kit.py). Bodies get `surfaceMaterial`. What stays put gets `weathered`, which is cheaper, and
// adds the grain of wood and stone and a wet sheen to the forest's plain material.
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
  /** 1 glows along its cracks, and 2 all over. */
  hot?: number;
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
  { rough: 0.75, sky: 0.15, rim: 0.12, blotch: 0.35 }, // wood
  { rough: 0.95, sky: 0.1, rim: 0.12, blotch: 0.4 }, // bark
  { rough: 0.8, sky: 0.2, rim: 0.12, pebble: 0.5, blotch: 0.4 }, // stone
  { rough: 0.55, sky: 0.25, rim: 0.12, blotch: 0.3 }, // bone
  { rough: 1, sky: 0, rim: 0, blotch: 0.9, hot: 2 }, // fire
  { rough: 0.5, metal: 0.5, sky: 1, rim: 0.3, blotch: 0.5, hot: 1 }, // scorched: plate with fire in its cracks
];

const floats = (of: (s: Surface) => number) => SURFACES.map((s) => of(s).toFixed(3)).join(', ');

/** Whether any of a model is hot: the last two of them are. */
export const isHot = (g: THREE.BufferGeometry) => (g.getAttribute(SURFACE).array as ArrayLike<number> & { some(f: (n: number) => boolean): boolean }).some((n) => n > SURFACES.length - 2.5);

/** How wide one tile of the grain is on a model, in meters, and in pixels. */
const TILE = 0.11;
const SIZE = 256;

/** Threads in red, pebbles in green, blotches in blue, and in alpha the fibers of wood, which run up it. It tiles. */
function makeGrain(): THREE.DataTexture {
  const rand = mulberry32(17);
  /** Smooth noise with `n` bumps across the tile, and `m` up it. */
  const bumps = (n: number, m = n) => {
    const at = Float32Array.from({ length: n * m }, rand);
    return (x: number, y: number) => {
      const [u, v] = [(x / SIZE) * n, (y / SIZE) * m];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [s, t] = [u - i, v - j].map((k) => k * k * (3 - 2 * k));
      const get = (a: number, b: number) => at[(b % m) * n + (a % n)];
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

  const [bands, fibers, cracks] = [bumps(9, 2), bumps(34, 4), bumps(22, 3)];
  const wood = (x: number, y: number) => {
    // A crack is where the noise crosses its middle.
    const crack = Math.max(0, 1 - Math.abs(cracks(x, y) - 0.5) * 14) * (bands(x, y) > 0.5 ? 1 : 0.35);
    return Math.max(0, bands(x, y) * 0.4 + fibers(x, y) * 0.6 - crack * 0.45);
  };

  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0, k = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++, k += 4) {
      data[k] = weave(x, y) * 255;
      data[k + 1] = pebble(x, y) * 255;
      data[k + 2] = (broad(x, y) * 0.5 + middling(x, y) * 0.3 + fine(x, y) * 0.2) * 255;
      data[k + 3] = wood(x, y) * 255;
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

const RAISED = /* glsl */ `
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

const VARYINGS = /* glsl */ `
varying vec3 vRest;
varying vec3 vRestNormal;
varying float vHot;
  varying vec4 vLook; // rough, metal, soft, rim
varying vec4 vGrain; // weave, pebble, blotch, and how much of the sky it mirrors
`;

const FRAGMENT = /* glsl */ `
${VARYINGS}
uniform sampler2D uGrain;
${RAISED}
`;

/** Swaps one piece of a shader for another, and says so if three has changed under us. */
function swap(shader: string, from: string, to: string) {
  if (!shader.includes(from)) throw new Error(`No "${from}" in the shader`);
  return shader.replace(from, to);
}

/** Dirt and shadow gather in the creases, and what stands out is worn paler. */
const CREASED = /* glsl */ `
      vec3 relief = texture2D(uRelief, vRelief).rgb;
      float crease = (relief.b - 0.5) * 2.0;
      diffuseColor.rgb *= crease < 0.0 ? mix(vec3(1.0), vec3(0.40, 0.32, 0.29), min(1.0, -crease * 1.2)) : vec3(1.0 + 0.6 * crease);`;

const RELIEF = /* glsl */ `
uniform sampler2D uRelief;
varying vec2 vRelief;
/** Leans a normal as the relief says: along the ways u and v grow, as art/sculpt.py had them when it made it. */
vec3 leaned(vec3 n, vec2 lean, vec3 at) {
  vec3 r1 = cross(dFdy(at), n);
  vec3 r2 = cross(n, dFdx(at));
  vec2 dx = dFdx(vRelief);
  vec2 dy = dFdy(vRelief);
  vec3 u = r1 * dx.x + r2 * dy.x;
  vec3 v = r1 * dx.y + r2 * dy.y;
  float size = max(dot(u, u), dot(v, v));
  if (size < 1e-20) return n; // all in one place, which is where what has no relief is
  return normalize((u * lean.x + v * lean.y) * inversesqrt(size) + n * sqrt(max(0.05, 1.0 - dot(lean, lean))));
}
`;

/**
 * Vertex-colored material for models that say what they are made of. The grain is laid on the pose at rest, so it moves with the body.
 * `relief` is finer than the points of the model: which way the skin leans, and in blue how far into a crease it is (art/sculpt.py).
 */
/** `burns` is for those with something `hot` on them. */
export function surfaceMaterial(relief: THREE.Texture | null = null, burns = false): THREE.MeshStandardMaterial {
  grain.value ??= makeGrain();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGrain = grain;
    s.uniforms.uRelief = { value: relief };
    s.vertexShader = swap(
      s.vertexShader,
      '#include <common>',
      `#include <common>
      attribute float ${SURFACE};
      ${relief ? 'varying vec2 vRelief;' : ''}
      ${VARYINGS}
      const float ROUGH[${SURFACES.length}] = float[](${floats((x) => x.rough)});
      const float HOT[${SURFACES.length}] = float[](${floats((x) => x.hot ?? 0)});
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
      ${relief ? 'vRelief = uv;' : ''}
      vRest = position;
      vRestNormal = normal;
      vHot = HOT[kind];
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
    let f = swap(s.fragmentShader, '#include <common>', `#include <common>${FRAGMENT}${relief ? RELIEF : ''}`);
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
      diffuseColor.rgb *= (1.0 + vGrain.z * mottle) * (1.0 + vGrain.x * (fine.r - 0.45) * 0.4) * (1.0 + vGrain.y * (fine.g - 0.7) * 0.4);
      ${relief ? CREASED : ''}
      ${burns ? BEATEN : ''}`,
    );
    f = swap(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vLook.x - vGrain.z * mottle * 0.35 + vGrain.y * (0.7 - fine.g) * 0.3, 0.08, 1.0);' + (burns ? '\nroughnessFactor = mix(roughnessFactor, mix(0.62, 0.95, soot) - bare * 0.27, iron);' : ''));
    // Metal has no color of its own but what it reflects, so ours is made brighter to be as light as it was painted.
    f = swap(f, '#include <metalnessmap_fragment>', 'float metalnessFactor = vLook.y;\ndiffuseColor.rgb *= 1.0 + 0.9 * metalnessFactor;');
    f = swap(
      f,
      '#include <normal_fragment_begin>',
      // Hair and fur are single triangles: see forestMaterial for why their normals must not flip.
      `${THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0')}
      ${relief ? 'normal = leaned(normal, relief.rg * 2.0 - 1.0, -vViewPosition);' : ''}
      normal = raised(normal, vGrain.x * fine.r * 0.0005 + vGrain.y * fine.g * 0.0004${burns ? ' + iron * (dents * 0.012 + pits * 0.0045 + grit * 0.0012)' : ''}, -vViewPosition);`,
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
        reflectedLight.indirectSpecular += vLook.w * edge * up * hemisphereLights[0].skyColor * (0.05 + 1.5 * diffuseColor.rgb);
      #endif`,
    );
    if (burns) f = swap(f, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>${BURNING}`);
    s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `surfaces${relief ? ', relief' : ''}${burns ? ', burns' : ''}`;
  return m;
}

/** Beaten and burnt: dents a hand across, pits, and scratches. `beaten` is how high the metal stands there, from 0 to 1. */
const BEATEN = /* glsl */ `
      float iron = min(1.0, vHot) * (1.0 - smoothstep(1.0, 1.6, vHot));
      vec3 r = vRest;
      vec2 across = normalize(abs(vRestNormal) + 0.001).x > 0.6 ? r.zy : abs(vRestNormal.y) > 0.6 ? r.xz : r.xy;
      float dents = texture2D(uGrain, across * 2.3 + 0.13).b, pits = texture2D(uGrain, across * 7.1).b, grit = texture2D(uGrain, across * 19.0).b;
      float beaten = clamp((dents * 0.36 + pits * 0.40 + grit * 0.24 - 0.5) * 2.0 + 0.5, 0.0, 1.0);
      float soot = 1.0 - smoothstep(0.22, 0.52, beaten), bare = smoothstep(0.60, 0.88, beaten);
      vec3 plate = diffuseColor.rgb * mix(1.3, 0.5, soot);
      plate = mix(plate, plate * vec3(1.15, 0.80, 0.64), smoothstep(0.48, 0.62, pits) * (1.0 - bare) * 0.55);
      plate = mix(plate, diffuseColor.rgb * 2.3 + vec3(0.045, 0.043, 0.042), bare);
      diffuseColor.rgb = mix(diffuseColor.rgb, plate, iron);`;

/** What is all fire shines in its own color. Plate glows only along its cracks, which run where the grain crosses its middle, in some places and not in others, and dull red for some way around them. */
const BURNING = /* glsl */ `
      {
        float n = texture2D(uGrain, r.xy * 1.5 + r.z * vec2(0.65, 0.31)).b + texture2D(uGrain, r.zy * 1.95 + r.x * 0.55).b - 1.0;
        float where = smoothstep(0.50, 0.64, texture2D(uGrain, r.yx * 1.35 + r.z * vec2(1.05, 0.6) + 0.37).b);
        float crack = (1.0 - smoothstep(0.0, 0.035, abs(n))) * where;
        float haze = exp(-abs(n) * 14.0) * where * (0.35 + 0.65 * soot);
        vec3 fire = mix(vec3(0.55, 0.045, 0.003), vec3(1.35, 0.27, 0.025), crack * crack) * crack + vec3(0.20, 0.014, 0.001) * haze;
        float flicker = 0.55 + 0.9 * grit;
        totalEmissiveRadiance += fire * iron + diffuseColor.rgb * 2.0 * flicker * smoothstep(1.0, 2.0, vHot);
      }`;

/** How something that stays put looks. */
interface Weathered {
  /** How wide one tile of the grain is on it, in meters, and how long the way the wood runs. */
  tile: [across: number, along: number];
  /** How much of each pattern in the grain shows. */
  fibers?: number;
  pebble?: number;
  weave?: number;
  blotch: number;
  /** How deep the pattern is cut, in meters. Fibers are too fine for it: they come out as rows of dots. */
  deep: number;
  /** How wet it looks, and how sharp what shines on it is. */
  sheen: number;
  sharp: number;
}

/** In the order of `SURFACES` in art/kit.py. */
const WEATHERED: Weathered[] = [
  { tile: [3.1, 3.1], blotch: 0.22, deep: 0, sheen: 0, sharp: 8 }, // plain, and floors of dirt, where a small tile would show
  { tile: [0.3, 0.3], blotch: 0.2, deep: 0, sheen: 0.2, sharp: 16 }, // skin
  { tile: [0.35, 0.35], weave: 0.6, blotch: 0.35, deep: 0.001, sheen: 0.05, sharp: 8 }, // cloth
  { tile: [0.3, 0.3], pebble: 0.6, blotch: 0.45, deep: 0.001, sheen: 0.35, sharp: 20 }, // leather
  { tile: [0.5, 0.5], blotch: 0.6, deep: 0.001, sheen: 1.6, sharp: 45 }, // metal
  { tile: [0.3, 0.3], blotch: 0.3, deep: 0, sheen: 0.1, sharp: 12 }, // hair
  { tile: [0.3, 0.3], blotch: 0, deep: 0, sheen: 1.5, sharp: 90 }, // gloss
  { tile: [0.42, 2.2], fibers: 1, blotch: 0.3, deep: 0, sheen: 0.35, sharp: 18 }, // wood
  { tile: [0.8, 2], fibers: 1.5, blotch: 0.3, deep: 0, sheen: 0.2, sharp: 12 }, // bark
  { tile: [1.1, 1.1], pebble: 0.08, blotch: 0.85, deep: 0.012, sheen: 0.45, sharp: 22 }, // stone
  { tile: [0.4, 0.4], blotch: 0.35, deep: 0.001, sheen: 0.3, sharp: 25 }, // bone
];

const each = (of: (w: Weathered) => number) => `float[](${WEATHERED.map((w) => of(w).toFixed(4)).join(', ')})`;

const WORN = /* glsl */ `
varying vec3 vWornAt; // Where it is in the grain: across, across, and the way the wood runs
varying vec3 vWornSide; // Which way it faces, the same way
varying vec4 vWorn; // fibers, pebble, weave, blotch
varying vec3 vWet; // depth, sheen, sharpness
`;

/**
 * Adds grain and a wet sheen to a Lambert shader, for models that don't bend. It costs four reads of one small texture.
 * A model that doesn't say what it is made of is plain all over.
 */
export function weathered(s: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }) {
  grain.value ??= makeGrain();
  s.uniforms.uGrain = grain;
  s.vertexShader = swap(
    s.vertexShader,
    '#include <common>',
    `#include <common>
    attribute float ${SURFACE};
    attribute vec3 _along;
    ${WORN}
    const float ACROSS[${WEATHERED.length}] = ${each((w) => 1 / w.tile[0])};
    const float ALONG[${WEATHERED.length}] = ${each((w) => 1 / w.tile[1])};
    const float FIBERS[${WEATHERED.length}] = ${each((w) => w.fibers ?? 0)};
    const float PEBBLES[${WEATHERED.length}] = ${each((w) => w.pebble ?? 0)};
    const float WEAVES[${WEATHERED.length}] = ${each((w) => w.weave ?? 0)};
    const float BLOTCHES[${WEATHERED.length}] = ${each((w) => w.blotch)};
    const float DEEP[${WEATHERED.length}] = ${each((w) => w.deep)};
    const float SHEEN[${WEATHERED.length}] = ${each((w) => w.sheen)};
    const float SHARP[${WEATHERED.length}] = ${each((w) => w.sharp)};`,
  );
  s.vertexShader = swap(
    s.vertexShader,
    '#include <begin_vertex>',
    `#include <begin_vertex>
    {
      int kind = int(${SURFACE} + 0.5);
      bool runs = dot(_along, _along) > 0.25;
      vec3 way = runs ? normalize(_along) : vec3(0.0, 1.0, 0.0);
      vec3 one = normalize(cross(way, abs(way.y) < 0.8 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
      vec3 other = cross(way, one);
      vWornAt = vec3(dot(position, one), dot(position, other), dot(position, way)) * vec3(ACROSS[kind], ACROSS[kind], ALONG[kind]);
      vWornSide = vec3(dot(normal, one), dot(normal, other), dot(normal, way));
      vWorn = vec4(runs ? FIBERS[kind] : 0.0, PEBBLES[kind], WEAVES[kind], BLOTCHES[kind]);
      vWet = vec3(DEEP[kind], SHEEN[kind], SHARP[kind]);
    }`,
  );
  let f = swap(s.fragmentShader, '#include <common>', `#include <common>\nuniform sampler2D uGrain;${WORN}${RAISED}`);
  f = swap(
    f,
    '#include <lights_lambert_pars_fragment>',
    swap(
      THREE.ShaderChunk.lights_lambert_pars_fragment,
      'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
      `reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
      float shine = pow(saturate(dot(geometryNormal, normalize(directLight.direction + geometryViewDir))), vWet.z);
      // A film of water shines white, whatever is under it, but more so on what is pale or bare metal.
      reflectedLight.directDiffuse += irradiance * shine * vWet.y * (0.012 + 0.35 * material.diffuseColor);`,
    ),
  );
  f = swap(
    f,
    '#include <color_fragment>',
    `#include <color_fragment>
    vec3 wornSide = pow(abs(normalize(vWornSide)), vec3(4.0));
    wornSide /= wornSide.x + wornSide.y + wornSide.z;
    vec4 wornEnd = texture2D(uGrain, vWornAt.xy);
    // The end of a log has no fibers to show.
    wornEnd.a = 0.5;
    vec4 wear = texture2D(uGrain, vWornAt.yz) * wornSide.x + texture2D(uGrain, vWornAt.xz) * wornSide.y + wornEnd * wornSide.z;
    // Once more, turned and larger, so that wide floors and walls don't show the tiles
    wear.b = mix(wear.b, texture2D(uGrain, mat2(0.8, 0.6, -0.6, 0.8) * (vWornAt.xz + vWornAt.y) * 0.37).b, 0.5);
    diffuseColor.rgb *= (1.0 + vWorn.x * (wear.a - 0.45) * 1.3) * (1.0 + vWorn.y * (wear.g - 0.7)) * (1.0 + vWorn.z * (wear.r - 0.45) * 0.6) * (1.0 + vWorn.w * (wear.b - 0.5) * 3.0);`,
  );
  f = swap(
    f,
    '#include <normal_fragment_maps>',
    `#include <normal_fragment_maps>
    // Seen edge on, neighboring pixels are too far apart to tell a slope by.
    float wornFacing = smoothstep(0.1, 0.45, abs(dot(normal, normalize(vViewPosition))));
    normal = raised(normal, wornFacing * vWet.x * (vWorn.y * wear.g + vWorn.z * wear.r + wear.b), -vViewPosition);`,
  );
  s.fragmentShader = swap(
    f,
    '#include <lights_fragment_end>',
    `#include <lights_fragment_end>
    #if NUM_HEMI_LIGHTS > 0
      // The sky in the wet, where it is seen at a slant
      float wetEdge = 1.0 - abs(dot(normal, normalize(vViewPosition)));
      reflectedLight.indirectDiffuse += vWet.y * (0.01 + 0.12 * wetEdge * wetEdge * wetEdge * wetEdge) * (0.4 + wear.b) * saturate(dot(normal, hemisphereLights[0].direction)) * hemisphereLights[0].skyColor;
    #endif`,
  );
}
