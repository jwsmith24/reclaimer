// How the foundry's stone and molten metal look, and the shapes both come in.
import * as THREE from 'three';

import { mulberry32 as random } from '../../core/world';
import { config } from '../store';

const { lerp: mix } = THREE.MathUtils;

const hash = (x: number, y: number) => {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
};
/** Smooth noise from 0 to 1. */
export function noise(x: number, y: number) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  let u = x - i;
  let v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
export const clouds = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1) * 0.3 + noise(x * 4.3 + 19, y * 4.3) * 0.15;

/** Shared by everything the lava lights: seconds, and how high it stands. */
export const lava = { time: { value: 0 }, level: { value: config.zone.foundry.basin.level } };

const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float clouds(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 19.0) * 0.15; }`;

/** Black stone with the grain of a photographed one, lit from below by whatever lava is near. */
export function rockMaterial(stone: THREE.Texture, { flat = false, glow = 1, reach = 2.6 } = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: flat });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uStone: { value: stone }, uTime: lava.time, uLevel: lava.level });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;\nvarying vec3 vOut;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 at = vec4(transformed, 1.0);
        vec3 facing = objectNormal;
        #ifdef USE_INSTANCING
          at = instanceMatrix * at;
          facing = mat3(instanceMatrix) * facing;
        #endif
        vAt = (modelMatrix * at).xyz;
        vOut = normalize(mat3(modelMatrix) * facing);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAt;\nvarying vec3 vOut;\nuniform sampler2D uStone;\nuniform float uTime;\nuniform float uLevel;${NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 side = abs(vOut);
        side /= side.x + side.y + side.z;
        vec3 grain = texture2D(uStone, vAt.zy * 0.27).rgb * side.x + texture2D(uStone, vAt.xz * 0.27).rgb * side.y + texture2D(uStone, vAt.xy * 0.27).rgb * side.z;
        float light = dot(grain, vec3(0.33));
        diffuseColor.rgb *= 0.12 + 4.2 * light * light + 1.6 * light;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float above = max(0.0, vAt.y - uLevel);
        float flicker = 0.75 + 0.5 * noise(vAt.xz * 0.25 + uTime * 0.35);
        // What faces down or sideways sees more of it than what faces up.
        float sees = 0.05 + 0.95 * pow(1.0 - max(0.0, vOut.y), 0.8);
        totalEmissiveRadiance += vec3(1.0, 0.24, 0.045) * ${glow.toFixed(2)} * exp(-above / ${reach.toFixed(2)}) * flicker * sees * (0.12 + 1.6 * light);
        // A rim of red heat right where they meet
        totalEmissiveRadiance += vec3(1.0, 0.2, 0.02) * ${glow.toFixed(2)} * smoothstep(0.35, 0.0, above) * 0.9;`,
      );
  };
  m.customProgramCacheKey = () => `rock-${flat}-${glow}-${reach}`;
  return m;
}

