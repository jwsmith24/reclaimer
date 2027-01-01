// The mage's gate, which is a rift hanging in the air: one end of it in his shop, and the others wherever it goes.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GATES } from '../../core/setup';
import type { Far } from '../../core/types';
import { ARRIVAL, controller } from '../controller';
import { beatTime, OPENING } from '../opening';
import { config, gameStore, localPlayer, onGameEvent, uiStore, useGame, world } from '../store';
import { clickable } from './common';

/** How long the gate stays open behind somebody, in seconds, and how long it takes to open or shut. */
const STAYS_OPEN = 2.6;
const OPENS_IN = 0.8;
/** The rift: how far off the ground its middle is, and half its width and height. */
export const MIDDLE = 1.75;
const WIDE = 1.2;
const TALL = 1.62;
/** The picture is this much bigger than the rift, for what curls off its edge. */
const ROOM = 1.7;

/** The last time somebody came out of it: when, at which end, and from where. */
let last: { at: number; end: Far; from: Far } = { at: -1e9, end: 'shop', from: 'thornwood' };
onGameEvent((e) => {
  const at = performance.now();
  if (e.type === 'waystone' && e.home) last = { at, end: 'shop', from: 'thornwood' };
  if (e.type === 'throughGate') last = { at, end: e.to, from: e.from };
});

export const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float clouds(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 19.0) * 0.15; }`;

/** What there is to be seen on the far side. */
const FARS: Far[] = ['shop', 'foundry', 'thornwood'];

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

/**
 * What one end of the gate is up to. It only wakes for a reason: you coming out of it or going in, somebody choosing
 * where to, or the mage having just opened it for the first time.
 */
const doing = (end: Far): Doing => (now) => {
  const { opening, panel, firstTrip } = uiStore.get();
  const came = controller.arrivedAt;
  const here = last.end === end;
  const cast = localPlayer()?.cast;
  const going = cast?.targetId === GATES[end] && cast.to;
  if (end === 'shop' && (opening || firstTrip)) {
    const t = opening === 'gate' ? beatTime() - OPENING.waves : opening ? -1 : 60;
    return { far: 'thornwood', awake: t > 0, waking: opening === 'gate' ? Math.min(1, beatTime() / OPENING.waves) : 0, through: t > 0 ? now - t * 1000 : -1e9 };
  }
  if (here && came !== null) {
    const t = now - came;
    return { far: last.from, awake: t > ARRIVAL.opens * 1000 && t < ARRIVAL.shuts * 1000, waking: t < ARRIVAL.shuts * 1000 ? Math.min(1, t / (ARRIVAL.opens * 1000)) : 0, through: came + ARRIVAL.steps * 1000 };
  }
  return {
    far: going || (here && now - last.at < STAYS_OPEN * 1000 ? last.from : end !== 'shop' ? 'shop' : panel?.kind === 'gate' ? 'foundry' : 'thornwood'),
    // He holds his end open. It is the way out.
    awake: !!going || end === 'shop' || (here && now - last.at < STAYS_OPEN * 1000),
    waking: 0,
    through: here ? last.at : -1e9,
  };
};
const DOING: Record<Far, Doing> = { shop: doing('shop'), thornwood: doing('thornwood'), foundry: doing('foundry') };

/** One end of it. */
export function Gate({ end }: { end: Far }) {
  const { pos } = gameStore.get()!.entities[GATES[end]];
  const { yaw } = end === 'shop' ? config.zone.shop.gate : config.zone.gate;
  const rift = useRef<THREE.Group>(null);
  // As you come out of it into the shop the camera is still on the far side, where it would hide everything.
  useFrame(({ camera }) => {
    if (end !== 'shop' || !rift.current) return;
    const before = (camera.position.x - pos.x) * Math.sin(yaw) + (camera.position.z - pos.z) * Math.cos(yaw);
    rift.current.scale.x = Math.max(0.001, THREE.MathUtils.smoothstep(before, 0, 0.8));
  });
  return (
    <group position={[pos.x, world.heightAt(pos.x, pos.z), pos.z]} rotation={[0, yaw, 0]} {...clickable(GATES[end], 'interact')}>
      <group ref={rift}>
        <Rift read={DOING[end]} />
      </group>
      {/* Unseen: there is little to click on when it is shut. */}
      <mesh position={[0, MIDDLE, 0]} visible={false}>
        <boxGeometry args={[WIDE * 2, TALL * 2, 0.6]} />
      </mesh>
    </group>
  );
}

/** The one in the clearing, on whichever side of it you are. There is only ever the one, since every light costs something. */
export function GateOutside() {
  const foundry = useGame((s) => world.zoneAt(localPlayer(s)!.pos) === 'foundry');
  return <Gate key={+foundry} end={foundry ? 'foundry' : 'thornwood'} />;
}
