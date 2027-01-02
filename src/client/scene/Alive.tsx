// What makes the artificer's machines seem alive: each breathes a little while it waits, and moves in a way of its own
// while it works, with something flying off it. They were sculpted in one piece, so it is all of it that moves.
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { INGOTS, type StructureEntity } from '../../core/types';
import { GREAT } from '../../core/story';
import { config, gameStore, localPlayer, onGameEvent } from '../store';
import { smoothing } from './common';
import { BITES } from '../../core/game';

export type Machine = 'campfire' | 'stitcher' | 'lathe' | 'smelter' | 'forge' | 'flask';

/** Things that are over in a moment go on for a while longer here: when each last had something put in it. */
const stirred: Partial<Record<Machine, number>> = {};
const LINGERS = 2.4;
onGameEvent((e) => {
  if (e.type === 'cooked') stirred.campfire = performance.now();
  if (e.type === 'built') stirred[e.structureId as Machine] = performance.now();
});

/** Whether it has work to do just now. */
export function atWork(id: Machine): boolean {
  const s = gameStore.get()!;
  if (performance.now() - (stirred[id] ?? -1e9) < LINGERS * 1000) return true;
  if (id === 'smelter') return INGOTS.some((i) => s.smelter.queue[i]);
  const cast = localPlayer(s)?.cast;
  return cast?.targetId === id && !!cast.making;
}
export const awake = (id: Machine) => !(gameStore.get()!.entities[id] as StructureEntity).unbuilt;

/** How each moves, `t` seconds in: how much it swells upward, leans to the side and nods, and hops off the ground (meters). */
/** How far into a swing it bites. */
const LANDS = BITES * config.player.swingSeconds;
type Pose = { swell: number; lean: number; nod: number; hop: number };
const beat = (t: number, every: number) => Math.max(0, 1 - (((t % every) + every) % every) / (every * 0.45)) ** 2;
const WAYS: Record<Machine, (t: number) => Pose> = {
  // Coming to the boil
  campfire: (t) => ({ swell: 0.03 * Math.sin(t * 9) * Math.sin(t * 2.3), lean: 0.035 * Math.sin(t * 7.1), nod: 0.02 * Math.sin(t * 8.3), hop: 0.02 * Math.max(0, Math.sin(t * 13)) }),
  // Down and up with the needle, and quickly
  stitcher: (t) => ({ swell: -0.055 * beat(t, 0.19), lean: 0.014 * Math.sin(t * 11), nod: 0.03 * beat(t, 0.19), hop: 0 }),
  // It rattles, and hunches over the work
  lathe: (t) => ({ swell: 0.016 * Math.sin(t * 47), lean: 0.014 * Math.sin(t * 41) + 0.03 * Math.sin(t * 5), nod: 0.014 * Math.sin(t * 53), hop: 0.022 * Math.abs(Math.sin(t * 29)) }),
  // In, and out, like bellows
  smelter: (t) => ({ swell: 0.065 * Math.sin(t * 2.6), lean: 0.008 * Math.sin(t * 1.3), nod: -0.012 * Math.sin(t * 2.6), hop: 0 }),
  // It jumps when the hammer lands
  forge: (t) => ({ swell: -0.035 * beat(t - LANDS, config.player.swingSeconds), lean: 0, nod: 0, hop: 0.03 * beat(t - LANDS - 0.06, config.player.swingSeconds) }),
  // It gulps, and then it can't keep still.
  flask: (t) => ({ swell: 0.05 * Math.sin(t * 9), lean: 0.05 * Math.sin(t * 23) * Math.min(1, t / 1.2), nod: 0.04 * Math.sin(t * 31) * Math.min(1, t / 1.2), hop: 0.05 * Math.abs(Math.sin(t * 13)) * Math.min(1, t / 1.2) }),
};

