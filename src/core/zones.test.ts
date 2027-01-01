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
const { shift } = new Game().cfg.zone.foundry;
const moved = (at: Vec2) => ({ x: at.x + shift.x, z: at.z + shift.z });

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
});

/** Through the gate that is here, to where it is asked to go if there is a choice. */
const through = (to?: 'thornwood' | 'foundry') => {
  const here = game.world.inShop(p().pos) ? 'shop-gate' : game.world.zoneAt(p().pos) === 'foundry' ? 'foundry-gate' : 'gate';
  const { pos } = thing(here);
  const side = here === 'shop-gate' ? -1 : 1;
  p().pos = game.world.resolve({ x: pos.x + (side > 0 ? 1 : 0), z: pos.z + 1.8 * side }, 0.5);
  game.handle({ type: 'interact', entityId: p().id, targetId: here });
  if (to) game.handle({ type: 'travel', entityId: p().id, to });
  run(2);
};
const where = () => (game.world.inShop(p().pos) ? 'shop' : game.world.zoneAt(p().pos));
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

  it('asks where to once it goes to the foundry too', () => {
    game.handle({ type: 'travel', entityId: p().id, to: 'foundry' });
    through('foundry');
    expect(where()).toBe('thornwood');
    through();
    expect(opened()).toBe(0);
    does({ kind: 'openFoundry' });
    through('foundry');
    expect(opened()).toBe(1);
    expect(where()).toBe('foundry');
    expect(game.state.flags.foundrySeen).toBe(true);
    through();
    expect(where()).toBe('shop');
    through('thornwood');
    expect(where()).toBe('thornwood');
  });

  it('can only be told where to go from beside it', () => {
    does({ kind: 'openFoundry' });
    p().pos = { x: 0, z: 40 };
    game.handle({ type: 'travel', entityId: p().id, to: 'foundry' });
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

  it('goes on to the foundry once the ogre is dead, in an old save too', () => {
    expect(game.state.flags.foundryOpen).toBe(false);
    const inside = game as unknown as { killEnemy(e: object, p: PlayerEntity): void };
    inside.killEnemy(game.state.entities.ogre, p());
    expect(game.state.flags.foundryOpen).toBe(true);
    const old = JSON.parse(JSON.stringify(game.save()));
    delete old.flags.foundryOpen;
    const save = readSave({ ...old, version: 11 }, game.cfg);
    if (typeof save === 'string') throw new Error(save);
    game = new Game({ clock: () => now, seed: 1 });
    game.load(save);
    expect(game.state.flags.foundryOpen).toBe(true);
  });
});

describe('the foundry', () => {
  it('is level in front of the gate, and a long way down in the middle', () => {
    const { world, cfg } = game;
    for (const at of [{ x: 0, z: -20 }, cfg.zone.gate]) expect(world.heightAt(at.x + shift.x, at.z + shift.z)).toBe(0);
    const { basin } = cfg.zone.foundry;
    expect(world.heightAt(basin.x + shift.x, basin.z + shift.z)).toBeLessThan(-10);
  });

  it('is nowhere near anything in the forest', () => {
    for (const e of Object.values(game.state.entities)) if (e.type !== 'node') expect(game.world.zoneAt(e.pos), e.id).toBe(e.id === 'foundry-gate' || e.id === 'foundry-exit' || (e.type === 'enemy' && ['flamingSkeleton', 'magmaGolem'].includes(e.enemyType)) ? 'foundry' : 'thornwood');
    expect(game.world.inTown(moved({ x: 0, z: 2 }))).toBe(false);
    expect(game.world.inTown(moved({ x: 0, z: -20 }))).toBe(true);
    const wolf = Object.values(game.state.entities).find((e) => e.type === 'enemy') as EnemyEntity;
    expect(dist(wolf.pos, shift)).toBeGreaterThan(500);
  });
});

describe('saving', () => {
  it('keeps you on the far side of the gate', () => {
    does({ kind: 'openFoundry' });
    through('foundry');
    const at = { ...p().pos };
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    game = new Game({ clock: () => now, seed: 1 });
    game.load(save);
    expect(game.state.flags).toMatchObject({ foundryOpen: true, foundrySeen: true });
    expect(dist(p().pos, at)).toBeLessThan(0.1);
  });

  it('reads one from before there was a way to the foundry', () => {
    does({ kind: 'buildShop' });
    const old = JSON.parse(JSON.stringify(game.save()));
    expect(readSave({ ...old, version: 11 }, game.cfg)).toMatchObject({ version: SAVE_VERSION, flags: { foundryOpen: false }, built: ['smelter', 'forge'] });
  });
});
