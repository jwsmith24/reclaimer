import { describe, expect, it } from 'vitest';
import { Game } from './game';
import type { EnemyEntity, GameEvent, PlayerEntity, StructureEntity } from './types';
import { direction, heading, yawTo } from './world';

const isPerson = (g: Game, id: string) => g.cfg.people.some((who) => who.id === id);

function setup() {
  let t = 1_000_000;
  const game = new Game({ clock: () => t, seed: 1 });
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
  const use = (targetId: string) => game.handle({ type: isPerson(game, targetId) ? 'chat' : 'interact', entityId: p().id, targetId });
  const enemy = (id: string) => game.state.entities[id] as EnemyEntity;
  const clearCrypt = () => {
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e.enemyType === 'zombie') e.state = 'dead';
  };
  /** Opens the tomb with nothing in the way. */
  const takeAmulet = () => {
    clearCrypt();
    const { tomb } = game.cfg.zone.crypt.interior;
    teleport(tomb.x, tomb.z - 3);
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

  it('every lead points the way it says', () => {
    const { game } = setup();
    const { zone, people } = game.cfg;
    const clues = zone.crypt.clues;
    for (const c of clues.filter((x) => x.leadsTo)) {
      const to = clues.find((x) => x.id === c.leadsTo)!;
      expect(direction(c, to)).toBe(c.heading);
      expect(`${c.text} ${c.quote}`).toContain(c.heading);
    }
    const text = people.flatMap((x) => x.talks).find((t) => t.id === 'anna-ask')!.text.join(' ');
    expect(text).toContain(`${direction(zone.areas[0], clues[0])} of your gate`);
  });
});

describe('the way to the crypt', () => {
  it('can be found without being told of it, and counts each clue once', () => {
    const { game, p, teleport, use } = setup();
    expect(game.state.quests.find((q) => q.id === 'crypt')!.status).toBe('offered');
    game.drainEvents();
    const camp = game.cfg.zone.crypt.clues[0];
    teleport(camp.x, camp.z - 2);
    use(camp.id);
    use(camp.id);
    const events = game.drainEvents();
    expect(game.state.cluesFound).toEqual([camp.id]);
    expect(events.filter((e) => e.type === 'openPanel' && e.panel === 'clue')).toHaveLength(2);
    expect(events.filter((e) => e.type === 'notice')).toHaveLength(1);
    expect(errors(events)).toEqual([]);
    expect(p().cast).toBeNull();
  });

  it('leaves every clue, door and spawn standing on open ground', () => {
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

  it('the tomb gives up its amulet once, and the lead is settled', () => {
    const { game, p, teleport, use, takeAmulet, advance } = setup();
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'settle' } });
    const { pos } = game.state.entities.anna;
    teleport(pos.x + 1, pos.z + 1);
    use('anna');
    use('anna');
    takeAmulet();
    const have = () => p().bag.filter((s) => s?.item === 'morvaneAmulet').length;
    expect(have()).toBe(1);
    expect(game.state.flags.amuletFound).toBe(true);
    // Anna still has to be told.
    expect(game.state.quests.find((q) => q.id === 'crypt')!.status).toBe('active');
    game.state.told.push('anna-maud');
    advance(100);
    expect(game.state.quests.find((q) => q.id === 'crypt')!.status).toBe('done');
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

  it('can not be scrapped', () => {
    const g = setup();
    wear(g);
    g.game.handle({ type: 'unequip', entityId: g.p().id, slot: 'neck' });
    const i = g.p().bag.findIndex((s) => s?.item === 'morvaneAmulet');
    const stash = g.game.state.entities['stash'].pos;
    g.teleport(stash.x, stash.z + 2);
    g.game.handle({ type: 'scrap', entityId: g.p().id, bagIndex: i, item: 'morvaneAmulet' });
    expect(g.p().bag[i]?.item).toBe('morvaneAmulet');
  });
});

describe('grave goods', () => {
  it('come only from the dead, and never as herbs', () => {
    const { types } = setup().game.cfg.enemies;
    expect(types.zombie.loot!.map((l) => l.item)).toEqual(['burialBuckle', 'burialSword']);
    for (const t of [types.wolf, types.goblin, types.spider, types.ogre]) for (const l of t.loot ?? []) expect(l.item).not.toMatch(/^burial/);
  });

  it('stack in the bag, are no use to wear or stash, and break down into iron at the stash', () => {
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
    const ore = game.state.stash.ore;
    send({ type: 'scrap', bagIndex: 0, item: 'burialBuckle' });
    send({ type: 'scrap', bagIndex: 1, item: 'burialSword' });
    expect(game.state.stash.ore - ore).toBe(5);
    expect(p().bag.every((x) => !x)).toBe(true);
  });
});
