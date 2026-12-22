// A rig for our skinned models, and the creatures (art/creatures.py, art/undead.py) posed bone by bone,
// rather than from recorded clips, so wind-ups can follow the cast bar exactly.
import { loadClip, play } from './clips';
import zombieIdleClip from './clips/zombieIdle.json';
import zombieWalkClip from './clips/zombieWalk.json';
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
  private bones = new Map<string, { bone: THREE.Object3D; rest: THREE.Quaternion; world: THREE.Quaternion; unbind: THREE.Matrix4; now: Angles; goal: Angles; base: THREE.Quaternion; mix: THREE.Vector4; share: number }>();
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
          base: new THREE.Quaternion(),
          mix: new THREE.Vector4(0, 0, 0, 0),
          share: 0,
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

  /** Lets go of part of a bone's pose so far this frame, to make room for something else. */
  fade(name: string, amount: number) {
    const b = this.bones.get(name)!;
    for (let i = 0; i < 3; i++) b.goal[i] *= 1 - amount;
    b.mix.multiplyScalar(1 - amount);
    b.share *= 1 - amount;
  }

  /** Mixes a recorded pose into a bone for this frame. What `turn` adds goes on top. */
  blend(name: string, q: THREE.Quaternion, weight: number) {
    const b = this.bones.get(name)!;
    const { x, y, z, w } = b.mix;
    const k = x * q.x + y * q.y + z * q.z + w * q.w < 0 ? -weight : weight;
    b.mix.set(x + q.x * k, y + q.y * k, z + q.z * k, w + q.w * k);
    b.share += weight;
  }

  /** Moves a bone's pose for this frame toward fixed angles, whatever else has turned it. */
  aim(name: string, to: Angles, weight: number) {
    const b = this.bones.get(name)!;
    for (let i = 0; i < 3; i++) b.goal[i] += (to[i] - b.goal[i]) * weight;
    b.mix.multiplyScalar(1 - weight);
    b.share *= 1 - weight;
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
      // Whatever share no recording has claimed stays at rest.
      const spare = Math.max(0, 1 - b.share);
      const { x, y, z, w } = b.mix;
      this.q.set(x, y, z, w + (w < 0 ? -spare : spare)).normalize();
      b.base.slerp(this.q, k);
      b.mix.set(0, 0, 0, 0);
      b.share = 0;
      this.q.setFromEuler(this.e.set(b.now[0], b.now[1], b.now[2])).multiply(b.base);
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
  /** Since it got up, for those that wait on their knees: null while they still do. */
  sinceRise: number | null;
  riseTime: number;
  /** Waits on its feet instead. */
  stands: boolean;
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

export const GOBLIN_STRIDE = 1.75;
export const ZOMBIE_STRIDE = 1.9;

/** Two legs through a stride: `reach` is how far a thigh swings, `lift` how far a knee folds. */
function legs(r: Rig, phase: number, reach: number, lift: number, drag = 0) {
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    const k = s < 0 ? 1 - drag : 1;
    r.turn(`th_${side}`, -Math.sin(phase) * s * reach * k);
    r.turn(`sh_${side}`, Math.max(0, Math.cos(phase) * s) * lift * k);
  }
}

