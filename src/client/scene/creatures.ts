// A rig for our skinned models, and the creatures on two legs (art/creatures.py, art/undead.py). They
// share the hero's recorded clips for getting about; wind-ups are posed here, to follow the cast bar
// exactly. The wolf is in wolf.ts.
import { loadClip, play, travelled, type Clip } from './clips';
import armedIdleClip from './clips/armedIdle.json';
import armedRunClip from './clips/armedRun.json';
import blockClip from './clips/block.json';
import bowDrawClip from './clips/bowDraw.json';
import bowIdleClip from './clips/bowIdle.json';
import bowShootClip from './clips/bowShoot.json';
import fallBackClip from './clips/fallBack.json';
import flyBackClip from './clips/flyBack.json';
import hookClip from './clips/hook.json';
import idleClip from './clips/idle.json';
import maulClip from './clips/maul.json';
import roarClip from './clips/roar.json';
import slashClip from './clips/slash.json';
import staggerBackClip from './clips/staggerBack.json';
import walkClip from './clips/walk.json';
import zombieDeathClip from './clips/zombieDeath.json';
import zombieIdleClip from './clips/zombieIdle.json';
import zombieRiseClip from './clips/zombieRise.json';
import zombieSmashClip from './clips/zombieSmash.json';
import zombieSwipeClip from './clips/zombieSwipe.json';
import zombieWalkClip from './clips/zombieWalk.json';
import { useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { useGltf } from './assets';
import { forestMaterial } from './Forest';
import { SLANTED, SURFACE, pictured, surfaceMaterial } from './surfaces';

/** Sends a picture to the graphics card at once. Scene.tsx sets it, as only it knows the card. */
export const card: { send: ((t: THREE.Texture) => void) | null } = { send: null };

/**
 * The loader gives every piece of a body a skeleton of its own, though they are all alike, and each goes to the graphics
 * card every frame. They go just before the piece is drawn, too, and a phone's card has to put down the whole picture to
 * take one in. So the pieces share one, and it goes before anything is drawn.
 */
function shareSkeleton(meshes: THREE.SkinnedMesh[]) {
  const kept: THREE.Skeleton[] = [];
  const same = (a: THREE.Skeleton, b: THREE.Skeleton) =>
    a.bones.length === b.bones.length && a.bones.every((bone, i) => bone === b.bones[i] && a.boneInverses[i].equals(b.boneInverses[i]));
  for (const m of meshes) {
    if (!m.isSkinnedMesh) continue;
    const known = kept.find((k) => same(k, m.skeleton));
    if (known) {
      m.skeleton = known;
      continue;
    }
    const own = m.skeleton;
    kept.push(own);
    // The renderer calls this once a frame, while it is still working out what there is to draw.
    own.update = () => {
      if (!own.boneTexture) own.computeBoneTexture();
      THREE.Skeleton.prototype.update.call(own);
      card.send?.(own.boneTexture!);
    };
  }
}

export type Angles = [x: number, y: number, z: number];

/** What the lighter pieces have after their names, and how far off a person has to be to be drawn with them (meters). */
const LIGHT = '_far';
const LIGHT_FROM = 9.5;
/** What lies flat against the body, whose own shadow hides that of these. */
const FLAT = /^(amulet|belt|cord|strap)/;

const joined = new WeakMap<THREE.BufferGeometry, { geometry: THREE.BufferGeometry; full: number }>();
/** Both versions of a piece in one, the lighter after the full one, so that going from one to the other is only a matter of where to start. */
function both(full: THREE.BufferGeometry, light: THREE.BufferGeometry) {
  let b = joined.get(full);
  if (!b) joined.set(full, (b = { geometry: mergeGeometries([full, light]), full: full.index!.count }));
  return b;
}

/** Pieces that are held rather than worn. A body doesn't come to rest on them. */
const HELD = new Set(['sword', 'shield']);
/** How brightly the edges of a body catch the sky. Those that say what they are made of have their own (surfaces.ts). */
const RIM = 0.3;

/** For the shadows of bodies: apart from everything else's, or its shader would be worked out anew at every change between them. */
const BODY_DEPTH = new THREE.MeshDepthMaterial();

/** A shoulder, on bodies that have them apart from the arm. It turns half as far as the arm, and rises with it, so that the skin doesn't pinch. */
const CAP = 'cap_';
/** How far up and inward it goes under a raised arm, in meters on the ogre, the only one who has them. */
const SHRUG = { up: 0.3, inward: 0.1 };

/**
 * Turns bones by angles around the creature's own axes, measured from its rest pose:
 * +x pitches forward and down (and swings a hanging limb back), +y turns left, +z rolls.
 */
export class Rig {
  /** Some of its pieces have a lighter version, for further off and for shadows (art/lighten.mjs). */
  private hasLight = false;
  private isLight = false;
  readonly root: THREE.Object3D;
  readonly meshes: THREE.SkinnedMesh[] = [];
  private caps: { cap: THREE.Object3D; arm: THREE.Object3D; name: string; joint: THREE.Vector3; along: THREE.Vector3; toChest: THREE.Quaternion }[] = [];
  private bones = new Map<string, { bone: THREE.Object3D; rest: THREE.Quaternion; world: THREE.Quaternion; unbind: THREE.Matrix4; now: Angles; goal: Angles; base: THREE.Quaternion; mix: THREE.Vector4; share: number; turned: THREE.Quaternion }>();
  private eased = new Map<string, number>();
  private skin?: [THREE.SkinnedMesh, number][];
  private e = new THREE.Euler();
  private q = new THREE.Quaternion();
  private inv = new THREE.Quaternion();
  private home = new THREE.Matrix4();
  private v = new THREE.Vector3();
  /** It was not drawn last frame, so there is nothing to ease from. */
  private hidden = true;
  /** Neither it nor its shadow is in view, so nobody needs to know where its bones are. */
  private resting = false;

  constructor(scene: THREE.Object3D) {
    this.root = cloneSkinned(scene);
    this.root.updateMatrixWorld(true);
    const light = new Map<string, THREE.SkinnedMesh>();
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
          turned: new THREE.Quaternion(),
        });
      }
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      if (m.name.endsWith(LIGHT)) return void light.set(m.name.slice(0, -LIGHT.length), m);
      this.meshes.push(m);
      const own = m.material as THREE.MeshStandardMaterial;
      // One that comes with a picture of its own colors keeps it. Each body gets a copy, since a hit makes it glow.
      // Seen along the surface, as most of a body is, its pictures would blur.
      for (const t of [own.map, own.normalMap, own.roughnessMap]) if (t) t.anisotropy = SLANTED;
      m.material = m.geometry.hasAttribute(SURFACE) ? surfaceMaterial(own.normalMap) : own.map ? pictured(own) : forestMaterial(0, false, RIM);
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      // Clicks test a simple shape instead; checking every skinned triangle is slow.
      m.raycast = () => {};
    });
    shareSkeleton(this.meshes);
    for (const m of this.meshes) if (m.isSkinnedMesh) m.customDepthMaterial = BODY_DEPTH;
    // Nothing to draw hangs from most bones, so the renderer needn't look through them. It still puts them in place.
    const bare = (o: THREE.Object3D): boolean => {
      const none = o.children.map(bare).every(Boolean) && !(o as THREE.Mesh).isMesh;
      if (none && (o as THREE.Bone).isBone) o.visible = false;
      return none;
    };
    bare(this.root);
    const place = this.root.updateMatrixWorld;
    this.root.updateMatrixWorld = (force) => {
      if (!this.resting) place.call(this.root, force);
    };
    for (const [name, { bone }] of this.bones) {
      if (!name.startsWith(CAP)) continue;
      const arm = this.bones.get(`ua_${name.slice(CAP.length)}`)!;
      const elbow = arm.bone.children.find((o) => (o as THREE.Bone).isBone)!;
      const toChest = bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
      this.caps.push({ cap: bone, arm: arm.bone, name, joint: bone.position.clone(), along: elbow.position.clone().normalize().applyQuaternion(arm.world), toChest });
    }
    for (const mesh of this.meshes) {
      const twin = light.get(mesh.name);
      if (!twin) continue;
      twin.removeFromParent();
      this.hasLight = true;
      const { geometry, full } = both(mesh.geometry, twin.geometry);
      mesh.geometry = geometry;
      const draw = (light: boolean) => geometry.setDrawRange(light ? full : 0, light ? Infinity : full);
      mesh.onBeforeRender = () => draw(this.isLight);
      // Nobody can tell from the shadow.
      mesh.onBeforeShadow = () => draw(true);
    }
  }

  /** Takes its pictures off the graphics card, once it will not be seen again. Should it be after all, they go back by themselves. */
  forget() {
    for (const m of this.meshes) {
      const { map, normalMap, roughnessMap, metalnessMap } = m.material as THREE.MeshStandardMaterial;
      for (const t of [map, normalMap, roughnessMap, metalnessMap]) t?.dispose();
    }
  }

  /** Draws it with fewer triangles from far enough off that nobody can tell. A big body has to be further off for that. */
  detail(distance: number, height = 1.9) {
    const far = LIGHT_FROM * (height / 1.9);
    // Neither one nor the other for a stretch, so it doesn't go back and forth
    const isLight = distance > (this.isLight ? far * 0.9 : far);
    this.isLight = isLight && this.hasLight;
  }

  /** Whether to draw it, and its shadow. */
  show(body: boolean, shadow: boolean) {
    if (!body) this.hidden = true;
    this.resting = !body && !shadow;
    for (const m of this.meshes) {
      m.visible = body;
      m.castShadow = shadow && !FLAT.test(m.name);
    }
  }

  /** A value that drifts toward a target, so changes of mood have no edges. */
  ease(name: string, target: number, rate: number, dt: number) {
    const was = this.hidden ? target : (this.eased.get(name) ?? target);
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

  /** Puts a bone at fixed angles at once, for what is too quick to ease: a blink is over in a few frames. */
  snap(name: string, x: number, y = 0, z = 0) {
    const b = this.bones.get(name)!;
    b.goal = [x, y, z];
    b.now = [x, y, z];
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

  /** Shows or hides what hangs from a bone, by shrinking it to nothing. */
  size(name: string, scale: number) {
    this.bones.get(name)!.bone.scale.setScalar(scale);
  }

  /** Where a point that sits on a bone at rest is now, in the world. */
  point(name: string, rest: THREE.Vector3, out: THREE.Vector3) {
    const b = this.bones.get(name)!;
    b.bone.updateWorldMatrix(true, false);
    return out.copy(rest).applyMatrix4(b.unbind).applyMatrix4(b.bone.matrixWorld);
  }

  /** A bone, and how it lies in the body at rest, for moving it further once the pose has settled. */
  joint(name: string): { bone: THREE.Object3D; world: THREE.Quaternion } {
    return this.bones.get(name)!;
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

  /** Height of the lowest part of the skin, leaving out the hands and what they hold. */
  lowestSkin() {
    this.root.updateMatrixWorld(true);
    this.home.copy(this.root.matrixWorld).invert();
    this.skin ??= this.meshes.filter((mesh) => !HELD.has(mesh.name)).flatMap((mesh) => {
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      const step = Math.max(1, Math.floor(position.count / 300));
      const picked: [THREE.SkinnedMesh, number][] = [];
      for (let i = 0; i < position.count; i += step) {
        const most = [0, 1, 2, 3].reduce((a, b) => (skinWeight.getComponent(i, b) > skinWeight.getComponent(i, a) ? b : a));
        if (!mesh.skeleton.bones[skinIndex.getComponent(i, most)].name.startsWith('hand')) picked.push([mesh, i]);
      }
      return picked;
    });
    let low = Infinity;
    for (const [mesh, i] of this.skin) {
      mesh.applyBoneTransform(i, this.v.fromBufferAttribute(mesh.geometry.attributes.position, i));
      low = Math.min(low, this.v.applyMatrix4(mesh.matrixWorld).applyMatrix4(this.home).y);
    }
    return low;
  }

  /** Eases every bone toward the pose asked for this frame, then clears it. */
  settle(k: number) {
    if (this.hidden) k = 1;
    this.hidden = false;
    for (const [name, b] of this.bones) {
      if (name.startsWith(CAP)) continue;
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
      b.turned.setFromEuler(this.e.set(b.now[0], b.now[1], b.now[2])).multiply(b.base);
      b.bone.quaternion.copy(b.rest).multiply(this.inv.copy(b.world).invert()).multiply(b.turned).multiply(b.world);
    }
    for (const { cap, arm, name, joint, along, toChest } of this.caps) {
      const b = this.bones.get(name)!;
      const { turned } = this.bones.get(arm.name)!;
      this.q.identity().slerp(turned, 0.5);
      cap.quaternion.copy(b.rest).multiply(this.inv.copy(b.world).invert()).multiply(this.q).multiply(b.world);
      const raised = THREE.MathUtils.smoothstep(this.v.copy(along).applyQuaternion(turned).y, -0.4, 0.8);
      this.v.set(-Math.sign(along.x) * SHRUG.inward, SHRUG.up, 0).multiplyScalar(raised).applyQuaternion(toChest);
      cap.position.copy(joint).add(this.v);
      arm.position.copy(cap.position);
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
  /** Until the next blow is due, and less than nothing if it is late. Null when none is coming. */
  untilSwing: number | null;
  /** Blows struck so far, to vary them. */
  swings: number;
  sinceHowl: number;
  /** Since it caught a blow on its shield. */
  sinceBlock: number;
  /** Since it first noticed the player. */
  sinceRoar: number;
  /** Since it got up, for those that lie in wait: null while they still do. */
  sinceRise: number | null;
  riseTime: number;
  /** Waits on its feet instead. */
  stands: boolean;
  sinceDeath: number | null;
  /** It was a heavy blow that killed it. */
  felled: boolean;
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
export const OGRE_STRIDE = 3.55;

const WALK = loadClip(walkClip);
const IDLE = loadClip(idleClip);
const GUARD = loadClip(armedIdleClip);
const RUN = loadClip(armedRunClip);
const SLASH = loadClip(slashClip);
/** Where in the slash clip each cut starts, lands and ends. */
const FOREHAND = [0.24, 0.4, 0.56] as const;
const BACKHAND = [0.42, 0.55, 0.78] as const;
const HOOK = loadClip(hookClip);
const MAUL = loadClip(maulClip);
const ROAR = loadClip(roarClip);
const BOW_IDLE = loadClip(bowIdleClip);
const BOW_DRAW = loadClip(bowDrawClip);
const BOW_SHOOT = loadClip(bowShootClip);
const STAGGER_BACK = loadClip(staggerBackClip);
const FALL_BACK = loadClip(fallBackClip);
const FLY_BACK = loadClip(flyBackClip);

/** Plays a death. `size` is the creature's against the hero's. Whoever draws it sets it down on the ground, less `air`. */
function lieDown(r: Rig, clip: Clip, t: number, size: number, body: THREE.Object3D, air = 0) {
  play(r, clip, t, 1);
  body.rotation.set(0, 0, 0);
  body.position.set(0, air * size, travelled(clip, t) * size);
}

/** Poses the ogre's bones, and moves `body` for lurching and toppling. */
export function poseOgre(r: Rig, m: Motion, body: THREE.Object3D) {
  if (m.sinceDeath !== null) {
    // A stagger, trying to stay up, and then all of him at once
    lieDown(r, STAGGER_BACK, m.sinceDeath / 2900, 1.6, body);
    r.turn('jaw', 0.35);
    return;
  }
  const walk = smooth(m.speed, 0.05, 1);
  const fight = r.ease('fight', m.fighting ? 1 : 0, 5, m.dt);
  const phase = m.stride * Math.PI * 2;
  // The hero's walk, slowed to his size, with his bulk thrown from foot to foot. The club arm swings less.
  const arms = { l: 0.75, r: 0.4 };
  let lunge = 0;
  let rise = play(r, WALK, m.stride, walk, { reach: 1.1, arms }) * walk + play(r, IDLE, m.time / 14, (1 - walk) * (1 - fight) * 0.5, { arms: { l: 0.6, r: 0.4 } }) * (1 - walk) * (1 - fight) * 0.5;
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
    // The club comes over from far behind him with a step to carry it, or round in a hook.
    const over = m.swings % 2 === 1;
    const t = m.sinceSwing / (over ? 1400 : 1100);
    if (t < 1) {
      const [clip, from, lands, to] = over ? ([MAUL, 0.3, 0.52, 0.92] as const) : ([HOOK, 0.04, 0.34, 1] as const);
      const k = through(t, [[0, 0], [0.12, 1], [0.72, 1], [1, 0]]);
      const at = through(t, [[0, from], [0.22, lands], [1, to]]);
      const lift = play(r, clip, at, k, { over: true, upper: walk > 0.5, mirrored: over });
      if (walk <= 0.5) {
        rise = mix(rise, lift, k);
        lunge = Math.max(0, travelled(clip, at)) * k;
      }
      r.turn('jaw', 0.35 * k);
    }
    // He lets you know that he has seen you.
    const roar = through(m.sinceRoar / 2400, [[0, 0], [0.1, 1], [0.8, 1], [1, 0]]) * (t < 1 ? 0 : 1);
    if (roar > 0) {
      play(r, ROAR, 0.12 + 0.6 * (m.sinceRoar / 2400), roar, { over: true, upper: true });
      r.turn('head', -0.2 * roar);
      r.turn('jaw', (0.55 + 0.08 * Math.sin(m.time * 31)) * roar);
    }
  }
  const dizzy = r.ease('reel', m.reeling ? 1 : 0, 7, m.dt);
  r.turn('spine', 0.2 * dizzy, 0, Math.sin(m.time * 3.4) * 0.12 * dizzy);
  r.turn('head', 0.3 * dizzy, Math.sin(m.time * 2.7) * 0.3 * dizzy, Math.sin(m.time * 3.4 + 1) * 0.2 * dizzy);
  r.turn('ua_l', -0.3 * dizzy, 0, 0.35 * dizzy);
  r.turn('ua_r', 0.1 * dizzy, 0, -0.2 * dizzy);
  r.turn('jaw', 0.35 * dizzy);
  body.rotation.set(-0.08 * dizzy, 0, Math.sin(m.time * 3.4) * 0.06 * dizzy);
  body.position.set(0, rise * 1.6, lunge);
}

export const goblinStride = (speed: number) => mix(1.05, 2.2, smooth(speed, 1.6, 3.6));
export const ZOMBIE_STRIDE = 1.9;

/** The bottoms of their feet at rest: heel and toe of each. */
const soles = (x: number, heel: number, toe: number): [string, THREE.Vector3][] =>
  [['ft_l', x], ['ft_r', -x]].flatMap(([bone, x]) => [heel, toe].map((z) => [bone, new THREE.Vector3(x as number, 0, z)] as [string, THREE.Vector3]));
export const GOBLIN_SOLES = soles(0.15, -0.07, 0.17);
export const BRUTE_SOLES = soles(0.19, -0.09, 0.165);
export const OGRE_SOLES = soles(0.7, -0.38, 0.58);

/** A goblin with a bow: draws it as the hero does his, and otherwise goes about like the rest of them. */
export function poseArcher(r: Rig, m: Motion, body: THREE.Object3D) {
  poseGoblin(r, { ...m, cast: null, sinceSlam: Infinity }, body);
  if (m.sinceDeath !== null) return;
  const still = 1 - smooth(m.speed, 0.4, 2);
  const ready = r.ease('ready', m.fighting && !m.cast && m.sinceSwing > 500 ? still : 0, 6, m.dt);
  // The whole body and not just the arms: both stances turn the hips, and would add up.
  if (ready > 0.01) play(r, BOW_IDLE, m.time / 5.1, ready, { over: true });
  if (m.cast) play(r, BOW_DRAW, m.cast.progress, smooth(m.cast.progress, 0, 0.15), { over: true });
  else if (m.sinceSlam < 500) play(r, BOW_SHOOT, 0.1 + 0.5 * (m.sinceSlam / 500), 1 - smooth(m.sinceSlam, 280, 500), { over: true });
}

/** Poses the goblin's bones: the hero's clips at half the size, bent low. */
export function poseGoblin(r: Rig, m: Motion, body: THREE.Object3D) {
  if (m.sinceDeath !== null) {
    // Off its feet, or right through the air from a heavy blow
    if (m.felled) lieDown(r, FLY_BACK, m.sinceDeath / 2500, 0.53, body, through(m.sinceDeath / 2500, [[0.02, 0], [0.17, 0.9], [0.33, 0]]));
    else lieDown(r, FALL_BACK, 0.06 + m.sinceDeath / 2200, 0.53, body);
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

const BLOCK = loadClip(blockClip);
const BLOCK_MS = 520;
/** How long before a blow is due it begins to draw back. */
const DRAWS_BACK_MS = 420;
export const skeletonStride = (speed: number) => mix(1.5, 3, smooth(speed, 1.6, 4));
export const SKELETON_SOLES = soles(0.115, -0.1, 0.38);

/** Poses the volcano's burning dead, who are the hero's size and hold a sword and shield as the hero does. */
export function poseSkeleton(r: Rig, m: Motion, body: THREE.Object3D) {
  if (m.sinceDeath !== null) {
    if (m.felled) lieDown(r, FLY_BACK, m.sinceDeath / 2500, 1.05, body, through(m.sinceDeath / 2500, [[0.02, 0], [0.17, 0.9], [0.33, 0]]));
    else lieDown(r, FALL_BACK, 0.06 + m.sinceDeath / 2200, 1.05, body);
    return;
  }
  const go = smooth(m.speed, 0.05, 0.8);
  const run = smooth(m.speed, 1.8, 3.6);
  const fight = r.ease('fight', m.fighting ? 1 : 0, 6, m.dt);
  let rise = 0;
  const gaits = [
    [IDLE, m.time / 9, (1 - go) * (1 - fight)], [GUARD, m.time / 2.4, (1 - go) * fight],
    [WALK, m.stride, go * (1 - run)], [RUN, m.stride, go * run],
  ] as const;
  for (const [clip, t, k] of gaits) if (k > 0.01) rise += k * play(r, clip, t, k);
  // On watch, it looks slowly from one side to the other.
  r.turn('head', 0, through(THREE.MathUtils.euclideanModulo(m.time / 9, 1), [[0.1, 0], [0.2, 0.5], [0.42, 0.5], [0.56, -0.5], [0.8, -0.5], [0.92, 0]]) * (1 - fight));
  // Cuts from either side. The sword is drawn back before the blow is due, so that it only has to come down when it lands.
  const due = m.untilSwing !== null && m.untilSwing < DRAWS_BACK_MS && m.untilSwing > -250;
  const back = r.ease('back', due ? 1 - smooth(m.untilSwing!, DRAWS_BACK_MS * 0.35, DRAWS_BACK_MS) : 0, due ? 25 : 7, m.dt);
  // The core counts a cleave as a blow like any other, but it has a motion of its own.
  const cleaved = Math.abs(m.sinceSwing - m.sinceSlam) < 150;
  const t = cleaved ? 1 : m.sinceSwing / 850;
  const upper = go > 0.5;
  if (t < 1) {
    const [from, lands, to] = m.swings % 2 ? BACKHAND : FOREHAND;
    const k = through(t, [[0, Math.max(back, 0.3)], [0.12, 1], [0.6, 1], [1, 0]]);
    const at = play(r, SLASH, through(t, [[0, from], [0.2, lands], [1, to]]), k, { over: true, upper });
    if (!upper) rise = mix(rise, at, k);
  } else if (back > 0.01) {
    const [from] = (m.swings + 1) % 2 ? BACKHAND : FOREHAND;
    const at = play(r, SLASH, from, back, { over: true, upper });
    if (!upper) rise = mix(rise, at, back);
  }
  if (m.sinceBlock < BLOCK_MS && !m.cast && t >= 0.6) {
    const u = m.sinceBlock / BLOCK_MS;
    play(r, BLOCK, mix(0.3, 0.75, smooth(u, 0, 0.35)), smooth(u, 0, 0.15) * (1 - smooth(u, 0.55, 1)), { over: true, upper: true });
  }
  // The sword goes up over its head and shakes there, comes down with all its weight behind it, and is slow to come up again.
  // A kick leaves it hanging, and the arm sinks.
  const slam = m.cast ? 0 : through(m.sinceSlam, [[0, 1], [420, 1], [900, 0]]);
  const up = Math.max(r.ease('up', m.cast ? smooth(m.cast.progress, 0, 0.7) : 0, m.cast ? 30 : 5, m.dt) * (slam > 0 ? 0 : 1), slam);
  if (up > 0.01) {
    const down = slam > 0 ? smooth(m.sinceSlam, 0, 150) : 0;
    const shake = m.cast && m.cast.progress > 0.6 ? Math.sin(m.time * 45) * 0.02 : 0;
    r.turn('spine', mix(-0.12, 0.25, down) * up);
    r.turn('chest', mix(-0.22, 0.35, down) * up + shake);
    r.turn('head', mix(0.25, -0.4, down) * up);
    r.aim('ua_r', [mix(-2.7, -0.9, down), 0, 0.12], up);
    r.aim('fa_r', [mix(-0.7, -0.15, down), 0, 0], up);
    r.aim('hand_r', [0.25 * down, 0, 0], up);
  }
  const dizzy = r.ease('reel', m.reeling ? 1 : 0, 7, m.dt);
  r.turn('chest', 0.2 * dizzy, 0, Math.sin(m.time * 3.6) * 0.14 * dizzy);
  r.turn('head', 0.3 * dizzy, Math.sin(m.time * 2.8) * 0.3 * dizzy);
  body.rotation.set(0, 0, Math.sin(m.time * 5) * 0.07 * dizzy);
  body.position.set(0, rise, through(t, [[0, 0], [0.3, 0.25], [1, 0]]));
}

const ZOMBIE_IDLE = loadClip(zombieIdleClip);
const ZOMBIE_WALK = loadClip(zombieWalkClip);
const ZOMBIE_RISE = loadClip(zombieRiseClip);
const ZOMBIE_SMASH = loadClip(zombieSmashClip);
const ZOMBIE_SWIPE = loadClip(zombieSwipeClip);
const ZOMBIE_DEATH = loadClip(zombieDeathClip);
/** The part of the clip between lying still and being up. */
const GETS_UP: [number, number] = [0.14, 0.52];

/** Poses the crypt's dead: stretched out, or swaying where they stand, until disturbed, then a dragging, lolling walk. */
export function poseZombie(r: Rig, m: Motion, body: THREE.Object3D) {
  if (m.sinceDeath !== null) {
    lieDown(r, ZOMBIE_DEATH, 0.08 + m.sinceDeath / 2500, 1, body);
    r.turn('jaw', 0.3);
    return;
  }
  const risen = m.stands ? 1e9 : (m.sinceRise ?? 0);
  // Getting up runs over into standing, with no edge between them.
  const down = 1 - smooth(risen, m.riseTime - 150, m.riseTime + 350);
  const up = 1 - down;
  const walk = clamp(m.speed / 1, 0, 1) * up;
  const idle = up * (1 - walk);
  let rise = play(r, ZOMBIE_IDLE, m.time / 4.23, idle) * idle + play(r, ZOMBIE_WALK, m.stride, walk, { reach: 1.2 }) * walk;
  let gone = 0;
  if (down > 0) {
    const t = mix(...GETS_UP, clamp(risen / m.riseTime, 0, 1));
    rise += play(r, ZOMBIE_RISE, t, down) * down;
    gone = travelled(ZOMBIE_RISE, t) * down;
  }
  const sway = Math.sin(m.time * 1.1);
  r.turn('spine', 0.06 * idle, 0, sway * 0.03 * up);
  r.turn('chest', 0.05 * idle);
  r.turn('neck', -0.1 * idle);
  r.turn('head', -0.12 * idle, Math.sin(m.time * 0.7) * 0.12 * up, (0.28 + sway * 0.06) * idle);
  r.turn('jaw', 0.08 + 0.3 * up * (0.6 + 0.4 * Math.sin(m.time * 2.1)));
  const fight = r.ease('fight', m.fighting ? 1 : 0, 5, m.dt);
  if (fight > 0.01) {
    // Reaching
    r.turn('ua_l', (-1.05 + sway * 0.08) * idle * fight, 0, -0.08 * idle * fight);
    r.turn('ua_r', (-0.75 - sway * 0.08) * idle * fight, 0, 0.05 * idle * fight);
    r.turn('hand_l', 0.35 * idle * fight);
  }
  // Both hands up and all its weight down on you, or one long rake.
  const both = m.swings % 2 === 1;
  const s = m.sinceSwing / (both ? 1250 : 1100);
  if (s < 1) {
    const [clip, from, lands, to] = both ? ([ZOMBIE_SMASH, 0.1, 0.3, 0.72] as const) : ([ZOMBIE_SWIPE, 0.1, 0.43, 0.8] as const);
    const k = through(s, [[0, 0], [0.12, 1], [0.7, 1], [1, 0]]);
    const at = play(r, clip, through(s, [[0, from], [0.26, lands], [1, to]]), k, { over: true, upper: walk > 0.5 });
    if (walk <= 0.5) rise = mix(rise, at, k);
    r.turn('jaw', 0.4 * k);
  }
  body.rotation.set(0, 0, Math.sin(m.time * 5) * 0.12 * r.ease('reel', m.reeling ? 1 : 0, 7, m.dt));
  body.position.set(0, rise, gone + pulse(m.sinceSwing, 420) * 0.25);
}
