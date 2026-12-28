import { describe, expect, it } from 'vitest';
import { Game } from './game';
import type { EnemyEntity, GameEvent, PlayerEntity, StructureEntity } from './types';
import { direction, heading, yawTo } from './world';

function setup() {
  let t = 1_000_000;
  const game = new Game({ clock: () => t, seed: 1 });
  // With the camp up and standing by the fire, as most of what is tested here comes later
  const id = game.state.playerId;
  game.handle({ type: 'debug', entityId: id, action: { kind: 'buildCamp' } });
  Object.assign(game.state.entities[id], { pos: { ...game.cfg.zone.respawnPoint }, yaw: 0 });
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
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e.enemyType === 'zombie') e.state = 'dead';
  };
  /** Opens the tomb with nothing in the way. */
  const takeAmulet = () => {
    clearCrypt();
    const { tomb } = game.cfg.zone.crypt.interior;
    teleport(tomb.x, tomb.z - 3);
    game.state.flags.tombUnsealed = true;
    use('crypt-tomb');
    advance(3200);
  };
  const cast = () => game.handle({ type: 'cast', entityId: p().id, ability: 'mercy' });
  /** Moves the clock without playing out the time between. */
  const skip = (ms: number) => (t += ms);
  return { game, advance, skip, p, teleport, use, enemy, clearCrypt, takeAmulet, cast, clock: () => t };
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

  it('one goblin at the door brings the others, but not the scout', () => {
    const { advance, teleport, enemy } = setup();
    const g = enemy('goblin-1');
    teleport(g.pos.x - 7, g.pos.z + 5);
    advance(200);
    for (const id of ['goblin-0', 'goblin-1', 'goblin-2', 'goblin-brute']) expect(enemy(id).targetId).not.toBeNull();
    expect(enemy('goblin-scout').targetId).toBeNull();
  });

  it('the door will not open mid-fight, and leads down and back up', () => {
    const { game, advance, p, teleport, use, enemy } = setup();
    const { door } = game.cfg.zone.crypt;
    teleport(door.x - 1.8, door.z);
    advance(200);
    use('crypt-door');
    expect(errors(game.drainEvents())).toContain('Not while something is trying to kill you');
    for (const id of ['goblin-0', 'goblin-1', 'goblin-2', 'goblin-brute']) {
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

  it('dying there drops your pack there, and the board says so', () => {
    const { game, advance, p, teleport, enemy } = setup();
    const z = enemy('zombie-0');
    teleport(z.pos.x - 1.8, z.pos.z);
    p().hp = 1;
    advance(4000);
    expect(p().deaths).toBe(1);
    const bag = Object.values(game.state.entities).find((e) => e.type === 'bag')!;
    expect(game.world.below(bag.pos)).toBe('crypt');
    expect(game.state.rumors.some((r) => r.text.includes('the Morvane crypt'))).toBe(true);
    expect(z.state).not.toBe('dead');
    expect(z.targetId).toBeNull();
  });

  it('the tomb gives up its amulet once', () => {
    const { game, p, use, advance, takeAmulet } = setup();
    const have = () => p().bag.filter((s) => s?.item === 'morvaneAmulet').length;
    takeAmulet();
    expect(have()).toBe(1);
    expect(game.state.flags.amuletFound).toBe(true);
    use('crypt-tomb');
    advance(3500);
    expect(have()).toBe(1);
  });

  it('keeps the amulet in the tomb while your bag is full', () => {
    const { game, p, takeAmulet } = setup();
    p().bag = p().bag.map(() => ({ item: 'ore', count: 10 }));
    takeAmulet();
    expect(errors(game.drainEvents())).toContain('Bag full');
    expect((game.state.entities['crypt-tomb'] as StructureEntity).spent).toBeFalsy();
    expect(game.state.flags.amuletFound).toBe(false);
  });
});

describe('the amulet', () => {
  const MINUTE = 60_000;
  const wear = (g: ReturnType<typeof setup>) => {
    g.takeAmulet();
    g.game.handle({ type: 'equip', entityId: g.p().id, bagIndex: g.p().bag.findIndex((s) => s?.item === 'morvaneAmulet') });
  };

  const struck = (g: ReturnType<typeof setup>) => {
    const zombie = Object.values(g.game.state.entities).find((e): e is EnemyEntity => e.type === 'enemy' && e.enemyType === 'zombie')!;
    const hp = (g.p().hp = g.p().maxHp);
    (g.game as unknown as { damagePlayer(e: EnemyEntity, p: PlayerEntity, n: number, a: null): void }).damagePlayer(zombie, g.p(), 10, null);
    return g.p().hp < hp;
  };

  it('turns every blow aside for 6 seconds, and only while worn', () => {
    const g = setup();
    g.takeAmulet();
    g.cast();
    expect(struck(g)).toBe(true);
    wear(g);
    g.cast();
    for (let i = 0; i < 50; i++) expect(struck(g)).toBe(false);
    g.advance(5800);
    expect(struck(g)).toBe(false);
    g.advance(300);
    expect(struck(g)).toBe(true);
  });

  it('takes its numbers from the tuning file, and from the debug panel', () => {
    const g = setup();
    wear(g);
    const set = (key: 'wardSeconds' | 'wardBlockChance' | 'wardCooldown', value: number) => g.game.handle({ type: 'debug', entityId: g.p().id, action: { kind: 'set', key, value } });
    set('wardSeconds', 2);
    set('wardCooldown', 5);
    g.cast();
    g.advance(1800);
    expect(struck(g)).toBe(false);
    g.advance(300);
    expect(struck(g)).toBe(true);
    g.advance(3000);
    set('wardBlockChance', 0);
    g.cast();
    expect(g.p().auras).toMatchObject([{ id: 'ward', magnitude: 0 }]);
    expect(struck(g)).toBe(true);
  });

  it('works once every 30 minutes, and taking it off does not reset that', () => {
    const g = setup();
    wear(g);
    g.cast();
    g.game.handle({ type: 'unequip', entityId: g.p().id, slot: 'neck' });
    wear(g);
    // Jump the clock: ticking through half an hour takes seconds.
    g.skip(29 * MINUTE);
    g.advance(100);
    g.game.drainEvents();
    g.cast();
    expect(struck(g)).toBe(true);
    expect(errors(g.game.drainEvents())).toContain('Ability is not ready yet');
    g.advance(MINUTE + 100);
    g.cast();
    expect(struck(g)).toBe(false);
  });

  it('can not be broken down', () => {
    const g = setup();
    wear(g);
    g.game.handle({ type: 'unequip', entityId: g.p().id, slot: 'neck' });
    const i = g.p().bag.findIndex((s) => s?.item === 'morvaneAmulet');
    g.game.state.flags.fireLit = true;
    for (const shop of ['forge', 'workbench'] as const) {
      const { pos } = g.game.state.entities[shop];
      g.teleport(pos.x, pos.z + 2);
      g.game.handle({ type: 'salvage', entityId: g.p().id, shop, bagIndex: i, item: 'morvaneAmulet' });
    }
    expect(g.p().bag[i]?.item).toBe('morvaneAmulet');
  });
});

describe('grave goods', () => {
  it('come only from the dead, and never as herbs', () => {
    const { types } = setup().game.cfg.enemies;
    expect(types.zombie.loot!.map((l) => l.item)).toEqual(['burialBuckle', 'burialSword']);
    for (const t of [types.wolf, types.goblin, types.spider, types.ogre]) for (const l of t.loot ?? []) expect(l.item).not.toMatch(/^burial/);
  });

  it('stack in the bag, are no use to wear or stash, and are melted down at the forge', () => {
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
    const { forge } = game.state.entities;
    teleport(forge.pos.x - 2, forge.pos.z);
    game.state.flags.fireLit = true;
    const { ore } = game.state.stash;
    send({ type: 'salvage', shop: 'forge', bagIndex: 0, item: 'burialBuckle' });
    send({ type: 'salvage', shop: 'forge', bagIndex: 1, item: 'burialSword' });
    const { relics } = game.cfg.items;
    expect(game.state.stash.ore - ore).toBe(3 * relics.burialBuckle.salvage.ore! + relics.burialSword.salvage.ore!);
    expect(p().bag.every((x) => !x)).toBe(true);
  });
});

describe('the seal on the tomb', () => {
  const begin = () => {
    const s = setup();
    s.clearCrypt();
    const { seal, tomb } = s.game.cfg.zone.crypt.interior;
    s.teleport(tomb.x, tomb.z - 3);
    const late = () => Object.values(s.game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.packId === 'seal');
    /** Works on, killing whatever comes. */
    const cut = (seconds: number) => {
      for (let i = 0; i < seconds; i++) {
        for (const z of late()) Object.assign(z, { state: 'dead', targetId: null, respawnAt: null });
        if (!s.p().cast && !s.game.state.flags.tombUnsealed) s.use('crypt-tomb');
        s.advance(1000);
      }
    };
    return { ...s, seal, tomb, late, cut };
  };

  it('is cut by hand while the dead come to see about it, and then the lid can be pushed', () => {
    const { game, p, seal, late, cut, use, advance } = begin();
    cut(seal.seconds + 2);
    expect(late()).toHaveLength(seal.waves.length);
    expect(game.state.flags).toMatchObject({ tombUnsealed: true, amuletFound: false });
    expect(game.state.seal).toBeNull();
    for (const z of late()) Object.assign(z, { state: 'dead', targetId: null });
    use('crypt-tomb');
    advance(3200);
    expect(p().bag).toContainEqual({ item: 'morvaneAmulet', count: 1 });
  });

  it('stays as far cut as it was when a blow puts a stop to the work', () => {
    const { game, p, seal, late, use, advance } = begin();
    use('crypt-tomb');
    advance(seal.waves[0].at * 1000 + 300);
    const [z] = late();
    expect(z.targetId).toBe(p().id);
    // They get to you before it is done.
    advance(9000);
    expect(p().hp).toBeLessThan(p().maxHp);
    expect(p().cast).toBeNull();
    const { done } = game.state.seal!;
    expect(done).toBeGreaterThan(seal.waves[0].at);
    expect(done).toBeLessThan(seal.seconds);
    Object.assign(z, { state: 'dead', targetId: null });
    for (const other of late()) Object.assign(other, { state: 'dead', targetId: null });
    use('crypt-tomb');
    expect(p().cast!.endsAt - p().cast!.startedAt).toBeCloseTo((seal.seconds - done) * 1000, 0);
  });

  it('is to begin again once you have left', () => {
    const { game, teleport, advance, cut } = begin();
    cut(3);
    expect(game.state.seal!.done).toBeGreaterThan(2);
    teleport(0, -26);
    advance(200);
    expect(game.state.seal).toBeNull();
    expect(game.state.flags.tombUnsealed).toBe(false);
  });
});
