// A rig for our skinned models, and the creatures on two legs (art/creatures.py, art/undead.py). They
// share the hero's recorded clips for getting about; wind-ups are posed here, to follow the cast bar
// exactly. The wolf is in wolf.ts.
import { loadClip, play } from './clips';
import armedIdleClip from './clips/armedIdle.json';
import armedRunClip from './clips/armedRun.json';
import idleClip from './clips/idle.json';
import slashClip from './clips/slash.json';
import walkClip from './clips/walk.json';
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
  private eased = new Map<string, number>();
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

  /** Whether to draw it, and its shadow. */
  show(body: boolean, shadow: boolean) {
    for (const m of this.meshes) {
      m.visible = body;
      m.castShadow = shadow;
    }
  }

  /** A value that drifts toward a target, so changes of mood have no edges. */
  ease(name: string, target: number, rate: number, dt: number) {
    const was = this.eased.get(name) ?? target;
    const now = was + (target - was) * (1 - Math.exp(-dt * rate));
    this.eased.set(name, now);
    return now;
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

  /** The same for the whole body. */
  fadeAll(amount: number) {
    for (const name of this.bones.keys()) this.fade(name, amount);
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

  /** Where a point that sits on a bone at rest is now, in the world. */
  point(name: string, rest: THREE.Vector3, out: THREE.Vector3) {
    const b = this.bones.get(name)!;
    b.bone.updateWorldMatrix(true, false);
    return out.copy(rest).applyMatrix4(b.unbind).applyMatrix4(b.bone.matrixWorld);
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
  /** Seconds since the last frame. */
  dt: number;
  /** Radians per second, + to its left. */
  turning: number;
  /** Meters per second, and strides taken so far, so feet keep pace with the ground. */
  speed: number;
  stride: number;
  sinceSwing: number;
  /** Blows struck so far, to vary them. */
  swings: number;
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
export const pulse = (t: number, length: number) => (t >= 0 && t < length ? Math.sin((t / length) * Math.PI) : 0);
/** Glides through values at given times, holding the first before them and the last after. */
export function through(t: number, keys: [t: number, value: number][]) {
  let [from, a] = keys[0];
  for (const [to, b] of keys) {
    if (t < to) return t <= from ? a : mix(a, b, smooth(t, from, to));
    [from, a] = [to, b];
  }
  return a;
}

/** Meters per stride. Count strides as they happen: the goblin's lengthens as it speeds up. */
export const OGRE_STRIDE = 3.1;

const WALK = loadClip(walkClip);
const IDLE = loadClip(idleClip);
const GUARD = loadClip(armedIdleClip);
const RUN = loadClip(armedRunClip);
const SLASH = loadClip(slashClip);
/** Where in the slash clip each cut starts, lands and ends. */
const FOREHAND = [0.24, 0.4, 0.56] as const;
const BACKHAND = [0.42, 0.55, 0.78] as const;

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
  const walk = smooth(m.speed, 0.05, 1);
  const fight = r.ease('fight', m.fighting ? 1 : 0, 5, m.dt);
  const phase = m.stride * Math.PI * 2;
  // The hero's walk, slowed to his size, with his bulk thrown from foot to foot. The club arm swings less.
  const arms = { l: 0.75, r: 0.4 };
  const rise = play(r, WALK, m.stride, walk, { reach: 1.1, arms }) * walk + play(r, IDLE, m.time / 14, (1 - walk) * (1 - fight) * 0.5, { arms: { l: 0.6, r: 0.4 } }) * (1 - walk) * (1 - fight) * 0.5;
  // Squared up to a fight: feet apart, rocking a little.
  const squared = fight * (1 - walk);
  const rock = Math.sin(m.time * 1.1) * squared;
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    r.turn(`th_${side}`, -0.22 * squared - 0.05 * rock * s, 0, s * 0.1 * squared);
    r.turn(`sh_${side}`, 0.34 * squared + 0.08 * rock * s);
    r.turn(`ft_${side}`, -0.12 * squared);
  }
  r.turn('hips', 0, 0, 0.03 * rock);
  r.turn('chest', 0.08 * squared, 0.05 * rock);
  const roll = Math.cos(phase - 0.9);
  const breath = Math.sin(m.time * 1.5);
  r.turn('hips', 0, 0, -roll * 0.05 * walk);
  r.turn('spine', breath * 0.018 + 0.08 * walk + 0.05 * fight, 0, roll * 0.045 * walk);
  r.turn('chest', -breath * 0.025 + Math.cos(phase * 2 - 0.6) * 0.03 * walk, -Math.sin(phase - 0.4) * 0.1 * walk, roll * 0.05 * walk);
  r.turn('ua_l', breath * 0.03, 0, 0.06 + breath * 0.02);
  r.turn('ua_r', breath * 0.02, 0, -0.04);
  const look = through(THREE.MathUtils.euclideanModulo(m.time / 13, 1), [[0.1, 0], [0.2, 0.5], [0.42, 0.5], [0.56, -0.45], [0.8, -0.45], [0.92, 0]]);
  r.turn('head', breath * 0.03 - 0.06 * walk, look * (1 - fight), -roll * 0.06 * walk);
  r.turn('jaw', 0.03 + fight * (0.09 + breath * 0.05));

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
  } else if (m.sinceSlam < 950) {
    // Down it comes; he hangs over the blow for a moment, then straightens up.
    const down = through(m.sinceSlam, [[0, 0], [90, 1.08], [200, 0.97], [480, 1], [950, 0]]);
    r.turn('spine', 0.3 * down);
    r.turn('chest', 0.42 * down);
    r.turn('head', -0.35 * down);
    r.turn('ua_r', -0.75 * down);
    r.turn('th_l', -0.25 * down);
    r.turn('sh_l', 0.3 * down);
    r.turn('jaw', 0.4 * down);
    if (m.bothSlammed) r.turn('ua_l', -0.8 * down);
  } else {
    // Sweeps of the club: one way across the body, then back the other.
    const t = m.sinceSwing / 900;
    if (t < 1) {
      const [from, lands, to] = m.swings % 2 ? BACKHAND : FOREHAND;
      const k = through(t, [[0, 0], [0.12, 1], [0.7, 1], [1, 0]]);
      play(r, SLASH, through(t, [[0, from], [0.26, lands], [1, to]]), k * 0.9, { over: true, upper: true });
      r.turn('spine', 0.12 * k);
      r.turn('jaw', 0.35 * k);
    }
  }
  const dizzy = r.ease('reel', m.reeling ? 1 : 0, 7, m.dt);
  r.turn('spine', 0.2 * dizzy, 0, Math.sin(m.time * 3.4) * 0.12 * dizzy);
  r.turn('head', 0.3 * dizzy, Math.sin(m.time * 2.7) * 0.3 * dizzy, Math.sin(m.time * 3.4 + 1) * 0.2 * dizzy);
  r.turn('ua_l', -0.3 * dizzy, 0, 0.35 * dizzy);
  r.turn('ua_r', 0.1 * dizzy, 0, -0.2 * dizzy);
  r.turn('jaw', 0.35 * dizzy);
  body.rotation.set(-0.08 * dizzy, 0, Math.sin(m.time * 3.4) * 0.06 * dizzy);
  body.position.set(0, rise * 1.6, through(m.sinceSwing / 900, [[0, 0], [0.26, 0.3], [1, 0]]));
}

