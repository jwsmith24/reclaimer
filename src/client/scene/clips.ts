// Mixamo clips, baked onto our bones by art/mixamo.py. Gaits start as the left foot lands.
import * as THREE from 'three';
import type { Rig } from './creatures';

/** A smooth value from a looping curve. */
export function cycle(c: number[], t: number) {
  const x = (t - Math.floor(t)) * c.length;
  const i = Math.floor(x);
  const u = x - i;
  const at = (k: number) => c[(i + k + c.length) % c.length];
  const [a, b, d, e] = [at(-1), at(0), at(1), at(2)];
  return b + 0.5 * u * (d - a + u * (2 * a - 5 * b + 4 * d - e + u * (3 * (b - d) + e - a)));
}

interface Track {
  bone: string;
  /** The bone it moves when the clip is mirrored. */
  other: string;
  /** Which arm it belongs to, if either. */
  arm: 'l' | 'r' | null;
  thigh: boolean;
  /** From the waist up. */
  upper: boolean;
  keys: THREE.Quaternion[];
  swing: number[];
  mean: number;
}

export interface Clip {
  /** How far the hips ride above their rest, frame by frame. */
  rise: number[];
  /** Only on clips that play once: how far forward they have gone. */
  travel?: number[];
  tracks: Track[];
}

const otherSide = (bone: string) => (bone.endsWith('_l') ? bone.slice(0, -1) + 'r' : bone.endsWith('_r') ? bone.slice(0, -1) + 'l' : bone);
const UPPER = /^(spine|chest|neck|head|ua_|fa_|hand_)/;

export function loadClip({ rise, travel, bones }: { rise: number[]; travel?: number[]; bones: Record<string, number[][]> }): Clip {
  const tracks = Object.entries(bones).map(([bone, angles]) => {
    const keys = angles.map(([x, y, z]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)));
    const swing = angles.map((a) => a[0]);
    const arm = /^(ua|fa|hand)_/.test(bone) ? (bone.endsWith('l') ? 'l' : 'r') : null;
    return { bone, other: otherSide(bone), arm, thigh: bone.startsWith('th_'), upper: UPPER.test(bone), keys, swing, mean: swing.reduce((a, b) => a + b) / swing.length } satisfies Track;
  });
  return { rise, travel, tracks };
}

/** How far forward a clip that plays once has gone by `t`. */
export function travelled({ travel = [0] }: Clip, t: number) {
  const at = THREE.MathUtils.clamp(t, 0, 1) * (travel.length - 1);
  const i = Math.floor(at);
  return THREE.MathUtils.lerp(travel[i], travel[Math.min(travel.length - 1, i + 1)], at - i);
}

const pose = new THREE.Quaternion();
const hips = new THREE.Quaternion();

interface Playing {
  /** We cover more ground than the clips do: opens the thighs further around their middle. */
  reach?: number;
  /** How much of each arm follows the clip. */
  arms?: { l: number; r: number };
  mirrored?: boolean;
  /** Takes over from whatever is playing already, instead of sharing with it. */
  over?: boolean;
  /** Leaves the hips and legs alone, turning the chest as far as the hips would have. */
  upper?: boolean;
}

/** Plays a clip at a weight, `t` counting times through it. Returns how far the hips ride above their rest. */
export function play(r: Rig, clip: Clip, t: number, weight: number, { reach = 1, arms = { l: 1, r: 1 }, mirrored = false, over = false, upper = false }: Playing = {}) {
  const n = clip.rise.length;
  // Looping clips wrap around, half a stride later in the mirror. The others stop at their last frame.
  const once = !!clip.travel;
  const at = once ? THREE.MathUtils.clamp(t, 0, 1) * (n - 1) : THREE.MathUtils.euclideanModulo(mirrored ? t + 0.5 : t, 1) * n;
  const i = Math.floor(at) % n;
  const j = once ? Math.min(n - 1, i + 1) : (i + 1) % n;
  const u = at - Math.floor(at);
  for (const { bone: from, other, arm, thigh, upper: high, keys, swing, mean } of clip.tracks) {
    const bone = mirrored ? other : from;
    if (upper && bone === 'hips') hips.slerpQuaternions(keys[i], keys[j], u);
    if (upper && !high) continue;
    pose.slerpQuaternions(keys[i], keys[j], u);
    if (upper && bone === 'spine') pose.premultiply(hips);
    if (mirrored) pose.set(pose.x, -pose.y, -pose.z, pose.w);
    const k = weight * (arm ? arms[mirrored ? (arm === 'l' ? 'r' : 'l') : arm] : 1);
    if (over) r.fade(bone, k);
    r.blend(bone, pose, k);
    if (reach !== 1 && thigh) r.turn(bone, (THREE.MathUtils.lerp(swing[i], swing[j], u) - mean) * (reach - 1) * k);
  }
  return THREE.MathUtils.lerp(clip.rise[i], clip.rise[j], u);
}
