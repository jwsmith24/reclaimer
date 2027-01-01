import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { readSave } from './save';
import type { PlayerEntity, StructureEntity } from './types';

let game: Game;
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const camp = () => game.cfg.zone.town.wake;
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
};

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  p().pos = { x: camp().x, z: camp().z };
});

describe('the camp', () => {
  it('stands in the clearing in the Thornwood, and nowhere else', () => {
    const { world, cfg } = game;
    for (const s of cfg.zone.structures) expect(world.inCamp(s), s.id).toBe(true);
    const { shift } = cfg.zone.foundry;
    expect(world.inCamp({ x: camp().x + shift.x, z: camp().z + shift.z })).toBe(false);
    expect(world.inCamp(cfg.zone.shop.wake)).toBe(false);
    expect(world.inCamp({ x: 0, z: 30 })).toBe(false);
  });

  it('has a fire to cook on, and your chest', () => {
    game.state.stash.meat = 5;
    game.handle({ type: 'craft', entityId: p().id, item: 'roastMeat' });
    expect(p().bag.some((s) => s?.item === 'roastMeat')).toBe(true);
    const chest = game.state.entities.stash as StructureEntity;
    p().pos = { x: chest.pos.x, z: chest.pos.z + 2 };
    p().bag[3] = { item: 'ore', count: 4 };
    game.handle({ type: 'deposit', entityId: p().id });
    expect(game.state.stash.ore).toBe(4);
  });

  it('heals you, and is where you wake', () => {
    p().hp = 5;
    run(0.1);
    expect(p().hp).toBe(p().maxHp);
    p().pos = { x: 40, z: 120 };
    (game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(p());
    expect(p().pos).toEqual({ x: camp().x, z: camp().z });
    expect(game.world.resolve(p().pos, game.cfg.player.radius)).toEqual(p().pos);
  });

  it('takes in whoever saved in the shop back when everything was there', () => {
    const raw = JSON.parse(JSON.stringify(game.save()));
    const load = (built: string[]) => {
      const save = readSave({ ...raw, version: 15, built, camp: { pos: { x: 0, z: 30 }, yaw: 0, wake: { x: 0, z: 28 } }, hero: { ...raw.hero, upgrades: ['vase', 'lantern'], pos: { x: 0.3, z: 599.1 } } }, game.cfg);
      if (typeof save === 'string') throw new Error(save);
      const again = new Game({ clock: () => now, seed: 1 });
      again.load(save);
      return again;
    };
    const again = load(['forge', 'workbench']);
    const hero = again.state.entities[again.state.playerId] as PlayerEntity;
    expect(again.world.inCamp(hero.pos)).toBe(true);
    expect(hero.upgrades).toEqual(['lantern']);
    expect((again.state.entities.forge as StructureEntity).unbuilt).toBe(false);
    const fresh = load([]);
    expect(fresh.world.inShop((fresh.state.entities[fresh.state.playerId] as PlayerEntity).pos)).toBe(true);
  });
});
