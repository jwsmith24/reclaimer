import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { nearestInteraction } from './interact';
import { readSave } from './save';
import type { EnemyEntity, GameEvent, PlayerEntity, StructureEntity, Vec2 } from './types';
import { dist } from './world';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const thing = (id: string) => game.state.entities[id] as StructureEntity;
const run = (seconds = 0.1) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
  events.push(...game.drainEvents());
};
const does = (action: object) => game.handle({ type: 'debug', entityId: p().id, action } as never);
const die = () => (game as unknown as { killPlayer(x: PlayerEntity): void }).killPlayer(p());
const load = (raw: unknown) => {
  const save = readSave(JSON.parse(JSON.stringify(raw)), game.cfg);
  if (typeof save === 'string') throw new Error(save);
  game = new Game({ clock: () => now, seed: 1 });
  game.load(save);
};

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
});

/** Everywhere that can be walked to from here, on a grid. */
function reachable(g: Game, start: Vec2, maxZ: number) {
  const STEP = 0.4;
  const key = (i: number, k: number) => `${i} ${k}`;
  const seen = new Map<string, Vec2>([[key(0, 0), start]]);
  const queue: [number, number][] = [[0, 0]];
  while (queue.length) {
    const [i, k] = queue.pop()!;
    for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [ni, nk] = [i + di, k + dk];
      const at = { x: start.x + ni * STEP, z: start.z + nk * STEP };
      if (seen.has(key(ni, nk)) || at.z > maxZ || dist(g.world.resolve(at, g.cfg.player.radius), at) > 0.05) continue;
      seen.set(key(ni, nk), at);
      queue.push([ni, nk]);
    }
  }
  return [...seen.values()];
}

describe('the shop', () => {
  it('is where a new game begins, with next to nothing', () => {
    expect(game.world.isHome(p().pos)).toBe(true);
    expect(game.world.resolve(p().pos, game.cfg.player.radius)).toEqual(p().pos);
    expect(p().bag.every((s) => !s)).toBe(true);
    expect(p().equipment.mainHand).toBe('wornBlade');
    for (const id of ['campfire', 'stash', 'map', 'mage']) expect(thing(id).unbuilt, id).toBeFalsy();
    for (const id of ['forge', 'workbench']) expect(thing(id).unbuilt, id).toBe(true);
  });

  it.each(['bare', 'built'])('has everything where it can be used from, when it is %s', (state) => {
    if (state === 'built') does({ kind: 'buildShop' });
    const spots = reachable(game, p().pos, 700);
    for (const id of [...game.cfg.zone.structures.map((s) => s.id), 'mage', 'shop-gate']) {
      // And it is what one gets there, not whatever is beside it.
      const mine = spots.filter((at) => {
        const near = nearestInteraction(game.state, game.world, game.cfg, p().id, at);
        return near?.kind === 'entity' && near.entity.id === id;
      });
      expect(mine.length, id).toBeGreaterThan(4);
    }
    // Nobody gets behind the counter.
    const { mage } = game.cfg.zone.shop;
    expect(spots.every((at) => dist(at, mage) > 1.3)).toBe(true);
  });

  it('mends whoever is in it, and is where you wake', () => {
    p().hp = 5;
    run();
    expect(p().hp).toBe(p().maxHp);
    p().pos = { x: 0, z: 40 };
    die();
    expect(p().pos).toEqual({ x: game.cfg.zone.shop.wake.x, z: game.cfg.zone.shop.wake.z });
  });

  it('only heals inside: the clearing is safe, and no more than that', () => {
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && game.world.zoneAt(e.pos) === 'thornwood' && !game.world.below(e.spawn)) expect(e.spawn.z).toBeGreaterThan(20);
    const { shift } = game.cfg.zone.volcano;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && game.world.zoneAt(e.pos) === 'volcano') expect(dist(e.pos, shift), e.id).toBeGreaterThan(25);
    wolf.spawn = { x: 0, z: 8 };
    wolf.pos = { x: 0, z: 5 };
    p().pos = { x: 0, z: 2 };
    run(0.3);
    expect(wolf.targetId).toBe(p().id);
    p().pos = { x: 0, z: -4 };
    p().hp = 20;
    for (let i = 0; i < 20; i++) {
      run(0.1);
      expect(wolf.pos.z).toBeGreaterThanOrEqual(0);
    }
    expect(wolf.targetId).toBeNull();
    expect(p().hp).toBeLessThan(p().maxHp);
  });

  it('lies open from the gate to the woods', () => {
    const { gate } = game.cfg.zone;
    const out = { x: gate.x + Math.sin(gate.yaw) * gate.out, z: gate.z + Math.cos(gate.yaw) * gate.out };
    const spots = reachable(game, out, 6);
    const close = (at: Vec2, r: number) => spots.some((s) => dist(s, at) < r);
    for (const n of game.cfg.zone.nodes.filter((n) => n.z < 5)) expect(close(n, 2.2), `tree at ${n.x}, ${n.z}`).toBe(true);
    expect(close({ x: 0, z: 5 }, 1.5)).toBe(true);
  });
});

describe('an old save', () => {
  const old = (more: object, hero: object = {}) => {
    const { flags, hero: now, ...rest } = JSON.parse(JSON.stringify(game.save()));
    return { ...rest, version: 13, zone: 'thornwood', parcels: [], flags: { ...flags, campUp: true }, hero: { ...now, ...hero }, ...more };
  };

  it('has what was built and kept at camp in the shop, and you with it', () => {
    game.state.stash.ore = 7;
    load(old({ built: ['forge', 'workbench'] }, { pos: { x: 0.6, z: -24.6 } }));
    expect(game.world.isHome(p().pos)).toBe(true);
    expect(game.state.stash.ore).toBe(7);
    for (const id of ['forge', 'workbench']) expect(thing(id).unbuilt, id).toBe(false);
    load(old({ built: ['forge'], zone: 'volcano' }, { pos: { x: 0.6, z: -1024.6 } }));
    expect(game.world.isHome(p().pos)).toBe(true);
    expect(thing('workbench').unbuilt).toBe(true);
  });

  it('leaves you where you were in the woods', () => {
    load(old({}, { pos: { x: 0, z: 40 } }));
    expect(p().pos).toEqual({ x: 0, z: 40 });
  });

  it('gives what was still in a crate from the mage', () => {
    load(old({ parcels: ['heartwood', 'darkIron', 'redcap'] }));
    expect(game.state.flags.orderFilled).toBe(true);
    expect(p().upgrades).toEqual(expect.arrayContaining(['sturdyPack', 'thirstyFlask']));
    expect(p().bag).toHaveLength(game.cfg.player.bagSlots + 3);
  });

  it('can be from before camps came out of a bottle', () => {
    load({ ...old({ built: [] }), version: 10, flags: { fireLit: true } });
    expect(game.world.isHome(p().pos)).toBe(true);
  });
});
