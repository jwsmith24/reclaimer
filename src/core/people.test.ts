import { beforeEach, describe, expect, it } from 'vitest';
import { isWorking, livesHere, nearestInteraction, newsOf, nextTalk, turnsIn } from './interact';
import { Game } from './game';
import { readSave } from './save';
import type { EnemyEntity, GameEvent, PlayerEntity, StructureEntity } from './types';
import { dist } from './world';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const go = (x: number, z: number) => {
  p().pos = { x, z };
};
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
  events.push(...game.drainEvents());
};
const settle = () => game.handle({ type: 'debug', entityId: p().id, action: { kind: 'settle' } });
const talkTo = (id: string) => {
  game.handle({ type: 'interact', entityId: p().id, targetId: id });
  run(0.1);
  // One with a trade asks what you came for first.
  const asked = events.at(-1);
  if (asked?.type === 'openPanel' && !asked.talk) game.handle({ type: 'chat', entityId: p().id, targetId: id });
  run(0.1);
  const last = events.filter((e) => e.type === 'openPanel').at(-1);
  return last?.type === 'openPanel' ? last.talk : undefined;
};
beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
});

describe('people of the outpost', () => {
  it('has everybody there from the start but the corporal, who leaves', () => {
    const here = () => game.cfg.people.map((x) => x.id).filter((id) => livesHere(id, game.state));
    expect(here()).toEqual(game.cfg.people.map((x) => x.id));
    for (const id of here()) expect(game.world.inOutpost(game.state.entities[id].pos), id).toBe(true);
    // None of them has work to give yet, only the corporal.
    const news = (id: string) => newsOf(game.cfg.people.find((x) => x.id === id)!, game.state);
    expect(here().filter((id) => news(id) === 'quest')).toEqual(['wick']);
    expect(news('anna')).toBe('talk');
    game.state.buildings.lumberYard.built = true;
    expect(news('anna')).toBe('quest');
  });

  it('has Edda from the start, who says what she needs for the lumber yard, and nothing more until it stands', () => {
    const { pos } = game.state.entities.edda;
    go(pos.x - 1, pos.z - 1);
    expect(talkTo('edda')).toBe('edda-intro');
    expect(talkTo('edda')).toMatch(/^\d+$/);
    p().bag[0] = { item: 'wood', count: 8 };
    expect(talkTo('edda')).toMatch(/^\d+$/);
    game.state.buildings.lumberYard.built = true;
    expect(talkTo('edda')).toBe('edda-smith');
  });

  it('leaves a building in ruins before there is somebody to use it, but lets you look', () => {
    const { pos } = game.state.entities['plot-forge'];
    Object.assign(game.state.stash, { plank: 10, ore: 15 });
    go(pos.x, pos.z + 3);
    game.drainEvents();
    game.handle({ type: 'interact', entityId: p().id, targetId: 'plot-forge' });
    expect(game.drainEvents()).toContainEqual(expect.objectContaining({ type: 'openPanel', panel: 'plot' }));
    game.handle({ type: 'build', entityId: p().id, building: 'forge' });
    expect(game.drainEvents()).toContainEqual(expect.objectContaining({ message: 'There is nobody here to work it' }));
    expect(game.state.buildings.forge.construction).toBeNull();
  });

  it('opens a ruin itself, whoever is about, and leaves the repairs out of talking to them', () => {
    const { pos } = game.state.entities['plot-lumberYard'];
    game.state.told.push('edda-intro');
    const opens = (targetId: string) => {
      game.drainEvents();
      game.handle({ type: 'interact', entityId: p().id, targetId });
      return game.drainEvents().find((e) => e.type === 'openPanel');
    };
    go(pos.x, pos.z + 3);
    expect(opens('plot-lumberYard')).toMatchObject({ panel: 'plot', structureId: 'plot-lumberYard' });
    const edda = game.state.entities.edda.pos;
    go(edda.x + 1, edda.z + 1);
    // She has no work to be asked for yet, so there is only talk.
    expect(opens('edda')).toHaveProperty('talk');
  });

  it('puts handing in a quest before anything else there is to say or order', () => {
    settle();
    Object.assign(game.state.buildings.forge, { built: true });
    game.state.told.push('joss-cart');
    game.state.flags.cartFound = true;
    const joss = game.cfg.people.find((x) => x.id === 'joss')!;
    const next = () => nextTalk(joss, game.state);
    expect(turnsIn(next(), game.state)).toBe(false);
    game.state.told.push('joss-forge', 'joss-pelts');
    game.state.quests.find((q) => q.id === 'pelts')!.status = 'active';
    game.state.stash.pelt = 5;
    // Something else to say as well, which would otherwise come first
    game.state.told.splice(game.state.told.indexOf('joss-forge'), 1);
    expect(next()?.id).toBe('joss-jerkin');
    expect(turnsIn(next(), game.state)).toBe(true);
    const { pos } = game.state.entities.joss;
    go(pos.x + 1, pos.z + 1);
    game.drainEvents();
    game.handle({ type: 'interact', entityId: p().id, targetId: 'joss' });
    const events = game.drainEvents();
    expect(events.find((e) => e.type === 'openPanel')).toMatchObject({ panel: 'person', talk: 'joss-jerkin' });
    expect(events).toContainEqual({ type: 'turnedIn', personId: 'joss' });
    expect(turnsIn(next(), game.state)).toBe(false);
  });

  it('makes a workshop and the one who works it a single thing to use, which asks what you came for', () => {
    game.state.told.push('joss-cart');
    game.state.flags.cartFound = true;
    go(0, 70);
    run(1.5);
    game.state.buildings.forge.built = true;
    run(0.1);
    const forge = game.state.entities['plot-forge'].pos;
    for (const [dx, dz] of [[0, 3], [-3, 2], [4.2, 2.9]]) {
      go(forge.x + dx, forge.z + dz);
      events = [];
      game.handle({ type: 'interact', entityId: p().id });
      run(0.1);
      const [opened] = events.filter((e) => e.type === 'openPanel');
      expect(opened).toMatchObject({ panel: 'person', structureId: 'joss' });
      expect(opened).not.toHaveProperty('talk');
    }
    // Asking is not hearing him out.
    expect(game.state.told).toEqual(['joss-cart']);
    // What he makes can be had from wherever he is standing.
    game.state.stash.ore = 10;
    const { pos } = game.state.entities.joss;
    go(pos.x + 1, pos.z + 1);
    game.handle({ type: 'workOrder', entityId: p().id, building: 'forge', output: 'ironBlade', count: 1 });
    expect(game.state.buildings.forge.queue).toHaveLength(1);
  });

  it('repairs nothing without the carpenter', () => {
    game.cfg.people.find((w) => w.id === 'edda')!.leaves = {};
    game.state.told.push('joss-cart');
    game.state.flags.cartFound = true;
    go(0, 70);
    run(1.5);
    const { pos } = game.state.entities['plot-forge'];
    Object.assign(game.state.stash, { plank: 10, ore: 15 });
    go(pos.x, pos.z + 3);
    game.handle({ type: 'build', entityId: p().id, building: 'forge' });
    expect(game.drainEvents()).toContainEqual(expect.objectContaining({ message: 'There is nobody here to repair it' }));
    expect(game.state.buildings.forge.construction).toBeNull();
  });

  it('sends the miners and the woodcutters off to work once there is some, while nobody is looking', () => {
    const { tam } = game.state.entities;
    const spot = { ...tam.pos };
    game.state.told.push('pell-done');
    go(spot.x + 2, spot.z);
    run(3);
    expect(game.state.entities.tam.pos).toEqual(spot);
    go(0, 60);
    run(1.5);
    const { work } = game.cfg.people.find((x) => x.id === 'tam')!;
    expect(game.state.entities.tam.pos).toEqual({ x: work!.x, z: work!.z });
    expect(isWorking('hob', game.state)).toBe(true);
    expect(isWorking('garrick', game.state)).toBe(false);
    events = [];
    go(work!.x + 3, work!.z - 8);
    run(2);
    expect(events.filter((e) => e.type === 'notice' && /Hammering from the mine/.test(e.message)).length).toBeGreaterThan(0);
    // A save finds them where they are.
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    const next = new Game({ clock: () => now });
    next.load(save);
    expect(isWorking('tam', next.state)).toBe(true);
    expect(isWorking('garrick', next.state)).toBe(false);
  });

  it('has Anna ask for company once there is a roof up', () => {
    const quest = () => game.state.quests.find((q) => q.id === 'escort')?.status;
    go(-4.4, -8.6);
    expect(talkTo('anna')).toBe('anna-intro');
    expect(talkTo('anna')).toMatch(/^\d$/);
    expect(quest()).toBe('offered');
    game.state.buildings.lumberYard.built = true;
    expect(talkTo('anna')).toBe('anna-crypt');
    expect(quest()).toBe('active');
    expect(talkTo('anna')).toMatch(/^\d$/);
    // The station has to wait until she has seen the amulet.
    Object.assign(game.state.stash, { wood: 50, plank: 50 });
    game.handle({ type: 'build', entityId: p().id, building: 'study' });
    expect(game.state.buildings.study.construction).toBeNull();
    game.state.flags.amuletFound = true;
    expect(talkTo('anna')).toBe('anna-back');
    // Nor is there anything to see there until the rest is done.
    const plot = () => game.state.entities['plot-study'] as StructureEntity;
    run(0.1);
    expect(plot().spent).toBe(true);
    game.state.buildings.forge.built = true;
    run(0.1);
    expect(plot().spent).toBe(false);
    game.handle({ type: 'build', entityId: p().id, building: 'study' });
    run(31);
    expect(quest()).toBe('done');
    expect(game.state.entities.anna.pos).toEqual({ x: -11.9, z: -12.62 });
    go(-11.9, -10.5);
    expect(talkTo('anna')).toBe('anna-station');
    const small = [talkTo('anna'), talkTo('anna'), talkTo('anna'), talkTo('anna')];
    expect(new Set(small).size).toBeGreaterThan(1);
  });

  it('has Joss make the first jerkin of five pelts, and more leather after that', () => {
    settle();
    game.state.told.push('joss-cart');
    game.state.flags.cartFound = true;
    const { pos } = game.state.entities.joss;
    go(pos.x + 1, pos.z + 1);
    game.state.buildings.forge.built = true;
    const order = () => game.handle({ type: 'workOrder', entityId: p().id, building: 'forge', output: 'wolfhideHelmet', count: 1 });
    expect(talkTo('joss')).toBe('joss-forge');
    expect(talkTo('joss')).toBe('joss-pelts');
    expect(game.state.quests.find((q) => q.id === 'pelts')?.status).toBe('active');
    game.state.stash.pelt = 4;
    expect(talkTo('joss')).not.toBe('joss-jerkin');
    order();
    expect(game.state.buildings.forge.queue).toHaveLength(0);
    p().bag[0] = { item: 'pelt', count: 4 };
    while (talkTo('joss') !== 'joss-jerkin');
    run(0.1);
    expect(p().equipment.chest).toBe('wolfhideJerkin');
    expect(game.state.stash.pelt).toBe(3);
    expect(game.state.quests.find((q) => q.id === 'pelts')?.status).toBe('done');
    order();
    expect(game.state.buildings.forge.queue).toHaveLength(1);
  });

  it('builds and makes nothing without the one who works there', () => {
    Object.assign(game.state.stash, { wood: 50, plank: 50, ore: 50, pelt: 50 });
    const plot = game.state.entities['plot-forge'].pos;
    go(plot.x, plot.z + 3);
    const errors = () => events.flatMap((e) => (e.type === 'error' ? [e.message] : []));
    game.handle({ type: 'build', entityId: p().id, building: 'forge' });
    run(0.1);
    expect(game.state.buildings.forge.construction).toBeNull();
    // As in a save from before there were smiths
    game.state.buildings.forge.built = true;
    game.handle({ type: 'workOrder', entityId: p().id, building: 'forge', output: 'ironBlade', count: 1 });
    run(0.1);
    expect(game.state.buildings.forge.queue).toEqual([]);
    expect(errors()).toEqual(['There is nobody here to work it', 'There is nobody here to work it']);
    settle();
    game.handle({ type: 'workOrder', entityId: p().id, building: 'forge', output: 'ironBlade', count: 1 });
    expect(game.state.buildings.forge.queue).toHaveLength(1);
  });

  it('keeps who has come and what they have been told', () => {
    settle();
    go(-4.4, -8.6);
    talkTo('anna');
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    const next = new Game();
    next.load(save);
    expect(next.state.told).toEqual(['anna-intro']);
    expect(next.state.entities.anna).toBeDefined();
    expect(next.world.people).toHaveLength(next.cfg.people.length);
  });

  it('reads saves from before there was anybody, and ignores strangers', () => {
    const old = JSON.parse(JSON.stringify(game.save()));
    delete old.told;
    delete old.people;
    expect(readSave(old, game.cfg)).toMatchObject({ told: [], people: [] });
    expect(readSave({ ...old, told: ['x', 3], people: ['wolf', 'bess'] }, game.cfg)).toMatchObject({ told: [], people: ['bess'] });
  });

  it('reads saves from when Anna had lost a sister, and a tannery', () => {
    settle();
    const old = JSON.parse(JSON.stringify(game.save()));
    old.quests = [{ id: 'crypt', status: 'active', have: [1, 1, 0, 0, 0, 0, 0] }];
    old.told = ['anna-hello', 'anna-ask'];
    old.cluesFound = ['clue-camp'];
    delete old.flags.leatherwork;
    delete old.escorting;
    delete old.buildings.study;
    old.buildings.lumberYard.built = true;
    old.buildings.tannery = { built: true, construction: null, queue: [{ output: 'wolfhideHelmet', endsAt: now }], ready: ['wolfhideJerkin'] };
    const save = readSave(old, game.cfg);
    if (typeof save === 'string') throw new Error(save);
    game.load(save);
    run(0.2);
    expect(game.state.flags.leatherwork).toBe(true);
    expect(game.state.buildings.study.built).toBe(false);
    expect(game.state.buildings.forge.ready).toEqual(['wolfhideJerkin', 'wolfhideHelmet']);
    expect(game.state.cluesFound).toEqual([]);
    go(-4.4, -8.6);
    expect(talkTo('anna')).toBe('anna-intro');
    talkTo('anna');
    game.handle({ type: 'escort', entityId: p().id, who: 'anna', come: true });
    expect(game.state.entities.anna).toMatchObject({ escort: { following: true } });
  });

  it('lets nobody miss a move by waking at the outpost', () => {
    game.state.told.push('edda-milldone');
    go(-6, -6);
    run(2);
    expect(isWorking('garrick', game.state)).toBe(false);
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'base' } });
    run(0.2);
    expect(isWorking('garrick', game.state)).toBe(true);
  });

  it('puts everybody where they can be reached, and nowhere in the way', () => {
    settle();
    for (const who of game.cfg.people) {
      go(who.x + Math.sin(who.yaw - 1.6), who.z + Math.cos(who.yaw - 1.6));
      expect(nearestInteraction(game.state, game.world, game.cfg, p().id, p().pos), who.id).toMatchObject({ entity: { id: who.id } });
      for (const t of who.talks) for (const need of t.when?.told ?? []) expect(game.cfg.people.flatMap((x) => x.talks.map((y) => y.id))).toContain(need);
      // Something to say, both before and after they have gone to work
      const always = (t: { when?: object }, only?: 'idle' | 'working') => !t.when || (!!only && Object.keys(t.when).join() === only);
      for (const only of ['idle', 'working'] as const) expect(who.smallTalk.some((t) => always(t, only)), who.id).toBe(true);
    }
  });
});

