// The gate from the mage's shop, which is a rift hanging in the air, the crate that goes back through it, and the pegged-out ground where the camp will stand.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { StructureConfig } from '../../core/config';
import type { Material, ZoneId } from '../../core/types';
import { ARRIVAL, controller } from '../controller';
import { config, gameStore, localPlayer, onGameEvent, uiStore, useGame, world } from '../store';
import { castProgress, clickable, smoothing } from './common';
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
/** The rift: how far off the ground its middle is, and half its width and height. */
export const MIDDLE = 1.75;
const WIDE = 1.2;
const TALL = 1.62;
/** The picture is this much bigger than the rift, for what curls off its edge. */
const ROOM = 1.7;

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
/** Where the last way in was from. A new game starts from the shop. */
let cameFrom: Far = 'shop';
onGameEvent((e) => {
  if (e.type === 'sent') {
    sentAt = performance.now();
    cargo = e.material;
  }
  if (e.type === 'waystone' && e.toCamp) cameAt = performance.now();
  if (e.type === 'throughGate') cameFrom = e.to === 'volcano' ? 'thornwood' : 'volcano';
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

/** What there is to be seen on the far side. */
type Far = 'shop' | ZoneId;
const FARS: Far[] = ['shop', 'volcano', 'thornwood'];

const VEIL = {
  vertexShader: `
    varying vec2 vAt;
    varying vec3 vWay;
    void main() {
      vAt = position.xy;
      // Which way one is looking through it, so that what is far behind it stays far behind
      vWay = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      vWay = position - vWay;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  // A hole in the air. At its edge everything is dragged round and in; through it there are stars, a long way down, and in among them the place it goes to.
  // Shut, it is a hair of light that never quite closes.
  fragmentShader: `
    varying vec2 vAt;
    varying vec3 vWay;
    uniform float uTime;
    uniform float uOpen;
    uniform float uWake;
    uniform float uFlare;
    uniform float uFar;
    ${NOISE}
    mat2 turned(float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)); }
    vec3 stars(vec2 p, float size) {
      vec2 cell = floor(p * size);
      vec2 in_ = fract(p * size) - 0.5;
      float h = hash(cell);
      vec2 off = (vec2(hash(cell + 7.0), hash(cell + 13.0)) - 0.5) * 0.6;
      float d = length(in_ - off);
      float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + h * 3.0) + h * 40.0);
      float s = step(0.72, h) * smoothstep(0.16, 0.0, d) * twinkle * (0.3 + 0.9 * hash(cell + 21.0));
      return s * mix(vec3(0.6, 0.78, 1.0), vec3(1.0, 0.82, 0.68), hash(cell + 31.0));
    }
    vec3 farSide(vec2 p) {
      if (uFar < 0.5) {
        // Lamplight on shelves
        float shelf = smoothstep(0.03, 0.0, abs(fract(p.y * 1.6) - 0.5) - 0.44);
        float jars = step(0.45, hash(vec2(floor(p.x * 7.0), floor(p.y * 1.6)))) * step(fract(p.y * 1.6 - 0.06), 0.55) * step(0.15, fract(p.x * 7.0));
        return vec3(0.62, 0.3, 0.1) * exp(-dot(p, p) * 0.8) * (0.35 + 0.65 * shelf) * (1.0 - 0.6 * jars);
      }
      float hot = step(uFar, 1.5);
      // Ridge behind ridge, against the sky
      vec3 color = mix(vec3(0.1, 0.17, 0.19), vec3(0.3, 0.06, 0.015), hot) * smoothstep(0.75, -0.3, p.y);
      for (int i = 0; i < 3; i++) {
        float k = float(i);
        float cone = hot * min(0.42, (0.8 - abs(p.x + 0.1)) * 0.8) * step(k, 0.5);
        float trees = (1.0 - hot) * 0.34 * pow(abs(fract(p.x * (6.0 - k) + k * 0.37) - 0.5) * 2.0, 1.6) * (0.35 + hash(vec2(floor(p.x * (6.0 - k) + k * 0.37 + 0.5), k)));
        float top = -0.2 - k * 0.24 + 0.3 * (noise(vec2(p.x * 1.7 + k * 9.0, k)) - 0.5) + max(cone, 0.0) + trees;
        color = mix(color, mix(vec3(0.05, 0.08, 0.085), vec3(0.05, 0.016, 0.014), hot) * (1.0 - k * 0.3), smoothstep(0.015, -0.015, p.y - top));
      }
      // The fire in the top of it, and what runs down its side
      float run = smoothstep(0.035, 0.0, abs(p.x + 0.08 + 0.12 * (noise(vec2(p.y * 5.0, 2.0)) - 0.5))) * smoothstep(-0.35, -0.1, p.y) * step(p.y, 0.2);
      return color + hot * (vec3(1.2, 0.36, 0.05) * exp(-length((p - vec2(-0.1, 0.27)) * vec2(2.6, 4.6)) * 2.0) + vec3(1.0, 0.25, 0.03) * run);
    }
    void main() {
      vec2 p = vAt / vec2(${WIDE.toFixed(2)}, ${TALL.toFixed(2)});
      // It tears open from a hair's breadth.
      float wide = mix(0.035 + 0.02 * uWake, 1.0, smoothstep(0.0, 1.0, uOpen));
      float tall = mix(0.5 + 0.12 * uWake + 0.04 * sin(uTime * 1.3), 1.0, smoothstep(0.0, 0.7, uOpen));
      p /= vec2(wide, tall);
      float a = atan(p.y, p.x);
      vec2 round = vec2(cos(a), sin(a));
      float r = length(p) + (clouds(round * 1.6 + vec2(uTime * 0.35, -uTime * 0.2)) - 0.5) * 0.22 * uOpen;
      float inside = smoothstep(1.0, 0.965, r);

      vec2 way = vWay.xy / max(0.25, abs(vWay.z));
      vec3 color = vec3(0.004, 0.005, 0.016);
      // Drawn round near the edge, and still in the middle
      float drag = 2.4 * pow(clamp(r, 0.0, 1.0), 3.0) + uTime * 0.03;
      vec2 deep = turned(drag) * (vAt * 0.35 + way * 1.4);
      float dust = clouds(deep * 1.5 + 3.0);
      float veins = clouds(deep * 3.2 + dust * 1.7 - uTime * 0.02);
      color += vec3(0.05, 0.1, 0.34) * smoothstep(0.35, 0.8, dust) + vec3(0.34, 0.07, 0.36) * smoothstep(0.5, 0.85, veins) * 0.6 + vec3(0.03, 0.26, 0.32) * smoothstep(0.52, 0.8, clouds(deep * 2.1 + 40.0)) * 0.7;
      color += stars(deep, 7.0) + stars(deep * 1.0 + way * 0.6, 12.0) * 0.8 + stars(vAt * 0.5 + way * 0.7, 6.0) * 0.9;
      // The place itself, in a clearing in the stars
      float shows = smoothstep(0.74, 0.22, r + (dust - 0.5) * 0.7) * smoothstep(0.75, 1.0, uOpen);
      color = mix(color, farSide(vAt * 0.8 + way * 0.75) + stars(deep, 7.0) * 0.25, shows * 0.85);

      // Light going round and in, in thin threads
      float spin = a * 3.0 + log(max(r, 0.05)) * 5.0 + uTime * 1.6;
      float threads = pow(0.5 + 0.5 * sin(spin + 2.5 * noise(round * 2.0 + uTime * 0.3)), 3.0);
      float brink = smoothstep(0.62, 1.0, r);
      color += mix(vec3(0.3, 0.16, 0.85), vec3(0.42, 0.8, 1.0), threads) * brink * brink * (0.25 + 0.75 * threads);
      color += vec3(0.7, 0.9, 1.0) * smoothstep(0.9, 1.0, r) * 0.9;
      float ring = uFlare * (1.0 - smoothstep(0.0, 0.14, abs(r - (1.0 - uFlare) * 1.1)));
      color += vec3(0.65, 0.8, 1.0) * (ring + uFlare * uFlare * 0.7);

      // What curls off it into the air
      float off = max(0.0, r - 1.0) * min(wide * 1.6, 1.0);
      float curl = clouds(vec2(a * 1.6 + log(max(r, 0.05)) * 2.5, r * 1.5) + vec2(uTime * 0.3, uTime * 0.5));
      float glow = exp(-off * mix(26.0, 7.5, uOpen)) * mix(0.55 + 0.4 * uWake, 0.25 + 0.95 * smoothstep(0.35, 0.75, curl), uOpen);
      glow *= smoothstep(${ROOM.toFixed(2)}, 1.25, length(vAt / vec2(${WIDE.toFixed(2)}, ${TALL.toFixed(2)})));
      vec3 air = mix(vec3(0.36, 0.2, 0.95), vec3(0.45, 0.8, 1.0), exp(-off * 9.0));
      float alpha = mix(glow, 1.0, inside);
      if (alpha < 0.01) discard;
      gl_FragColor = vec4(mix(air, mix(vec3(0.75, 0.88, 1.0), color, smoothstep(0.05, 0.4, uOpen)), inside), alpha);
      #include <colorspace_fragment>
    }`,
};

const SPARKS = 46;
/** Points are square unless told otherwise. */
const rounded = (s: { fragmentShader: string }) => {
  s.fragmentShader = s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (length(gl_PointCoord - 0.5) > 0.5) discard;');
};
/** What a gate is doing: open or on its way to it, how much it stirs ahead of that, when something last went through, and where to. */
type Doing = (now: number) => { awake: boolean; waking: number; through: number; far: Far };

/** Light on the ground under it */
const POOL = {
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    varying vec2 vUv;
    uniform float uMuch;
    void main() {
      float r = length(vUv - 0.5) * 2.0;
      gl_FragColor = vec4(vec3(0.2, 0.3, 0.85) * pow(max(0.0, 1.0 - r), 2.0) * uMuch, 1.0);
      #include <colorspace_fragment>
    }`,
};

