import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { nearestInteraction } from './interact';
import { readSave } from './save';
import type { EnemyEntity, GameEvent, NodeEntity, PlayerEntity, StructureEntity } from './types';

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
const trees = () => game.cfg.zone.jar.trees.map((_, i) => game.state.entities[`jar-tree-${i}`] as NodeEntity | undefined);
const wolves = () => game.cfg.zone.jar.wolves.map((_, i) => game.state.entities[`jar-wolf-${i}`] as EnemyEntity | undefined);
const kill = (e: EnemyEntity) => {
  p().targetId = e.id;
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'killTarget' } });
};
const fell = (e: NodeEntity) => {
  p().pos = { x: e.pos.x + 1.2, z: e.pos.z };
  game.handle({ type: 'interact', entityId: p().id, targetId: e.id });
  run(12);
};
/** Makes room for the camp. */
const clear = () => {
  for (const e of wolves()) kill(e!);
  for (const e of trees()) fell(e!);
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
    clear();
    use('jar');
    run(1);
    expect(game.state.flags.campUp).toBe(false);
    run(3);
    expect(told('campUp')).toHaveLength(1);
    for (const { id } of game.cfg.zone.structures) expect(thing(id).packed, id).toBe(false);
    // And whoever was standing there is not inside of any of it.
    expect(game.world.resolve(p().pos, game.cfg.player.radius)).toEqual(p().pos);
  });

  it('has trees and wolves where the camp is to go, and none of them ever come back', () => {
    use('rack');
    expect(game.world.isSafe(game.cfg.zone.jar)).toBe(false);
    use('jar');
    expect(p().cast).toBeNull();
    run();
    expect(told('error').at(-1)).toMatchObject({ message: game.cfg.zone.jar.crowded });
    for (const e of wolves()) kill(e!);
    fell(trees()[0]!);
    reopen();
    // An hour on
    now += 3_600_000;
    run();
    expect(wolves().map((e) => e!.state === 'dead')).toEqual([true, true]);
    expect(trees().map((e) => !!e!.readyAt)).toEqual([true, false, false]);
    expect(thing('jar').spent).toBe(true);
    for (const e of trees().slice(1)) fell(e!);
    expect(thing('jar').spent).toBe(false);
    // A start on what the first machines want
    expect(p().bag.reduce((n, s) => n + (s?.item === 'wood' ? s.count : 0), 0)).toBeGreaterThanOrEqual(6);
    use('jar');
    run(4);
    // What was left on the wolves is not lost under it.
    expect(game.state.stash.pelt).toBe(2);
    expect([...trees(), ...wolves()].filter(Boolean)).toEqual([]);
    expect(game.world.isSafe(game.cfg.zone.jar)).toBe(true);
    reopen();
    expect([...trees(), ...wolves()].filter(Boolean)).toEqual([]);
  });

  it('has wolves that come for you there, one at a time, and sends you back to the shop if they win', () => {
    use('rack');
    const [near, far] = wolves() as EnemyEntity[];
    p().pos = { x: near.pos.x - 3, z: near.pos.z };
    run(2);
    expect([near.state, far.state]).toEqual(['attack', 'idle']);
    expect(p().hp).toBeLessThan(p().maxHp);
    p().hp = 1;
    run(4);
    expect(p().deaths).toBe(1);
    expect(p().equipment.mainHand).toBe('wornBlade');
    expect(Object.values(game.state.entities).filter((e) => e.type === 'bag')).toEqual([]);
    expect(game.world.inShop(p().pos)).toBe(true);
    use('shop-gate');
    run(4);
    expect(game.world.inShop(p().pos)).toBe(false);
  });

  it('goes on from where it was left', () => {
    use('rack');
    reopen();
    expect(game.state.flags).toMatchObject({ tools: true, campUp: false, cooked: false, taught: false });
    expect([thing('rack').spent, thing('lathe').packed]).toEqual([true, true]);
  });

  it('is over when the forge wakes', () => {
    use('rack');
    clear();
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
