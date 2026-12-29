// The back room of the mage's shop (art/shop.py), where a new game begins, the mage himself (art/folk.py), and what is
// between his gate and the one at camp. Seen through your own eyes. It is only loaded for a new game.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { controller } from '../controller';
import { beatTime, comeOut, OPENING } from '../opening';
import { setUi, uiStore, useUi } from '../store';
import idleClip from './clips/idle.json';
import { loadClip, play } from './clips';
import { smoothing, view } from './common';
import { useRig, type Rig } from './creatures';
import { useGltf } from './assets';
import { geometryOf, OwnModel } from './Forest';
import { MIDDLE, NOISE, Ring } from './Gate';

/** Far from everything else. Inside the group, the counter and the gate are toward +z. */
const AT: [number, number, number] = [0, 0, 600];
const GATE = { x: 2.6, z: 3.35 };
const MAGE = { x: -1.75, z: 2.12 };
const IDLE = loadClip(idleClip);

const UPPER_ARM = new THREE.Vector3(-0.075, -0.26, -0.01);
const FOREARM = new THREE.Vector3(-0.055, -0.24, 0.05);
const SHOULDER = new THREE.Vector3(-0.195, 1.45, -0.01);
const WAIST = new THREE.Vector3(0, 1.1, 0);
const FINGERS = new THREE.Vector3(0, -1, 0);
const X = new THREE.Vector3(1, 0, 0);
const to = new THREE.Vector3();
const elbow = new THREE.Vector3();
const rest = new THREE.Vector3();
const shoulder = new THREE.Vector3();
const q = new THREE.Quaternion();
const before = new THREE.Quaternion();
const lean = new THREE.Quaternion();

/**
 * Bends an arm so that the wrist is at a point and the fingers point along `dir`. All in the body's own axes: x to its
 * left, y up, z the way it faces. `bow` is how far the body leans.
 */
function reach(r: Rig, side: 'l' | 'r', wrist: THREE.Vector3, dir: THREE.Vector3, bow: number) {
  const s = side === 'l' ? -1 : 1;
  lean.setFromAxisAngle(X, bow);
  shoulder.copy(SHOULDER).setX(SHOULDER.x * s).sub(WAIST).applyQuaternion(lean).add(WAIST);
  const [a, b] = [UPPER_ARM.length(), FOREARM.length()];
  to.copy(wrist).sub(shoulder);
  const d = Math.min(to.length(), (a + b) * 0.995);
  to.normalize();
  // The elbow hangs down and a little out.
  const along = (a * a - b * b + d * d) / (2 * d);
  elbow.set(-0.5 * s, -0.8, -0.35);
  elbow.addScaledVector(to, -elbow.dot(to)).normalize().multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along))).addScaledVector(to, along);
  before.copy(lean);
  const turn = (bone: string, from: THREE.Vector3, toward: THREE.Vector3) => {
    q.setFromUnitVectors(rest.copy(from).normalize(), toward.normalize());
    r.fade(bone, 1);
    // Each bone turns on top of the one before it.
    r.blend(bone, before.clone().invert().multiply(q), 1);
    before.copy(q);
  };
  const mirrored = (v: THREE.Vector3) => rest.copy(v).setX(v.x * s).clone();
  const lower = to.clone().multiplyScalar(d).sub(elbow);
  turn(`ua_${side}`, mirrored(UPPER_ARM), elbow.clone());
  turn(`fa_${side}`, mirrored(FOREARM), lower);
  turn(`hand_${side}`, FINGERS, dir.clone());
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Where his hands are and which way the fingers point: flat on the counter, held out while he explains, and thrown out toward the gate. */
const HANDS = {
  leans: { at: v(0.33, 1.105, 0.55), dir: v(-0.25, -0.1, 1) },
  tells: { at: v(-0.27, 1.3, 0.42), dir: v(-0.35, 0.55, 0.8) },
  waves: { at: v(-0.66, 1.62, 0.04), dir: v(-1, 0.35, -0.1) },
};

