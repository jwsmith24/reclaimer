// The way to the outpost, on the south side of it: the wagon, the cart tied on behind, and where they are
// at any moment. Both the core and the client work it out from the time, so the wagon rolls smoothly.
import type { RoadConfig } from './config';
import type { RoadState, Vec2 } from './types';

export function wagonAt(road: RoadConfig, s: RoadState, now: number): Vec2 {
  return { x: 0, z: s.phase === 'riding' ? Math.min(road.stop, road.from + (road.speed * (now - s.since)) / 1000) : road.stop };
}

/** Where whoever is riding sits. */
export function seatAt(road: RoadConfig, s: RoadState, now: number): Vec2 {
  const w = wagonAt(road, s, now);
  return { x: w.x + road.seat.x, z: w.z + road.seat.z };
}

/** How long the raiders take to run in to the cart, in seconds, and to get it moving. */
const RUN_IN = 3.2;
const HEAVE = 1.6;

/**
 * The smith's cart and those who come for it. `hauled` is how far they have dragged it in meters, and `run` how
 * far they still have to go to reach it, from 1 to 0. Null once it is out of sight among the trees.
 */
export function cartAt(road: RoadConfig, s: RoadState, now: number): { pos: Vec2; yaw: number; run: number; hauled: number } | null {
  const w = wagonAt(road, s, now);
  const from = { x: 0, z: w.z - road.cart.behind };
  if (s.haulAt === null) return s.cartGone ? null : { pos: from, yaw: 0, run: 1, hauled: 0 };
  const t = (now - s.haulAt) / 1000;
  const { takenTo, speed } = road.cart;
  const way = { x: takenTo.x - from.x, z: takenTo.z - from.z };
  const length = Math.hypot(way.x, way.z);
  const hauled = Math.max(0, t - RUN_IN - HEAVE) * speed;
  if (hauled >= length) return null;
  const k = hauled / length;
  // It is swung round before it goes anywhere.
  const turn = Math.min(1, Math.max(0, (t - RUN_IN - 0.4) / (HEAVE + 0.8)));
  return { pos: { x: from.x + way.x * k, z: from.z + way.z * k }, yaw: Math.atan2(way.x, way.z) * turn * turn * (3 - 2 * turn), run: Math.max(0, 1 - t / RUN_IN), hauled };
}

/** Where one of those hauling the cart is: at first on the way to it from the trees. */
export function haulerAt(road: RoadConfig, cart: NonNullable<ReturnType<typeof cartAt>>, i: number): Vec2 {
  const at = road.cart.haulers[i];
  const [sin, cos] = [Math.sin(cart.yaw), Math.cos(cart.yaw)];
  const by = { x: cart.pos.x + at.x * cos + at.z * sin, z: cart.pos.z - at.x * sin + at.z * cos };
  const { takenTo } = road.cart;
  const from = { x: takenTo.x - 4 + i, z: takenTo.z + i * 1.4 };
  return { x: by.x + (from.x - by.x) * cart.run, z: by.z + (from.z - by.z) * cart.run };
}
