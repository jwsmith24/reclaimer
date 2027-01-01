// What still runs in the foundry: belts that feed presses, furnaces that blast across the gallery, and channels the metal is poured
// down. Where each of them is in its round follows from the time alone, so that the game and the picture of it always agree.
// Places are measured from the hall, as the foundry's rooms are.
import type { FoundryConfig, Rect } from './config';
import type { EnemyEntity, GameState, Vec2 } from './types';

export type Machines = FoundryConfig['machines'];

/** Whether the Foreman has his floor going, and whether he has started to lose. */
export type Shift = { on: boolean; hard: boolean; /** The round in which his press last came down on him, which jams it for a few. */ jammed?: number };
export function shiftOf(state: GameState): Shift {
  const f = state.entities['magma-golem'] as EnemyEntity | undefined;
  const on = !!f && (f.state === 'chase' || f.state === 'attack');
  return { on, hard: on && f.hp < f.maxHp / 2, jammed: on ? f.jammed : undefined };
}

const within = (p: Vec2, r: Rect) => p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;
export const middleOf = (r: Rect): Vec2 => ({ x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 });
/** How far somebody is from the edge of a place. */
export const gapTo = (p: Vec2, r: Rect) => Math.hypot(Math.max(r.minX - p.x, 0, p.x - r.maxX), Math.max(r.minZ - p.z, 0, p.z - r.maxZ));
const beat = (now: number, every: number) => (((now / 1000) % every) + every) % every;
const runs = (m: { foreman?: boolean }, shift: Shift) => !m.foreman || shift.on;

/** Which round the presses are in. */
export const roundOf = (now: number, { every }: Machines['press']) => Math.floor(now / 1000 / every);

/** Whether a press is going: the Foreman's own stands still without him, and for a while after it has caught him. */
export function pressGoes(now: number, l: { foreman?: boolean }, press: Machines['press'], shift: Shift) {
  const since = roundOf(now, press) - (shift.jammed ?? -Infinity);
  return runs(l, shift) && !(l.foreman && since > 0 && since <= press.jams);
}

/** How far the head of a press has come down, from 0 to 1. */
export function pressAt(now: number, { every, falls, lies }: Machines['press']) {
  const t = beat(now, every);
  const hit = every - lies - 0.9;
  if (t < hit - falls) return 0;
  if (t < hit) return ((t - hit + falls) / falls) ** 2;
  return t < hit + lies ? 1 : 1 - (t - hit - lies) / 0.9;
}

/** How far ahead of the clock one of the furnaces is. They go off one after another, so there is always a next one to wait for. */
export const aheadOf = (i: number, { every }: Machines['furnace']) => -((i % 3) * every * 1000) / 3;

/** How hot the mouth of one of the furnaces has become, from 0 to 1, and whether it is blasting. */
export function furnaceAt(now: number, i: number, f: Machines['furnace']) {
  const t = beat(now + aheadOf(i, f), f.every) - (f.every - f.warns - f.lasts);
  return { glow: Math.min(1, Math.max(0, t / f.warns)), blasting: t >= f.warns };
}

/** How full one of the channels is, from 0 to 1. Only a full one burns. They take turns, and once the Foreman is losing there is less time between his. */
export function channelAt(now: number, i: number, c: Machines['channels'], shift: Shift) {
  if (!runs(c.at[i], shift)) return 0;
  const half = c.every / 2;
  const t = (beat(now, c.every) + (i % 2) * half) % c.every;
  const full = c.at[i].foreman && shift.hard ? c.hardLasts : c.lasts;
  const from = half - full;
  if (t < from) return Math.max(0, 1 - (from - t) / c.warns) * 0.9;
  if (t < half) return 1;
  return Math.max(0, 0.9 - (t - half) / 1.2);
}

/** Which way the belt under somebody takes them, in meters a second. */
export function beltAt(at: Vec2, m: Machines, shift: Shift): Vec2 | null {
  const line = m.lines.find((l) => runs(l, shift) && within(at, l.belt));
  return line ? { x: line.way[0] * m.beltSpeed, z: line.way[1] * m.beltSpeed } : null;
}

/** The press somebody is under, if it is going. */
export const pressOver = (at: Vec2, now: number, m: Machines, shift: Shift) => m.lines.findIndex((l) => pressGoes(now, l, m.press, shift) && within(at, l.press));
export const furnaceBy = (at: Vec2, m: Machines, shift: Shift) => m.furnaces.findIndex((f) => runs(f, shift) && within(at, f.burns));
export const channelUnder = (at: Vec2, m: Machines) => m.channels.at.findIndex((c) => within(at, c));
