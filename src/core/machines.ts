// What still runs in the foundry: belts that feed presses, furnaces that blast across the gallery, and channels the metal is poured
// down. Where each of them is in its round follows from the time alone, so that the game and the picture of it always agree.
// Places are measured from the hall, as the foundry's rooms are.
import type { ForemansFloor, FoundryConfig, Rect, StampPattern } from './config';
import type { EnemyEntity, Fight, GameState, Vec2 } from './types';

export type Machines = FoundryConfig['machines'];

/** The Foreman's fight, while there is one. */
export function fightOf(state: GameState): Fight | null {
  const f = state.entities['magma-golem'] as EnemyEntity | undefined;
  return (f && (f.state === 'chase' || f.state === 'attack') && f.fight) || null;
}

const within = (p: Vec2, r: Rect) => p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;
export const middleOf = (r: Rect): Vec2 => ({ x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 });
/** How far somebody is from the edge of a place. */
export const gapTo = (p: Vec2, r: Rect) => Math.hypot(Math.max(r.minX - p.x, 0, p.x - r.maxX), Math.max(r.minZ - p.z, 0, p.z - r.maxZ));
const beat = (now: number, every: number) => (((now / 1000) % every) + every) % every;

/** Which round the presses are in. */
export const roundOf = (now: number, { every }: Machines['press']) => Math.floor(now / 1000 / every);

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

/** How full one of the channels is, from 0 to 1. Only a full one burns. They take turns. */
export function channelAt(now: number, i: number, c: Machines['channels']) {
  const half = c.every / 2;
  const t = (beat(now, c.every) + (i % 2) * half) % c.every;
  const from = half - c.lasts;
  if (t < from) return Math.max(0, 1 - (from - t) / c.warns) * 0.9;
  if (t < half) return 1;
  return Math.max(0, 0.9 - (t - half) / 1.2);
}

/** Which way the belt under somebody takes them, in meters a second. */
export function beltAt(at: Vec2, now: number, m: Machines, fight: Fight | null): Vec2 | null {
  const line = m.lines.find((l) => within(at, l.belt));
  if (line) return { x: line.way[0] * m.beltSpeed, z: line.way[1] * m.beltSpeed };
  const lane = fight ? laneAt(at, m.floor) : -1;
  return lane < 0 ? null : { x: wayOf(lane) * beltsAt(now, m, fight!).speed, z: 0 };
}

/** The press somebody is under. */
export const pressOver = (at: Vec2, m: Machines) => m.lines.findIndex((l) => within(at, l.press));
export const furnaceBy = (at: Vec2, m: Machines) => m.furnaces.findIndex((f) => within(at, f.burns));
export const channelUnder = (at: Vec2, m: Machines) => m.channels.at.findIndex((c) => within(at, c));

// --------------------------------------------------------------------------
// The Foreman's floor

/** How long the belts take to turn round. */
const TURNING = 1;

export const laneOf = (i: number, f: ForemansFloor): Rect => ({ minX: f.minX, maxX: f.maxX, minZ: f.minZ + i * f.wide, maxZ: f.minZ + (i + 1) * f.wide });
/** Every other belt goes the other way. */
export const wayOf = (lane: number) => (lane % 2 ? -1 : 1);
export const laneAt = (at: Vec2, f: ForemansFloor) => {
  const lane = Math.floor((at.z - f.minZ) / f.wide);
  return at.x >= f.minX && at.x <= f.maxX && lane >= 0 && lane < f.lanes ? lane : -1;
};

/** What one press comes down on. They are counted along the first belt, then the next. */
export function stampOf(cell: number, f: ForemansFloor): Rect {
  const lane = laneOf(Math.floor(cell / f.columns), f);
  const long = (f.maxX - f.minX - f.ends * 2) / f.columns;
  const minX = f.minX + f.ends + (cell % f.columns) * long;
  return { ...lane, minX, maxX: minX + long };
}

/** How fast the belts run, and how far they have run since the fight began. */
export function beltsAt(now: number, m: Machines, fight: Fight): { speed: number; run: number } {
  const t = Math.max(0, now - fight.at) / 1000;
  const { turns } = m.floor.phases[fight.phase];
  const v = m.beltSpeed;
  if (!turns || t < turns) return { speed: v, run: fight.run + v * t };
  const leg = Math.floor(t / turns);
  const into = t - leg * turns;
  const sign = leg % 2 ? -1 : 1;
  // It is further along at the end of a leg forward than of one back. The first had no turning to do.
  const from = leg % 2 ? v * turns : v * TURNING;
  const moved = into < TURNING ? (v * into * into) / TURNING - v * into : v * (into - TURNING);
  return { speed: sign * v * Math.min(1, (2 * into) / TURNING - 1), run: fight.run + from + sign * moved };
}

