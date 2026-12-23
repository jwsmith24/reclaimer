// What things are made of: the textures from art/surfaces.py, and how the models and the ground wear them.
// A model says per vertex which surface it is (`uv1`, from art/kit.py) and where on it (`uv`); its color stays its own.
import { useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { isHigh } from '../graphics';
import { modelUrl } from './assets';

/** Per surface, in the order of SURFACES in art/kit.py: how deep its relief is, how rough it is, and how metallic. */
const SURFACES = [
  [3.2, 0.78, 0], // wood
  [6.5, 0.92, 0], // bark
  [5.0, 0.82, 0], // stone
  [3.0, 0.95, 0], // cloth
  [2.2, 0.46, 0.65], // metal
  [4.0, 0.95, 0], // straw
  [2.6, 0.85, 0], // end grain
  [4.0, 0.95, 0], // fur
  // Painted by hand, so light and shadow are mostly in the paint
  [1.6, 0.92, 0], // wood
  [2.6, 0.95, 0], // bark
  [2.0, 0.92, 0], // stone
  [0.8, 0.60, 0.2], // metal
  [1.2, 0.92, 0], // end grain
];
const GROUND = [
  [2.5, 0, 0], // soil
  [2.5, 0, 0], // turf
];

/** The first of the painted ones, counting from 1 as the models do, and how many there are with 0, which is bare color. */
const PAINTED = 9;
const KINDS = SURFACES.length + 1;

/** Swapped for the real ones once they load. */
const blank = () => new THREE.DataArrayTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, 1);
const surfaces = { value: blank() };
const ground = { value: blank() };

/**
 * One layer per row of the sheet, whose left half is shade and right half is height. Each pixel becomes
 * shade, slope along x and y, and height.
 */
