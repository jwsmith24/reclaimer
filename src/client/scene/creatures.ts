// A rig for our skinned models, and the wolf and ogre (art/creatures.py) posed bone by bone,
// rather than from recorded clips, so wind-ups can follow the cast bar exactly.
import { useMemo } from 'react';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { useGltf } from './assets';
import { forestMaterial } from './Forest';

export type Angles = [x: number, y: number, z: number];

/**
 * Turns bones by angles around the creature's own axes, measured from its rest pose:
 * +x pitches forward and down (and swings a hanging limb back), +y turns left, +z rolls.
 */
export class Rig {
  readonly root: THREE.Object3D;
  readonly meshes: THREE.SkinnedMesh[] = [];
  private bones = new Map<string, { bone: THREE.Object3D; rest: THREE.Quaternion; world: THREE.Quaternion; unbind: THREE.Matrix4; now: Angles; goal: Angles }>();
  private e = new THREE.Euler();
  private q = new THREE.Quaternion();
  private inv = new THREE.Quaternion();
  private home = new THREE.Matrix4();
  private v = new THREE.Vector3();

  constructor(scene: THREE.Object3D) {
    this.root = cloneSkinned(scene);
    this.root.updateMatrixWorld(true);
    this.root.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        this.bones.set(o.name, {
          bone: o,
          rest: o.quaternion.clone(),
          world: o.getWorldQuaternion(new THREE.Quaternion()),
          unbind: o.matrixWorld.clone().invert(),
          now: [0, 0, 0],
          goal: [0, 0, 0],
        });
      }
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      this.meshes.push(m);
      m.material = forestMaterial();
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      // Clicks test a simple shape instead; checking every skinned triangle is slow.
      m.raycast = () => {};
    });
  }

  /** Adds to a bone's pose for this frame. */
  turn(name: string, x: number, y = 0, z = 0) {
    const g = this.bones.get(name)!.goal;
    g[0] += x;
    g[1] += y;
    g[2] += z;
  }

  /** Moves a bone's pose for this frame toward fixed angles, whatever else has turned it. */
  aim(name: string, to: Angles, weight: number) {
    const g = this.bones.get(name)!.goal;
    for (let i = 0; i < 3; i++) g[i] += (to[i] - g[i]) * weight;
  }

  /** Height of the lowest of some points, given where they sit on their bones at rest. */
  lowest(points: [string, THREE.Vector3][]) {
    this.root.updateMatrixWorld(true);
    this.home.copy(this.root.matrixWorld).invert();
    let low = Infinity;
    for (const [name, at] of points) {
      const b = this.bones.get(name)!;
      this.v.copy(at).applyMatrix4(b.unbind).applyMatrix4(b.bone.matrixWorld).applyMatrix4(this.home);
      low = Math.min(low, this.v.y);
    }
    return low;
  }

  /** Eases every bone toward the pose asked for this frame, then clears it. */
  settle(k: number) {
    for (const b of this.bones.values()) {
      for (let i = 0; i < 3; i++) {
        b.now[i] += (b.goal[i] - b.now[i]) * k;
        b.goal[i] = 0;
      }
      this.q.setFromEuler(this.e.set(b.now[0], b.now[1], b.now[2]));
      b.bone.quaternion.copy(b.rest).multiply(this.inv.copy(b.world).invert()).multiply(this.q).multiply(b.world);
    }
  }
}

export function useRig(path: string): Rig {
  const { scene } = useGltf(path);
  return useMemo(() => new Rig(scene), [scene]);
}

/** What a creature is doing this frame. Times are in milliseconds since the thing happened. */
export interface Motion {
  /** Seconds, offset per creature so a pack doesn't breathe in step. */
  time: number;
  /** Meters per second, and strides taken so far, so feet keep pace with the ground. */
  speed: number;
  stride: number;
  sinceSwing: number;
  sinceHowl: number;
  sinceDeath: number | null;
  fighting: boolean;
  fleeing: boolean;
  reeling: boolean;
  /** Progress of the current special from 0 to 1. */
  cast: { both: boolean; progress: number } | null;
  /** Since a special landed. */
  sinceSlam: number;
  bothSlammed: boolean;
}

const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;
const smooth = (t: number, a = 0, b = 1) => THREE.MathUtils.smoothstep(t, a, b);
/** 0 to 1 and back over a span. */
const pulse = (t: number, length: number) => (t >= 0 && t < length ? Math.sin((t / length) * Math.PI) : 0);

/** Meters per stride. Count strides as they happen: the wolf's lengthens as it speeds up. */
export const OGRE_STRIDE = 3.1;
export const wolfStride = (speed: number) => mix(1.35, 2.6, running(speed));
const running = (speed: number) => clamp((speed - 2.5) / 3, 0, 1);

