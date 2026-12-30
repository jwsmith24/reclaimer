// The gate from the mage's shop, the crate that goes back through it, and the pegged-out ground where the camp will stand.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { StructureConfig } from '../../core/config';
import type { Material } from '../../core/types';
import { ARRIVAL, controller } from '../controller';
import { config, localPlayer, onGameEvent, uiStore, useGame, world } from '../store';
import { clickable } from './common';
import { CLEARED, GIFT, PARCEL } from './delivery';
import { Flask } from './Flask';
import { useGltf } from './assets';
import { geometryOf, OwnModel } from './Forest';

const h = (x: number, z: number) => world.heightAt(x, z);

/** How long the gate stays open for something to go through, in seconds, and how long it takes to open or shut. */
const STAYS_OPEN = 2.6;
const OPENS_IN = 0.8;
/** How long a length of wood takes from the crate to the gate. */
const FLIGHT = 0.9;
/** The ring of stones: how far off the ground its middle is, and how big the hole in it. */
export const MIDDLE = 1.5;
const HOLE = 1.86;

let sentAt = -1e9;
let filledAt = -1e9;
/** What it was, for its color on the way. */
let cargo: Material = 'heartwood';
const CARGO: Partial<Record<Material, [color: string, glow: string]>> = { heartwood: ['#9c5a2a', '#7a3408'], darkIron: ['#39456b', '#2348a8'], redcap: ['#c23a28', '#5a120a'] };
/** When a crate from the mage was last opened, and what it had been sent in return for. */
let openedAt = -1e9;
let gift: Material = 'heartwood';
/** Whether the mage's hammer is still on its way to the forge. */
export const hammerOnItsWay = () => gift === 'heartwood' && performance.now() - openedAt < GIFT.lands;
/** When someone last came in by waystone. */
let cameAt = -1e9;
onGameEvent((e) => {
  if (e.type === 'sent') {
    sentAt = performance.now();
    cargo = e.material;
  }
  if (e.type === 'waystone' && e.toCamp) cameAt = performance.now();
  if (e.type === 'orderFilled') filledAt = performance.now();
  if (e.type === 'parcelOpened') {
    openedAt = performance.now();
    gift = e.material;
  }
});

/** The gate only wakes for a reason: you coming out of it, the crate standing open, or something going through. */
function awake() {
  const now = performance.now();
  if (controller.arrivedAt !== null) return now - controller.arrivedAt > ARRIVAL.opens * 1000 && now - controller.arrivedAt < ARRIVAL.shuts * 1000;
  if (localPlayer()?.cast?.targetId === 'gate') return true;
  return uiStore.get().panel?.kind === 'crate' || now - Math.max(sentAt, cameAt) < STAYS_OPEN * 1000 || now - filledAt < PARCEL.lands + 600;
}