function layered(sheet: HTMLImageElement, relief: number[][]): THREE.DataArrayTexture {
  const n = sheet.width / 2;
  const canvas = document.createElement('canvas');
  canvas.width = sheet.width;
  canvas.height = n;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  // Clamped, as a steep slope would otherwise wrap round to the opposite one
  const out = new Uint8ClampedArray(n * n * 4 * relief.length);
  const high = new Uint8Array(n * n);
  relief.forEach(([depth], layer) => {
    g.drawImage(sheet, 0, -layer * n);
    const { data } = g.getImageData(0, 0, sheet.width, n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) high[y * n + x] = data[(y * 2 * n + n + x) * 4];
    const last = n - 1;
    for (let y = 0; y < n; y++) {
      const [row, up, down] = [y * n, ((y - 1) & last) * n, ((y + 1) & last) * n];
      for (let x = 0; x < n; x++) {
        const i = (layer * n * n + y * n + x) * 4;
        out[i] = data[(y * 2 * n + x) * 4];
        out[i + 1] = 127.5 + (high[row + ((x - 1) & last)] - high[row + ((x + 1) & last)]) * depth * 0.5;
        out[i + 2] = 127.5 + (high[up + x] - high[down + x]) * depth * 0.5;
        out[i + 3] = high[row + x];
      }
    }
  });
  const t = new THREE.DataArrayTexture(new Uint8Array(out.buffer), n, n, relief.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const SHEETS = ['surfaces.webp', 'ground.webp'].map(modelUrl);
let loaded = false;

export const preloadSurfaces = () => useLoader.preload(THREE.ImageLoader, SHEETS);

/** Suspends until the textures are there. */
export function Surfaces() {
  const [a, b] = useLoader(THREE.ImageLoader, SHEETS);
  if (!loaded) {
    loaded = true;
    surfaces.value = layered(a, SURFACES);
    ground.value = layered(b, GROUND);
  }
  // Sharp at a slant, which costs a phone dearly
  for (const { value } of [surfaces, ground]) {
    const sharp = isHigh() ? 4 : 1;
    if (value.anisotropy === sharp && value.version) continue;
    value.anisotropy = sharp;
    value.needsUpdate = true;
  }
  return null;
}

/** Tilts the normal by a slope given along the texture's own x and y, wherever those point on the model. */
const TILT = `
  vec3 tilted(vec3 n, vec2 slope, vec2 at) {
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
    vec2 tx = dFdx(at), ty = dFdy(at);
    vec3 a = cross(py, n), b = cross(n, px);
    vec3 t = a * tx.x + b * ty.x, u = a * tx.y + b * ty.y;
    float size = max(dot(t, t), dot(u, u));
    if (size < 1e-14) return n;
    return normalize(n + (t * slope.x + u * slope.y) * inversesqrt(size) * sign(dot(px, a)));
  }`;

const list = (of: number[]) => of.map((x) => x.toFixed(3)).join(', ');
const swap = (from: string, to: string, by: string) => {
  if (!from.includes(to)) throw new Error(`The shader has no ${to}`);
  return from.replace(to, by);
};

type Shader = Pick<THREE.WebGLProgramParametersWithUniforms, 'uniforms' | 'vertexShader' | 'fragmentShader'>;

/** Dresses a model's shader in its surfaces. `shiny` is for the materials that have roughness. */
export function dress(s: Shader, shiny: boolean) {
  s.uniforms.uSurfaces = surfaces;
  s.vertexShader = swap(s.vertexShader, '#include <common>', '#include <common>\nattribute vec2 uv1;\nvarying vec2 vAt;\nflat varying float vSurface;\nvarying float vEdge;');
  s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvAt = uv;\nvSurface = uv1.x;\nvEdge = uv1.y;');
  let f = s.fragmentShader;
  f = swap(f, '#include <common>', `#include <common>
    precision highp sampler2DArray;
    uniform sampler2DArray uSurfaces;
    varying vec2 vAt;
    flat varying float vSurface;
    varying float vEdge;
    const float ROUGH[${KINDS}] = float[${KINDS}](0.9, ${list(SURFACES.map((x) => x[1]))});
    const float METAL[${KINDS}] = float[${KINDS}](0.0, ${list(SURFACES.map((x) => x[2]))});`);
  // Not before this, as some shaders only have `vViewPosition` from here
  f = swap(f, '#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>${TILT}`);
  f = swap(f, '#include <color_fragment>', `#include <color_fragment>
    int kind = int(vSurface + 0.5);
    vec4 surface = texture(uSurfaces, vec3(vAt, max(0.0, float(kind) - 1.0)));
    if (kind == 0) surface = vec4(0.5);
    // Hollows are a little warmer than what the light catches
    if (kind < ${PAINTED}) diffuseColor.rgb *= surface.r * 2.0 * mix(vec3(1.08, 1.0, 0.90), vec3(0.97, 1.0, 1.04), surface.r);
    else {
      // The other way about in paint: cool in the shadows and warm in the light. Edges are worn pale, in dabs.
      diffuseColor.rgb *= surface.r * 2.0 * mix(vec3(0.86, 0.92, 1.12), vec3(1.10, 1.01, 0.88), smoothstep(0.22, 0.62, surface.r));
      float worn = smoothstep(0.62, 0.95, vEdge + (surface.r - 0.55) * 2.4) * (kind == ${PAINTED} ? 1.0 : 0.55);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.75, 1.66, 1.50) + 0.012, worn);
    }`);
  f = swap(f, '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (kind > 0) normal = tilted(normal, (surface.gb - 0.5) * 2.0, vAt);');
  if (shiny) {
    // It has been raining: what faces the sky is wet, most of all where water gathers.
    f = swap(f, '#include <metalnessmap_fragment>', `
      float skyward = max(0.0, dot(normalize(vNormal), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
      roughnessFactor = ROUGH[kind] * (kind < ${PAINTED} ? 1.0 - 0.38 * skyward * (1.0 - surface.a) : 1.0);
      float metalnessFactor = METAL[kind] * smoothstep(0.30, 0.55, surface.r);`);
  }
  s.fragmentShader = f;
}

/** The ground: bare soil or turf, by how green its color is, with the old wide blotches (`map`) over both. */
export function dressGround(s: Shader, shiny: boolean) {
  s.uniforms.uGround = ground;
  s.vertexShader = swap(s.vertexShader, '#include <common>', '#include <common>\nvarying vec2 vAt;');
  s.vertexShader = swap(s.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xz;');
  let f = s.fragmentShader;
  f = swap(f, '#include <common>', `#include <common>
    precision highp sampler2DArray;
    uniform sampler2DArray uGround;
    varying vec2 vAt;`);
  // Not before this, as some shaders only have `vViewPosition` from here
  f = swap(f, '#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>${TILT}`);
  f = swap(f, '#include <map_fragment>', `
    float blotch = texture2D(map, vMapUv).g${shiny ? ' * 0.6 + texture2D(map, vMapUv * 0.31 + 0.37).g * 0.4' : ''};
    vec4 bare = texture(uGround, vec3(vAt / 4.3, 0.0));
    vec4 green = texture(uGround, vec3(vAt / 3.4, 1.0));`);
  f = swap(f, '#include <color_fragment>', `#include <color_fragment>
    // Whichever stands higher comes through first, so grass creeps in around the stones.
    float lush = smoothstep(-0.030, 0.012, vColor.g - vColor.r + (blotch - 0.74) * 0.12);
    lush = smoothstep(0.35, 0.65, lush + (green.a - bare.a) * 0.55);
    vec4 surface = mix(bare, green, lush);
    // Stones have their own color, cooler than the earth
    float grit = smoothstep(0.60, 0.72, bare.a) * (1.0 - lush);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.95, 1.12) * dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)), grit);
    vec3 worn = diffuseColor.rgb * mix(vec3(1.10, 0.97, 0.80), vec3(0.94, 1.06, 0.70), lush);
    // Cool where it is dark and warm where it is light, as with the models
    worn *= mix(vec3(0.90, 0.95, 1.10), vec3(1.08, 1.01, 0.90), smoothstep(0.30, 0.62, surface.r));
    diffuseColor.rgb = worn * pow(surface.r * 2.0, 1.25) * mix(mix(0.30, 0.66, blotch), mix(0.10, 0.62, blotch), lush);`);
  // The ground fills most of the view, so without high graphics it goes without its relief.
  if (shiny) {
    f = swap(f, '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = tilted(normal, (surface.gb - 0.5) * 2.0, vAt);');
    f = swap(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = 0.95;');
  }
  s.fragmentShader = f;
}

/** A dull sky to be mirrored: brighter towards the zenith, and dark ground below. */
export function makeSky(gl: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(10, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vDir; void main() {
        float y = normalize(vDir).y;
        vec3 sky = mix(vec3(0.30, 0.34, 0.38), vec3(0.95, 1.02, 1.10), smoothstep(0.0, 0.8, y));
        // The forest stands all around, and darkens the skyline
        sky *= smoothstep(-0.05, 0.42, y) * 0.85 + 0.15;
        gl_FragColor = vec4(mix(vec3(0.035, 0.032, 0.025), sky, smoothstep(-0.04, 0.04, y)), 1.0);
      }`,
    }),
  );
  scene.add(dome);
  const pmrem = new THREE.PMREMGenerator(gl);
  const { texture } = pmrem.fromScene(scene, 0.02);
  pmrem.dispose();
  dome.geometry.dispose();
  dome.material.dispose();
  return texture;
}
