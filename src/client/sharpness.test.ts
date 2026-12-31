import { expect, test } from 'vitest';
import { Sharpness } from './sharpness';

/** Runs for some seconds on a machine that takes `cost(ratio)` to draw a frame, and shows `hz` of them a second at most. */
function run(s: Sharpness, seconds: number, cost: (ratio: number) => number, hz = 60) {
  const seen: number[] = [];
  for (let t = 0; t < seconds * 1000; ) {
    const ms = Math.max(1000 / hz, cost(s.ratio));
    s.frame(ms);
    t += ms;
    seen.push(s.ratio);
  }
  return seen;
}

test('a quick machine always draws at full resolution', () => {
  expect(new Set(run(new Sharpness(2), 60, () => 5))).toEqual(new Set([2]));
});

test('one that is slow because of the pixels steps down until it keeps up', () => {
  const s = new Sharpness(2);
  run(s, 20, (r) => 12 * r * r);
  expect(s.ratio).toBeCloseTo(1.4);
});

test('it never goes coarser than can be made out', () => {
  const s = new Sharpness(1);
  run(s, 60, (r) => 200 * r * r);
  expect(s.ratio).toBeCloseTo(0.7);
});

test('coarser is no use when something else is slow, or the screen shows no more frames', () => {
  for (const [cost, hz] of [[() => 50, 60], [() => 5, 30]] as const) {
    const seen = run(new Sharpness(1.5), 300, cost, hz);
    // It looks again now and then, but ever less.
    expect(seen.filter((r) => r === 1.5).length / seen.length).toBeGreaterThan(0.95);
  }
});

test('a slow start doesn’t put it off for good', () => {
  const s = new Sharpness(1.5);
  run(s, 6, () => 60);
  run(s, 30, (r) => 6 + 8 * r * r);
  expect(s.ratio).toBeLessThan(1.3);
});

test('it notices when only some of the frames come late', () => {
  const s = new Sharpness(1.5);
  for (let i = 0; i < 500; i++) s.frame(s.ratio > 1.3 && i % 3 === 0 ? 33.3 : 16.7);
  expect(s.ratio).toBeLessThan(1.3);
});

test('a hitch now and then changes nothing', () => {
  const s = new Sharpness(2);
  for (let i = 0; i < 2000; i++) s.frame(i % 10 ? 16 : 400);
  expect(s.ratio).toBe(2);
});

test('it sharpens again after a heavy spell, and goes back and forth ever less where it is touch and go', () => {
  const s = new Sharpness(2);
  run(s, 15, (r) => 12 * r * r);
  run(s, 60, (r) => 2 * r * r);
  expect(s.ratio).toBe(2);

  const edge = run(new Sharpness(2), 600, (r) => (r > 1.8 ? 30 : 14));
  const changes = (part: number[]) => part.filter((r, i) => i && r !== part[i - 1]).length;
  const half = edge.length / 2;
  expect(changes(edge.slice(half))).toBeLessThan(changes(edge.slice(0, half)));
});
