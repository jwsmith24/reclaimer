// The shape of the foundry: a crater with one path winding down the inside of it, and level ground for the camp on its rim.
// Everything here is measured from where the camp is, as it is in the forest, with the rim at zero.
import type { Rect, FoundryConfig } from './config';

const TURNS = 1.75;
/** How much nearer the middle each turn of the path is than the last. */
const PITCH = 17;
export const RIM = 60;
const DEEP = 32;
const FLOOR = 1.7;
/** How much of each turn is path. The rest is the wall down to the next. */
const SHELF = 0.56;
export const LAKE = 17;
/** The rim is this far above the bottom of the scale the path is measured on. */
const TOP = FLOOR + DEEP;
/** How high the lava stands at its lowest. */
export const LAVA = 0.1 - TOP;
/** A rock on the floor that stays dry, from the middle of the crater. Its sides can be walked up. */
export const REFUGE = { x: -4, z: -24, r: 2.4, y: 4.3 - TOP };
/** Old workings, dug into the wall after so many turns. */
export const DIGS = [0.33, 0.7, 1.2];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (x: number, from: number, to: number) => {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const hash = (x: number, y: number) => {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
};
/** Smooth noise from 0 to 1. */
export function noise(x: number, y: number) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  let u = x - i;
  let v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
export const clouds = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1) * 0.3 + noise(x * 4.3 + 19, y * 4.3) * 0.15;

/** How high the path is after so many turns. */
const pathY = (turn: number) => TOP - DEEP * clamp01(turn / TURNS);

/** The middle of the path after so many turns, from the middle of the crater, and `aside` meters toward the wall. It sets out below the camp. */
export function onPath(turn: number, aside = 0) {
  const a = turn * Math.PI * 2;
  const r = RIM - (turn + SHELF * 0.5) * PITCH + aside;
  return { x: -Math.sin(a) * r, z: -Math.cos(a) * r };
}

const outside = (x: number, z: number, r: Rect) => Math.hypot(Math.max(r.minX - x, 0, x - r.maxX), Math.max(r.minZ - z, 0, z - r.maxZ));

/** How high the ground is. `level` is what has to lie flat, and `crater` where the middle of it all is. */
export function foundryHeight(x: number, z: number, level: Rect[], crater: { x: number; z: number }): number {
  let off = Infinity;
  for (const l of level) off = Math.min(off, outside(x, z, l));
  if (off === 0) return 0;
  const cx = crater.x - x;
  const cz = crater.z - z;
  const r = Math.hypot(cx, cz);
  const a = (Math.atan2(cx, cz) / (Math.PI * 2) + 1) % 1;
  // How many turns down the path one would be, this far in
  const s = (RIM - r + 1.4 * (noise(cx * 0.16, cz * 0.16) - 0.5)) / PITCH - a;
  const k = Math.floor(s);
  const f = s - k;
  const here = pathY(a + k);
  const next = pathY(a + k + 1);
  let y = f < SHELF ? here : mix(here, next, smooth(f, SHELF, 0.97));
  // The wall is broken into steps.
  if (f > SHELF && here - next > 1) y += 0.9 * Math.sin(f * 40 + 3 * noise(cx * 0.2, cz * 0.2)) * Math.sin(((f - SHELF) / (1 - SHELF)) * Math.PI);
  y += 0.35 * clouds(cx * 0.4, cz * 0.4);
  y = mix(-3, y, smooth(r + 2 * noise(cx * 0.25, cz * 0.25), LAKE - 3, LAKE + 1.5)) - TOP;
  y = Math.max(y, mix(REFUGE.y, -3 - TOP, smooth(Math.hypot(cx + REFUGE.x, cz + REFUGE.z), REFUGE.r, REFUGE.r + 9.5)));
  // Broken towers of rock stand round the rim, and close in behind the camp.
  const wall = 19 * smooth(r + 6 * clouds(cx * 0.1, cz * 0.1), 71, 82) * (0.5 + 0.8 * clouds(cx * 0.13, cz * 0.13));
  return y * smooth(off, 0, 5) + wall * smooth(off, 1, 11);
}

