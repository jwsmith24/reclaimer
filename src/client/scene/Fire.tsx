import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const NOISE = `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v;
  }`;

/** Shared by every fire, so one clock drives them all. */
const time = { value: 0 };
/** Fades into the mist like everything else. */
const FADE_VERTEX = `uniform vec2 uMist; varying float vClear;`;
const FADE = `vClear = 1.0 - smoothstep(uMist.x, uMist.y, -mv.z);`;

/** One sheet of flame. It turns to face the camera but stays upright, and rising noise eats it into tongues. */
function flameMaterial(seed: number, heat: number, mist: { value: THREE.Vector2 }) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: time, uSeed: { value: seed }, uHeat: { value: heat }, uMist: mist },
    vertexShader: `${FADE_VERTEX} varying vec2 vUv2; varying float vPhase;
      void main() {
        vUv2 = uv;
        vec4 base = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vPhase = fract(base.x * 0.37 + base.z * 0.73) * 40.0;
        vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
        base.xyz += right * position.x * length(modelMatrix[0].xyz) + vec3(0.0, position.y * length(modelMatrix[1].xyz), 0.0);
        vec4 mv = viewMatrix * base;
        ${FADE}
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uTime, uSeed, uHeat; varying float vClear, vPhase; varying vec2 vUv2;
      ${NOISE}
      void main() {
        float y = vUv2.y, t = uTime + vPhase;
        float x = vUv2.x * 2.0 - 1.0;
        vec2 s = vec2(uSeed * 7.3 + vPhase, uSeed * 3.1);
        // The whole fire leans about, and the tips are thrown further than the root
        x += (noise(vec2(t * 1.1, uSeed * 9.0 + vPhase)) - 0.5) * 0.55 * y * y;
        x += (fbm(vec2(x * 1.6, y * 1.5 - t * 1.5) + s) - 0.47) * 1.3 * y;
        float body = 0.62 * pow(max(0.0, 1.0 - y), 0.75) * (0.62 + 0.38 * smoothstep(0.0, 0.22, y));
        float d = 1.0 - abs(x) / max(body, 0.001);
        // Rising gaps split it into tongues, mostly towards the top
        float gaps = fbm(vec2(x * 3.4, y * 2.3 - t * 2.3) + s * 1.7);
        d = d * 0.95 - (gaps - 0.34) * (0.7 + 2.5 * y);
        d *= smoothstep(0.0, 0.07, y);
        float a = smoothstep(0.0, 0.22, d);
        if (a < 0.004) discard;
        float hot = clamp(d * 1.25 + 0.30 - y * 0.75, 0.0, 1.0) * uHeat;
        vec3 c = mix(vec3(0.42, 0.030, 0.004), vec3(1.25, 0.24, 0.018), smoothstep(0.0, 0.40, hot));
        c = mix(c, vec3(1.9, 0.82, 0.13), smoothstep(0.35, 0.72, hot));
        c = mix(c, vec3(2.3, 1.70, 0.75), smoothstep(0.72, 1.0, hot));
        // Thin and glowing at the edge, nearly solid at the heart
        float cover = a * mix(0.25, 0.8, smoothstep(0.1, 0.7, hot));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * a * vClear, cover * vClear);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

/** The bed it burns on: coals that glow and dim in patches. */
const coalMaterial = (mist: { value: THREE.Vector2 }) =>
  new THREE.ShaderMaterial({
    uniforms: { uTime: time, uMist: mist },
    vertexShader: `${FADE_VERTEX} varying vec2 vUv2;
      void main() { vUv2 = uv * 2.0 - 1.0; vec4 mv = modelViewMatrix * vec4(position, 1.0); ${FADE} gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uTime; varying float vClear; varying vec2 vUv2;
      ${NOISE}
      void main() {
        float r = length(vUv2);
        float coals = smoothstep(0.35, 0.75, noise(vUv2 * 6.0) * 0.6 + noise(vUv2 * 3.0 + vec2(uTime * 0.35, -uTime * 0.2)) * 0.6);
        float glow = (0.35 + 0.9 * coals) * (1.0 - smoothstep(0.35, 1.0, r + 0.25 * noise(vUv2 * 4.0)));
        gl_FragColor = vec4(vec3(1.1, 0.23, 0.03) * glow * vClear, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

const SPARKS = 14;
/** Sparks that wind upwards and go out. Each repeats on its own beat. */
const sparkMaterial = (mist: { value: THREE.Vector2 }) =>
  new THREE.ShaderMaterial({
    uniforms: { uTime: time, uMist: mist },
    vertexShader: `uniform float uTime; ${FADE_VERTEX} varying float vLife;
      void main() {
        vec4 base = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float k = fract(uTime * (0.22 + 0.2 * position.y) + position.x + base.x * 0.31);
        float seed = position.z * 6.283;
        vec3 p = vec3(sin(seed + k * 5.0) * (0.08 + 0.3 * k), 0.25 + k * (1.3 + position.y), cos(seed * 1.7 + k * 4.0) * (0.08 + 0.3 * k));
        // Most beats pass without one
        vLife = step(0.45, fract(position.x * 7.0 + floor(uTime * 0.3 + position.z * 9.0) * 0.618)) * smoothstep(0.0, 0.1, k) * (1.0 - k);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        ${FADE}
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(5.0, 26.0 / -mv.z);
      }`,
    fragmentShader: `varying float vLife, vClear;
      void main() {
        float d = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vec3(1.0, 0.45, 0.10) * d * min(1.0, vLife * 2.2) * vClear, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

/** x, z, width, height, heat: a tall red one behind, smaller and hotter ones in front of it. */
const SHEETS = [
  [0, -0.06, 1.25, 1.5, 0.66],
  [-0.12, 0.02, 0.95, 1.05, 0.8],
  [0.13, 0.08, 0.8, 0.85, 0.92],
];

const pieces = () => {
  const mist = { value: new THREE.Vector2(1e5, 2e5) };
  const sheet = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const seeds = new Float32Array(SPARKS * 3).map((_, i) => (i * 0.61803 + 0.13 * (i % 3)) % 1);
  return {
    mist,
    sheet,
    flames: SHEETS.map(([, , , , heat], i) => flameMaterial(i + 1, heat, mist)),
    bed: new THREE.CircleGeometry(0.42, 20).rotateX(-Math.PI / 2),
    coals: coalMaterial(mist),
    sparks: new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(seeds, 3)),
    spark: sparkMaterial(mist),
  };
};
let shared: ReturnType<typeof pieces> | undefined;

const unseen = () => null;

/** Two sheets of the same flame, a meter high, for something that is on fire. It goes wherever its group does. */
export function Alight() {
  const p = useMemo(() => (shared ??= pieces()), []);
  useFrame(({ clock, scene }) => {
    time.value = clock.elapsedTime;
    if (scene.fog instanceof THREE.Fog) p.mist.value.set(scene.fog.near, scene.fog.far);
  });
  return [0, 1].map((i) => <mesh key={i} geometry={p.sheet} material={p.flames[i]} scale={[SHEETS[i][2], SHEETS[i][3], 1]} renderOrder={i + 1} frustumCulled={false} raycast={unseen} />);
}

/** A fire about a meter high, standing on the origin. */
export function Flames() {
  const p = useMemo(() => (shared ??= pieces()), []);
  useFrame(({ clock, scene }) => {
    time.value = clock.elapsedTime;
    if (scene.fog instanceof THREE.Fog) p.mist.value.set(scene.fog.near, scene.fog.far);
  });
  return (
    <group position={[0, 0.06, 0]}>
      <mesh geometry={p.bed} material={p.coals} position={[0, 0.06, 0]} raycast={unseen} />
      {SHEETS.map(([x, z, w, height], i) => (
        <mesh key={i} geometry={p.sheet} material={p.flames[i]} position={[x, 0, z]} scale={[w, height, 1]} renderOrder={i + 1} frustumCulled={false} raycast={unseen} />
      ))}
      <points geometry={p.sparks} material={p.spark} frustumCulled={false} raycast={unseen} />
    </group>
  );
}
