// Mixamo clips, baked onto our bones by art/mixamo.py. Clips that travel start as the left foot lands.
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

export interface Clip {
  rise: number[];
  tracks: { bone: string; curves: number[][]; mean: number }[];
}

export const loadClip = ({ rise, bones }: { rise: number[]; bones: Record<string, number[][]> }): Clip => ({
  rise,
  tracks: Object.entries(bones).map(([bone, keys]) => {
    const curves = [0, 1, 2].map((axis) => keys.map((k) => k[axis]));
    return { bone, curves, mean: curves[0].reduce((a, b) => a + b) / keys.length };
  }),
});
const otherSide = (bone: string) => (bone.endsWith('_l') ? bone.slice(0, -1) + 'r' : bone.endsWith('_r') ? bone.slice(0, -1) + 'l' : bone);

/**
 * Plays a clip at a weight, `stride` counting times through it. We cover more ground than the clips do, so `reach` opens
 * the thighs further around their middle. Returns how far the hips ride above their rest.
 */
export function play(r: Rig, clip: Clip, stride: number, weight: number, reach = 1, arms = { l: 1, r: 1 }, mirrored = false) {
  const t = mirrored ? stride + 0.5 : stride;
  const flip = mirrored ? -1 : 1;
  for (const { bone: from, curves, mean } of clip.tracks) {
    const bone = mirrored ? otherSide(from) : from;
    const [x, y, z] = curves.map((c) => cycle(c, t));
    const k = weight * (/^(ua|fa|hand)_/.test(bone) ? arms[bone.endsWith('l') ? 'l' : 'r'] : 1);
    r.turn(bone, (bone.startsWith('th_') ? mean + (x - mean) * reach : x) * k, y * k * flip, z * k * flip);
  }
  return cycle(clip.rise, t);
}
