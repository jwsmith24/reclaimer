import { expect, it } from 'vitest';
import { loadConfig } from './config';
import { World } from './world';

const cfg = loadConfig();
const world = new World(cfg.zone, cfg.jobs);

it('has a stream that runs downhill between banks, past the mill, and can be waded', () => {
  let last = Infinity;
  const { forest, mill, pond } = cfg.zone;
  const { stream } = world;
  for (const { x, z } of stream) {
    const { gap, level } = world.toStream({ x, z })!;
    expect(gap).toBeCloseTo(0);
    expect(level).toBeLessThanOrEqual(last);
    last = level;
    const deep = level - world.heightAt(x, z);
    if (x > forest.minX) expect(deep).toBeGreaterThan(0.2);
    expect(deep).toBeLessThan(0.6);
  }
  expect(world.toStream(mill.wheel)!.gap).toBeLessThan(2);
  expect(world.toStream({ x: 0, z: 0 })).toBeNull();
  // It starts high on the ridge, out of sight, and ends in a pond with a shore all round.
  expect(stream[0].level).toBeGreaterThan(12);
  for (let a = 0; a < 6.3; a += 0.4) {
    const p = { x: pond.x + Math.cos(a) * (pond.r + 2.2), z: pond.z + Math.sin(a) * (pond.r + 2.2) };
    // But for where the stream runs in
    if (stream.some((q) => Math.hypot(q.x - pond.x, q.z - pond.z) > pond.r && Math.hypot(q.x - p.x, q.z - p.z) < 2.6)) continue;
    expect(world.heightAt(p.x, p.z), `shore at ${a}`).toBeGreaterThan(last);
  }
  // The water never stands above the ground beside it.
  const flat = stream.filter((p) => p.x > forest.minX && Math.hypot(p.x - pond.x, p.z - pond.z) > pond.r + 3);
  flat.slice(0, -1).forEach(({ x, z }, i) => {
    const { x: bx, z: bz } = flat[i + 1];
    const length = Math.hypot(bx - x, bz - z);
    for (const side of [-2.2, 2.2]) {
      const p = { x: (x + bx) / 2 + ((bz - z) / length) * side, z: (z + bz) / 2 - ((bx - x) / length) * side };
      expect(world.heightAt(p.x, p.z), `beside ${p.x}, ${p.z}`).toBeGreaterThan(world.toStream(p)!.level);
    }
  });
});
