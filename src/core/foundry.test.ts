import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import type { EnemyEntity, GameEvent, NodeEntity, PlayerEntity, Vec2 } from './types';
import { floorOf } from './foundry';
import { dist } from './world';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
  events.push(...game.drainEvents());
};
const { shift, rooms, basin, nodes, skeletons, golem } = new Game().cfg.zone.foundry;
const there = (at: Vec2) => ({ x: at.x + shift.x, z: at.z + shift.z });
const middle = (r: (typeof rooms)[number]) => ({ x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 });

beforeEach(() => {
  now = 1e9;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'foundryFloor' } });
});

describe('the way down', () => {
  /** Everywhere one can get to from the hall on foot, on a grid. */
  const walked = () => {
    const STEP = 0.7;
    const from = there({ x: 0, z: -5 });
    const seen = new Map<string, Vec2>([['0 0', from]]);
    const queue: [number, number][] = [[0, 0]];
    while (queue.length) {
      const [i, k] = queue.pop()!;
      for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${i + di} ${k + dk}`;
        const at = { x: from.x + (i + di) * STEP, z: from.z + (k + dk) * STEP };
        if (seen.has(key) || dist(game.world.resolve(at, 0.5), at) > 0.05) continue;
        seen.set(key, at);
        queue.push([i + di, k + dk]);
      }
    }
    return [...seen.values()];
  };

  it('goes through every room, past all the ore and everybody in it', () => {
    const spots = walked();
    const near = (at: Vec2, r: number) => spots.some((s) => dist(s, there(at)) < r);
    for (const r of rooms.slice(0, -1)) expect(near(middle(r), 2), r.name).toBe(true);
    for (const n of [...nodes, ...skeletons, golem]) expect(near(n, 2.6), `${n.x}, ${n.z}`).toBe(true);
  });

  it('has no step in it too high to walk up', () => {
    for (const s of walked())
      for (const [dx, dz] of [[0.7, 0], [0, 0.7]]) {
        const to = { x: s.x + dx, z: s.z + dz };
        if (dist(game.world.resolve(to, 0.5), to) < 0.05) expect(Math.abs(game.world.heightAt(to.x, to.z) - game.world.heightAt(s.x, s.z)), `${s.x}, ${s.z}`).toBeLessThan(0.5);
      }
  });

  it('meets where one room ends and the next begins', () => {
    for (let i = 1; i < rooms.length; i++) {
      const [a, b] = [rooms[i - 1], rooms[i]];
      const at = { x: Math.max(a.minX, b.minX) + 0.1, z: Math.max(a.minZ, b.minZ) };
      const on = { x: Math.min(at.x, a.maxX, b.maxX), z: Math.min(at.z, a.maxZ, b.maxZ) };
      expect(floorOf(on, a), `${a.name} and ${b.name}`).toBeCloseTo(floorOf(on, b), 1);
    }
  });

  it('can be followed from one end to the other', () => {
    let at = there({ x: 0, z: 0 });
    const end = there({ x: -30, z: 50 });
    for (let i = 0; i < 2000 && dist(at, end) > 1; i++) {
      const to = game.world.wayTo(at, end);
      const d = dist(at, to);
      at = game.world.resolve({ x: at.x + ((to.x - at.x) / d) * 0.2, z: at.z + ((to.z - at.z) / d) * 0.2 }, 0.5);
    }
    expect(dist(at, end)).toBeLessThan(1);
  });
});

it('nobody takes any notice of somebody on another floor', () => {
  const one = game.state.entities['flaming-skeleton-4'] as EnemyEntity;
  const below = there({ x: one.pos.x - shift.x, z: 60 });
  p().pos = game.world.resolve(below, 0.5);
  one.pos = there({ x: p().pos.x - shift.x, z: 64 });
  run(2);
  expect(one.state).toBe('idle');
});

it('does no harm to somebody who keeps out of the way of it', () => {
  run(60);
  expect(p().hp).toBe(p().maxHp);
});

it('ember takes a dark iron pickaxe', () => {
  // Nobody to mind
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', respawnAt: null });
  const vein = Object.values(game.state.entities).find((e) => e.type === 'node' && e.nodeType === 'ember') as NodeEntity;
  const dig = (metal: 'iron' | 'darkIron') => {
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'giveTools', metal } });
    p().pos = game.world.resolve({ x: vein.pos.x + 1, z: vein.pos.z - 1 }, 0.5);
    game.handle({ type: 'interact', entityId: p().id, targetId: vein.id });
    run(15);
  };
  dig('iron');
  expect(events).toContainEqual(expect.objectContaining({ type: 'error', message: 'You need a Dark Iron Pickaxe to mine this' }));
  dig('darkIron');
  expect(p().bag.some((s) => s?.item === 'ember')).toBe(true);
});

describe('the basin', () => {
  const shore = () => {
    p().pos = game.world.resolve(there({ x: basin.x + basin.r + 1, z: basin.z + 4 }), 0.4);
    p().yaw = -2.3;
  };
  const quiet = () => {
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', hp: 0, respawnAt: null });
  };

  it('can be fished at level 10', () => {
    quiet();
    game.cfg.fishing.biteAfter = [2, 2];
    p().upgrades = ['fishingRod'];
    shore();
    game.handle({ type: 'interact', entityId: p().id });
    run(0.1);
    expect(events).toContainEqual(expect.objectContaining({ type: 'error', message: game.cfg.fishing.lava.locked }));
    p().xp.fishing = 1000;
    const caught = new Set<string>();
    for (let i = 0; i < 25; i++) {
      p().hp = p().maxHp;
      game.handle({ type: 'interact', entityId: p().id });
      expect(p().cast?.fishing).toMatchObject({ lava: true });
      expect(game.world.toLava(p().cast!.fishing!.at)).toBeLessThan(0);
      run(1.3);
      game.handle({ type: 'interact', entityId: p().id });
      for (const s of p().bag) if (s) caught.add(s.item);
      p().bag.fill(null);
    }
    expect([...caught].sort()).toEqual(['cinderback', 'ember']);
  });
});