/** Whether a press comes down there. Wherever one does, there is somewhere beside it where none does. */
const struck = (cell: number, pattern: StampPattern, other: boolean, f: ForemansFloor) => {
  const [lane, column] = [Math.floor(cell / f.columns), cell % f.columns];
  return ((pattern === 'lanes' ? lane : pattern === 'columns' ? column : lane + column) + (other ? 1 : 0)) % 2 === 0;
};

/** What the presses over his floor are about: which of them, how near they are to coming down, and how far down they are, each from 0 to 1. */
export type Stamp = { round: string; cells: number[]; warning: number; down: number };
export function stampAt(now: number, m: Machines, fight: Fight): Stamp | null {
  const { floor: f } = m;
  const { stamp, burst } = f;
  const phase = f.phases[fight.phase];
  let t = (now - fight.at) / 1000 - (fight.phase ? burst.after : f.flood.after);
  if (t < 0) return null;
  const rush = fight.phase ? burst.count * burst.every : 0;
  const quick = t < rush;
  if (!quick) t -= rush;
  const every = quick ? burst.every : phase.every;
  const warns = quick ? burst.warns : stamp.warns;
  const k = Math.floor(t / every);
  const into = t - k * every;
  if (into > warns + stamp.lies + stamp.lifts) return null;
  // In a rush it is one half of the floor and then the other, so there is no standing still.
  const pattern = quick ? phase.patterns[fight.phase % phase.patterns.length] : phase.patterns[k % phase.patterns.length];
  const other = quick ? k % 2 === 1 : Math.floor(k / phase.patterns.length) % 2 === 1;
  const cells = Array.from({ length: f.lanes * f.columns }, (_, i) => i).filter((i) => struck(i, pattern, other, f));
  const fell = into - warns;
  const down = fell < -stamp.falls ? 0 : fell < 0 ? (1 + fell / stamp.falls) ** 2 : fell < stamp.lies ? 1 : 1 - (fell - stamp.lies) / stamp.lifts;
  return { round: `${fight.at} ${quick ? 'rush' : 'round'} ${k}`, cells, warning: Math.min(1, into / warns), down };
}

/** Where the hot plates are, each in its lane. */
export function platesAt(now: number, m: Machines, fight: Fight): Rect[] {
  const { floor: f } = m;
  const { long, wide, apart, aside } = f.plates;
  const length = f.maxX - f.minX;
  if (!f.phases[fight.phase].plates) return [];
  const since = (now - fight.at) / 1000;
  const { run } = beltsAt(now, m, fight);
  // They come in from the ends, rather than being there all at once.
  const come = f.phases[fight.phase - 1]?.plates ? Infinity : since * m.beltSpeed;
  const all: Rect[] = [];
  for (let lane = 0; lane < f.lanes; lane++) {
    const { minZ, maxZ } = laneOf(lane, f);
    for (let i = 0; i < Math.round(length / apart); i++) {
      const along = (((run + i * apart + lane * 5) % length) + length) % length;
      if (along > come) continue;
      const x = wayOf(lane) > 0 ? f.minX + along : f.maxX - along;
      const z = (minZ + maxZ) / 2 + ((i + lane) % 2 ? aside : -aside);
      all.push({ minX: x - long / 2, maxX: x + long / 2, minZ: z - wide / 2, maxZ: z + wide / 2 });
    }
  }
  return all;
}

/** Whether the metal is up over the rest of his floor, and how far, from 0 to 1. */
export const floodAt = (now: number, m: Machines, fight: Fight | null) => (fight ? Math.min(1, Math.max(0, (now - fight.since) / 1000 / m.floor.flood.after)) : 0);

/** What somebody on his floor is burning in, and how much of their health it takes a second. Nothing of his does it without him. */
export function burningAt(at: Vec2, now: number, m: Machines, fight: Fight | null): number {
  if (!fight) return 0;
  const { floor: f } = m;
  if (within(at, f.flood)) return floodAt(now, m, fight) === 1 ? f.flood.hurts : 0;
  if (laneAt(at, f) < 0) return 0;
  if (at.x < f.minX + f.ends || at.x > f.maxX - f.ends) return f.endsHurt;
  return platesAt(now, m, fight).some((r) => within(at, r)) ? f.plates.hurts : 0;
}
