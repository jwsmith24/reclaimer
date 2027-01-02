import { beforeEach, describe, expect, it } from 'vitest';
import { Game, treeKey } from './game';
import { nearestInteraction, salvageOf } from './interact';
import { readSave } from './save';
import { GREAT } from './story';
import { bestAxe, bestPick, blowsFor, extraYield, levelFor, MAX_LEVEL, perksOf } from './skills';
import { SKILLS, type GameEvent, type NodeEntity, type PlayerEntity, type StructureEntity } from './types';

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
const debug = (kind: 'buildShop') => game.handle({ type: 'debug', entityId: p().id, action: { kind } });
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

describe('the machines that come cold', () => {
  const build = (id: string) => {
    p().pos = { ...game.cfg.zone.structures.find((s) => s.id === id)!.work!.stand };
    game.handle({ type: 'build', entityId: p().id, structureId: id });
  };

  it('are in the way once they are out of the jar, and not before', () => {
    const [hearth] = game.cfg.zone.town.solid.filter((b) => b.of === 'forge');
    const { x, z } = { x: (hearth.minX + hearth.maxX) / 2, z: (hearth.minZ + hearth.maxZ) / 2 };
    expect(thing('forge').unbuilt).toBe(true);
    expect(game.world.resolve({ x, z }, 0.4)).not.toEqual({ x, z });
    game.begin();
    expect(game.world.resolve({ x, z }, 0.4)).toEqual({ x, z });
  });

  it('wake for materials and a little while, and take nothing if it is broken off', () => {
    p().pos = { x: 7.6, z: -22.9 };
    game.handle({ type: 'interact', entityId: p().id, targetId: 'forge' });
    build('forge');
    run();
    expect(told('openPanel')).toEqual([expect.objectContaining({ panel: 'site', structureId: 'forge' })]);
    expect(errors()).toContain('Not enough materials');
    p().bag[0] = { item: 'wood', count: 10 };
    p().bag[1] = { item: 'ironIngot', count: 3 };
    build('forge');
    run(1);
    game.handle({ type: 'cancel', entityId: p().id });
    run(4);
    expect(thing('forge').unbuilt).toBe(true);
    expect(p().bag[0]!.count).toBe(10);
    build('forge');
    run(4);
    expect(thing('forge').unbuilt).toBe(false);
    expect(p().bag[0]!.count).toBe(6);
    expect(told('built')).toHaveLength(1);
    expect(told('blow')).toHaveLength(0);
  });

  it('is still there after a save, and so is what has been learned', () => {
    debug('buildShop');
    p().xp.mining = 77;
    p().made = ['ironAxe'];
    const again = reopened();
    expect((again.state.entities.forge as StructureEntity).unbuilt).toBe(false);
    // Of the camp, that is. What was in its way is gone for good.
    expect([...again.world.missing].filter((id) => !id.startsWith('jar-'))).toEqual([]);
    expect(again.state.entities[again.state.playerId]).toMatchObject({ xp: { mining: 77 }, made: ['ironAxe'] });
  });
});