/** Poses the goblin's bones: a crouched scuttle, and a hop behind every chop. */
export function poseGoblin(r: Rig, m: Motion, body: THREE.Object3D) {
  if (m.sinceDeath !== null) {
    // Knocked flat on its back
    const t = smooth(m.sinceDeath / 420);
    body.rotation.set((-Math.PI / 2) * t, 0, 0);
    body.position.set(0, 0.13 * t + pulse(m.sinceDeath, 420) * 0.22, t * 0.35);
    r.turn('ua_l', 0, 0, 1.1 * t);
    r.turn('ua_r', 0, 0, -1.3 * t);
    r.turn('th_l', -0.7 * t, 0, 0.3 * t);
    r.turn('sh_l', 0.8 * t);
    r.turn('th_r', -0.15 * t, 0, -0.25 * t);
    r.turn('head', -0.3 * t, 0.5 * t);
    r.turn('jaw', 0.4);
    return;
  }
  const walk = clamp(m.speed / 1.2, 0, 1);
  const run = clamp((m.speed - 2) / 3, 0, 1);
  const phase = m.stride * Math.PI * 2;
  const step = Math.sin(phase);
  legs(r, phase, walk * mix(0.45, 0.85, run), walk * mix(0.7, 1.35, run));
  const breath = Math.sin(m.time * 3.1);
  r.turn('hips', 0, step * 0.14 * walk);
  r.turn('spine', 0.05 + 0.18 * run + breath * 0.015);
  r.turn('chest', 0.12 * run, -step * 0.28 * walk);
  r.turn('head', -0.26 * run);
  if (m.fleeing) {
    // Arms in the air, looking back
    for (const [side, s] of [['l', 1], ['r', -1]] as const) {
      r.turn(`ua_${side}`, -2.5 + Math.sin(phase * 2 + s) * 0.35, 0, s * 0.5);
      r.turn(`fa_${side}`, -0.4);
    }
    r.turn('head', 0, Math.sin(m.time * 5) * 0.7);
    r.turn('jaw', 0.45);
  } else {
    r.turn('ua_l', step * 0.7 * walk - 0.1, 0, 0.15);
    r.turn('ua_r', -step * 0.4 * walk - 0.15, 0, -0.12);
    r.turn('fa_l', -0.35 - 0.4 * run);
    r.turn('fa_r', -0.45 - 0.5 * run);
    if (m.fighting) {
      r.turn('fa_r', -0.5);
      r.turn('jaw', 0.2 + 0.08 * breath);
      r.turn('head', 0, 0, Math.sin(m.time * 2.3) * 0.12);
    } else {
      // Never still: quick looks around, and a scratch now and then
      const look = Math.sign(Math.sin(m.time * 0.9)) * Math.sin(m.time * 0.37);
      r.turn('head', 0.06 * breath, look * 0.8, look * 0.12);
      const scratch = Math.max(0, Math.sin(m.time * 0.53) - 0.75) * 4;
      r.turn('ua_l', -1.2 * scratch, 0, 0.1 * scratch);
      r.turn('fa_l', (-1.5 + Math.sin(m.time * 17) * 0.2) * scratch);
      r.turn('jaw', 0.04);
    }
  }
  if (m.sinceSwing < 460) {
    const t = m.sinceSwing / 460;
    const up = t < 0.25 ? 1 : 1 - smooth(t, 0.25, 0.5);
    const down = smooth(t, 0.25, 0.5) * (1 - smooth(t, 0.6, 1));
    r.turn('ua_r', -2.3 * up - 0.7 * down);
    r.turn('fa_r', -0.3 * up + 0.5 * down);
    r.turn('chest', -0.25 * up + 0.4 * down, -0.35 * up + 0.4 * down);
    r.turn('head', 0.1 * up - 0.3 * down);
    r.turn('jaw', 0.35 * (up + down));
  }
  const shriek = pulse(m.sinceHowl, 1100);
  if (shriek > 0) {
    const k = Math.min(1, shriek * 2);
    r.turn('head', -0.55 * k);
    r.turn('jaw', 0.5 * k);
    r.turn('chest', -0.2 * k);
  }
  body.rotation.set(0, 0, m.reeling ? Math.sin(m.time * 9) * 0.12 : 0);
  body.position.set(0, Math.abs(Math.cos(phase)) * 0.055 * walk + pulse(m.sinceSwing, 300) * 0.16 - 0.03 * run, pulse(m.sinceSwing, 320) * 0.4);
}

const ZOMBIE_IDLE = loadClip(zombieIdleClip);
const ZOMBIE_WALK = loadClip(zombieWalkClip);

