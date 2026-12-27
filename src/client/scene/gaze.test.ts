import { expect, it } from 'vitest';
import { blink, glance } from './gaze';

const minute = Array.from({ length: 60 * 60 }, (_, i) => 1000 + i / 60);

it('blinks fully, briefly and at uneven times', () => {
  const starts = minute.filter((t) => blink(t) > 0.99 && blink(t - 1 / 60) <= 0.99);
  expect(starts.length).toBeGreaterThan(12);
  expect(starts.length).toBeLessThan(30);
  const gaps = starts.slice(1).map((t, i) => t - starts[i]);
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(1);
  expect(minute.filter((t) => blink(t) > 0).length / minute.length).toBeLessThan(0.15);
});

it('opens the eyes again between blinks, and never cuts one short', () => {
  for (const t of minute) expect(Math.abs(blink(t) - blink(t - 1 / 240))).toBeLessThan(0.15);
});

it('keeps the eyes within the lids as they wander', () => {
  for (const t of minute) {
    const [aside, down] = glance(t);
    expect(Math.abs(aside)).toBeLessThan(0.3);
    expect(Math.abs(down)).toBeLessThan(0.12);
  }
});