function Mage() {
  const rig = useRig('folk/mage.glb');
  const now = useRef({ at: v(-0.33, 1.105, 0.55), dir: v(0.25, -0.1, 1), toGate: 0 });
  useFrame(({ clock }, dt) => {
    const beat = uiStore.get().opening;
    const [t, time] = [beatTime(), clock.elapsedTime];
    const m = now.current;
    play(rig, IDLE, time / 9, 0.55);
    // He is not one to look about while he is talking to you.
    for (const bone of ['spine', 'chest', 'neck', 'head']) rig.fade(bone, 0.85);
    const bow = beat === 'hire' ? 0.16 : 0.07;
    rig.turn('spine', bow * 0.5);
    rig.turn('chest', bow * 0.5);
    // Up goes the arm, and he watches the gate open before he turns back to you.
    const waving = beat === 'gate' || beat === 'through';
    m.toGate += (+(waving && t < 2.4) - m.toGate) * smoothing(dt, 4);
    const talks = Math.max(0, 1 - Math.max(0, t - 2.5));
    rig.turn('chest', 0, -0.25 * m.toGate);
    rig.turn('neck', 0, -0.35 * m.toGate, Math.sin(time * 0.6) * 0.03);
    rig.turn('head', 0.05 + Math.max(0, Math.sin(time * 5.2)) * 0.06 * talks, -0.55 * m.toGate + Math.sin(time * 0.45) * 0.07, Math.sin(time * 1.3) * 0.05 * talks);
    reach(rig, 'l', HANDS.leans.at, HANDS.leans.dir, bow);
    const hand = beat === 'hire' ? null : waving ? HANDS.waves : HANDS.tells;
    const soon = smoothing(dt, waving ? 7 : 4);
    if (hand) {
      to.copy(hand.at);
      if (!waving) to.add(rest.set(Math.sin(time * 1.9) * 0.05, Math.sin(time * 2.7) * 0.045, 0).multiplyScalar(0.3 + talks));
      m.at.lerp(to, soon);
      m.dir.lerp(hand.dir, soon);
    } else {
      m.at.copy(HANDS.leans.at).setX(-HANDS.leans.at.x);
      m.dir.copy(HANDS.leans.dir).setX(-HANDS.leans.dir.x);
    }
    reach(rig, 'r', m.at, m.dir, bow);
    rig.settle(1);
  });
  return (
    <group position={[MAGE.x, 0, MAGE.z]} rotation={[0, Math.PI, 0]}>
      <primitive object={rig.root} />
    </group>
  );
}

/** Where you stand and what you look at, for each thing he says: first with a wide picture, then a tall one. */
const SHOTS = {
  hire: [v(-1.55, 1.62, 0.25), v(-1.65, 1.36, 2.1), v(-1.7, 1.62, 0.15), v(-1.75, 1.27, 2.1)],
  job: [v(-1.3, 1.62, 0.0), v(-1.45, 1.36, 2.1), v(-1.5, 1.62, 0.2), v(-1.72, 1.27, 2.1)],
  gate: [v(-0.2, 1.66, -2.6), v(0.75, 1.2, 2.6), v(0.2, 1.66, -3.4), v(0.95, 0.95, 2.6)],
};
const eye = new THREE.Vector3();
const sight = new THREE.Vector3();