/** A rift in the air with stars in it, and the way to somewhere else when it is awake. */
export function Rift({ read }: { read: Doing }) {
  // Made here and not in the JSX, which would copy the uniforms and leave the picture standing still.
  const swirl = useMemo(() => new THREE.ShaderMaterial({ ...VEIL, uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uWake: { value: 0 }, uFlare: { value: 0 }, uFar: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide }), []);
  const { uniforms } = swirl;
  const light = useRef<THREE.PointLight>(null);
  const sparks = useRef<THREE.Points>(null);
  const pool = useMemo(() => new THREE.ShaderMaterial({ ...POOL, uniforms: { uMuch: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), []);
  const drift = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    return g;
  }, []);
  useEffect(
    () => () => {
      pool.dispose();
      swirl.dispose();
      drift.dispose();
    },
    [pool, swirl, drift],
  );
  useFrame(({ clock }, dt) => {
    const now = performance.now();
    const { awake, waking, through, far } = read(now);
    const time = (uniforms.uTime.value = clock.elapsedTime);
    const open = uniforms.uOpen;
    open.value = Math.min(1, Math.max(0, open.value + ((awake ? 1 : -1) * Math.min(dt, 0.1)) / OPENS_IN));
    const flare = (uniforms.uFlare.value = now < through ? 0 : Math.exp(-(now - through) / 550));
    uniforms.uWake.value = waking;
    // It goes on showing where it went until it has shut.
    if (awake) uniforms.uFar.value = FARS.indexOf(far);
    if (light.current) light.current.intensity = 1.2 + waking * 2 + open.value * (11 + Math.sin(time * 3) * 1.5) + flare * 14;
    pool.uniforms.uMuch.value = 0.12 + waking * 0.15 + open.value * 0.55 + flare * 0.5;
    if (sparks.current) {
      sparks.current.visible = open.value > 0.05;
      const at = drift.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; sparks.current.visible && i < SPARKS; i++) {
        // Each circles the rim and is drawn in, over and over.
        const life = (time * (0.25 + (i % 5) * 0.05) + i * 0.618) % 1;
        const a = i * 2.4 + time * 0.7 + life * 2.5;
        const r = (1.25 - life * life * 1.05) * open.value;
        at.setXYZ(i, Math.cos(a) * r * WIDE, MIDDLE + Math.sin(a) * r * TALL, 0.1 + (1 - life) * 0.55 * (i % 2 ? 1 : -1));
      }
      at.needsUpdate = true;
    }
  });
  return (
    <>
      <mesh material={swirl} position={[0, MIDDLE, 0]} renderOrder={2} raycast={() => {}}>
        <planeGeometry args={[WIDE * 2 * ROOM, TALL * 2 * ROOM]} />
      </mesh>
      <mesh material={pool} position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1} raycast={() => {}}>
        <planeGeometry args={[5.4, 4.2]} />
      </mesh>
      <points ref={sparks} geometry={drift} renderOrder={3} frustumCulled={false} raycast={() => {}}>
        <pointsMaterial onBeforeCompile={rounded} color="#cfdcff" size={0.055} transparent opacity={0.9} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <pointLight ref={light} position={[0, 2.4, 1.3]} color="#8a9cf0" distance={12} decay={1.6} />
    </>
  );
}