describe('the Smelter', () => {
  const { seconds } = new Game().cfg.shops.smelter;
  const beforeIt = () => {
    debug('buildShop');
    p().pos = { ...game.cfg.zone.structures.find((s) => s.id === 'smelter')!.work!.stand };
  };
  const smelt = (output: 'ironIngot' | 'darkIronIngot', count: number) => game.handle({ type: 'smelt', entityId: p().id, output, count });
  const collect = () => game.handle({ type: 'collect', entityId: p().id });

  it('turns ore into ingots while you are out, and keeps them until you collect', () => {
    beforeIt();
    p().bag[0] = { item: 'ore', count: 3 };
    Object.assign(game.state.stash, { ore: 3, darkIron: 1 });
    smelt('ironIngot', 4);
    expect(errors()).toEqual([]);
    run(0.1);
    expect(errors()).toEqual(['Not enough materials']);
    smelt('ironIngot', 3);
    smelt('darkIronIngot', 1);
    expect(game.state.stash).toMatchObject({ ore: 0, darkIron: 0 });
    expect(p().bag[0]).toBeNull();
    p().pos = { x: 0, z: 40 };
    run(seconds! + 0.5);
    expect(game.state.smelter.ready).toEqual({ ironIngot: 1, darkIronIngot: 0, emberIngot: 0 });
    run(seconds! * 3);
    expect(game.state.smelter).toMatchObject({ queue: { ironIngot: 0, darkIronIngot: 0 }, ready: { ironIngot: 3, darkIronIngot: 1 } });
    // Not from out here
    collect();
    expect(game.state.stash.ironIngot).toBe(0);
    beforeIt();
    collect();
    collect();
    expect(game.state.stash).toMatchObject({ ironIngot: 3, darkIronIngot: 1 });
  });

  it('goes on while the game is closed', () => {
    beforeIt();
    game.state.stash.ore = 10;
    smelt('ironIngot', 5);
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    now += seconds! * 1000 * 3 + 500;
    const again = new Game({ clock: () => now, seed: 1 });
    again.load(save);
    again.tick();
    expect(again.state.smelter).toMatchObject({ queue: { ironIngot: 2 }, ready: { ironIngot: 3 } });
  });

  it('takes nothing silly', () => {
    beforeIt();
    game.state.stash.ore = 10;
    for (const n of [0, -2, 1.5, NaN]) smelt('ironIngot', n);
    expect(game.state.stash.ore).toBe(10);
    expect(game.state.smelter.queue.ironIngot).toBe(0);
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
    p().upgrades.push('ironAxe');
    expect(blowsFor(p(), oldTree, game.cfg)).toBe(9);
    p().upgrades.push('darkIronAxe');
    expect(blowsFor(p(), oldTree, game.cfg)).toBe(5);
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
    debug('buildShop');
    p().pos = { ...game.cfg.zone.structures.find((s) => s.id === 'forge')!.work!.stand };
    Object.assign(game.state.stash, { ironIngot: 90, darkIronIngot: 9, woodenHandle: 9, heartwoodHandle: 9 });
    game.drainEvents();
  });

  it('is done with a hammer', () => {
    make('ironAxe');
    // One fewer than anywhere else, thanks to the restless hammer
    expect(told('blow').length).toBe(2);
    // It goes on the belt, and takes up no room
    expect(p().upgrades).toContain('ironAxe');
    expect(p().bag.every((s) => !s)).toBe(true);
  });

  it('has somewhere to stand for it, clear and in reach', () => {
    for (const { id, work } of game.cfg.zone.structures.filter((s) => s.structure === 'shop')) {
      expect(game.world.resolve(work!.stand, game.cfg.player.radius), id).toEqual(work!.stand);
      p().pos = { ...work!.stand };
      expect(nearestInteraction(game.state, game.world, game.cfg, p().id, p().pos)).toMatchObject({ entity: { id } });
    }
  });

  it('goes by the tier of the forge, which ingots and heartwood bring up', () => {
    const helmet = () => {
      game.handle({ type: 'order', entityId: p().id, shop: 'forge', output: 'ironHelmet' });
      run(2.6);
      return p().equipment.head === 'ironHelmet';
    };
    Object.assign(game.state.stash, { pelt: 4, heartwood: 2 });
    expect(helmet()).toBe(false);
    expect(errors()).toEqual(['Needs a tier 2 Auto-forge']);
    const better = () => game.handle({ type: 'upgrade', entityId: p().id });
    better();
    run(0.1);
    expect(errors()).toContain('Not enough materials');
    game.state.stash.heartwood = 3;
    better();
    run(0.1);
    expect(told('upgraded')).toEqual([{ type: 'upgraded', structureId: 'forge', tier: 2 }]);
    expect(game.state.stash).toMatchObject({ ironIngot: 80, heartwood: 0 });
    expect(helmet()).toBe(true);
    game.state.stash.darkIronIngot = 6;
    better();
    // The fourth wants something nobody can dig up.
    Object.assign(game.state.stash, { darkIronIngot: 8, emberIngot: 4 });
    better();
    run(0.1);
    expect(errors()).toContain('It wants The Foundry’s Heart');
    expect(game.state.forgeTier).toBe(3);
    expect(reopened().state.forgeTier).toBe(3);
  });

  it('becomes the great forge with the foundry’s heart in it, and works ember', () => {
    const blade = () => {
      game.handle({ type: 'order', entityId: p().id, shop: 'forge', output: 'emberBlade' });
      run(2.6);
      return p().bag.some((s) => s?.item === 'emberBlade');
    };
    game.state.forgeTier = GREAT - 1;
    Object.assign(game.state.stash, { darkIronIngot: 8, emberIngot: 3, heartwoodHandle: 1 });
    p().bag[4] = { item: 'foundryHeart', count: 1 };
    expect(blade()).toBe(false);
    game.handle({ type: 'upgrade', entityId: p().id });
    // Short of ember, it keeps nothing.
    expect(p().bag[4]).toEqual({ item: 'foundryHeart', count: 1 });
    game.state.stash.emberIngot = 10;
    game.handle({ type: 'upgrade', entityId: p().id });
    expect(game.state.forgeTier).toBe(GREAT);
    expect(p().bag[4]).toBeNull();
    expect(game.state.stash).toMatchObject({ darkIronIngot: 0, emberIngot: 6 });
    expect(reopened().state.forgeTier).toBe(GREAT);
    expect([game, reopened()].map((g) => g.state.entities.forge.name)).toEqual(['Great Forge', 'Great Forge']);
    expect(blade()).toBe(true);
    expect(salvageOf('emberBlade', game.cfg)?.at).toBe('smelter');
    // There is no fifth.
    game.handle({ type: 'upgrade', entityId: p().id });
    expect(game.state.forgeTier).toBe(GREAT);
  });

  it('can be broken off, and costs nothing then', () => {
    game.handle({ type: 'order', entityId: p().id, shop: 'forge', output: 'ironAxe' });
    run(1);
    game.handle({ type: 'cancel', entityId: p().id });
    run(3);
    expect(game.state.stash.ironIngot).toBe(90);
    expect(told('made')).toHaveLength(0);
  });

  it('has a hammer of its own, which saves you a blow', () => {
    game.state.forgeTier = 3;
    make('darkIronBlade');
    expect(told('made').at(-1)).toMatchObject({ item: 'darkIronBlade' });
    expect(told('blow')).toHaveLength(2);
    expect(salvageOf('darkIronBlade', game.cfg)?.at).toBe('smelter');
  });

  it('wants heartwood for the tools of dark iron and the blade of ember, and for no others', () => {
    const { makes } = game.cfg.shops.forge;
    for (const { output, input } of makes) expect(!!input.heartwoodHandle, output).toBe(['darkIronAxe', 'darkIronPickaxe', 'darkIronBlade', 'emberBlade'].includes(output));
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
    for (const { unlock } of Object.values(game.cfg.abilities.abilities)) expect(unlock?.level ?? 1).toBeLessThanOrEqual(MAX_LEVEL(game.cfg));
  });
});

