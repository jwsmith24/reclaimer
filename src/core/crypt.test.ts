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
  const anna = () => game.state.entities.anna as StructureEntity;
  const ask = (come: boolean) => game.handle({ type: 'escort', entityId: p().id, who: 'anna', come });
  /** Hears Anna out, and has her come along. */
  const setOut = () => {
    if (!anna()) game.handle({ type: 'debug', entityId: p().id, action: { kind: 'settle' } });
    game.state.buildings.lumberYard.built = true;
    teleport(anna().pos.x + 1, anna().pos.z + 1);
    use('anna');
    use('anna');
    ask(true);
  };
  /** Opens the tomb with nothing in the way. */
  const takeAmulet = () => {
    clearCrypt();
    if (!anna()?.escort) setOut();
    const { tomb } = game.cfg.zone.crypt.interior;
    teleport(tomb.x, tomb.z - 3);
    anna().pos = { x: tomb.x, z: tomb.z - 5 };
    game.state.flags.tombUnsealed = true;
    use('crypt-tomb');
    advance(3200);
  };
  const cast = () => game.handle({ type: 'cast', entityId: p().id, ability: 'mercy' });
  /** Moves the clock without playing out the time between. */
  const skip = (ms: number) => (t += ms);
  return { game, advance, skip, p, teleport, use, enemy, clearCrypt, takeAmulet, cast, anna, ask, setOut, clock: () => t };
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
    const { clues } = zone.cart;
    for (const c of clues.filter((x) => x.leadsTo)) {
      const to = clues.find((x) => x.id === c.leadsTo)!;
      expect(direction(c, to)).toBe(c.heading);
      expect(c.text).toContain(c.heading);
    }
    const text = people.flatMap((x) => x.talks).find((t) => t.id === 'anna-crypt')!.text.join(' ');
    expect(text).toContain(`${direction(zone.areas[0], zone.crypt.door)} of your gate`);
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

  it('the tomb gives up its amulet once, and only with somebody there to read it', () => {
    const { game, p, clearCrypt, teleport, use, advance, takeAmulet } = setup();
    const have = () => p().bag.filter((s) => s?.item === 'morvaneAmulet').length;
    clearCrypt();
    const { tomb } = game.cfg.zone.crypt.interior;
    teleport(tomb.x, tomb.z - 3);
    game.drainEvents();
    use('crypt-tomb');
    expect(errors(game.drainEvents())[0]).toContain('Anna might');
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

describe('taking Anna there', () => {
  const walkTo = (s: ReturnType<typeof setup>, x: number, z: number) => {
    // As fast as the player runs
    for (let i = 0; i < 600; i++) {
      const { pos } = s.p();
      const d = Math.hypot(x - pos.x, z - pos.z);
      if (d < 0.1) return;
      const k = Math.min(1, 0.55 / d);
      s.p().pos = s.game.world.resolve({ x: pos.x + (x - pos.x) * k, z: pos.z + (z - pos.z) * k }, 0.5);
      s.advance(100);
    }
  };
  const gap = (s: ReturnType<typeof setup>) => Math.hypot(s.anna().pos.x - s.p().pos.x, s.anna().pos.z - s.p().pos.z);
  const quiet = (s: ReturnType<typeof setup>) => {
    for (const e of Object.values(s.game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', respawnAt: null });
  };

  it('she only comes once she has asked, and only when told to', () => {
    const s = setup();
    s.game.handle({ type: 'debug', entityId: s.p().id, action: { kind: 'settle' } });
    s.teleport(s.anna().pos.x + 1, s.anna().pos.z + 1);
    s.ask(true);
    expect(s.anna().escort).toBeUndefined();
    s.setOut();
    expect(s.anna().escort).toMatchObject({ following: true, down: false });
  });

  it('she keeps up all the way through the woods, and down the stairs', () => {
    const s = setup();
    quiet(s);
    s.setOut();
    let worst = 0;
    for (const [x, z] of [[0, -6], [0, 8], [30, 30], [55, 56], [67, 66]]) {
      walkTo(s, x, z);
      worst = Math.max(worst, gap(s));
    }
    expect(worst).toBeLessThan(6);
    s.advance(1500);
    expect(gap(s)).toBeLessThan(3.3);
    const step = () => s.game.state.quests.find((q) => q.id === 'escort')!.steps;
    expect(step()[0].have).toBe(1);
    s.use('crypt-door');
    s.advance(1600);
    expect(s.game.world.below(s.anna().pos)).toBe('crypt');
    expect(step()[1].have).toBe(1);
    walkTo(s, 300, 43);
    s.advance(1500);
    expect(gap(s)).toBeLessThan(3.3);
    const said = s.game.drainEvents().flatMap((e) => (e.type === 'said' ? [e.text] : []));
    expect(said).toHaveLength(6);
    s.teleport(300, 43.5);
    s.use('crypt-tomb');
    // She cuts through the seal, and more of the dead come for her while she does.
    const late = () => Object.values(s.game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.packId === 'seal');
    s.advance(3000);
    s.use('crypt-tomb');
    expect(s.p().cast).toBeNull();
    for (let i = 0; i < 14; i++) {
      s.advance(2000);
      for (const z of late()) if (z.pos.z > 38) Object.assign(z, { state: 'dead', respawnAt: null });
    }
    expect(late()).toHaveLength(3);
    expect(late().every((z) => z.state === 'dead')).toBe(true);
    expect(s.game.state.flags).toMatchObject({ tombUnsealed: true, amuletFound: false });
    expect(s.game.drainEvents().filter((e) => e.type === 'said')).toHaveLength(3);
    // The last push is yours.
    s.use('crypt-tomb');
    s.advance(3200);
    expect(s.game.state.flags.amuletFound).toBe(true);
    walkTo(s, 300, 5);
    s.use('crypt-exit');
    expect(s.game.world.below(s.anna().pos)).toBeNull();
    for (const [x, z] of [[55, 56], [30, 30], [0, 8], [0, -8]]) walkTo(s, x, z);
    // Home again, she goes back to where she lives and has something to say.
    s.advance(8000);
    expect(s.anna().escort).toBeUndefined();
    expect(s.anna().pos).toEqual({ x: -5.4, z: -9.6 });
    s.teleport(-4.4, -8.6);
    s.use('anna');
    expect(s.game.state.told).toContain('anna-back');
  });

  it('the dead go for her too, until you give them something better to do', () => {
    const s = setup();
    s.setOut();
    const z = s.enemy('zombie-0');
    s.teleport(z.pos.x - 9, z.pos.z);
    s.anna().pos = { x: z.pos.x - 3, z: z.pos.z };
    s.ask(false);
    s.advance(200);
    expect(z.targetId).toBe('anna');
    s.advance(6000);
    expect(s.anna().escort!.hp).toBeLessThan(100);
    (s.game as unknown as { damageEnemy(p: PlayerEntity, e: EnemyEntity, n: number, a: null, auto: boolean): void }).damageEnemy(s.p(), z, 1, null, true);
    expect(z.targetId).toBe(s.p().id);
  });

  it('knocked down, she can be helped up once it is quiet', () => {
    const s = setup();
    s.setOut();
    const z = s.enemy('zombie-0');
    s.teleport(z.pos.x - 8, z.pos.z);
    s.anna().pos = { x: z.pos.x - 2, z: z.pos.z };
    s.ask(false);
    s.anna().escort!.hp = 5;
    s.advance(6000);
    expect(s.anna().escort).toMatchObject({ down: true, hp: 0 });
    expect(z.targetId).toBe(s.p().id);
    s.p().hp = s.p().maxHp;
    s.teleport(s.anna().pos.x - 1.5, s.anna().pos.z);
    s.game.drainEvents();
    s.use('anna');
    expect(errors(s.game.drainEvents())).toContain('Not while something is trying to kill you');
    s.clearCrypt();
    z.targetId = null;
    s.game.handle({ type: 'interact', entityId: s.p().id });
    s.use('anna');
    s.game.handle({ type: 'interact', entityId: s.p().id, targetId: 'anna' });
    s.advance(2600);
    expect(s.anna().escort).toMatchObject({ down: false, following: true });
    expect(s.anna().escort!.hp).toBeGreaterThanOrEqual(50);
  });

  it('left behind, she goes home, and can be asked again', () => {
    const s = setup();
    quiet(s);
    s.setOut();
    walkTo(s, 0, 8);
    walkTo(s, 0, 20);
    s.ask(false);
    s.advance(500);
    const { pos } = s.anna();
    walkTo(s, 0, 40);
    expect(s.anna().pos).toEqual(pos);
    walkTo(s, 0, 95);
    expect(s.anna().escort).toBeUndefined();
    s.teleport(-4.4, -8.6);
    s.ask(true);
    expect(s.anna().escort?.following).toBe(true);
  });

  it('she is beside you again after dying, and after loading a save', () => {
    const s = setup();
    quiet(s);
    s.setOut();
    walkTo(s, 0, 8);
    walkTo(s, 0, 30);
    s.p().hp = 0;
    (s.game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(s.p());
    expect(gap(s)).toBeLessThan(3);
    walkTo(s, 0, 8);
    walkTo(s, 0, 30);
    s.game.load(s.game.save());
    expect(s.anna().escort?.following).toBe(true);
    expect(gap(s)).toBeLessThan(3);
  });
});