/** You do the looking. The last of it is a walk straight into the gate. */
function Eyes({ shown }: { shown: boolean }) {
  const { camera } = useThree();
  const was = useRef<{ at: THREE.Vector3; look: THREE.Vector3 } | null>(null);
  const from = useRef({ at: v(0, 0, 0), look: v(0, 0, 0), walking: false });
  useFrame((_, dt) => {
    const beat = uiStore.get().opening;
    if (!shown || !beat) return;
    const tall = (camera as THREE.PerspectiveCamera).aspect < 1;
    const t = beatTime();
    if (beat === 'through') {
      const f = from.current;
      if (!f.walking) {
        f.at.copy(was.current?.at ?? SHOTS.gate[0]);
        f.look.copy(was.current?.look ?? SHOTS.gate[1]);
        f.walking = true;
      }
      const k = Math.min(1, t / OPENING.walk);
      // Up to the middle of it first, and faster all the time
      const across = THREE.MathUtils.smoothstep(k, 0, 0.75);
      eye.set(THREE.MathUtils.lerp(f.at.x, GATE.x, across), MIDDLE + 0.12 + Math.abs(Math.sin(t * 7)) * 0.035, THREE.MathUtils.lerp(f.at.z, GATE.z, k * k));
      sight.lerpVectors(f.look, rest.set(GATE.x, MIDDLE, GATE.z + 2), across);
    } else {
      const [at, look] = SHOTS[beat].slice(tall ? 2 : 0);
      const m = (was.current ??= { at: at.clone(), look: look.clone() });
      // Nobody stands perfectly still.
      const soon = smoothing(dt, 2.2);
      m.at.lerp(at, soon);
      m.look.lerp(look, soon);
      eye.copy(m.at).add(rest.set(Math.sin(performance.now() / 1900) * 0.02, Math.sin(performance.now() / 1300) * 0.012, 0));
      sight.copy(m.look);
    }
    camera.position.copy(eye).add(rest.set(...AT));
    camera.lookAt(sight.add(rest));
    view.update(camera);
  });
  return null;
}

const gateIsOpen = (now: number) => {
  const beat = uiStore.get().opening;
  const t = beat === 'gate' ? beatTime() - OPENING.waves : beat === 'through' ? 60 : -1;
  return { awake: t > 0, waking: beat === 'gate' ? Math.min(1, beatTime() / OPENING.waves) : 0, through: t > 0 ? now - t * 1000 : -1e9 };
};

/** What shines by itself is brightest in the middle, so that it looks round. */
const SHINE = {
  vertexShader: `
    varying vec3 vShine;
    varying float vFacing;
    void main() {
      vShine = color.rgb;
      vec4 at = modelViewMatrix * vec4(position, 1.0);
      vFacing = abs(dot(normalize(normalMatrix * normal), normalize(at.xyz)));
      gl_Position = projectionMatrix * at;
    }`,
  fragmentShader: `
    varying vec3 vShine;
    varying float vFacing;
    void main() {
      gl_FragColor = vec4(vShine * (0.2 + 0.7 * vFacing * vFacing * vFacing), 1.0);
      #include <colorspace_fragment>
    }`,
};

export function Shop({ shown }: { shown: boolean }) {
  const glow = geometryOf(useGltf('shop/glow.glb'));
  const shine = useMemo(() => new THREE.ShaderMaterial({ ...SHINE, vertexColors: true }), []);
  useEffect(() => () => shine.dispose(), [shine]);
  const flame = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (flame.current) flame.current.intensity = 11 + Math.sin(t * 8.3) * 0.25 + Math.sin(t * 13.1) * 0.2;
  });
  return (
    <group position={AT}>
      <Eyes shown={shown} />
      <OwnModel path="shop/room.glb" />
      <mesh geometry={glow} material={shine} />
      <pointLight ref={flame} position={[-2.3, 2.35, 0.3]} color="#ffb066" intensity={11} distance={12} decay={1.2} />
      <pointLight position={[0.55, 2.5, -0.5]} color="#ffb068" intensity={10} distance={12} decay={1.2} />
      <Mage />
      <group position={[GATE.x, 0, GATE.z]} rotation={[0, Math.PI, 0]}>
        <Ring read={gateIsOpen} />
      </group>
    </group>
  );
}