/** Poses the wolf's bones, and moves `body` for bobbing, lunging and falling over. */
export function poseWolf(r: Rig, m: Motion, body: THREE.Object3D) {
  if (m.sinceDeath !== null) {
    const t = smooth(m.sinceDeath / 450);
    body.rotation.set(0, 0, (t * Math.PI) / 2);
    body.position.set(t * 0.85, t * 0.17, 0);
    for (const s of ['l', 'r']) {
      r.turn(`fu_${s}`, s === 'l' ? -0.35 : -0.05);
      r.turn(`fl_${s}`, 0.5);
      r.turn(`hu_${s}`, s === 'l' ? 0.3 : 0.05);
      r.turn(`hl_${s}`, 0.25);
    }
    r.turn('neck', 0.15, 0, -0.25);
    r.turn('jaw', 0.3);
    return;
  }
  const walk = clamp(m.speed / 1.2, 0, 1);
  const run = running(m.speed);
  const phase = m.stride * Math.PI * 2;
  const reach = walk * mix(0.4, 0.78, run);
  // Diagonal pairs at a walk, front pair then hind pair at a gallop.
  const legs: [string, string, number][] = [
    ['f', 'l', 0],
    ['f', 'r', mix(Math.PI, 0.6, run)],
    ['h', 'l', Math.PI],
    ['h', 'r', mix(Math.PI * 2, Math.PI + 0.6, run)],
  ];
  for (const [end, side, offset] of legs) {
    const swing = Math.sin(phase + offset);
    const lift = Math.max(0, Math.cos(phase + offset)) * reach;
    r.turn(`${end}u_${side}`, -swing * reach);
    if (end === 'f') {
      r.turn(`fl_${side}`, lift * 1.5);
      r.turn(`ff_${side}`, lift * 0.8);
    } else {
      r.turn(`hl_${side}`, lift * 1.1);
      r.turn(`hf_${side}`, -lift * 0.9);
    }
  }
  const flex = Math.sin(phase) * run;
  r.turn('hips', flex * 0.14);
  r.turn('chest', -flex * 0.26 + Math.sin(m.time * 2.2) * 0.012);
  r.turn('neck', flex * 0.12);

  if (m.fighting) {
    // Head down, hackles up, teeth showing
    r.turn('neck', 0.3);
    r.turn('head', -0.18);
    r.turn('jaw', 0.16 + Math.sin(m.time * 9) * 0.02);
    r.turn('tail1', 0.35);
  } else if (m.fleeing) {
    r.turn('neck', 0.2);
    r.turn('tail1', -0.75);
    r.turn('tail2', -0.5);
  } else {
    const look = Math.sin(m.time * 0.5) * Math.sin(m.time * 0.23);
    r.turn('neck', 0.18 * Math.sin(m.time * 0.31), look * 0.4);
    r.turn('head', 0, look * 0.35);
  }
  r.turn('tail1', walk * 0.25, Math.sin(m.time * 1.7) * 0.16);
  r.turn('tail2', walk * 0.2, Math.sin(m.time * 1.7 - 0.8) * 0.2);

  // Bite: rear back and gape, then snap shut going forward
  const bite = m.sinceSwing / 380;
  if (bite < 1) {
    r.turn('neck', bite < 0.35 ? -0.5 : 0.3 * (1 - bite));
    r.turn('head', bite < 0.35 ? -0.25 : 0.2 * (1 - bite));
    r.turn('jaw', bite < 0.5 ? 0.75 : 0);
    r.turn('chest', -0.15 * pulse(m.sinceSwing, 380));
  }
  const howl = pulse(m.sinceHowl, 1500);
  if (howl > 0) {
    const h = Math.min(1, howl * 1.8);
    r.turn('neck', -0.95 * h);
    r.turn('head', -0.45 * h);
    r.turn('jaw', 0.35 * h);
  }
  body.rotation.set(0, 0, m.reeling ? Math.sin(m.time * 9) * 0.1 : 0);
  body.position.set(0, Math.abs(Math.sin(phase)) * 0.03 * walk + Math.max(0, flex) * 0.12, pulse(m.sinceSwing, 300) * 0.5);
}

