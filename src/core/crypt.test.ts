import { describe, expect, it } from 'vitest';
import { Game } from './game';
import { readSave } from './save';
import type { EnemyEntity, GameEvent, PlayerEntity } from './types';
import { direction, heading, yawTo } from './world';

function setup() {
  let t = 1_000_000;
  const game = new Game({ clock: () => t, seed: 1 });
  // With the camp up and standing by the fire, as most of what is tested here comes later
  const id = game.state.playerId;
  game.handle({ type: 'debug', entityId: id, action: { kind: 'buildShop' } });
  Object.assign(game.state.entities[id], { pos: { x: 0.3, z: -24.6 }, yaw: 0 });
  game.drainEvents();
  const advance = (ms: number) => {
    const end = t + ms;
    while (t < end) {
      t = Math.min(end, t + 100);
      game.tick();
    }
  };
  const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
  const teleport = (x: number, z: number, yaw = 0) => {
    p().pos = { x, z };
    p().yaw = yaw;
  };
  const use = (targetId: string) => game.handle({ type: 'interact', entityId: p().id, targetId });
  const enemy = (id: string) => game.state.entities[id] as EnemyEntity;
  const clearCrypt = () => {
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && (e.enemyType === 'zombie' || e.enemyType === 'wraith')) e.state = 'dead';
  };
  /** Brings the mage what he gives it for. */
  const takeWaystone = () => {
    clearCrypt();
    p().bag[0] = { item: 'spectralChain', count: 1 };
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'giveChain' } });
    teleport(-1.7, 600.4);
    game.handle({ type: 'quest', entityId: p().id, quest: 'crypt' });
  };
  const cast = () => game.handle({ type: 'cast', entityId: p().id, ability: 'waystone' });
  /** Moves the clock without playing out the time between. */
  const skip = (ms: number) => (t += ms);
  return { game, advance, skip, p, teleport, use, enemy, clearCrypt, takeWaystone, cast, clock: () => t };
}

const errors = (events: GameEvent[]) => events.filter((e) => e.type === 'error').map((e) => (e as { message: string }).message);

describe('directions', () => {
  it('reads north as +z and east as -x', () => {
    const o = { x: 0, z: 0 };
    expect(direction(o, { x: 0, z: 10 })).toBe('north');
    expect(direction(o, { x: -10, z: 0 })).toBe('east');
    expect(direction(o, { x: 10, z: 0 })).toBe('west');
    expect(direction(o, { x: 10, z: -10 })).toBe('south-west');
    expect(heading(yawTo(o, { x: -10, z: 0 }))).toBeCloseTo(90);
  });

});

describe('the way to the crypt', () => {
  it('leaves every door and spawn standing on open ground', () => {
    const { game } = setup();
    const { crypt } = game.cfg.zone;
    const spots = [...crypt.goblins, ...crypt.interior.zombies, crypt.interior.entry, { x: crypt.door.x - 1.8, z: crypt.door.z }];
    for (const s of spots) {
      const at = game.world.resolve({ x: s.x, z: s.z }, 0.5);
      expect(Math.hypot(at.x - s.x, at.z - s.z)).toBeLessThan(0.05);
    }
  });

  it('has few to get past, since it is the dark that should turn you back, and the brute is with the raiders', () => {
    const { game, advance, teleport, enemy } = setup();
    expect(game.cfg.zone.crypt.goblins.map((g) => g.type ?? 'goblin')).toEqual(['goblin', 'goblin']);
    const g = enemy('raiders-archer');
    teleport(g.pos.x + 6, g.pos.z + 4);
    advance(200);
    for (const id of ['raiders-0', 'raiders-1', 'raiders-archer', 'raiders-brute']) expect(enemy(id).targetId, id).not.toBeNull();
    expect(enemy('goblin-0').targetId).toBeNull();
  });

  it('the door will not open mid-fight, and leads down and back up', () => {
    const { game, advance, p, teleport, use, enemy } = setup();
    const { door } = game.cfg.zone.crypt;
    teleport(door.x - 1.8, door.z);
    advance(200);
    use('crypt-door');
    expect(errors(game.drainEvents())).toContain("You can't do that in combat");
    for (const id of ['goblin-0']) {
      enemy(id).state = 'dead';
      enemy(id).targetId = null;
    }
    use('crypt-door');
    // It takes a push first.
    expect(game.world.below(p().pos)).toBe(null);
    advance(door.openSeconds * 1000 + 100);
    expect(game.world.below(p().pos)).toBe('crypt');
    expect(game.drainEvents().some((e) => e.type === 'travelled')).toBe(true);
    use('crypt-exit');
    expect(game.world.below(p().pos)).toBe(null);
    expect(Math.hypot(p().pos.x - door.x, p().pos.z - door.z)).toBeLessThan(2.5);
  });
});

