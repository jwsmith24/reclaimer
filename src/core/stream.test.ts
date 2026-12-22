import { expect, it } from 'vitest';
import { loadConfig } from './config';
import { World } from './world';

const cfg = loadConfig();
const world = new World(cfg.zone, cfg.jobs);

it('has a stream that runs downhill between banks, past the mill, and can be waded', () => {
  let last = Infinity;
  const { stream, forest, mill } = cfg.zone;
  for (const [x, z] of stream) {
    const { gap, level } = world.toStream({ x, z })!;
    expect(gap).toBeCloseTo(0);
    expect(level).toBeLessThan(last);
    last = level;
    const deep = level - world.heightAt(x, z);
    if (x > forest.minX) expect(deep).toBeGreaterThan(0.2);
    expect(deep).toBeLessThan(0.6);
  }
  expect(world.toStream(mill.wheel)!.gap).toBeLessThan(2);
  expect(world.toStream({ x: 0, z: 0 })).toBeNull();
  // The water never stands above the ground beside it.
  stream.slice(1, -3).forEach(([x, z], i) => {
    const [bx, bz] = stream[i + 2];
    const length = Math.hypot(bx - x, bz - z);
    for (const side of [-2.2, 2.2]) {
      const p = { x: (x + bx) / 2 + ((bz - z) / length) * side, z: (z + bz) / 2 - ((bx - x) / length) * side };
      expect(world.heightAt(p.x, p.z), `beside ${p.x}, ${p.z}`).toBeGreaterThan(world.toStream(p)!.level);
    }
  });
});
