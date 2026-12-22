import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { World } from './world';

const cfg = loadConfig();
const world = new World(cfg.zone);
const o = cfg.zone.outpost;
const R = cfg.player.radius;

describe('the palisade', () => {
  it('fits its rectangle, and runs from gatepost to gatepost', () => {
    const xs = o.corners.map((c) => c[0]);
    const zs = o.corners.map((c) => c[1]);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]).toEqual([o.minX, o.maxX, o.minZ, o.maxZ]);
    expect(o.corners[0]).toEqual([o.gateHalfWidth, 0]);
    expect(o.corners[o.corners.length - 1]).toEqual([-o.gateHalfWidth, 0]);
  });

  it('holds from the inside, in small steps, in every direction but the gate', () => {
    for (let i = 0; i < 360; i++) {
      const a = (i * Math.PI) / 180;
      let p = { x: 0, z: -9 };
      for (let k = 0; k < 400; k++) p = world.resolve({ x: p.x + Math.sin(a) * 0.15, z: p.z + Math.cos(a) * 0.15 }, R);
      const throughGate = world.inForest(p);
      if (throughGate) expect(Math.abs(Math.sin(a) / Math.cos(a)) * 9).toBeLessThan(30);
      else expect(world.inOutpost(p), `${i} degrees: ${p.x}, ${p.z}`).toBe(true);
    }
  });

  it('holds from the outside', () => {
    for (let x = -30; x <= 30; x += 0.5) {
      let p = { x, z: 6 };
      for (let k = 0; k < 200; k++) p = world.resolve({ x: p.x, z: p.z - 0.15 }, R);
      if (Math.abs(x) > o.gateHalfWidth + 1) expect(world.inOutpost(p) && p.z < -1, `from ${x}: ${p.x}, ${p.z}`).toBe(false);
    }
  });

  it('lets you walk in and out of the gate', () => {
    let p = { x: 0, z: 6 };
    for (let k = 0; k < 60; k++) p = world.resolve({ x: p.x, z: p.z - 0.15 }, R);
    expect(p.z).toBeLessThan(-2);
    for (let k = 0; k < 80; k++) p = world.resolve({ x: p.x, z: p.z + 0.15 }, R);
    expect(p.z).toBeGreaterThan(4);
  });

  it('has room for everything inside it', () => {
    for (const s of cfg.zone.structures) {
      expect(world.inOutpost(s), s.name).toBe(true);
      // A building is 8 by 7 meters.
      if (s.structure === 'plot') for (const [dx, dz] of [[-4, -3.5], [4, -3.5], [4, 3.5], [-4, 3.5]]) expect(world.inOutpost({ x: s.x + dx, z: s.z + dz }), s.name).toBe(true);
    }
    expect(world.inOutpost(cfg.zone.respawnPoint)).toBe(true);
  });
});