describe('inside the crypt', () => {
  it('the walls hold', () => {
    const { game } = setup();
    const w = game.world;
    expect(w.resolve({ x: 320, z: 17 }, 0.5).x).toBeLessThanOrEqual(307.5);
    // Through the corridor from the hall to the tomb.
    for (let z = 3; z < 44; z += 0.2) {
      const at = w.resolve({ x: 300, z }, 0.5);
      expect(Math.hypot(at.x - 300, at.z - z)).toBeLessThan(0.01);
    }
  });

  it('the dead lie still, then take a moment to get up', () => {
    const { advance, teleport, enemy } = setup();
    const z = enemy('zombie-0');
    teleport(z.pos.x - 3, z.pos.z);
    advance(200);
    expect(z.targetId).not.toBeNull();
    const from = { ...z.pos };
    advance(1000);
    expect(z.pos).toEqual(from);
    advance(1500);
    expect(z.pos).not.toEqual(from);
  });

  it('dying there drops your pack there, and the map can say where', () => {
    const { game, advance, p, teleport, enemy } = setup();
    const z = enemy('zombie-0');
    teleport(z.pos.x - 1.8, z.pos.z);
    p().hp = 1;
    advance(4000);
    expect(p().deaths).toBe(1);
    const bag = Object.values(game.state.entities).find((e) => e.type === 'bag')!;
    expect(game.world.below(bag.pos)).toBe('crypt');
    expect(game.world.nearestAreaName(bag.pos)).toContain('the Morvane crypt');
    expect(z.state).not.toBe('dead');
    expect(z.targetId).toBeNull();
  });

});