/** Poses the crypt's dead: on their knees, or swaying where they stand, until disturbed, then a dragging, lolling walk. */
export function poseZombie(r: Rig, m: Motion, body: THREE.Object3D) {
  // 0 kneeling, 1 on its feet. It comes up in two lurches.
  const t = m.sinceRise === null ? 0 : clamp(m.sinceRise / m.riseTime, 0, 1);
  const up = m.stands ? 1 : 0.35 * smooth(t, 0.1, 0.4) + 0.65 * smooth(t, 0.55, 1);
  const down = 1 - up;
  if (m.sinceDeath !== null) {
    // The knees go first, then it falls on its face.
    const k = smooth(m.sinceDeath / 380);
    const f = smooth(m.sinceDeath, 300, 800);
    body.rotation.set((Math.PI / 2) * f, 0, 0);
    body.position.set(0, -0.42 * k * (1 - f) + 0.13 * f, -0.75 * f);
    for (const s of ['l', 'r']) {
      r.turn(`th_${s}`, -0.2 * k * (1 - f));
      r.turn(`sh_${s}`, 1.5 * k * (1 - f) + (s === 'l' ? 0.35 : 0) * f);
    }
    r.turn('spine', 0.35 * k * (1 - f));
    r.turn('head', 0.5 * k * (1 - f) - 0.1 * f, 0.9 * f);
    r.turn('ua_l', -2.2 * f, 0, 0.5 * f);
    r.turn('ua_r', 0.2 * f, 0, -0.35 * f);
    r.turn('jaw', 0.3);
    return;
  }
  const walk = clamp(m.speed / 1, 0, 1) * up;
  // On its feet it plays clips; only the way up is ours.
  const idle = up * (1 - walk);
  const own = down;
  const rise = play(r, ZOMBIE_IDLE, m.time / 4.23, idle) * idle + play(r, ZOMBIE_WALK, m.stride, walk, { reach: 1.2 }) * walk;
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    // Kneeling: shins folded back along the floor. Rising, the left foot plants first.
    const fold = side === 'l' ? 1 - smooth(up, 0, 0.75) : down;
    r.turn(`th_${side}`, -0.22 * fold - (side === 'l' ? 0.9 * pulse(up, 1) : 0) - 0.06 * own, 0, s * 0.06 * own);
    r.turn(`sh_${side}`, 1.62 * fold + (side === 'l' ? 0.75 * pulse(up, 1) : 0) + 0.12 * own);
    r.turn(`ft_${side}`, 0.35 * fold);
    r.turn(`ua_${side}`, -0.55 * down - 0.1 * own, 0, s * 0.04 * own);
    r.turn(`fa_${side}`, -1.1 * down - 0.25 * own);
  }
  const sway = Math.sin(m.time * 1.1);
  r.turn('spine', 0.18 * own + 0.06 * idle + 0.3 * down, 0, sway * 0.03);
  r.turn('chest', 0.14 * own + 0.05 * idle + 0.3 * down, 0, -0.06 * own);
  r.turn('neck', -0.1 * (1 - walk) + 0.3 * down);
  r.turn('head', -0.12 * (1 - walk) + 0.45 * down + (t > 0 && t < 1 ? Math.sin(m.time * 23) * 0.06 : 0), Math.sin(m.time * 0.7) * 0.12 * up, (0.28 + sway * 0.06) * idle);
  r.turn('jaw', 0.08 + 0.3 * up * (0.6 + 0.4 * Math.sin(m.time * 2.1)));
  if (m.fighting) {
    // Reaching
    r.turn('ua_l', (-1.05 + sway * 0.08) * idle, 0, -0.08 * idle);
    r.turn('ua_r', (-0.75 - sway * 0.08) * idle, 0, 0.05 * idle);
    r.turn('hand_l', 0.35 * idle);
  }
  if (m.sinceSwing < 620) {
    // Both hands up, then all its weight comes down on you.
    const s = m.sinceSwing / 620;
    const lift = s < 0.2 ? 1 : 1 - smooth(s, 0.2, 0.5);
    const fall = smooth(s, 0.2, 0.5) * (1 - smooth(s, 0.6, 1));
    for (const side of ['l', 'r']) {
      r.turn(`ua_${side}`, -1.4 * lift + 0.35 * fall);
      r.turn(`fa_${side}`, -0.5 * lift + 0.1 * fall);
    }
    r.turn('spine', -0.2 * lift + 0.35 * fall);
    r.turn('chest', -0.15 * lift + 0.3 * fall);
    r.turn('head', 0.1 * lift - 0.35 * fall);
    r.turn('jaw', 0.4);
  }
  body.rotation.set(0, 0, m.reeling ? Math.sin(m.time * 7) * 0.12 : 0);
  body.position.set(0, -0.46 * down - 0.01 * own + rise, pulse(m.sinceSwing, 420) * 0.25);
}