/** What the gate at camp is up to. It flares as something goes through: the wood once it gets there, and you as you come out. */
const atCamp: Doing = (now) => {
  const came = controller.arrivedAt;
  return {
    // The crate and the mage's parcels go to and from his shop. You go on, or come back.
    far: came !== null ? cameFrom : localPlayer()?.cast?.targetId === 'gate' ? (gameStore.get()!.zone === 'volcano' ? 'thornwood' : 'volcano') : 'shop',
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
        <Rift read={atCamp} />
        {/* Unseen: there is little to click on when it is shut. */}
        <mesh position={[0, MIDDLE, 0]} visible={false}>
          <boxGeometry args={[WIDE * 2, TALL * 2, 0.6]} />
        </mesh>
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
  
  /** Light standing up out of the open crate, gone by the top. Drawn, not cast: one more lamp would cost everything in sight. */
  function lightShaft() {
    const g = new THREE.CylinderGeometry(0.66, 0.58, 1.5, 4, 1, true).rotateY(Math.PI / 4).translate(0, 0.75, 0);
    const at = g.getAttribute('position');
    const color = new THREE.Color();
    const shade = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) color.set(at.getY(i) > 0.7 ? '#000000' : '#4a2c10').toArray(shade, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    return g;
  }

  /** The crate that the mage sends back. It is flung out of the gate, waits to be opened, and what is in it goes where it belongs. */
  export function Parcel() {
    const { parcel } = config.zone.order;
    const { gate, structures } = config.zone;
    const waiting = useGame((s) => s.parcels.length > 0);
    const crate = useRef<THREE.Group>(null);
    const lid = useRef<THREE.Group>(null);
    const inside = useRef<THREE.Mesh>(null);
    const shaft = useMemo(lightShaft, []);
    useEffect(() => () => shaft.dispose(), [shaft]);
    const pried = useRef(0);
    const hinge = useRef<THREE.Group>(null);
    const hammer = useRef<THREE.Group>(null);
    const pack = useRef<THREE.Group>(null);
    const flask = useRef<THREE.Group>(null);
    const forge = structures.find((s) => s.id === 'forge')!.work!.face;
    useFrame((_, dt) => {
      const now = performance.now();
      const [came, opened] = [now - filledAt, now - openedAt];
      const emptied = opened < CLEARED;
      const c = crate.current;
      if (!c || !lid.current || !hinge.current || !inside.current) return;
      c.visible = emptied || (waiting && came > PARCEL.leaves);
      // Worked loose a little at a time, creaking up and dropping back, and then it goes over the back of the crate
      const cast = localPlayer()?.cast;
      const work = !emptied && cast?.targetId === 'parcel' ? castProgress(cast) : 0;
      // It opens toward you, whichever side you have come to.
      if (work && pried.current < 0.02) {
        const by = world.shiftAt(controller.pos);
        const side = Math.atan2(controller.pos.x - by.x - parcel.x, controller.pos.z - by.z - parcel.z) - parcel.yaw;
        hinge.current.rotation.y = Math.round(side / (Math.PI / 2)) * (Math.PI / 2);
      }
      const give = work ? 0.42 * work * work + 0.1 * Math.max(0, Math.sin(work * Math.PI * 6)) * work : 0;
      pried.current += (give - pried.current) * smoothing(dt, 16);
      const off = emptied ? Math.min(1, opened / 520) : 0;
      if (emptied) pried.current = 0.42;
      const turn = pried.current + off * (Math.PI * 1.5 - 0.42 - 0.14);
      // It comes to rest on edge, leaning on the back of the crate
      const drop = ease(Math.max(0, (off - 0.45) / 0.55));
      lid.current.rotation.x = -turn;
      lid.current.position.set(0, 1 + Math.sin(off * Math.PI) * 0.35 - drop * 0.02, -0.5 - Math.sin(off * Math.PI) * 0.12 - drop * 0.12);
      // What the mage has packed shines out of the crack
      const shine = emptied ? Math.max(0, 1 - opened / GIFT.goes) : pried.current * 1.2;
      inside.current.visible = shine > 0.01;
      inside.current.scale.y = emptied ? 0.4 + 0.35 * ease(Math.min(1, opened / 500)) : 0.05 + pried.current * 0.6;
      (inside.current.material as THREE.MeshBasicMaterial).opacity = shine;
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
          <OwnModel path="outpost/parcel.glb" />
          <group ref={hinge}>
            <group ref={lid} position={[0, 1, -0.5]}>
              <OwnModel path="outpost/parcel_lid.glb" />
            </group>
          </group>
          <mesh ref={inside} geometry={shaft} position={[0, 0.7, 0]} visible={false} raycast={() => {}} renderOrder={3}>
            <meshBasicMaterial vertexColors transparent depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
          </mesh>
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
