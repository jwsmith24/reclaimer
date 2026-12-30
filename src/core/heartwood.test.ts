import { beforeEach, describe, expect, it } from 'vitest';
import { Game, treeKey } from './game';
import { nearestInteraction, salvageOf } from './interact';
import { readSave } from './save';
import { bestAxe, bestPick, blowsFor, extraYield, levelFor, madeAtOnce, MAX_LEVEL, perksOf } from './skills';
import { SKILLS, type GameEvent, type Material, type NodeEntity, type PlayerEntity, type StructureEntity } from './types';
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
const told = (type: GameEvent['type']) => events.filter((e) => e.type === type);
const errors = () => events.flatMap((e) => (e.type === 'error' ? [e.message] : []));
const beside = (at: { x: number; z: number }) => (p().pos = { x: at.x + 1.6, z: at.z });
const debug = (kind: 'buildCamp') => game.handle({ type: 'debug', entityId: p().id, action: { kind } });
const node = (type: string) => Object.values(game.state.entities).find((e): e is NodeEntity => e.type === 'node' && e.nodeType === type)!;
const work = (n: NodeEntity) => {
  beside(n.pos);
  game.handle({ type: 'interact', entityId: p().id, targetId: n.id });
};
const reopened = () => {
  const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
  if (typeof save === 'string') throw new Error(save);
  const g = new Game({ clock: () => now, seed: 1 });
  g.load(save);
  return g;
};

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') delete game.state.entities[e.id];
  events = [];
});

describe('arriving', () => {
  it('is through the gate, with next to nothing', () => {
    expect(dist(p().pos, game.cfg.zone.gate)).toBeCloseTo(game.cfg.zone.gate.out);
    expect(game.world.resolve(p().pos, game.cfg.player.radius)).toEqual(p().pos);
    expect(p().bag.every((s) => !s)).toBe(true);
    expect(p().equipment.mainHand).toBe('wornBlade');
    for (const id of ['tent', 'stash', 'workbench', 'forge', 'map']) expect(thing(id).unbuilt, id).toBe(true);
  });

  it('can walk where nothing has been built yet', () => {
    const { x, z } = thing('stash').pos;
    expect(game.world.resolve({ x, z }, 0.4)).toEqual({ x, z });
    debug('buildCamp');
    expect(game.world.resolve({ x, z }, 0.4)).not.toEqual({ x, z });
  });
});

describe('putting up the camp', () => {
  const camp = () => {
    beside(thing('campfire').pos);
    game.handle({ type: 'interact', entityId: p().id });
    run(2);
    game.drainEvents();
  };
  const build = (id: string) => {
    beside(thing(id).pos);
    game.handle({ type: 'build', entityId: p().id, structureId: id });
  };

  it('takes materials and a while, and nothing if it is broken off', () => {
    camp();
    beside(thing('forge').pos);
    game.handle({ type: 'interact', entityId: p().id, targetId: 'forge' });
    build('forge');
    run();
    expect(told('openPanel')).toEqual([expect.objectContaining({ panel: 'site', structureId: 'forge' })]);
    expect(errors()).toContain('Not enough materials');
    p().bag[0] = { item: 'wood', count: 10 };
    p().bag[1] = { item: 'ore', count: 8 };
    build('forge');
    run(1);
    game.handle({ type: 'cancel', entityId: p().id });
    run(4);
    expect(thing('forge').unbuilt).toBe(true);
    expect(p().bag[0]!.count).toBe(10);
    build('forge');
    run(4);
    expect(thing('forge').unbuilt).toBe(false);
    expect(p().bag[0]!.count).toBe(4);
    expect(told('built')).toHaveLength(1);
  });

  it('is where you wake once it is up', () => {
    const die = () => (game as unknown as { killPlayer(x: PlayerEntity): void }).killPlayer(p());
    die();
    expect(dist(p().pos, game.cfg.zone.gate)).toBeCloseTo(game.cfg.zone.gate.out);
    camp();
    p().pos = { x: 0, z: 40 };
    die();
    expect(p().pos).toMatchObject(game.cfg.zone.respawnPoint);
  });

  it('is still there after a save, and so is what has been learned and sent', () => {
    debug('buildCamp');
    game.state.sent = { heartwood: 5 };
    p().xp.mining = 77;
    p().made = ['ironAxe'];
    const again = reopened();
    expect((again.state.entities.forge as StructureEntity).unbuilt).toBe(false);
    // Only the crate from the mage, which has not been sent.
    expect([...again.world.missing]).toEqual(['parcel']);
    expect(again.state.sent).toMatchObject({ heartwood: 5 });
    expect(again.state.entities[again.state.playerId]).toMatchObject({ xp: { mining: 77 }, made: ['ironAxe'] });
  });
});

