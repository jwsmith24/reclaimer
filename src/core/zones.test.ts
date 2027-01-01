import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { readSave, SAVE_VERSION } from './save';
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
const { shift } = new Game().cfg.zone.volcano;
const moved = (at: Vec2) => ({ x: at.x + shift.x, z: at.z + shift.z });

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
});

/** Through the gate that is here, to where it is asked to go if there is a choice. */
const through = (to?: 'thornwood' | 'volcano') => {
  const here = game.world.isHome(p().pos) ? 'shop-gate' : game.world.zoneAt(p().pos) === 'volcano' ? 'volcano-gate' : 'gate';
  const { pos } = thing(here);
  const side = here === 'shop-gate' ? -1 : 1;
  p().pos = game.world.resolve({ x: pos.x + (side > 0 ? 1 : 0), z: pos.z + 1.8 * side }, 0.5);
  game.handle({ type: 'interact', entityId: p().id, targetId: here });
  if (to) game.handle({ type: 'travel', entityId: p().id, to });
  run(2);
};
const where = () => (game.world.isHome(p().pos) ? 'shop' : game.world.zoneAt(p().pos));
const opened = () => events.filter((e) => e.type === 'openPanel').length;

describe('the gate', () => {
  it('goes from the shop to the Thornwood and back, and comes out clear of everything', () => {
    through();
    expect(where()).toBe('thornwood');
    expect(game.world.inClearing(p().pos)).toBe(true);
    expect(game.world.resolve(p().pos, game.cfg.player.radius)).toEqual(p().pos);
    expect(events).toContainEqual({ type: 'throughGate', entityId: p().id, from: 'shop', to: 'thornwood' });
    through();
    expect(where()).toBe('shop');
    expect(events).toContainEqual({ type: 'throughGate', entityId: p().id, from: 'thornwood', to: 'shop' });
  });

  it('asks where to once it goes to the volcano too', () => {
    game.handle({ type: 'travel', entityId: p().id, to: 'volcano' });
    through('volcano');
    expect(where()).toBe('thornwood');
    through();
    expect(opened()).toBe(0);
    does({ kind: 'openVolcano' });
    through('volcano');
    expect(opened()).toBe(1);
    expect(where()).toBe('volcano');
    expect(game.state.flags.volcanoSeen).toBe(true);
    through();
    expect(where()).toBe('shop');
    through('thornwood');
    expect(where()).toBe('thornwood');
  });

  it('can only be told where to go from beside it', () => {
    does({ kind: 'openVolcano' });
    p().pos = { x: 0, z: 40 };
    game.handle({ type: 'travel', entityId: p().id, to: 'volcano' });
    run(2);
    expect(where()).toBe('thornwood');
  });

  it('is called off by walking away', () => {
    const { x, z } = game.cfg.zone.shop.gate;
    p().pos = { x, z: z - 1.8 };
    game.handle({ type: 'interact', entityId: p().id, targetId: 'shop-gate' });
    run(0.3);
    game.handle({ type: 'move', entityId: p().id, pos: { x, z: z - 2.4 }, yaw: 0 });
    run(2);
    expect(where()).toBe('shop');
  });

  it('goes on to the volcano once the mage has his heartwood, in an old save too', () => {
    game.state.stash.heartwood = 12;
    game.state.quests.lens = 'active';
    p().pos = { x: -1.7, z: 600.4 };
    game.handle({ type: 'send', entityId: p().id, material: 'heartwood', count: 11 });
    expect(game.state.flags.volcanoOpen).toBe(false);
    game.handle({ type: 'send', entityId: p().id, material: 'heartwood', count: 1 });
    expect(game.state.flags.volcanoOpen).toBe(true);
    const old = JSON.parse(JSON.stringify(game.save()));
    delete old.flags.volcanoOpen;
    const save = readSave({ ...old, version: 11 }, game.cfg);
    if (typeof save === 'string') throw new Error(save);
    game = new Game({ clock: () => now, seed: 1 });
    game.load(save);
    expect(game.state.flags.volcanoOpen).toBe(true);
  });
});

describe('the volcano', () => {
  it('is level in front of the gate, and falls away in front of it', () => {
    const { world, cfg } = game;
    for (const at of [{ x: 0, z: -20 }, cfg.zone.gate]) expect(world.heightAt(at.x + shift.x, at.z + shift.z)).toBe(0);
    const { crater } = cfg.zone.volcano;
    expect(world.heightAt(crater.x + shift.x, crater.z + shift.z)).toBeLessThan(-30);
  });

  it('is nowhere near anything in the forest', () => {
    for (const e of Object.values(game.state.entities)) if (e.type !== 'node') expect(game.world.zoneAt(e.pos), e.id).toBe(e.id === 'volcano-gate' || (e.type === 'enemy' && ['flamingSkeleton', 'magmaGolem'].includes(e.enemyType)) ? 'volcano' : 'thornwood');
    expect(game.world.inTown(moved({ x: 0, z: 2 }))).toBe(false);
    expect(game.world.inTown(moved({ x: 0, z: -20 }))).toBe(true);
    const wolf = Object.values(game.state.entities).find((e) => e.type === 'enemy') as EnemyEntity;
    expect(dist(wolf.pos, shift)).toBeGreaterThan(500);
  });
});

describe('saving', () => {
  it('keeps you on the far side of the gate', () => {
    does({ kind: 'openVolcano' });
    through('volcano');
    const at = { ...p().pos };
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    game = new Game({ clock: () => now, seed: 1 });
    game.load(save);
    expect(game.state.flags).toMatchObject({ volcanoOpen: true, volcanoSeen: true });
    expect(dist(p().pos, at)).toBeLessThan(0.1);
  });

  it('reads one from before there was a volcano', () => {
    does({ kind: 'buildShop' });
    const old = JSON.parse(JSON.stringify(game.save()));
    expect(readSave({ ...old, version: 11 }, game.cfg)).toMatchObject({ version: SAVE_VERSION, flags: { volcanoOpen: false }, built: ['forge', 'workbench'] });
  });
});