/** How far from the edges of the path one stays, in meters. The edges aren't straight. */
const EDGE = 0.7;
/** The shore of the lake when it is low. */
const SHORE = LAKE + 0.8;
/** The floor goes round from the end of the path to where the wall comes down to the shore, in turns. */
const FLOOR_ENDS = [0.75, 0.42];

/** The nearest place to this one on the path or the floor. Both are measured from the middle of the crater. */
export function ontoPath(x: number, z: number): { x: number; z: number } {
  const a = (Math.atan2(-x, -z) / (Math.PI * 2) + 1) % 1;
  const r = Math.hypot(x, z);
  let best = { x, z };
  let near = Infinity;
  const consider = (turn: number, from: number, to: number) => {
    if (from > to) return;
    const out = Math.min(to, Math.max(from, r));
    const at = turn === a ? { x: (x / (r || 1)) * out, z: (z / (r || 1)) * out } : { x: -Math.sin(turn * Math.PI * 2) * out, z: -Math.cos(turn * Math.PI * 2) * out };
    const d = Math.hypot(at.x - x, at.z - z);
    if (d < near) [best, near] = [at, d];
  };
  const path = (at: number, turn: number) => consider(at, RIM - (turn + SHELF) * PITCH + EDGE, RIM - turn * PITCH - EDGE);
  const floor = (at: number) => consider(at, SHORE, RIM - (at >= FLOOR_ENDS[0] ? at + 1 : at + 2) * PITCH - EDGE);
  path(a, a);
  if (a + 1 <= TURNS) path(a, a + 1);
  if (a >= FLOOR_ENDS[0] || a <= FLOOR_ENDS[1]) floor(a);
  // And where each of them comes to an end
  path(0, 0);
  for (const end of FLOOR_ENDS) floor(end);
  return best;
}

/** How many turns down the path this is. The floor goes on where the path ends. */
export function turnsDown(x: number, z: number): number {
  const a = (Math.atan2(-x, -z) / (Math.PI * 2) + 1) % 1;
  return a + Math.min(2, Math.max(0, Math.round((RIM - Math.hypot(x, z)) / PITCH - SHELF * 0.5 - a)));
}

/** Where to make for next, to get from one place on the path or the floor to another without walking into the wall. */
export function alongPath(from: { x: number; z: number }, to: { x: number; z: number }): { x: number; z: number } {
  const at = turnsDown(from.x, from.z);
  const left = turnsDown(to.x, to.z) - at;
  if (Math.abs(left) < 0.05) return to;
  const next = onPath(at + Math.sign(left) * 0.04);
  // Down on the floor, there is the lake to keep out of.
  const k = Math.max(1, (SHORE + 1.5) / Math.hypot(next.x, next.z));
  return { x: next.x * k, z: next.z * k };
}

type Swell = FoundryConfig['swell'];
/** How high the lava stands at a time, in milliseconds, and how many seconds it is until it next begins to rise. */
export function lavaAt(now: number, { low, up, high, down, by }: Swell): { level: number; risesIn: number } {
  const s = (now / 1000) % (low + up + high + down);
  const k = s < low ? 0 : s < low + up ? smooth(s, low, low + up) : s < low + up + high ? 1 : 1 - smooth(s, low + up + high, low + up + high + down);
  return { level: LAVA + 0.08 * Math.sin((now / 1000) % (Math.PI * 4) / 2) + by * k, risesIn: low - s };
}

/** How fast it gets hotter at this height, in parts of all one can take per second. */
export function heatAt(y: number, h: FoundryConfig['heat']): number {
  if (y > h.rimAbove) return h.rim;
  const t = clamp01((h.rimAbove - y) / (h.rimAbove + TOP - 6));
  return mix(h.path[0], h.path[1], t) + h.floor * smooth(6 - TOP - y, 0, 2.5);
}