/** Slabs of dark crust with the heat showing between them, drifting `flow` meters a second. On a fall, `uv` is meters across and down. */
export function lavaMaterial({ flow = new THREE.Vector2(0.25, 0.1), crust = 1, falls = false } = {}) {
  return new THREE.ShaderMaterial({
    fog: true,
    side: falls ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: lava.time, uFlow: { value: flow }, uCrust: { value: crust } },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      #include <fog_pars_vertex>
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vAt = ${falls ? 'uv' : 'world.xz'};
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      uniform float uTime;
      uniform vec2 uFlow;
      uniform float uCrust;
      #include <fog_pars_fragment>
      ${NOISE}
      void main() {
        vec2 p = vAt ${falls ? '* vec2(1.0, 0.28) ' : ''}- uFlow * uTime;
        p += 1.3 * vec2(clouds(vAt * 0.21 + uTime * 0.03), clouds(vAt.yx * 0.21 - uTime * 0.025 + 9.0));
        // The edges between slabs are where a rounded noise crosses its middle.
        float seam = min(abs(noise(p * 0.42) - 0.5), abs(noise(p * 0.8 + 30.0) - 0.5) * 1.5);
        float open = 1.0 - smoothstep(0.0, 0.105, seam);
        float swell = clouds(p * 0.16 + uTime * 0.02);
        float heat = open * 0.62 + smoothstep(0.52, 0.78, swell) * 0.42 + (1.0 - uCrust) * 0.62 + 0.03;
        heat *= 0.85 + 0.3 * clouds(p * 2.2);
        vec3 color = mix(vec3(0.014, 0.008, 0.007) + 0.02 * clouds(p * 5.0), vec3(0.5, 0.035, 0.004), smoothstep(0.08, 0.35, heat));
        color = mix(color, vec3(1.25, 0.17, 0.012), smoothstep(0.3, 0.72, heat));
        color = mix(color, vec3(2.0, 0.62, 0.07), smoothstep(0.74, 1.15, heat));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

/** Fire blown along a pipe that is open at both ends. `uv.y` runs the way it blows. */
export function blastMaterial(core: boolean) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: lava.time },
    vertexShader: 'varying vec2 vAt; varying float vFace; void main() { vAt = uv; vec4 at = modelViewMatrix * vec4(position, 1.0); vFace = abs(dot(normalize(normalMatrix * normal), normalize(-at.xyz))); gl_Position = projectionMatrix * at; }',
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying float vFace;
      uniform float uTime;
      ${NOISE}
      void main() {
        float round = abs(vAt.x * 2.0 - 1.0) * 5.0;
        float lick = clouds(vec2(round, vAt.y * 3.0 - uTime * 4.5)) * 0.65 + clouds(vec2(round * 2.0 + 7.0, vAt.y * 7.0 - uTime * 8.0)) * 0.35;
        float a = smoothstep(vAt.y * 0.62 + 0.08, vAt.y * 0.62 + 0.4, lick + ${core ? '0.24' : '0.14'}) * smoothstep(0.0, 0.6, vFace);
        gl_FragColor = vec4(mix(vec3(0.9, 0.13, 0.01), vec3(1.1, 0.42, 0.07), lick * ${core ? '1.1' : '0.6'}) * a * ${core ? '0.6' : '0.55'}, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/** Ground that is about to be a bad place to stand: a glow, strongest in the middle. `uv` is from 0 to 1. */
export function warnMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uHeat: { value: 0 } },
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vAt; uniform float uHeat;
      void main() {
        vec2 e = smoothstep(0.0, 0.22, vAt) * smoothstep(0.0, 0.22, 1.0 - vAt);
        gl_FragColor = vec4(vec3(1.0, 0.16, 0.03) * (0.35 + 0.65 * e.x * e.y) * smoothstep(0.0, 0.04, min(min(vAt.x, 1.0 - vAt.x), min(vAt.y, 1.0 - vAt.y))) * uHeat, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/** Heat going up out of the pool, lit by what is at the bottom of it. Stands on its origin. */
export function plume(wide: number, tall: number) {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: lava.time, uTall: { value: tall } },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      varying float vFace;
      varying float vSeen;
      uniform float uTall;
      void main() {
        vAt = uv;
        vec4 at = modelViewMatrix * vec4(position, 1.0);
        // From down in it, it is only air.
        vSeen = smoothstep(uTall * 0.16, uTall * 0.42, cameraPosition.y - modelMatrix[3].y);
        vFace = abs(dot(normalize(normalMatrix * normal), normalize(-at.xyz)));
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying float vFace;
      varying float vSeen;
      uniform float uTime;
      ${NOISE}
      void main() {
        // The noise meets itself all the way round.
        float round = abs(vAt.x * 2.0 - 1.0) * 9.0;
        float smoke = clouds(vec2(round, vAt.y * 4.0 - uTime * 0.09));
        float a = pow(1.0 - vAt.y, 1.8) * smoothstep(0.1, 1.0, vFace) * smoothstep(0.3, 0.8, smoke);
        gl_FragColor = vec4(mix(vec3(0.5, 0.06, 0.01), vec3(0.95, 0.27, 0.05), smoke) * a * 0.42 * vSeen, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const out = new THREE.Mesh(new THREE.CylinderGeometry(wide * 1.5, wide, tall, 40, 1, true).translate(0, tall / 2, 0), m);
  out.renderOrder = 4;
  return out;
}

/** The rock overhead, lit from under by what is in the pool. It is too far up to come any nearer as one walks. */
export function vault(low: THREE.Color) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uTime: lava.time, uLow: { value: low } },
    vertexShader: 'varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }',
    fragmentShader: /* glsl */ `
      varying vec3 vWay;
      uniform float uTime;
      uniform vec3 uLow;
      ${NOISE}
      void main() {
        vec3 d = normalize(vWay);
        vec2 p = d.xz / (abs(d.y) + 0.3);
        float up = max(0.0, d.y);
        // Broken faces, each turned its own way to the light
        vec2 q = p * 5.0 + 2.0 * vec2(clouds(p * 2.0), clouds(p.yx * 2.0 + 5.0));
        float face = hash(floor(q)) * 0.5 + clouds(p * 7.0) * 0.5;
        float crack = smoothstep(0.02, 0.14, abs(noise(p * 3.1 + 11.0) - 0.5));
        vec3 color = vec3(0.030, 0.021, 0.019) * (0.45 + face) * (0.35 + 0.65 * crack);
        float flicker = 0.85 + 0.15 * clouds(vec2(uTime * 0.35, 3.0));
        color += vec3(0.16, 0.042, 0.012) * face * crack * flicker * exp(-up * 1.9);
        gl_FragColor = vec4(mix(uLow, color, smoothstep(0.02, 0.3, up)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), m);
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  return dome;
}

/** Sparks going up and ash coming down, in a box that stays round the camera. */
export function sparks(count: number, ash: number) {
  const g = new THREE.BufferGeometry();
  const rand = random(5);
  const box = 34;
  g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, () => rand() * box), 3));
  g.setAttribute('kind', new THREE.Float32BufferAttribute(Array.from({ length: count }, (_, i) => (i < count * ash ? 0 : 1)), 1));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: lava.time, uSize: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float kind;
      uniform float uTime;
      uniform float uSize;
      varying float vKind;
      varying float vLit;
      void main() {
        vKind = kind;
        float own = fract(position.x * 7.31 + position.z * 3.7);
        vec3 p = position;
        p.y += uTime * mix(-0.5, 1.6 + own, kind);
        p.x += sin(uTime * (0.5 + own) + own * 30.0) * 0.8 + uTime * 0.5;
        p.z += cos(uTime * (0.4 + own) + own * 20.0) * 0.8;
        p = mod(p - cameraPosition, ${box.toFixed(1)}) - ${(box / 2).toFixed(1)} + cameraPosition;
        vec4 at = viewMatrix * vec4(p, 1.0);
        vLit = mix(0.35, 0.5 + 0.5 * sin(uTime * 9.0 + own * 60.0), kind) * smoothstep(${(box / 2).toFixed(1)}, 8.0, -at.z);
        gl_Position = projectionMatrix * at;
        gl_PointSize = uSize * mix(26.0, 34.0, kind) * (0.6 + own) / max(1.0, -at.z);
      }`,
    fragmentShader: /* glsl */ `
      varying float vKind;
      varying float vLit;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.2, r) * vLit;
        gl_FragColor = vec4(mix(vec3(0.24, 0.21, 0.2), vec3(1.0, 0.42, 0.08), vKind), a);
        #include <colorspace_fragment>
      }`,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 5;
  return p;
}

/** Every face with corners of its own. */
const apart = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);

const paint = (g: THREE.BufferGeometry, tone: (p: THREE.Vector3, n: THREE.Vector3) => [number, number, number]) => {
  const [at, out] = [g.attributes.position, g.attributes.normal];
  const c = new Float32Array(at.count * 3);
  const [p, n] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < at.count; i++) c.set(tone(p.fromBufferAttribute(at, i), n.fromBufferAttribute(out, i)), i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
};
/** One color all over, a little uneven. */
const tint = (g: THREE.BufferGeometry, [r, gr, b]: [number, number, number]) =>
  paint(g, (p) => {
    const k = 0.8 + 0.4 * noise(p.x * 1.7 + p.y * 2.3, p.z * 1.7 - p.y);
    return [r * k, gr * k, b * k];
  });

/** Many of one shape, each somewhere of its own. */
export class Many {
  private at: THREE.Matrix4[] = [];
  private tones: THREE.Color[] = [];
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.Material;
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material) {
    this.geometry = geometry;
    this.material = material;
  }
  add(x: number, y: number, z: number, [w, h, d]: [number, number, number], yaw = 0, tone = 1, lean = 0) {
    this.at.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, yaw, lean * 0.6, 'YXZ')), new THREE.Vector3(w, h, d)));
    this.tones.push(new THREE.Color(tone, tone, tone));
  }
  into(scene: THREE.Object3D, shadow = true) {
    if (!this.at.length) return;
    const m = new THREE.InstancedMesh(this.geometry, this.material, this.at.length);
    this.at.forEach((t, i) => (m.setMatrixAt(i, t), m.setColorAt(i, this.tones[i])));
    m.castShadow = shadow;
    m.receiveShadow = true;
    m.computeBoundingSphere();
    scene.add(m);
  }
}

