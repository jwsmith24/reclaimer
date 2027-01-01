// What still runs in the foundry: a belt that feeds a press, furnaces that blast across the ramp, and channels the metal is poured
// down. Where each of them is in its round follows from the time alone, so that the game and the picture of it always agree.
// Places are in turns down the ramp, which the floor goes on from.
import type { FoundryConfig } from './config';
import { LAKE, onPath, RIM, turnsDown } from './foundry';
import type { EnemyEntity, GameState, Vec2 } from './types';

export type Machines = FoundryConfig['machines'];
type Span = readonly [number, number];

/** Whether the Foreman has the floor going, and whether he has started to lose. */
export type Shift = { on: boolean; hard: boolean };
export function shiftOf(state: GameState): Shift {
  const f = state.entities['magma-golem'] as EnemyEntity | undefined;
  const on = !!f && (f.state === 'chase' || f.state === 'attack');
  return { on, hard: on && f.hp < f.maxHp / 2 };
}

const PITCH = 17;
const SHELF = 0.56;
/** From the middle of the pit, the near and the far side of the ramp or the floor there. */
export const across = (turn: number): Span => [turn > 1.75 ? LAKE + 0.4 : RIM - (turn + SHELF) * PITCH + 0.3, RIM - turn * PITCH - 0.3];
/** In meters, how far one goes round in a turn there. */
export const roundAt = (turn: number) => Math.PI * 2 * (turn > 1.75 ? LAKE + 4 : RIM - (turn + SHELF / 2) * PITCH);

const within = (t: number, [a, b]: Span) => t >= Math.min(a, b) && t <= Math.max(a, b);
const beat = (now: number, every: number) => (now / 1000) % every;

/** How far the head of a press has come down, from 0 to 1. */
export function pressAt(now: number, { every, falls, lies }: Machines['press']) {
  const t = beat(now, every);
  const hit = every - lies - 0.9;
  if (t < hit - falls) return 0;
  if (t < hit) return ((t - hit + falls) / falls) ** 2;
  return t < hit + lies ? 1 : 1 - (t - hit - lies) / 0.9;
}

/** How hot a furnace's mouth has become, from 0 to 1, and whether it is blasting. */
export function furnaceAt(now: number, { every, warns, lasts }: Machines['furnace']) {
  const t = beat(now, every) - (every - warns - lasts);
  return { glow: Math.min(1, Math.max(0, t / warns)), blasting: t >= warns };
}

/** How full one of the channels is, from 0 to 1. Only a full one burns. They take turns, and once he is losing there is less time between. */
export function channelAt(now: number, i: number, c: Machines['channels'], hard: boolean) {
  const half = c.every / 2;
  const t = (beat(now, c.every) + (i % 2) * half) % c.every;
  const full = hard ? c.hardLasts : c.lasts;
  const from = half - full;
  if (t < from) return Math.max(0, 1 - (from - t) / c.warns) * 0.9;
  if (t < half) return 1;
  return Math.max(0, 0.9 - (t - half) / 1.2);
}

/** Where somebody stands among the machines, or null if they are nowhere near the ramp. `at` is from the middle of the pit. */
export const turnAt = (at: Vec2) => (Math.hypot(at.x, at.z) > RIM + 2 ? null : turnsDown(at.x, at.z));

/** Which way the belt under somebody takes them, in meters a second. */
export function beltAt(at: Vec2, m: Machines, shift: Shift): Vec2 | null {
  const turn = turnAt(at);
  if (turn === null) return null;
  const line = m.lines.find((l) => (!l.foreman || shift.on) && within(turn, l.belt));
  if (!line) return null;
  const way = Math.sign(line.belt[1] - line.belt[0]) * m.beltSpeed;
  const r = Math.hypot(at.x, at.z);
  // Turns go from -z round by -x.
  return { x: (at.z / r) * way, z: (-at.x / r) * way };
}

export const pressOver = (turn: number, m: Machines, shift: Shift) => m.lines.findIndex((l) => (!l.foreman || shift.on) && within(turn, l.press));
export const furnaceBy = (turn: number, m: Machines, shift: Shift) =>
  m.furnaces.findIndex((f) => (!f.foreman || shift.on) && Math.abs(turn - f.at) * roundAt(f.at) <= m.furnace.wide / 2);
export const channelUnder = (turn: number, m: Machines) => m.channels.at.findIndex((c) => Math.abs(turn - c) * roundAt(c) <= m.channels.wide / 2);

/** The middle of a stretch, from the middle of the pit. */
export const middleOf = ([a, b]: Span): Vec2 => {
  const turn = (a + b) / 2;
  const [near, far] = across(turn);
  const k = (near + far) / 2 / Math.hypot(onPath(turn).x, onPath(turn).z);
  return { x: onPath(turn).x * k, z: onPath(turn).z * k };
};
