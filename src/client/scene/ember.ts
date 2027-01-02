// What is made of ember has a fire in it that never went out: it shows in the cracks, and breathes. The shapes are in art/hero.py.
import * as THREE from 'three';

const clock = { value: 0 };
/** Once a frame, for all of it at once. */
export const stoke = (seconds: number) => void (clock.value = seconds);

const NOISE = /* glsl */ `
varying vec3 vEmberAt;
uniform float uEmber;
float emberHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float emberNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(emberHash(i), emberHash(i + vec3(1, 0, 0)), f.x), mix(emberHash(i + vec3(0, 1, 0)), emberHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(emberHash(i + vec3(0, 0, 1)), emberHash(i + vec3(1, 0, 1)), f.x), mix(emberHash(i + vec3(0, 1, 1)), emberHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

const LOOKS = {
  /** Dark metal, cracked. The cracks run where two noises cross, so that they wander and now and then give out. */
  metal: /* glsl */ `
    diffuseColor.rgb *= vec3(0.42, 0.34, 0.32);
    float wander = emberNoise(vEmberAt * 9.0);
    float crack = abs(emberNoise(vEmberAt * 15.0 + wander * 2.2) - 0.5);
    float open = smoothstep(0.46, 0.68, emberNoise(vEmberAt * 6.0 + 7.0));
    float breath = 0.72 + 0.28 * sin(uEmber * 1.7 + wander * 9.0);
    float core = (1.0 - smoothstep(0.0, 0.022, crack)) * open;
    float halo = (1.0 - smoothstep(0.0, 0.11, crack)) * open;
    totalEmissiveRadiance += (vec3(1.9, 0.62, 0.10) * core + vec3(0.55, 0.075, 0.008) * halo) * breath;`,
  /** A lump of it, hot right through. */
  heart: /* glsl */ `
    float beat = pow(max(0.0, sin(uEmber * 2.6)), 6.0) + 0.6 * pow(max(0.0, sin(uEmber * 2.6 - 0.9)), 6.0);
    float seam = abs(emberNoise(vEmberAt * 17.0 + 1.6 * emberNoise(vEmberAt * 31.0)) - 0.5);
    totalEmissiveRadiance += (vec3(2.0, 0.70, 0.12) * (1.0 - smoothstep(0.0, 0.045, seam)) + vec3(0.85, 0.10, 0.008) * (1.0 - smoothstep(0.0, 0.20, seam))) * (0.7 + 0.6 * beat);`,
  /** All of it runs hot, toward the middle and the point most. */
  blade: /* glsl */ `
    diffuseColor.rgb *= vec3(0.5, 0.40, 0.38);
    float run = emberNoise(vEmberAt * 26.0 - vec3(0.0, 0.0, uEmber * 0.55));
    float vein = 1.0 - smoothstep(0.0, 0.16, abs(run - 0.5));
    totalEmissiveRadiance += (vec3(1.7, 0.50, 0.07) * vein * vein + vec3(0.32, 0.040, 0.004)) * (0.8 + 0.2 * sin(uEmber * 2.3));`,
  /** The hem smoulders, and sparks creep up from it. */
  cloak: /* glsl */ `
    float low = 1.0 - smoothstep(0.30, 0.62, vEmberAt.y);
    float smoke = emberNoise(vec3(vEmberAt.xy * vec2(13.0, 9.0) - vec2(0.0, uEmber * 0.22), vEmberAt.z * 9.0));
    float fine = emberNoise(vec3(vEmberAt.xy * vec2(95.0, 70.0) - vec2(0.0, uEmber * 0.9), vEmberAt.z * 60.0 + uEmber * 0.4));
    float burnt = smoothstep(0.35, 0.95, low + 0.55 * (smoke - 0.5));
    // Black where it has burnt, red where it is burning, and hot only in specks
    diffuseColor.rgb *= 1.0 - 0.6 * burnt;
    totalEmissiveRadiance += vec3(0.26, 0.026, 0.002) * burnt * (0.55 + 0.9 * smoke) * (0.8 + 0.2 * sin(uEmber * 2.0 + vEmberAt.x * 14.0))
      + vec3(1.5, 0.42, 0.05) * smoothstep(0.74, 0.90, fine) * burnt;`,
};
export type EmberLook = keyof typeof LOOKS;

const PARTS: [RegExp, EmberLook][] = [
  [/^ember_blade/, 'blade'],
  [/^cloak$/, 'cloak'],
];
export const lookOf = (piece: string): EmberLook => PARTS.find(([is]) => is.test(piece))?.[1] ?? 'metal';

/** The same material with a fire in it. */
export function embered(own: THREE.Material, look: EmberLook): THREE.Material {
  // What it keeps there is a picture, which would be written out as text to copy it.
  const { userData } = own;
  own.userData = {};
  const m = own.clone();
  own.userData = userData;
  m.userData = { ...userData };
  m.onBeforeCompile = (s, gl) => {
    own.onBeforeCompile(s, gl);
    s.uniforms.uEmber = clock;
    const swap = (shader: string, from: string, to: string) => {
      if (!shader.includes(from)) throw new Error(`No "${from}" in the shader`);
      return shader.replace(from, to);
    };
    s.vertexShader = swap(swap(s.vertexShader, 'void main() {', 'varying vec3 vEmberAt;\nvoid main() {'), '#include <begin_vertex>', '#include <begin_vertex>\nvEmberAt = position;');
    s.fragmentShader = swap(swap(s.fragmentShader, 'void main() {', `${NOISE}\nvoid main() {`), '#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n{${LOOKS[look]}\n}`);
  };
  m.customProgramCacheKey = () => `${own.customProgramCacheKey()}, ember ${look}`;
  return m;
}