describe('the waystone', () => {
  const wear = (g: ReturnType<typeof setup>) => {
    g.takeWaystone();
    const { tomb } = g.game.cfg.zone.crypt.interior;
    g.teleport(tomb.x, tomb.z - 3);
  };
  const atHome = (g: ReturnType<typeof setup>) => g.game.world.inCamp(g.p().pos);

  it('is what the mage gives for the chain, and goes round your neck', () => {
    const g = setup();
    g.takeWaystone();
    expect(g.p().equipment.neck).toBe('waystone');
    expect(g.p().bag.every((s) => !s)).toBe(true);
    expect(g.game.drainEvents()).toContainEqual({ type: 'questDone', quest: 'crypt' });
    // Nobody needs two.
    g.game.state.quests.crypt = 'active';
    g.takeWaystone();
    expect(g.p().bag.every((s) => !s)).toBe(true);
  });

  it('takes you home from under the ground, and back to where you were', () => {
    const g = setup();
    wear(g);
    const from = { ...g.p().pos };
    g.cast();
    g.advance(1000);
    expect(g.p().pos).toEqual(from);
    g.advance(2500);
    expect(atHome(g)).toBe(true);
    // It goes back however lately it brought you.
    g.cast();
    g.advance(3500);
    expect(g.p().pos).toEqual(from);
    g.game.drainEvents();
    g.cast();
    expect(errors(g.game.drainEvents())).toContain('Ability is not ready yet');
    g.skip(180_000);
    g.advance(100);
    g.cast();
    g.advance(3500);
    expect(atHome(g)).toBe(true);
  });

  it('is only for whoever wears it, out of a fight, and away from home', () => {
    const g = setup();
    wear(g);
    g.p().equipment.neck = null;
    g.cast();
    expect(g.p().cast).toBeNull();
    g.p().equipment.neck = 'waystone';
    const zombie = Object.values(g.game.state.entities).find((e): e is EnemyEntity => e.type === 'enemy' && e.enemyType === 'zombie')!;
    Object.assign(zombie, { state: 'chase', targetId: g.p().id });
    g.cast();
    expect(errors(g.game.drainEvents())).toContain("You can't do that in combat");
    zombie.state = 'dead';
    g.teleport(0.6, -24.6);
    g.cast();
    expect(errors(g.game.drainEvents())).toContain('You are already home');
  });

  it('remembers the way back in a save, and forgets it when you die', () => {
    const g = setup();
    wear(g);
    g.cast();
    g.advance(3500);
    const mark = g.game.state.waymark!;
    const save = readSave(JSON.parse(JSON.stringify(g.game.save())), g.game.cfg);
    expect(save).toMatchObject({ waymark: mark });
    (g.game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(g.p());
    expect(g.game.state.waymark).toBeNull();
  });

  it('can not be broken down', () => {
    const g = setup();
    wear(g);
    g.game.handle({ type: 'unequip', entityId: g.p().id, slot: 'neck' });
    const i = g.p().bag.findIndex((s) => s?.item === 'waystone');
    for (const shop of ['smelter', 'forge', 'stitcher', 'lathe'] as const) {
      const { pos } = g.game.state.entities[shop];
      g.teleport(pos.x, pos.z + 2);
      g.game.handle({ type: 'salvage', entityId: g.p().id, shop, bagIndex: i, item: 'waystone' });
    }
    expect(g.p().bag[i]?.item).toBe('waystone');
  });
});

describe('grave goods', () => {
  it('come only from the dead, and never as herbs', () => {
    const { types } = setup().game.cfg.enemies;
    expect(types.zombie.loot!.map((l) => l.item)).toEqual(['burialBuckle', 'burialSword']);
    for (const t of [types.wolf, types.goblin, types.spider, types.ogre]) for (const l of t.loot ?? []) expect(l.item).not.toMatch(/^burial/);
  });

  it('stack in the bag, are no use to wear or stash, and are melted down at the Smelter', () => {
    const { game, p, teleport, enemy } = setup();
    const send = (i: object) => game.handle({ entityId: p().id, ...i } as Parameters<typeof game.handle>[0]);
    const dead = Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.enemyType === 'zombie').slice(0, 3);
    for (const { id } of dead) {
      const z = enemy(id);
      Object.assign(z, { state: 'dead', lootOwnerId: p().id, loot: [{ item: 'burialBuckle', count: 1 }] });
      teleport(z.pos.x, z.pos.z - 1.5);
      send({ type: 'takeLoot', sourceId: id, item: 'burialBuckle' });
    }
    expect(p().bag.filter(Boolean)).toEqual([{ item: 'burialBuckle', count: 3 }]);
    const stash = game.state.entities['stash'].pos;
    teleport(stash.x, stash.z + 2);
    send({ type: 'deposit' });
    send({ type: 'equip', bagIndex: 0 });
    expect(p().bag[0]).toEqual({ item: 'burialBuckle', count: 3 });
    p().bag[1] = { item: 'burialSword', count: 1 };
    const { smelter } = game.state.entities;
    teleport(smelter.pos.x - 2, smelter.pos.z);
    const { ore } = game.state.stash;
    send({ type: 'salvage', shop: 'smelter', bagIndex: 0, item: 'burialBuckle' });
    send({ type: 'salvage', shop: 'smelter', bagIndex: 1, item: 'burialSword' });
    const { relics } = game.cfg.items;
    expect(game.state.stash.ore - ore).toBe(3 * relics.burialBuckle.salvage.ore! + relics.burialSword.salvage.ore!);
    expect(p().bag.every((x) => !x)).toBe(true);
  });
});
