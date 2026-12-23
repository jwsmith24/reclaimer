// The road into town, and the wagon the player comes in on. Both the core and the client work out where it is
// from the time, so it rolls smoothly.
import type { RoadConfig } from './config';
import type { RoadState, Vec2 } from './types';

/** The middle of the wagon: on its way in, or where it stands ever after. */
export function wagonAt(road: RoadConfig, s: RoadState | null, now: number): Vec2 {
  const { from, stop, speed, z } = road;
  return { x: s ? Math.max(stop, from - (speed * Math.max(0, now - s.since)) / 1000) : stop, z };
}

/** A place on the wagon or beside it: so far to its left, and so far ahead of its middle. */
export function onWagon(road: RoadConfig, wagon: Vec2, at: Vec2): Vec2 {
  const [sin, cos] = [Math.sin(road.yaw), Math.cos(road.yaw)];
  return { x: wagon.x + at.x * cos + at.z * sin, z: wagon.z - at.x * sin + at.z * cos };
}

/** Where whoever is riding sits. */
export const seatAt = (road: RoadConfig, s: RoadState, now: number): Vec2 => onWagon(road, wagonAt(road, s, now), road.seat);
