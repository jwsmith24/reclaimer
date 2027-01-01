// The shape of the foundry: a hall behind its doors, and galleries that go down in steps round a square pit, with a machine in each.
// Its rooms are in foundry.json in the order one walks them, and everything here is measured from the hall, as they are.
import type { FoundryConfig, FoundryRoom, Rect } from './config';
import type { Vec2 } from './types';

/** How far a point is from a room, and 0 in it. */
const gapTo = (p: Vec2, r: Rect) => Math.hypot(Math.max(r.minX - p.x, 0, p.x - r.maxX), Math.max(r.minZ - p.z, 0, p.z - r.maxZ));

/** Which room this is in, or the nearest. */
export function roomAt(p: Vec2, rooms: FoundryRoom[]): number {
  let [best, near] = [0, Infinity];
  for (let i = 0; i < rooms.length && near > 0; i++) {
    const gap = gapTo(p, rooms[i]);
    if (gap < near) [best, near] = [i, gap];
  }
  return best;
}

/** How high the floor of a room is there. */
export function floorOf(p: Vec2, r: FoundryRoom): number {
  const [from, to] = r.y;
  if (!r.along) return from;
  const t = r.along === 'x' ? (p.x - r.minX) / (r.maxX - r.minX) : (p.z - r.minZ) / (r.maxZ - r.minZ);
  return from + (to - from) * Math.min(1, Math.max(0, t));
}

export const foundryHeight = (p: Vec2, { rooms }: FoundryConfig) => floorOf(p, rooms[roomAt(p, rooms)]);

/** How far past a doorway to make for, so as to be through it. */
const THROUGH = 1.5;
const clamp = (v: number, from: number, to: number) => (from > to ? (from + to) / 2 : Math.min(to, Math.max(from, v)));

/** Where to make for next on the way from one place to another: straight there in the same room, and otherwise just inside the next one. */
export function nextStop(from: Vec2, to: Vec2, { rooms }: FoundryConfig): Vec2 {
  const [at, end] = [roomAt(from, rooms), roomAt(to, rooms)];
  if (at === end) return to;
  const [here, next] = [rooms[at], rooms[at + Math.sign(end - at)]];
  // Where the two meet, a little in from the sides, and through to the other side of it
  const meet = { minX: Math.max(here.minX, next.minX), maxX: Math.min(here.maxX, next.maxX), minZ: Math.max(here.minZ, next.minZ), maxZ: Math.min(here.maxZ, next.maxZ) };
  const sideways = meet.maxX - meet.minX > meet.maxZ - meet.minZ;
  if (sideways) return { x: clamp(from.x, meet.minX + THROUGH, meet.maxX - THROUGH), z: meet.minZ + THROUGH * (next.minZ >= here.maxZ ? 1 : -1) };
  return { x: meet.minX + THROUGH * (next.minX >= here.maxX ? 1 : -1), z: clamp(from.z, meet.minZ + THROUGH, meet.maxZ - THROUGH) };
}
