// A movement laid out frame by frame on one sheet, to check animation by eye.
//   npm run moves -- run                   seen from the side
//   npm run moves -- heavySwing --from front --gear iron
//   npm run moves -- run --every 40 --frames 24
// --from side|front|back, --gear wolfhide|iron
import { parseArgs } from 'node:util';
import type { DebugGearSet } from '../src/core/types';
import { OUT, sheet, studio } from './studio.ts';

interface Move {
  /** Held from before the pictures begin until they end. */
  hold?: string[];
  /** Pressed as the pictures begin. */
  press?: string;
  /** Put something in front of the hero to hit. */
  enemy?: boolean;
  every?: number;
}
/** Add a move here for each new animation. The keys are the player's own. */
const MOVES: Record<string, Move> = {
  idle: { every: 200 },
  run: { hold: ['w'] },
  walk: { hold: ['x', 'w'], every: 100 },
  sprint: { hold: ['w', 'w'] },
  back: { hold: ['s'] },
  strafe: { hold: ['a'] },
  draw: { press: 'z', every: 90 },
  strike: { press: '1', enemy: true },
  heavySwing: { press: '3', enemy: true, every: 110 },
  kick: { press: '4', enemy: true },
  shoot: { press: '1', enemy: true, every: 130 },
  focusedShot: { press: '3', enemy: true, every: 240 },
  pinningShot: { press: '2', enemy: true },
  swap: { press: 'q', every: 120 },
  bowKick: { press: '4', enemy: true },
};
const FROM: Record<string, number> = { side: Math.PI / 2, front: Math.PI, back: 0 };

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: 'string', default: 'side' },
    gear: { type: 'string' },
    every: { type: 'string' },
    frames: { type: 'string', default: '12' },
  },
});
const unknown = positionals.filter((name) => !MOVES[name]);
if (unknown.length || !positionals.length) throw new Error(`Name a move: ${Object.keys(MOVES).join(', ')}.`);
if (!(values.from in FROM)) throw new Error(`--from is one of ${Object.keys(FROM).join(', ')}.`);

for (const name of positionals) {
  const move = MOVES[name];
  await studio({}, async (s) => {
    await s.page.setViewportSize({ width: 320, height: 320 });
    if (values.gear) await s.debug({ kind: 'equipSet', set: values.gear as DebugGearSet });
    const bow = ['shoot', 'focusedShot', 'pinningShot', 'swap', 'bowKick'].includes(name);
    // Some moves take skill.
    await s.debug({ kind: 'giveXp' });
    if (bow) await s.debug({ kind: 'giveBow' });
    if (bow && name !== 'swap') await s.page.keyboard.press('q');
    const at = { x: 0, z: 14 };
    await s.stand({ ...at, camYaw: FROM[values.from], pitch: 0.1, dist: 4 });
    await s.holdCamera();
    if (move.enemy) await s.dummy({ x: at.x, z: at.z + (bow && name !== 'bowKick' ? 12 : 2.5) });
    await s.page.waitForTimeout(1500);
    await s.freeze();
    for (const key of move.hold ?? []) {
      await s.page.keyboard.up(key);
      await s.page.keyboard.down(key);
      await s.step(50);
    }
    await s.step(800);
    if (move.press) await s.page.keyboard.press(move.press);
    const every = Number(values.every ?? move.every ?? 60);
    const frames = [];
    for (let i = 0; i < Number(values.frames); i++) {
      frames.push({ label: `${i * every} ms`, png: await s.page.screenshot() });
      await s.step(every);
    }
    const file = `${name}-${values.from}`;
    await sheet(s.page, file, 6, frames);
    console.log(`${OUT}/${file}.png`);
  });
}