describe('the stolen cart', () => {
  it('is a fair walk from the gate, and out of the way of everything else that bites', () => {
    const { cart } = game.cfg.zone;
    expect(dist(cart, { x: 0, z: 0 })).toBeGreaterThan(90);
    const others = Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy');
    for (const from of [cart, ...cart.goblins.map((g) => g.from)])
      for (const e of others) expect(dist(from, e.pos)).toBeGreaterThan(e.enemyType === 'wolf' ? 15 : 12);
  });

  const goblins = () => game.cfg.zone.cart.goblins.map((g) => game.state.entities[g.id] as EnemyEntity);
  const wreck = () => game.state.entities['cart-wreck'] as StructureEntity;
  const search = () => {
    const { cart } = game.cfg.zone;
    go(cart.x - 1.6, cart.z - 1);
    run(0.2);
    game.handle({ type: 'interact', entityId: p().id, targetId: 'cart-wreck' });
    run(0.2);
  };
  const ambush = () => {
    const { cart } = game.cfg.zone;
    go(cart.x - 14, cart.z - 2);
    run(1);
    expect(goblins().filter(Boolean)).toHaveLength(0);
    go(cart.x - 9, cart.z - 2);
    run(0.1);
  };
  const strike = (g: EnemyEntity, n: number) => (game as unknown as { damageEnemy(p: PlayerEntity, e: EnemyEntity, n: number, a: null, auto: boolean): void }).damageEnemy(p(), g, n, null, true);

  it('leaves a trail from where they stopped, well away from the gate, to the cart, with things to find in easy reach of it', () => {
    const { cart } = game.cfg.zone;
    const way = cart.ruts.map(([x, z]) => ({ x, z }));
    expect(dist(way[0], cart.clues[0])).toBeLessThan(3);
    expect(dist(way[0], { x: 0, z: 0 })).toBeGreaterThan(50);
    expect(dist(way.at(-1)!, cart)).toBeLessThan(4);
    for (let i = 1; i < way.length; i++)
      for (let k = 0; k <= 1; k += 0.05) {
        const at = { x: way[i - 1].x + (way[i].x - way[i - 1].x) * k, z: way[i - 1].z + (way[i].z - way[i - 1].z) * k };
        expect(game.world.trees.every((t) => dist(t, at) > 1.6)).toBe(true);
      }
    const trail = cart.clues.slice(0, 3);
    trail.forEach((c, i) => {
      expect(game.world.toRuts(c)).toBeLessThan(2.2);
      go(c.x + 1, c.z);
      game.handle({ type: 'interact', entityId: p().id, targetId: c.id });
      expect(game.drainEvents()).toContainEqual(expect.objectContaining({ message: `Clue found (${i + 1} of 4).` }));
    });
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    expect(typeof save === 'object' && save.cluesFound).toEqual(trail.map((c) => c.id));
  });

  it('is guarded, and gives nothing away until the guards are dead', () => {
    expect(wreck().spent).toBeFalsy();
    run(0.1);
    expect(wreck().spent).toBe(true);
    ambush();
    expect(goblins()).toHaveLength(2);
    expect(goblins().every((g) => g.targetId === p().id)).toBe(true);
    search();
    expect(game.state.flags.cartFound).toBe(false);
    for (const g of goblins()) strike(g, 999);
    search();
    expect(game.state.flags.cartFound).toBe(true);
    expect(goblins().every((g) => g.respawnAt === null)).toBe(true);
  });

  it('has to be found before there can be a forge, and leads on to the castle over the ridge', () => {
    const meet = (id: string) => {
      const { pos } = game.state.entities[id];
      go(pos.x + 1, pos.z + 0.6);
      return talkTo(id);
    };
    expect(meet('joss')).toBe('joss-hello');
    expect(meet('pell')).toBe('pell-hello');
    expect(meet('pell')).not.toBe('pell-ridge');
    const build = () => {
      const { pos } = game.state.entities['plot-forge'];
      Object.assign(game.state.stash, { plank: 10, ore: 15 });
      go(pos.x, pos.z + 3);
      game.handle({ type: 'build', entityId: p().id, building: 'forge' });
      return !!game.state.buildings.forge.construction;
    };
    expect(build()).toBe(false);
    ambush();
    for (const g of goblins()) strike(g, 999);
    search();
    expect(meet('joss')).toBe('joss-cart');
    expect(build()).toBe(true);
    expect(meet('pell')).toBe('pell-ridge');
    expect(game.state.quests.find((q) => q.id === 'ridge')?.status).toBe('active');
    expect(meet('anna')).toBe('anna-tower');
  });

  const reload = (change = (s: Record<string, unknown>) => s) => {
    const save = readSave(change(JSON.parse(JSON.stringify(game.save()))), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    game = new Game({ clock: () => now, seed: 1 });
    game.load(save);
    run(0.2);
  };

  it('is as it was after a save, at every stage', () => {
    reload();
    expect(wreck().spent).toBe(true);
    ambush();
    strike(goblins()[1], 999);
    reload();
    expect(goblins().map((g) => g.state === 'dead')).toEqual([false, true]);
    strike(goblins()[0], 999);
    reload();
    search();
    reload();
    expect(game.state.flags.cartFound).toBe(true);
    expect(wreck().spent).toBeFalsy();
  });

  it('counts as found in a save from when the smith was the one to be found, if he had been', () => {
    const old = (found: boolean) => (s: Record<string, unknown>) => ({
      ...s,
      version: 1,
      flags: { cartAmbushed: true, smithSaved: found },
      told: found ? ['edda-intro', 'edda-hello', 'joss-saved'] : ['edda-intro', 'edda-hello'],
      people: ['edda'],
      quests: [{ id: 'charter', status: 'active', have: [1, 8, 1, 1, found ? 1 : 0, 0, 0] }],
    });
    const have = () => game.state.quests.find((q) => q.id === 'charter')!.steps.map((s) => s.have);
    game.state.buildings.lumberYard.built = true;
    reload(old(true));
    expect(game.state.flags.cartFound).toBe(true);
    expect(game.state.told).toEqual(['edda-intro', 'joss-cart', 'wick-charter']);
    expect(have()).toEqual([1, 1, 1, 1, 0, 0]);
    reload(old(false));
    expect(game.state.flags).toMatchObject({ cartFound: false, cartAmbushed: false });
    expect(have()).toEqual([1, 1, 0, 0, 0, 0]);
    expect(livesHere('joss', game.state)).toBe(true);
  });
});