describe('chopping and mining', () => {
  it('goes a blow at a time, and what is cut stays cut', () => {
    const tree = node('tree');
    work(tree);
    run(2);
    const first = told('blow').length;
    expect(first).toBe(2);
    game.handle({ type: 'cancel', entityId: p().id });
    work(tree);
    run(6);
    expect(told('blow')).toHaveLength(game.cfg.nodes.tree.blows![1]);
    expect(told('felled')).toEqual([expect.objectContaining({ targetId: tree.id, wood: true })]);
    expect(tree.readyAt).toBeGreaterThan(now);
    expect(game.state.struck[tree.id]).toBeUndefined();
    expect(p().xp.woodcutting).toBe(game.cfg.nodes.tree.xp);
  });

  it('takes fewer with better tools alone, and never comes down to a swing or two', () => {
    const { rock, oldTree } = game.cfg.nodes;
    expect(blowsFor(p(), rock, game.cfg)).toBe(6);
    p().upgrades = ['ironPickaxe'];
    expect(blowsFor(p(), rock, game.cfg)).toBe(4);
    p().xp.mining = 1000;
    expect(blowsFor(p(), rock, game.cfg)).toBe(4);
    p().bag[0] = { item: 'ironAxe', count: 1 };
    expect(blowsFor(p(), oldTree, game.cfg)).toBe(9);
    p().bag[1] = { item: 'heartwoodAxe', count: 1 };
    expect(blowsFor(p(), oldTree, game.cfg)).toBe(7);
    for (const n of Object.values(game.cfg.nodes)) for (const swings of Object.values(n.blows ?? {})) expect(swings, n.name).toBeGreaterThanOrEqual(3);
  });

  it('can turn up twice as much', () => {
    const wood = () => p().bag.find((s) => s?.item === 'wood')?.count ?? 0;
    Object.assign(game.cfg.nodes.tree, { yieldMin: 3, yieldMax: 3 });
    game.cfg.skills.skills.woodcutting.richFind = { levels: [1], each: 1 };
    work(node('tree'));
    run(6);
    expect(wood()).toBe(6);
    expect(told('notice')).toContainEqual(expect.objectContaining({ message: 'Windfall! Double wood.' }));
  });

  it('lets a lucky swing count twice, once you have the knack', () => {
    const tree = node('tree');
    game.cfg.skills.skills.woodcutting.luckySwing = { levels: [1], each: 1 };
    work(tree);
    run(6);
    const blows = told('blow') as Extract<GameEvent, { type: 'blow' }>[];
    expect(blows.map((b) => [b.left, b.lucky])).toEqual([[4, true], [2, true], [0, true]]);
    expect(told('felled')).toHaveLength(1);
  });

  it('teaches, up to the last level and no further', () => {
    const { xpForLevel } = game.cfg.skills;
    expect(xpForLevel).toEqual([...xpForLevel].sort((a, b) => a - b));
    expect(levelFor(0, game.cfg)).toBe(1);
    expect(levelFor(1e9, game.cfg)).toBe(MAX_LEVEL(game.cfg));
    p().xp.mining = xpForLevel[1] - 1;
    work(node('rock'));
    run(6);
    expect(told('skillUp')).toEqual([expect.objectContaining({ skill: 'mining', level: 2 })]);
  });
});