describe('heartwood', () => {
  const pines = () => game.world.trees.flatMap((t, i) => (t.heart ? [{ ...t, i }] : []));
  const fell = (i: number) => {
    beside(game.world.trees[i]);
    game.handle({ type: 'interact', entityId: p().id, treeIndex: i });
  };

  it('is far from camp, and there is enough of it', () => {
    expect(pines().length * game.cfg.nodes.heartPine.yieldMin).toBeGreaterThan(12);
    for (const t of pines()) expect(t.z).toBeGreaterThan(70);
  });

  it('needs an iron axe, and stacks like any other wood', () => {
    const { i } = pines()[0];
    fell(i);
    run();
    expect(p().cast).toBeNull();
    p().upgrades = ['ironAxe'];
    fell(i);
    run(9);
    expect(p().bag[0]).toEqual({ item: 'heartwood', count: 2 });
    expect(game.state.felledTrees[i]).toBeGreaterThan(now);
    expect(game.state.struck[treeKey(i)]).toBeUndefined();
    game.state.felledTrees = {};
    fell(i);
    run(9);
    expect(p().bag.slice(0, 2)).toEqual([{ item: 'heartwood', count: 4 }, null]);
    expect(extraYield({ ...p(), xp: { ...p().xp, woodcutting: 1000 } }, game.cfg.nodes.heartPine, game.cfg)).toBe(1);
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
    p().upgrades.push('darkIronAxe', 'ironAxe');
    expect(bestAxe(p(), game.cfg)).toBe('darkIronAxe');
    expect(blowsFor(p(), nodes.heartPine, game.cfg)).toBeLessThan(nodes.heartPine.blows![2]);
  });
});