/** Lava running down along a line of points, `wide` meters across, a little raised in the middle. */
export function runs(line: THREE.Vector3[], wide: number) {
  const curve = new THREE.CatmullRomCurve3(line);
  const [n, m] = [line.length * 3, 6];
  const g = new THREE.PlaneGeometry(1, 1, m, n);
  const [at, uv] = [g.attributes.position, g.attributes.uv];
  const long = curve.getLength();
  const [p, way] = [new THREE.Vector3(), new THREE.Vector3()];
  const [first, end] = [line[0], line[line.length - 1]];
  const across = new THREE.Vector3(end.z - first.z, 0, first.x - end.x).normalize();
  for (let i = 0; i < at.count; i++) {
    const [u, v] = [at.getX(i), 0.5 - at.getY(i)];
    curve.getPointAt(clamp01(v), p);
    curve.getTangentAt(clamp01(v), way);
    const side = wide * (0.75 + 0.5 * noise(v * long * 0.25, u > 0 ? 3 : 9)) * (0.8 + 0.35 * v);
    p.addScaledVector(across, u * side);
    // Its edges go into the rock.
    const lift = (0.25 - u * u) * 1.6 - 0.15;
    p.addScaledVector(way.cross(across).normalize().multiplyScalar(way.y < 0 ? -1 : 1), lift);
    at.setXYZ(i, p.x, p.y, p.z);
    uv.setXY(i, u * side, v * long);
  }
  return g;
}
const clamp01 = (v: number) => THREE.MathUtils.clamp(v, 0, 1);

