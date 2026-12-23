import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { World } from './world';

const cfg = loadConfig();
const world = new World(cfg.zone, cfg.jobs);
const { forest, mill, town } = cfg.zone;
const [woods, through] = world.streams;

describe.each([['in the woods', woods], ['through town', through]])('the stream %s', (_, { points, pond }) => {
  // Where anybody can get to it
  const near = points.filter((p) => world.walkable.some((r) => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ));

  it('runs downhill between banks, and can be waded', () => {
    expect(near.length).toBeGreaterThan(20);
    let last = Infinity;
    for (const { x, z, level } of points) {
      expect(world.toStream({ x, z })!.gap).toBeCloseTo(0);
      expect(level).toBeLessThanOrEqual(last);
      last = level;
    }
    for (const { x, z, level } of near) {
      const deep = level - world.groundAt(x, z);
      expect(deep).toBeGreaterThan(0.2);
      expect(deep).toBeLessThan(0.6);
    }
    // It starts high up, out of sight.
    expect(points[0].level).toBeGreaterThan(8);
  });

  it('never stands above the ground beside it', () => {
    const open = near.filter((p) => !pond || Math.hypot(p.x - pond.x, p.z - pond.z) > pond.r + 3);
    open.slice(0, -1).forEach(({ x, z }, i) => {
      const { x: bx, z: bz } = open[i + 1];
      const length = Math.hypot(bx - x, bz - z);
      if (length > 2) return;
      for (const side of [-2.2, 2.2]) {
        const p = { x: (x + bx) / 2 + ((bz - z) / length) * side, z: (z + bz) / 2 - ((bx - x) / length) * side };
        expect(world.groundAt(p.x, p.z), `beside ${p.x}, ${p.z}`).toBeGreaterThan(world.toStream(p)!.level);
      }
    });
  });
});

it('ends in a pond with a shore all round, in the woods', () => {
  const { points } = woods;
  const pond = woods.pond!;
  for (let a = 0; a < 6.3; a += 0.4) {
    const p = { x: pond.x + Math.cos(a) * (pond.r + 2.2), z: pond.z + Math.sin(a) * (pond.r + 2.2) };
    // But for where the stream runs in
    if (points.some((q) => Math.hypot(q.x - pond.x, q.z - pond.z) > pond.r && Math.hypot(q.x - p.x, q.z - p.z) < 2.6)) continue;
    expect(world.heightAt(p.x, p.z), `shore at ${a}`).toBeGreaterThan(points.at(-1)!.level);
  }
  expect(points.some((p) => p.x > forest.minX)).toBe(true);
});

it('turns the wheel in town, and goes under the bridge', () => {
  expect(world.toStream(mill.wheel)!.gap).toBeLessThan(1.5);
  const { bridge } = town;
  const under = through.points.filter((p) => Math.abs(p.z - bridge.z) < bridge.halfWidth);
  expect(under.length).toBeGreaterThan(2);
  for (const p of under) {
    expect(Math.abs(p.x - bridge.x)).toBeLessThan(1);
    expect(world.heightAt(p.x, p.z)).toBeGreaterThan(p.level + 0.3);
  }
  // Onto it without a step
  for (const side of [-1, 1]) expect(world.heightAt(bridge.x + side * (bridge.halfLength + 0.1), bridge.z)).toBeGreaterThan(-0.12);
});
