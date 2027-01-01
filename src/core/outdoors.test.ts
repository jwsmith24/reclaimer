import { beforeEach, describe, expect, it } from 'vitest';
import { CAMPSIDE, partsOf, roomFor } from './camp';
import { Game } from './game';
import { readSave } from './save';
import type { EnemyEntity, GameEvent, PlayerEntity } from './types';
import { dist } from './world';

let game: Game;
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const enemies = () => Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy');
const errors = (events: GameEvent[]) => events.flatMap((e) => (e.type === 'error' ? [e.message] : []));
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
};
/** Uses the vase, and says what was wrong if it did nothing. */
const tip = () => {
  game.drainEvents();
  game.handle({ type: 'cast', entityId: p().id, ability: 'camp' });
  run(1.7);
  return errors(game.drainEvents());
};
const SPOT = { x: 0, z: 30 };

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  p().upgrades.push('vase');
  p().pos = { ...SPOT };
});

describe('the camp in a vase', () => {
  it('needs the vase', () => {
    p().upgrades = [];
    tip();
    expect(game.state.camp).toBeNull();
  });

  it('comes out in front of you and goes back in, with a fire to cook on and the chest from home', () => {
    expect(tip()).toEqual([]);
    const { camp } = game.state;
    expect(dist(camp!.pos, SPOT)).toBeLessThan(CAMPSIDE);
    game.state.stash.meat = 5;
    game.state.stash.wood = 5;
    game.handle({ type: 'craft', entityId: p().id, item: 'roastMeat' });
    expect(p().bag.some((s) => s?.item === 'roastMeat')).toBe(true);
    p().bag[3] = { item: 'ore', count: 4 };
    game.handle({ type: 'deposit', entityId: p().id });
    expect(game.state.stash.ore).toBe(4);
    expect(tip()).toEqual([]);
    expect(game.state.camp).toBeNull();
    expect(game.state.entities['camp-fire']).toBeUndefined();
    expect(game.world.camp).toEqual([]);
  });

  it('is only ever in one place', () => {
    tip();
    const first = game.state.camp!.pos;
    p().pos = { x: 0, z: 68 };
    for (const e of enemies()) e.state = 'dead';
    expect(tip()).toEqual([]);
    expect(dist(game.state.camp!.pos, first)).toBeGreaterThan(20);
  });

  it('stays in its vase under a roof, and near anything that would mind', () => {
    p().pos = { x: 0, z: 600 };
    expect(tip()).toEqual(['There is no room for a camp in here']);
    const wolf = enemies().find((e) => e.enemyType === 'wolf')!;
    p().pos = { x: wolf.pos.x, z: wolf.pos.z - 12 };
    expect(tip()).toEqual(['Something is too close to sleep here']);
    expect(game.state.camp).toBeNull();
  });

  it('is where you wake, and nobody comes back to life on top of it', () => {
    for (const e of enemies()) Object.assign(e, { state: 'dead', respawnAt: null });
    const wolf = enemies().find((e) => e.packId === 'pack-a')!;
    p().pos = { x: wolf.spawn.x - 4, z: wolf.spawn.z - 4 };
    expect(tip()).toEqual([]);
    const { wake } = game.state.camp!;
    wolf.respawnAt = now + 1000;
    run(3);
    expect(wolf.state).toBe('dead');
    p().pos = { x: 40, z: 120 };
    (game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(p());
    expect(dist(p().pos, wake)).toBeLessThan(0.1);
    tip();
    expect(game.state.camp).toBeNull();
    run(1);
    expect(wolf.state).not.toBe('dead');
  });

  it('finds room nearly everywhere in the woods, and never in a tree', () => {
    const { world } = game;
    let fits = 0;
    let all = 0;
    for (let x = -66; x <= 66; x += 6)
      for (let z = 6; z <= 144; z += 6) {
        const at = world.resolve({ x, z }, 0.5);
        all++;
        const camp = roomFor(world, at, (x * 7 + z * 3) % 6);
        if (!camp) continue;
        fits++;
        for (const part of partsOf(camp)) for (const t of world.trees) expect(dist(t, part)).toBeGreaterThan(part.r);
      }
    expect(fits / all).toBeGreaterThan(0.8);
  });

  it('is still there after a save', () => {
    tip();
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    const again = new Game({ clock: () => now, seed: 1 });
    again.load(save);
    expect(again.state.camp).toEqual(game.state.camp);
    expect(again.state.entities['camp-chest']).toBeDefined();
    expect(again.world.camp).toHaveLength(3);
  });
});