const IRON: [number, number, number] = [0.05, 0.048, 0.052];
export const beam = () => tint(apart(new THREE.BoxGeometry(1, 1, 1, 8, 1, 1)), IRON);
export const link = () => tint(apart(new THREE.TorusGeometry(0.3, 0.085, 5, 9).scale(0.72, 1.25, 1)), IRON);
/** A ladle as big as a house, 1 across and open at the top, hanging from its rim. */
export function ladle() {
  const side = [[0, -1], [0.36, -0.98], [0.44, -0.9], [0.5, 0], [0.55, 0], [0.55, 0.07], [0.45, 0.07], [0.45, -0.12], [0, -0.12]].map(([x, y]) => new THREE.Vector2(x, y));
  return tint(apart(new THREE.LatheGeometry(side, 18)), IRON);
}
/** A wheel 1 across, flat against +z, with teeth. */
export function gear(teeth: number) {
  const edge = Array.from({ length: teeth * 4 }, (_, i) => {
    const a = (i / (teeth * 4)) * Math.PI * 2;
    const r = i % 4 < 2 ? 0.5 : 0.43;
    return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
  });
  const shape = new THREE.Shape(edge);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    shape.holes.push(new THREE.Path().absarc(Math.cos(a) * 0.25, Math.sin(a) * 0.25, 0.088, 0, Math.PI * 2, true));
  }
  return tint(apart(new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: false, curveSegments: 5 })), [0.075, 0.056, 0.044]);
}