const TUNNEL = {
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }',
  // Down a well of cloud, faster and faster, with stars streaking by. The dark at the end of it comes up to meet you.
  fragmentShader: `
    varying vec2 vUv;
    uniform float uTime;
    uniform float uIn;
    uniform float uEnd;
    uniform float uAspect;
    ${NOISE}
    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      p *= uAspect > 1.0 ? vec2(uAspect, 1.0) : vec2(1.0, 1.0 / uAspect);
      p += vec2(sin(uTime * 1.7), cos(uTime * 1.3)) * 0.12;
      float r = length(p);
      float depth = 0.55 / (r + 0.04);
      float along = depth + uTime * uTime * 0.55 + uTime * 1.2;
      float a = atan(p.y, p.x) + depth * 0.35 + uTime * 0.25;
      // Round the well and back to where it began without a seam
      vec2 round = vec2(cos(a), sin(a));
      float c = clouds(round * 1.7 + vec2(along * 0.9, -along * 0.4));
      float d = clouds(round * 2.6 - vec2(along * 0.5, along * 1.1) + 40.0);
      vec3 color = mix(vec3(0.01, 0.02, 0.08), vec3(0.03, 0.2, 0.36), c);
      color += vec3(0.12, 0.75, 0.95) * smoothstep(0.5, 0.85, c) * 0.9;
      color += vec3(0.5, 0.16, 0.85) * smoothstep(0.48, 0.85, d) * 0.75;
      color *= smoothstep(0.0, 0.7, r) * 1.15 + 0.12;
      for (int i = 0; i < 3; i++) {
        float lanes = 38.0 + float(i) * 22.0;
        float turn = (atan(p.y, p.x) / 6.2831853 + 0.5) * lanes;
        float lane = floor(turn);
        float far = fract(hash(vec2(lane, float(i))) * 9.0 + uTime * (0.5 + 0.16 * uTime) * (0.6 + 0.6 * hash(vec2(lane, 7.0))));
        float at = far * far * 2.6;
        float streak = smoothstep(0.03 + at * 0.28, 0.0, abs(r - at)) * smoothstep(0.5, 0.1, abs(fract(turn) - 0.5)) * step(0.45, hash(vec2(lane, float(i) + 3.0)));
        color += vec3(0.75, 0.95, 1.0) * streak * far;
      }
      float edge = uEnd * 3.4;
      float ragged = (clouds(p * 3.0 + uTime) - 0.5) * 0.35;
      color *= smoothstep(edge - 0.5, edge + 0.05, r + ragged + 0.45 * (1.0 - uEnd));
      gl_FragColor = vec4(color, uIn);
      #include <colorspace_fragment>
    }`,
};

/** Over everything, while the shop goes and the forest comes. */
export function Tunnel() {
  const { size } = useThree();
  const material = useMemo(
    () => new THREE.ShaderMaterial({ ...TUNNEL, uniforms: { uTime: { value: 0 }, uIn: { value: 0 }, uEnd: { value: 0 }, uAspect: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  const mesh = useRef<THREE.Mesh>(null);
  const opening = useUi((u) => u.opening);
  useFrame(() => {
    const t = opening === 'through' ? beatTime() : 0;
    const { uTime, uIn, uEnd, uAspect } = material.uniforms;
    uTime.value = Math.max(0, t - OPENING.stars);
    uIn.value = THREE.MathUtils.smoothstep(t, OPENING.stars, OPENING.walk);
    uEnd.value = THREE.MathUtils.clamp((t - OPENING.dark) / (OPENING.over - OPENING.dark), 0, 1) ** 2;
    uAspect.value = size.width / size.height;
    if (mesh.current) mesh.current.visible = uIn.value > 0;
    if (opening === 'through' && (t > OPENING.over || controller.keys.size || controller.stick || controller.pressing)) comeOut();
  });
  return (
    <mesh ref={mesh} material={material} renderOrder={1000} frustumCulled={false} visible={false} raycast={() => {}}>
      <planeGeometry />
    </mesh>
  );
}

/** Once it is there to be seen. Rendered beside the shop, inside its Suspense. */
export function ShopReady() {
  useEffect(() => {
    setUi({ shopReady: true });
    return () => setUi({ shopReady: false });
  }, []);
  return null;
}