export const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float clouds(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 19.0) * 0.15; }`;

const VEIL = {
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  // A whirl of cloud drawn in toward a dark middle with stars in it. It tears open from the middle, with a ragged bright edge.
  fragmentShader: `
    varying vec2 vUv;
    uniform float uTime;
    uniform float uOpen;
    uniform float uFlare;
    ${NOISE}
    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      float ragged = clouds(p * 3.0 + vec2(uTime * 0.7, -uTime * 0.5));
      float reach = uOpen * 1.12 - (ragged - 0.5) * 0.5 * (1.0 - uOpen);
      float inside = (1.0 - smoothstep(reach - 0.06, reach, r)) * step(0.01, uOpen);
      if (inside < 0.01) discard;
      float turn = uTime * 0.5 + 2.6 / (r + 0.35);
      vec2 q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p;
      float c = clouds(q * 2.6 + clouds(q * 2.0 - uTime * 0.25) * 1.5);
      float streaks = smoothstep(0.45, 0.8, c);
      vec3 deep = mix(vec3(0.01, 0.02, 0.07), vec3(0.03, 0.17, 0.3), smoothstep(0.1, 1.0, r));
      vec3 color = deep + vec3(0.12, 0.62, 0.78) * streaks * smoothstep(0.05, 0.75, r) + vec3(0.32, 0.12, 0.55) * smoothstep(0.5, 0.85, clouds(q * 1.7 + 31.0)) * 0.6;
      vec2 cell = floor(q * 13.0);
      float star = step(0.93, hash(cell)) * (1.0 - smoothstep(0.0, 0.35, length(fract(q * 13.0) - 0.5))) * (0.6 + 0.4 * sin(uTime * 4.0 + hash(cell + 3.0) * 40.0));
      color += star * (1.0 - smoothstep(0.2, 0.9, r));
      float rim = smoothstep(reach - 0.3, reach, r);
      color += vec3(0.45, 1.0, 1.05) * rim * rim * (0.8 + ragged);
      float ring = uFlare * (1.0 - smoothstep(0.0, 0.12, abs(r - (1.0 - uFlare) * 1.1)));
      color += vec3(0.6, 1.0, 1.0) * (ring + uFlare * uFlare * 0.7);
      gl_FragColor = vec4(color, inside * 0.97);
      #include <colorspace_fragment>
    }`,
};

/** Marks cut in the stones, as strokes in a box one across. */
const RUNES: [number, number, number, number][][] = [
  [[0, -0.5, 0, 0.5], [0, 0.5, 0.32, 0.18], [0, 0.1, 0.32, -0.2]],
  [[-0.25, -0.5, -0.25, 0.5], [0.25, -0.5, 0.25, 0.5], [-0.25, 0.2, 0.25, -0.2]],
  [[0, -0.5, 0, 0.5], [-0.3, 0.2, 0, 0.5], [0.3, 0.2, 0, 0.5]],
  [[-0.28, -0.5, 0.28, 0], [0.28, 0, -0.28, 0.5]],
  [[-0.3, 0, 0, 0.45], [0, 0.45, 0.3, 0], [0.3, 0, 0, -0.45], [0, -0.45, -0.3, 0]],
];

/** One mark to a stone, all in one mesh. They match the stones that art/outpost.py lays. */
function runes() {
  const at: number[] = [];
  const STONES = 15;
  for (let k = 0; k < STONES; k++) {
    const a = ((k + 0.5) / STONES) * Math.PI * 2;
    if (Math.sin(a) < -0.45) continue;
    const [ux, uy] = [Math.cos(a), Math.sin(a)];
    for (const [x0, y0, x1, y1] of RUNES[k % RUNES.length]) {
      const long = Math.hypot(x1 - x0, y1 - y0);
      const [wx, wy] = [(-(y1 - y0) / long) * 0.075, ((x1 - x0) / long) * 0.075];
      const corners = [[x0 + wx, y0 + wy], [x0 - wx, y0 - wy], [x1 - wx, y1 - wy], [x1 + wx, y1 + wy]];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [u, v] = corners[i].map((n) => n * 0.36);
        // Out along the spoke is up, for each mark.
        at.push(ux * (2.13 + v) + uy * u, MIDDLE + uy * (2.13 + v) - ux * u, 0);
      }
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
}

const SPARKS = 46;
/** Points are square unless told otherwise. */
const rounded = (s: { fragmentShader: string }) => {
  s.fragmentShader = s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (length(gl_PointCoord - 0.5) > 0.5) discard;');
};
/** What a gate is doing: open or on its way to it, how brightly its marks light up ahead of that, and when something last went through. */
type Doing = (now: number) => { awake: boolean; waking: number; through: number };

/** A ring of old stones, with the way to somewhere else in it when it is awake. */
export function Ring({ read }: { read: Doing }) {
  // Made here and not in the JSX, which would copy the uniforms and leave the picture standing still.
  const swirl = useMemo(() => new THREE.ShaderMaterial({ ...VEIL, uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uFlare: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide }), []);
  const { uniforms } = swirl;
  const light = useRef<THREE.PointLight>(null);
  const veil = useRef<THREE.Mesh>(null);
  const sparks = useRef<THREE.Points>(null);
  const marks = useMemo(runes, []);
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), []);
  const drift = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    return g;
  }, []);
  useEffect(
    () => () => {
      marks.dispose();
      glow.dispose();
      swirl.dispose();
      drift.dispose();
    },
    [marks, glow, swirl, drift],
  );
  useFrame(({ clock }, dt) => {
    const now = performance.now();
    const { awake, waking, through } = read(now);
    const time = (uniforms.uTime.value = clock.elapsedTime);
    const open = uniforms.uOpen;
    open.value = Math.min(1, Math.max(0, open.value + ((awake ? 1 : -1) * Math.min(dt, 0.1)) / OPENS_IN));
    const flare = (uniforms.uFlare.value = now < through ? 0 : Math.exp(-(now - through) / 550));
    if (veil.current) veil.current.visible = open.value > 0;
    if (light.current) light.current.intensity = open.value * (13 + Math.sin(time * 5) * 2) + flare * 14;
    // Asleep, the marks only breathe. They light up just ahead of the gate opening.
    glow.color.setRGB(0.3, 0.95, 1).multiplyScalar(0.16 + Math.sin(time * 0.9) * 0.05 + Math.max(open.value, waking) * 1.1 + flare);
    if (sparks.current) {
      sparks.current.visible = open.value > 0.05;
      const at = drift.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; sparks.current.visible && i < SPARKS; i++) {
        // Each circles the rim and is drawn in, over and over.
        const life = (time * (0.25 + (i % 5) * 0.05) + i * 0.618) % 1;
        const a = i * 2.4 + time * 0.7 + life * 2.5;
        const r = HOLE * (1.05 - life * life * 0.9) * open.value;
        at.setXYZ(i, Math.cos(a) * r, MIDDLE + Math.sin(a) * r, 0.1 + (1 - life) * 0.55 * (i % 2 ? 1 : -1));
      }
      at.needsUpdate = true;
    }
  });
  return (
    <>
      <OwnModel path="outpost/gate.glb" />
      {[0.4, -0.4].map((side) => (
        <mesh key={side} geometry={marks} material={glow} position={[0, 0, side]} raycast={() => {}} />
      ))}
      <mesh ref={veil} material={swirl} position={[0, MIDDLE, 0]} scale={HOLE} renderOrder={2} raycast={() => {}}>
        <circleGeometry args={[1, 48]} />
      </mesh>
      <points ref={sparks} geometry={drift} renderOrder={3} frustumCulled={false} raycast={() => {}}>
        <pointsMaterial onBeforeCompile={rounded} color="#b8f6ff" size={0.07} transparent opacity={0.9} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <pointLight ref={light} position={[0, 3, 1.3]} color="#6fd8e6" distance={12} decay={1.6} />
    </>
  );
}

/** What the gate at camp is up to. It flares as something goes through: the wood once it gets there, and you as you come out. */
const atCamp: Doing = (now) => {
  const came = controller.arrivedAt;
  return {
    awake: awake(),
    waking: came !== null && now - came < ARRIVAL.shuts * 1000 ? Math.min(1, (now - came) / (ARRIVAL.opens * 1000)) : 0,
    through: Math.max(cameAt, sentAt + FLIGHT * 1000, filledAt + PARCEL.leaves, came === null ? -1e9 : came + ARRIVAL.steps * 1000),
  };
};

/** The way back to the mage's shop, and what is on its way there from the crate. */
export function Gate() {
  const { x, z, yaw } = config.zone.gate;
  // Until it leads somewhere there is nothing to click.
  const open = useGame((s) => s.flags.volcanoOpen);
  const log = useRef<THREE.Mesh>(null);
  // The crate, as seen from the gate
  const crate = useMemo(() => {
    const c = config.zone.structures.find((s) => s.id === 'crate')!;
    const [dx, dz] = [c.x - x, c.z - z];
    return new THREE.Vector3(dx * Math.cos(yaw) - dz * Math.sin(yaw), 0.9, dx * Math.sin(yaw) + dz * Math.cos(yaw));
  }, [x, z, yaw]);
  useFrame(() => {
    if (!log.current) return;
    const f = (performance.now() - sentAt) / (FLIGHT * 1000);
    log.current.visible = f >= 0 && f < 1;
    if (!log.current.visible) return;
    const look = log.current.material as THREE.MeshLambertMaterial;
    const [color, glow] = CARGO[cargo] ?? CARGO.heartwood!;
    look.color.set(color);
    look.emissive.set(glow);
    log.current.position.set(crate.x * (1 - f), crate.y + (MIDDLE - crate.y) * f + Math.sin(f * Math.PI) * 0.9, crate.z * (1 - f));
    log.current.rotation.set(Math.PI / 2, 0, f * 5);
    log.current.scale.setScalar(1 - f * 0.45);
  });
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...(open && clickable('gate', 'interact'))}>
        <Ring read={atCamp} />
        <mesh ref={log} visible={false} raycast={() => {}}>
          <cylinderGeometry args={[0.12, 0.13, 1.25, 7]} />
          <meshLambertMaterial color="#9c5a2a" emissive="#7a3408" />
        </mesh>
      </group>
    );
  }
  
  /** What is put in it goes straight through the gate, so it is always empty. */
  export function Crate({ id, x, z, yaw = 0 }: StructureConfig) {
    return (
      <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...clickable(id, 'interact')}>
        <OwnModel path="outpost/crate_open.glb" />
      </group>
    );
  }
  
  const ease = (t: number) => t * t * (3 - 2 * t);
  
  /** The crate that the mage sends back. It is flung out of the gate, waits to be opened, and what is in it goes where it belongs. */
  export function Parcel() {
    const { parcel } = config.zone.order;
    const { gate, structures } = config.zone;
    const waiting = useGame((s) => s.parcels.length > 0);
    const crate = useRef<THREE.Group>(null);
    const shut = useRef<THREE.Group>(null);
    const open = useRef<THREE.Group>(null);
    const hammer = useRef<THREE.Group>(null);
    const pack = useRef<THREE.Group>(null);
    const flask = useRef<THREE.Group>(null);
    const forge = structures.find((s) => s.id === 'forge')!.work!.face;
    useFrame(() => {
      const now = performance.now();
      const [came, opened] = [now - filledAt, now - openedAt];
      const emptied = opened < CLEARED;
      const c = crate.current;
      if (!c || !shut.current || !open.current) return;
      c.visible = emptied || (waiting && came > PARCEL.leaves);
      shut.current.visible = !emptied;
      open.current.visible = emptied;
      // Out of the gate, up and over, then a small bounce
      const t = emptied ? 1 : Math.min(1, (came - PARCEL.leaves) / (PARCEL.lands - PARCEL.leaves));
      const bounce = emptied ? 1 : Math.min(1, Math.max(0, (came - PARCEL.lands) / 350));
      const x = gate.x + (parcel.x - gate.x) * t;
      const z = gate.z + (parcel.z - gate.z) * t;
      c.position.set(x, h(x, z) + (MIDDLE - 0.5) * (1 - t * t) + Math.sin(t * Math.PI) * 0.9 + Math.sin(bounce * Math.PI) * 0.16, z);
      c.rotation.set((1 - t) * -1.1, parcel.yaw + (1 - t) * 2.5, 0);
      // It grows as it comes through, and the empty one sinks away.
      c.scale.setScalar(emptied ? 1 - ease(Math.max(0, (opened - CLEARED + 700) / 700)) : 0.35 + 0.65 * Math.min(1, t * 2.5));
      // What was in it
      for (const [g, is] of [[hammer.current, gift === 'heartwood'], [pack.current, gift === 'darkIron'], [flask.current, gift === 'redcap']] as const) {
        if (!g) continue;
        g.visible = is && opened < GIFT.lands;
        if (!g.visible) continue;
        const up = ease(Math.min(1, opened / GIFT.up));
        const going = Math.max(0, (opened - GIFT.goes) / (GIFT.lands - GIFT.goes));
        const by = world.shiftAt(controller.pos);
        const to = gift === 'heartwood' ? forge : { x: controller.pos.x - by.x, z: controller.pos.z - by.z };
        const [gx, gz] = [parcel.x + (to.x - parcel.x) * going, parcel.z + (to.z - parcel.z) * going];
        const rise = 0.4 + up * 1.3 + Math.sin(opened / 260) * 0.05 * (1 - going);
        const end = gift === 'heartwood' ? 1.5 : 1.1;
        g.position.set(gx, h(gx, gz) + rise + (end - rise) * going * going + Math.sin(going * Math.PI) * (gift === 'heartwood' ? 2.6 : 0.5), gz);
        // Round once to be looked at, and square to the forge as it lands
        g.rotation.y = -Math.PI / 2 + (1 - Math.min(1, opened / GIFT.goes)) * -Math.PI * 2;
        // The hammer can't wait, and goes end over end.
        g.rotation.x = gift === 'heartwood' ? going * Math.PI * 4 : 0;
        g.scale.setScalar((0.5 + 0.7 * up) * (gift === 'heartwood' ? 1 - going * 0.2 : 1 - going * 0.8));
      }
    });
    return (
      <>
        <group ref={crate} visible={false} {...clickable('parcel', 'interact')}>
          <group ref={shut}>
            <OwnModel path="outpost/crate.glb" />
          </group>
          <group ref={open}>
            <OwnModel path="outpost/crate_open.glb" />
          </group>
      </group>
      <group ref={hammer} visible={false}>
        <OwnModel path="outpost/hammer.glb" raycast={() => {}} />
      </group>
      <group ref={flask} visible={false}>
        <Flask scale={2} />
      </group>
      <group ref={pack} visible={false}>
        <OwnModel path="outpost/pack.glb" raycast={() => {}} />
      </group>
    </>
  );
}

/** How much ground each part of the camp takes up: width and depth. */
const PLOTS: Record<string, [number, number]> = { forge: [6.4, 5.4], workbench: [3.4, 2.2], tent: [3, 4], stash: [1.8, 1.3] };

/** Bright enough to read as gold in the rain. */
const GOLD = new THREE.MeshLambertMaterial({ color: '#f0b440', emissive: '#c07a14', emissiveIntensity: 0.6 });

/** A golden hammer over what can be built, always broadside to you, so that it shows from across the clearing. */
function BuildMark({ x, z }: { x: number; z: number }) {
  const mark = useRef<THREE.Mesh>(null);
  const geometry = geometryOf(useGltf('outpost/hammer.glb'));
  useFrame(({ clock, camera }) => {
    if (!mark.current) return;
    const by = world.shiftAt(controller.pos);
    const [across, along] = [camera.position.x - by.x - x, camera.position.z - by.z - z];
    // Not in your face when you look past it
    mark.current.visible = Math.hypot(across, along) > 3.5;
    mark.current.position.y = 2.1 + Math.abs(Math.sin(clock.elapsedTime * 2.2)) * 0.22;
    mark.current.rotation.y = Math.atan2(across, along);
  });
  return <mesh ref={mark} geometry={geometry} material={GOLD} rotation={[0, 0, -0.45, 'YXZ']} scale={1.35} castShadow />;
}

/** Pegs and string where something is to go up, and a hammer over the middle. */
export function Plot({ id, x, z, yaw = 0 }: StructureConfig) {
  const [w, d] = PLOTS[id];
  return (
    <group {...clickable(id, 'interact')}>
      <group position={[x, h(x, z), z]}>
        <BuildMark x={x} z={z} />
      </group>
      <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <planeGeometry args={[w, d]} />
        <meshBasicMaterial color="#d8c08a" transparent opacity={0.08} depthWrite={false} />
      </mesh>
      {[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], i) => (
        <mesh key={i} position={[(a * w) / 2, 0.28, (b * d) / 2]} rotation={[b * 0.12, 0, -a * 0.12]} castShadow>
          <cylinderGeometry args={[0.06, 0.04, 0.75, 6]} />
          <meshLambertMaterial color="#a57a48" />
        </mesh>
      ))}
      {[[0, -1, w, 0], [0, 1, w, 0], [-1, 0, d, 1], [1, 0, d, 1]].map(([a, b, long, turned], i) => (
        <mesh key={i} position={[(a * w) / 2, 0.5, (b * d) / 2]} rotation={[0, turned ? Math.PI / 2 : 0, 0]}>
          <boxGeometry args={[long, 0.035, 0.035]} />
          <meshLambertMaterial color="#f0dfb0" />
        </mesh>
      ))}
      </group>
    </group>
  );
}