export const goblinStride = (speed: number) => mix(1.05, 2.2, smooth(speed, 1.6, 3.6));
export const ZOMBIE_STRIDE = 1.9;

/** The bottoms of their feet at rest: heel and toe of each. */
const soles = (x: number, heel: number, toe: number): [string, THREE.Vector3][] =>
  [['ft_l', x], ['ft_r', -x]].flatMap(([bone, x]) => [heel, toe].map((z) => [bone, new THREE.Vector3(x as number, 0, z)] as [string, THREE.Vector3]));
export const GOBLIN_SOLES = soles(0.13, -0.06, 0.15);
export const OGRE_SOLES = soles(0.62, -0.15, 0.6);

/** Poses the goblin's bones: the hero's clips at half the size, bent low. */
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
  const go = smooth(m.speed, 0.05, 0.8);
  const run = smooth(m.speed, 1.6, 3.6);
  const fight = r.ease('fight', m.fighting ? 1 : 0, 7, m.dt);
  const flee = r.ease('flee', m.fleeing ? 1 : 0, 7, m.dt);
  const calm = (1 - fight) * (1 - flee);
  const phase = m.stride * Math.PI * 2;
  const breath = Math.sin(m.time * 3.1);
  const arms = { l: 1 - flee, r: 1 - flee };
  let rise = 0;
  const gaits = [
    [IDLE, m.time / 9, (1 - go) * (1 - fight) * 0.7], [GUARD, m.time / 1.9, (1 - go) * fight],
    [WALK, m.stride, go * (1 - run)], [RUN, m.stride, go * run],
  ] as const;
  for (const [clip, t, k] of gaits) if (k > 0.01) rise += k * play(r, clip, t, k, { arms, reach: clip === RUN ? 1.15 : 1 });
  // Bent low, with its head up to see where it is going.
  r.turn('spine', 0.12 * (1 - fight * (1 - go)) + breath * 0.015);
  r.turn('chest', 0.06 , 0, Math.sin(phase) * 0.05 * go);
  r.turn('head', -0.16 - 0.12 * run, 0, Math.sin(phase) * 0.06 * go);
  // Fleeing: arms in the air, looking back
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    r.turn(`ua_${side}`, (-2.5 + Math.sin(phase * 2 + s) * 0.25) * flee, 0, s * (0.5 * flee + 0.08));
    r.turn(`fa_${side}`, -0.4 * flee);
  }
  r.turn('head', 0, through(THREE.MathUtils.euclideanModulo(m.time / 1.6, 1), [[0, 0], [0.2, 0.9], [0.4, 0.9], [0.65, 0]]) * flee);
  r.turn('jaw', 0.45 * flee + fight * (0.2 + 0.08 * breath) + 0.04 * calm);
  r.turn('head', 0, 0, Math.sin(m.time * 2.3) * 0.12 * fight);
  // Never still: quick looks around, and a scratch now and then
  const look = through(THREE.MathUtils.euclideanModulo(m.time / 6.3, 1), [[0.05, 0], [0.09, 0.8], [0.3, 0.8], [0.35, -0.6], [0.52, -0.6], [0.56, 0.3], [0.8, 0.3], [0.86, 0]]) * calm;
  r.turn('head', 0.05 * breath, look, look * 0.15);
  const scratch = through(THREE.MathUtils.euclideanModulo(m.time / 11, 1), [[0.6, 0], [0.65, 1], [0.8, 1], [0.86, 0]]) * calm * (1 - go);
  r.turn('ua_l', -1.2 * scratch, 0, 0.1 * scratch);
  r.turn('fa_l', (-1.2 + Math.sin(m.time * 17) * 0.2) * scratch);
  // Chops from either side, each with a hop behind it.
  const t = m.sinceSwing / 560;
  if (t < 1) {
    const [from, lands, to] = m.swings % 2 ? BACKHAND : FOREHAND;
    const k = through(t, [[0, 0], [0.12, 1], [0.7, 1], [1, 0]]);
    play(r, SLASH, through(t, [[0, from], [0.28, lands], [1, to]]), k, { over: true, upper: go > 0.5 });
    r.turn('chest', 0.2 * k);
    r.turn('jaw', 0.35 * k);
  }
  // A brute heaves its club up over its head, and brings it down with everything it has.
  if (m.cast) {
    const t = smooth(m.cast.progress, 0, 0.75);
    const shake = m.cast.progress > 0.6 ? Math.sin(m.time * 45) * 0.03 : 0;
    r.turn('spine', -0.15 * t);
    r.turn('chest', -0.3 * t + shake);
    r.turn('head', 0.3 * t);
    r.turn('jaw', 0.5 * t);
    r.turn('ua_r', -2.6 * t, 0, 0.15 * t);
    r.turn('fa_r', -0.5 * t);
    r.turn('ua_l', -2.3 * t, 0, -0.3 * t);
    r.turn('fa_l', -0.6 * t);
  }
  const slam = through(m.sinceSlam / 700, [[0, 1], [0.35, 1], [1, 0]]);
  if (slam > 0 && !m.cast) {
    r.turn('spine', 0.35 * slam);
    r.turn('chest', 0.45 * slam);
    r.turn('head', -0.5 * slam);
    for (const side of ['l', 'r']) r.turn(`ua_${side}`, -0.9 * slam);
  }
  const k = through(m.sinceHowl / 1100, [[0, 0], [0.2, 1], [0.75, 1], [1, 0]]);
  if (k > 0) {
    r.turn('head', -0.55 * k);
    r.turn('jaw', 0.5 * k);
    r.turn('chest', -0.2 * k);
  }
  body.rotation.set(0, 0, Math.sin(m.time * 7) * 0.12 * r.ease('reel', m.reeling ? 1 : 0, 8, m.dt));
  body.position.set(0, rise * 0.53 + pulse(m.sinceSwing, 340) * 0.12, through(m.sinceSwing / 560, [[0, 0], [0.28, 0.38], [1, 0]]));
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
  const fight = r.ease('fight', m.fighting ? 1 : 0, 5, m.dt);
  if (fight > 0.01) {
    // Reaching
    r.turn('ua_l', (-1.05 + sway * 0.08) * idle * fight, 0, -0.08 * idle * fight);
    r.turn('ua_r', (-0.75 - sway * 0.08) * idle * fight, 0, 0.05 * idle * fight);
    r.turn('hand_l', 0.35 * idle * fight);
  }
  if (m.sinceSwing < 780) {
    // Both hands up, then all its weight comes down on you.
    const s = m.sinceSwing / 780;
    const lift = through(s, [[0, 0], [0.16, 1], [0.42, 0]]);
    const fall = through(s, [[0.16, 0], [0.42, 1], [0.58, 0.9], [1, 0]]);
    for (const side of ['l', 'r']) {
      r.turn(`ua_${side}`, -1.4 * lift + 0.35 * fall);
      r.turn(`fa_${side}`, -0.5 * lift + 0.1 * fall);
    }
    r.turn('spine', -0.2 * lift + 0.35 * fall);
    r.turn('chest', -0.15 * lift + 0.3 * fall);
    r.turn('head', 0.1 * lift - 0.35 * fall);
    r.turn('jaw', 0.4);
  }
  body.rotation.set(0, 0, Math.sin(m.time * 5) * 0.12 * r.ease('reel', m.reeling ? 1 : 0, 7, m.dt));
  body.position.set(0, -0.46 * down - 0.01 * own + rise, pulse(m.sinceSwing, 420) * 0.25);
}
