// The camp the mage keeps for you in a vase: a tent, a fire and your chest, tipped out wherever there is room.
import type { GameState, Vec2 } from './types';
import { dist, forward, type World } from './world';

export type Camp = NonNullable<GameState['camp']>;

/** What is in it, from the fire, which is in the middle: how far to the left and ahead, and how much room it takes. The tent opens toward the fire. */
const PARTS = { fire: { side: 0, out: 0, r: 0.7 }, tent: { side: 0, out: 2.9, r: 1.5 }, chest: { side: 1.9, out: 0.6, r: 0.65 } };
export type CampPart = keyof typeof PARTS;
/** How near the fire counts as being at the camp (m). */
export const CAMPSIDE = 6;

/** Where each part of it stands. */
export function partOf({ pos, yaw }: Pick<Camp, 'pos' | 'yaw'>, part: CampPart): Vec2 & { r: number } {
  const { side, out, r } = PARTS[part];
  const f = forward(yaw);
  return { x: pos.x + f.x * out + f.z * side, z: pos.z + f.z * out - f.x * side, r };
}
export const partsOf = (c: Pick<Camp, 'pos' | 'yaw'>) => (Object.keys(PARTS) as CampPart[]).map((part) => partOf(c, part));

/** Level, dry and clear of everything. */
function fits(world: World, c: Pick<Camp, 'pos' | 'yaw'>): boolean {
  const heights: number[] = [];
  for (const { x, z, r } of partsOf(c)) {
    for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const at = { x: x + dx, z: z + dz };
      if (!world.canWalk(at) || (world.toStream(at)?.gap ?? 9) < 0.8) return false;
      heights.push(world.heightAt(at.x, at.z));
    }
    if (dist(world.resolve({ x, z }, r), { x, z }) > 0.01) return false;
  }
  return Math.max(...heights) - Math.min(...heights) < 1.3;
}

/** The nearest way it goes to straight ahead of somebody standing here, if it goes at all. They stay where they are, by the fire. */
export function roomFor(world: World, from: Vec2, yaw: number): Camp | null {
  for (const turn of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3, Math.PI])
    for (const gap of [2, 2.8]) {
      const f = forward(yaw + turn);
      const c = { pos: { x: from.x + f.x * gap, z: from.z + f.z * gap }, yaw: yaw + turn };
      if (fits(world, c)) return { ...c, wake: { ...from } };
    }
  return null;
}