interface Puff {
  color: string;
  size: number;
  from: [number, number, number];
  /** How far they get to the side and upward (meters), what pulls them back down, and how long each lasts. */
  wide: number;
  up: number;
  falls: number;
  lasts: number;
  shines?: boolean;
  opacity: number;
}
const PUFFS: Record<Machine, Puff> = {
  campfire: { color: '#e8e4da', size: 0.3, from: [0, 1.15, 0], wide: 0.25, up: 1.1, falls: 0, lasts: 1.6, opacity: 0.22 },
  stitcher: { color: '#e6d6b0', size: 0.07, from: [0, 1, 0.25], wide: 0.5, up: 0.5, falls: 0.9, lasts: 0.8, opacity: 0.9 },
  lathe: { color: '#d9ab6a', size: 0.1, from: [0, 1, 0.25], wide: 0.9, up: 0.8, falls: 1.9, lasts: 0.8, opacity: 1 },
  smelter: { color: '#ff7a1c', size: 0.12, from: [0, 1.9, 0], wide: 0.3, up: 1.5, falls: 0, lasts: 1.3, shines: true, opacity: 0.95 },
  forge: { color: '#ff9420', size: 0.11, from: [0, 1, 0.2], wide: 0.9, up: 0.9, falls: 1.5, lasts: 0.55, shines: true, opacity: 1 },
  flask: { color: '#a8f0c0', size: 0.11, from: [0, 1.6, 0], wide: 0.22, up: 0.9, falls: 0, lasts: 1.2, shines: true, opacity: 0.6 },
};
const MANY = 26;

/** Steam, sparks or shavings, whichever it gives off. */
function Flying({ id, much }: { id: Machine; much: { current: number } }) {
  const points = useRef<THREE.Points>(null);
  const { color, size, from, wide, up, falls, lasts, shines, opacity } = PUFFS[id];
  const [geometry, material] = useMemo(() => {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(MANY * 3), 3));
    // Sparks are their own light, and keep their color over anything.
    const m = new THREE.PointsMaterial({ color, toneMapped: !shines, size, transparent: true, opacity, depthWrite: false, alphaMap: dot(), alphaTest: 0.01 });
    return [g, m];
  }, [color, size, opacity, shines]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  useFrame(({ clock }) => {
    const p = points.current;
    if (!p) return;
    // The great forge never quite stops.
    const k = Math.max(much.current, id === 'forge' && gameStore.get()!.forgeTier >= GREAT ? 0.4 : 0);
    p.visible = k > 0.05;
    if (!p.visible) return;
    material.opacity = opacity * k;
    const at = geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < MANY; i++) {
      const life = clock.elapsedTime / lasts + i / MANY;
      const k = life % 1;
      // Off in a new direction each time
      const way = (i * 2.4 + Math.floor(life) * 1.7) % (Math.PI * 2);
      const far = wide * k * (0.4 + 0.6 * ((i * 7) % 5) / 4);
      at.setXYZ(i, from[0] + Math.cos(way) * far, from[1] + up * k * (0.6 + 0.4 * ((i * 3) % 4) / 3) - falls * k * k, from[2] + Math.sin(way) * far);
    }
    at.needsUpdate = true;
  });
  return <points ref={points} geometry={geometry} material={material} visible={false} frustumCulled={false} raycast={() => {}} />;
}

let round: THREE.DataTexture | null = null;
/** A soft round dot. */
function dot() {
  if (round) return round;
  const n = 32;
  const d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const r = Math.hypot((i % n) - n / 2 + 0.5, Math.floor(i / n) - n / 2 + 0.5) / (n / 2);
    d.fill(Math.round(255 * Math.max(0, 1 - r) ** 0.7), i * 4, i * 4 + 4);
  }
  round = new THREE.DataTexture(d, n, n);
  round.needsUpdate = true;
  return round;
}

export function Alive({ id, children }: { id: Machine; children: ReactNode }) {
  const body = useRef<THREE.Group>(null);
  const much = useRef(0);
  useFrame(({ clock }, dt) => {
    const g = body.current;
    if (!g) return;
    much.current += (+atWork(id) - much.current) * smoothing(dt, 6);
    const k = much.current;
    const t = clock.elapsedTime;
    // In time with what it is doing
    const cast = localPlayer(gameStore.get()!)?.cast;
    const { swell, lean, nod, hop } = WAYS[id](cast?.making && cast.targetId === id ? (Date.now() - cast.startedAt) / 1000 : t);
    // Asleep it doesn't even breathe.
    const breath = awake(id) ? 0.006 * Math.sin(t * 1.5 + id.length) * (1 - k) : 0;
    const tall = 1 + swell * k + breath;
    g.scale.set(1 / Math.sqrt(tall), tall, 1 / Math.sqrt(tall));
    g.rotation.set(nod * k, 0, lean * k);
    g.position.y = hop * k;
  });
  return (
    <>
      <group ref={body} name="work">
        {children}
      </group>
      <Flying id={id} much={much} />
    </>
  );
}
