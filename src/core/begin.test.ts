import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { nearestInteraction } from './interact';
import { readSave } from './save';
import type { GameEvent, PlayerEntity, StructureEntity } from './types';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const thing = (id: string) => game.state.entities[id] as StructureEntity;
const told = (type: GameEvent['type']) => events.filter((e) => e.type === type);
const run = (seconds = 0.1) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
  events.push(...game.drainEvents());
};
const use = (id: string) => {
  const { x, z } = thing(id).pos;
  p().pos = { ...game.world.resolve({ x, z: z - 1.2 }, game.cfg.player.radius) };
  game.handle({ type: 'interact', entityId: p().id, targetId: id });
};
const reopen = () => {
  const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
  if (typeof save === 'string') throw new Error(save);
  game = new Game({ clock: () => now, seed: 1 });
  game.load(save);
};

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') delete game.state.entities[e.id];
  events = [];
  game.begin();
});

describe('the first day', () => {
  it('starts with the tools on the rack, and nobody leaves without them', () => {
    use('shop-gate');
    run(4);
    expect(game.world.inShop(p().pos)).toBe(true);
    expect(told('error')).toEqual([expect.objectContaining({ message: game.cfg.zone.shop.rack.first })]);
    use('rack');
    expect(game.state.flags.tools).toBe(true);
    use('shop-gate');
    run(4);
    expect(game.world.inShop(p().pos)).toBe(false);
  });

  it('has an empty clearing, with a jar in it that holds the camp', () => {
    use('rack');
    expect(thing('lathe').packed).toBe(true);
    p().pos = { ...thing('lathe').pos };
    expect(game.world.resolve(p().pos, game.cfg.player.radius)).toEqual(p().pos);
    expect(nearestInteraction(game.state, game.world, game.cfg, p().id, p().pos)).not.toMatchObject({ entity: { id: 'lathe' } });
    use('jar');
    run(1);
    expect(game.state.flags.campUp).toBe(false);
    run(3);
    expect(told('campUp')).toHaveLength(1);
    for (const { id } of game.cfg.zone.structures) expect(thing(id).packed, id).toBe(false);
    // And whoever was standing there is not inside of any of it.
    expect(game.world.resolve(p().pos, game.cfg.player.radius)).toEqual(p().pos);
  });

  it('goes on from where it was left', () => {
    use('rack');
    reopen();
    expect(game.state.flags).toMatchObject({ tools: true, campUp: false, cooked: false, taught: false });
    expect([thing('rack').spent, thing('lathe').packed]).toEqual([true, true]);
  });

  it('is over when the forge wakes', () => {
    use('rack');
    use('jar');
    run(4);
    game.state.stash.meat = 1;
    use('campfire');
    game.handle({ type: 'craft', entityId: p().id, item: 'roastMeat' });
    expect(game.state.flags).toMatchObject({ cooked: true, taught: false });
    Object.assign(game.state.stash, game.cfg.zone.structures.find((s) => s.id === 'forge')!.build!.cost);
    p().pos = { ...game.cfg.zone.structures.find((s) => s.id === 'forge')!.work!.stand };
    game.handle({ type: 'build', entityId: p().id, structureId: 'forge' });
    run(3);
    expect(game.state.flags.taught).toBe(true);
  });
});

describe('foraging', () => {
  it('is learned by picking, which gets quicker', () => {
    const herb = Object.values(game.state.entities).find((e) => e.type === 'node' && e.nodeType === 'herb')!;
    const pick = () => {
      p().pos = { x: herb.pos.x + 0.8, z: herb.pos.z };
      game.handle({ type: 'interact', entityId: p().id, targetId: herb.id });
      return p().cast!.endsAt - p().cast!.startedAt;
    };
    const first = pick();
    run(2);
    expect(p().xp.foraging).toBe(game.cfg.nodes.herb.xp);
    p().xp.foraging = 1000;
    run(50);
    expect(pick()).toBeCloseTo(first * 0.4);
  });
});