describe('making things', () => {
  const make = (output: 'ironAxe' | 'ironBlade' | 'darkIronBlade') => {
    game.handle({ type: 'order', entityId: p().id, shop: 'forge', output });
    run(2.6);
  };
  beforeEach(() => {
    debug('buildCamp');
    beside({ x: thing('forge').pos.x - 3.4, z: thing('forge').pos.z });
    Object.assign(game.state.stash, { ore: 90, wood: 90, heartwood: 9, darkIron: 9 });
    game.drainEvents();
  });

  it('is done with a hammer, and teaches twice as much the first time', () => {
    const { xp } = game.cfg.shops.forge.makes.find((w) => w.output === 'ironAxe')!;
    make('ironAxe');
    expect(told('blow').length).toBe(3);
    expect(p().bag).toContainEqual({ item: 'ironAxe', count: 1 });
    expect(p().xp.smithing).toBe(xp * 2);
    make('ironAxe');
    expect(p().xp.smithing).toBe(xp * 3);
  });

  it('has somewhere to stand for it, clear and in reach', () => {
    for (const { id, work } of game.cfg.zone.structures.filter((s) => s.structure === 'shop')) {
      expect(game.world.resolve(work!.stand, game.cfg.player.radius), id).toEqual(work!.stand);
      p().pos = { ...work!.stand };
      expect(nearestInteraction(game.state, game.world, game.cfg, p().id, p().pos)).toMatchObject({ entity: { id } });
    }
  });

  it('has to be learned', () => {
    make('ironBlade');
    expect(errors()).toEqual(['Requires Smithing 2']);
    p().xp.smithing = 30;
    make('ironBlade');
    expect(p().bag).toContainEqual({ item: 'ironBlade', count: 1 });
  });

  it('can be broken off, and costs nothing then', () => {
    game.handle({ type: 'order', entityId: p().id, shop: 'forge', output: 'ironAxe' });
    run(1);
    game.handle({ type: 'cancel', entityId: p().id });
    run(3);
    expect(game.state.stash.ore).toBe(90);
    expect(told('made')).toHaveLength(0);
  });

  it('can do more with the hammer from the mage', () => {
    p().xp.smithing = 1000;
    make('darkIronBlade');
    expect(told('made')).toHaveLength(0);
    make('ironAxe');
    const before = told('blow').length;
    game.state.flags.orderFilled = true;
    make('darkIronBlade');
    expect(told('made').at(-1)).toMatchObject({ item: 'darkIronBlade' });
    expect(told('blow').length - before).toBe(before - 1);
    for (const item of ['darkIronBlade', 'darkIronAxe'] as const) expect(salvageOf(item, game.cfg)?.at).toBe('forge');
  });

  it('sometimes uses up nothing, and gives more arrows, with practice', () => {
    game.cfg.skills.skills.smithing.thrift = { levels: [1], each: 1 };
    make('ironAxe');
    expect(p().bag).toContainEqual({ item: 'ironAxe', count: 1 });
    expect(game.state.stash).toMatchObject({ ore: 90, wood: 90 });
    const arrows = game.cfg.shops.workbench.makes.find((w) => w.output === 'arrow')!;
    expect(madeAtOnce(p(), 'crafting', arrows, game.cfg)).toBe(arrows.count);
    p().xp.crafting = 1000;
    expect(madeAtOnce(p(), 'crafting', arrows, game.cfg)).toBe(arrows.count! + 15);
  });

  it('brings something at every level of every skill', () => {
    const says = perksOf('woodcutting', game.cfg).map((x) => `${x.name}: ${x.text}`);
    expect(says).toContain('Lucky Swing IV: 40% chance for a swing to count twice');
    expect(says).toContain('Windfall I: 15% chance for a tree to give double wood');
    expect(says).toContain('Big Haul II: +2 wood from every tree');
    expect(says).toContain('Clean Cut: +1 heartwood from every heartwood pine');
    for (const skill of SKILLS) expect([...new Set(perksOf(skill, game.cfg).map((x) => x.level))], skill).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('asks for no level that can’t be reached', () => {
    for (const shop of Object.values(game.cfg.shops)) {
      expect(SKILLS).toContain(shop.skill);
      for (const w of shop.makes) expect(w.level ?? 1).toBeLessThanOrEqual(MAX_LEVEL(game.cfg));
    }
  });
});

describe('heartwood', () => {
  const pines = () => game.world.trees.flatMap((t, i) => (t.heart ? [{ ...t, i }] : []));
  const fell = (i: number) => {
    beside(game.world.trees[i]);
    game.handle({ type: 'interact', entityId: p().id, treeIndex: i });
  };

  it('is far from camp, and there is enough of it for the order', () => {
    const { count } = game.cfg.zone.order.lines.find((l) => l.material === 'heartwood')!;
    expect(pines().length * game.cfg.nodes.heartPine.yieldMin).toBeGreaterThan(count);
    for (const t of pines()) expect(t.z).toBeGreaterThan(70);
  });

  it('needs an iron axe, and stacks like any other wood', () => {
    const { i } = pines()[0];
    fell(i);
    run();
    expect(p().cast).toBeNull();
    p().bag[0] = { item: 'ironAxe', count: 1 };
    fell(i);
    run(9);
    expect(p().bag[1]).toEqual({ item: 'heartwood', count: 2 });
    expect(game.state.felledTrees[i]).toBeGreaterThan(now);
    expect(game.state.struck[treeKey(i)]).toBeUndefined();
    game.state.felledTrees = {};
    fell(i);
    run(9);
    expect(p().bag.slice(1, 3)).toEqual([{ item: 'heartwood', count: 4 }, null]);
    expect(extraYield({ ...p(), xp: { ...p().xp, woodcutting: 1000 } }, game.cfg.nodes.heartPine, game.cfg)).toBe(1);
  });

  const openCrate = () => {
    beside(game.cfg.zone.order.parcel);
    game.handle({ type: 'interact', entityId: p().id, targetId: 'parcel' });
    run(2);
  };

  it('goes to the mage by the crate, never more than was asked for, and brings a hammer', () => {
    debug('buildCamp');
    const { material: m, count } = game.cfg.zone.order.lines.find((l) => l.material === 'heartwood')!;
    p().bag[0] = { item: m, count: 2 };
    game.handle({ type: 'send', entityId: p().id, material: m, count: 2 });
    p().pos = { x: 0, z: 40 };
    game.handle({ type: 'send', entityId: p().id, material: m, count: 2 });
    expect(game.state.sent[m] ?? 0).toBeLessThanOrEqual(2);
    beside(thing('crate').pos);
    game.state.sent = { [m]: 2 };
    p().bag[0] = { item: m, count: 2 };
    game.state.stash[m] = 20;
    game.handle({ type: 'send', entityId: p().id, material: m, count: -3 });
    game.handle({ type: 'send', entityId: p().id, material: m, count: 4 });
    expect(game.state.sent[m]).toBe(6);
    expect(p().bag[0]).toBeNull();
    expect(game.state.stash[m]).toBe(18);
    expect(game.state.flags.orderFilled).toBe(false);
    game.handle({ type: 'send', entityId: p().id, material: m, count: 99 });
    game.handle({ type: 'send', entityId: p().id, material: m, count: 99 });
    run();
    expect(game.state.sent[m]).toBe(count);
    expect(game.state.stash[m]).toBe(20 - 2 - 6);
    expect(told('orderFilled')).toHaveLength(1);
    // Nothing is yours until the crate is open, even if you leave it for another day.
    expect(game.state.flags.orderFilled).toBe(false);
    expect(reopened().state).toMatchObject({ parcels: [m], entities: { parcel: { spent: false } } });
    openCrate();
    expect(game.state.flags.orderFilled).toBe(true);
    expect(told('parcelOpened')).toEqual([expect.objectContaining({ material: m, all: false })]);
    openCrate();
    expect(told('parcelOpened')).toHaveLength(1);
    expect(reopened().state).toMatchObject({ parcels: [], flags: { orderFilled: true }, entities: { parcel: { spent: true } } });
  });

  it('is one line of the order, with dark iron, which brings a bottomless pack, and redcaps, which bring the flask', () => {
    debug('buildCamp');
    beside(thing('crate').pos);
    const send = (material: Material) => game.handle({ type: 'send', entityId: p().id, material, count: 99 });
    Object.assign(game.state.stash, { heartwood: 20, darkIron: 20, wood: 5 });
    const slots = p().bag.length;
    send('wood');
    expect(game.state.stash.wood).toBe(5);
    send('darkIron');
    expect(p().upgrades).toEqual([]);
    send('heartwood');
    // Both are there, and open one after the other.
    openCrate();
    expect(p().upgrades).toEqual(['sturdyPack']);
    expect(p().bag).toHaveLength(slots + 3);
    expect(game.state.flags.orderFilled).toBe(false);
    openCrate();
    game.state.stash.redcap = 5;
    send('redcap');
    openCrate();
    expect(game.state.stash.redcap).toBe(2);
    expect(p().upgrades).toEqual(['sturdyPack', 'thirstyFlask']);
    expect(told('parcelOpened')).toEqual([
      expect.objectContaining({ material: 'darkIron', all: false }),
      expect.objectContaining({ material: 'heartwood', all: false }),
      expect.objectContaining({ material: 'redcap', all: true }),
    ]);
    expect((reopened().state.entities[p().id] as PlayerEntity).bag).toHaveLength(slots + 3);
  });
});

describe('dark iron', () => {
  it('is only in the mine, takes an iron pickaxe, and makes the best tools', () => {
    const { zone, nodes } = game.cfg;
    expect(zone.nodes.filter((n) => n.type === 'darkIron')).toEqual([]);
    expect(zone.mine.interior.nodes.filter((n) => n.type === 'darkIron').length).toBeGreaterThan(3);
    const vein = node('darkIron');
    work(vein);
    run();
    expect(errors()).toContain('You need an Iron Pickaxe to mine this');
    p().upgrades = ['ironPickaxe'];
    work(vein);
    run(11);
    expect(p().bag.find((s) => s?.item === 'darkIron')?.count).toBeGreaterThanOrEqual(nodes.darkIron.yieldMin);
    p().upgrades = ['ironPickaxe', 'darkIronPickaxe'];
    expect(bestPick(p(), game.cfg)).toBe('darkIronPickaxe');
    expect(blowsFor(p(), nodes.richOre, game.cfg)).toBeLessThan(nodes.richOre.blows![2]);
    p().bag[5] = { item: 'darkIronAxe', count: 1 };
    p().equipment.mainHand = 'ironAxe';
    expect(bestAxe(p(), game.cfg)).toBe('darkIronAxe');
    expect(blowsFor(p(), nodes.heartPine, game.cfg)).toBeLessThan(nodes.heartPine.blows![3]);
  });
});