/** Poses the ogre's bones, and moves `body` for lurching and toppling. */
export function poseOgre(r: Rig, m: Motion, body: THREE.Object3D) {
  if (m.sinceDeath !== null) {
    // Over backward, slowly at first, with a small bounce
    const t = clamp(m.sinceDeath / 950, 0, 1);
    const fall = t * t * t;
    const bounce = pulse(m.sinceDeath - 950, 260) * 0.05;
    body.rotation.set((-Math.PI / 2) * fall + bounce, 0, 0);
    body.position.set(0, fall * 0.55, fall * 1.9);
    r.turn('ua_r', 0, 0, -0.75 * t);
    r.turn('ua_l', -0.5 * t, 0, 1.0 * t);
    r.turn('hand_r', 1.5 * t);
    r.turn('th_l', -0.35 * t, 0, 0.18);
    r.turn('sh_l', 0.6 * t);
    r.turn('th_r', 0, 0, -0.15);
    r.turn('head', -0.25 * t, 0.45 * t);
    r.turn('jaw', 0.35);
    return;
  }
  const walk = clamp(m.speed / 1.5, 0, 1);
  const phase = m.stride * Math.PI * 2;
  const step = Math.sin(phase);
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    r.turn(`th_${side}`, -step * s * 0.48 * walk);
    r.turn(`sh_${side}`, Math.max(0, Math.cos(phase) * s) * 0.75 * walk + 0.05 * walk);
    r.turn(`ua_${side}`, step * s * (s > 0 ? 0.42 : 0.2) * walk);
    r.turn(`fa_${side}`, -0.18 * walk);
  }
  const breath = Math.sin(m.time * 1.5);
  r.turn('hips', 0, step * 0.1 * walk, Math.cos(phase) * 0.05 * walk);
  r.turn('spine', breath * 0.018 + 0.05 * walk);
  r.turn('chest', -breath * 0.025, -step * 0.18 * walk, -Math.cos(phase) * 0.05 * walk);
  r.turn('ua_l', breath * 0.03, 0, 0.04 + breath * 0.02);
  r.turn('ua_r', breath * 0.02);
  r.turn('head', breath * 0.03, m.fighting ? 0 : Math.sin(m.time * 0.37) * 0.4);
  r.turn('jaw', m.fighting ? 0.12 + breath * 0.05 : 0.03);

  if (m.cast) {
    // Weight goes back as the club goes up. For Earthshatter the other arm goes with it.
    const t = smooth(m.cast.progress);
    const shake = m.cast.progress > 0.6 ? Math.sin(m.time * 45) * 0.02 : 0;
    r.turn('spine', -0.14 * t);
    r.turn('chest', -0.24 * t + shake, m.cast.both ? 0 : -0.35 * t);
    r.turn('head', 0.32 * t, m.cast.both ? 0 : 0.3 * t);
    r.turn('jaw', m.cast.both ? 0.55 * t : 0.25 * t);
    r.turn('ua_r', -2.55 * t, 0, m.cast.both ? -0.1 * t : 0.15 * t);
    r.turn('fa_r', -0.45 * t);
    if (m.cast.both) {
      r.turn('ua_l', -2.65 * t, 0, 0.1 * t);
      r.turn('fa_l', -0.3 * t);
    }
  } else if (m.sinceSlam < 900) {
    // Down it comes; he hangs over the blow for a moment, then straightens up.
    const down = 1 - smooth(m.sinceSlam, 450, 900);
    r.turn('spine', 0.3 * down);
    r.turn('chest', 0.42 * down);
    r.turn('head', -0.35 * down);
    r.turn('ua_r', -0.75 * down);
    r.turn('th_l', -0.25 * down);
    r.turn('sh_l', 0.3 * down);
    r.turn('jaw', 0.4 * down);
    if (m.bothSlammed) r.turn('ua_l', -0.8 * down);
  } else if (m.sinceSwing < 620) {
    // A backhand sweep across the body
    const t = m.sinceSwing / 620;
    const up = t < 0.22 ? 1 : 1 - smooth(t, 0.22, 0.6);
    const across = smooth(t, 0.15, 0.6) * (1 - smooth(t, 0.65, 1));
    r.turn('ua_r', -1.7 * up - 0.5 * across, 0, -0.3 * up + 0.35 * across);
    r.turn('chest', 0.22 * across, -0.45 * up + 0.6 * across);
    r.turn('head', 0, 0.35 * up - 0.4 * across);
    r.turn('jaw', 0.3 * up);
  }
  const dizzy = m.reeling ? 1 : 0;
  if (m.reeling) {
    r.turn('spine', 0.2, 0, Math.sin(m.time * 5) * 0.12);
    r.turn('head', 0.3, Math.sin(m.time * 4) * 0.3, Math.sin(m.time * 5 + 1) * 0.2);
    r.turn('ua_l', -0.3, 0, 0.35);
    r.turn('ua_r', 0.1, 0, -0.2);
    r.turn('jaw', 0.35);
  }
  body.rotation.set(-0.08 * dizzy, 0, Math.sin(m.time * 5) * 0.06 * dizzy);
  body.position.set(0, Math.abs(Math.cos(phase)) * 0.07 * walk, pulse(m.sinceSwing, 400) * 0.25);
}
