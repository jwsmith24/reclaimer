import { beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { Game } from './game';
import { readSave } from './save';
import type { DebugAction, EnemyEntity, GameEvent, ItemId, Material, NodeEntity, PlayerEntity, ShopId, Wares } from './types';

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
  /** Makes something, start to finish. */
  const make = (shop: ShopId, output: Wares) => {
    game.handle({ type: 'order', entityId: p().id, shop, output });
    advance(2500);
  };
  return { game, advance, p, teleport, make, clock: () => t };
}

const errors = (events: GameEvent[]) => events.filter((e) => e.type === 'error').map((e) => (e as { message: string }).message);

describe('gathering', () => {
  it('gathers a herb into the bag after the cast and depletes the node', () => {
    const { game, advance, p, teleport } = setup();
    const node = Object.values(game.state.entities).find((e): e is NodeEntity => e.type === 'node' && e.nodeType === 'herb')!;
    teleport(node.pos.x, node.pos.z - 1.5);
    game.handle({ type: 'interact', entityId: p().id, targetId: node.id });
    expect(p().cast?.kind).toBe('gather');
    advance(1600);
    expect(p().bag[0]).toEqual({ item: 'herb', count: 1 });
    expect(node.readyAt).toBeGreaterThan(0);
    advance(46000);
    expect(node.readyAt).toBe(0);
  });

  it('blocks gathering when the bag is full', () => {
    const { game, p, teleport } = setup();
    p().bag = p().bag.map(() => ({ item: 'ore', count: 10 }));
    const node = Object.values(game.state.entities).find((e): e is NodeEntity => e.type === 'node' && e.nodeType === 'herb')!;
    teleport(node.pos.x, node.pos.z - 1.5);
    game.handle({ type: 'interact', entityId: p().id, targetId: node.id });
    expect(p().cast).toBeNull();
    expect(errors(game.drainEvents())).toContain('Bag full');
  });

  it('movement cancels a gather', () => {
    const { game, p, teleport } = setup();
    const node = Object.values(game.state.entities).find((e): e is NodeEntity => e.type === 'node' && e.nodeType === 'herb')!;
    teleport(node.pos.x, node.pos.z - 1.5);
    game.handle({ type: 'interact', entityId: p().id, targetId: node.id });
    game.handle({ type: 'move', entityId: p().id, pos: { x: node.pos.x + 0.5, z: node.pos.z - 1.5 }, yaw: 0 });
    expect(p().cast).toBeNull();
  });
});

describe('combat', () => {
  it('strike spends energy, triggers the GCD and damages the target', () => {
    const { game, p, teleport } = setup();
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    teleport(wolf.pos.x, wolf.pos.z - 2, 0);
    game.handle({ type: 'target', entityId: p().id, targetId: wolf.id });
    game.handle({ type: 'cast', entityId: p().id, ability: 'strike' });
    expect(p().energy).toBe(60);
    expect(wolf.hp).toBeLessThan(wolf.maxHp);
    expect(wolf.state).toBe('chase');
    game.handle({ type: 'cast', entityId: p().id, ability: 'strike' });
    expect(errors(game.drainEvents())).toContain('Ability is not ready yet');
  });

  it('requires facing the target', () => {
    const { game, p, teleport } = setup();
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    teleport(wolf.pos.x, wolf.pos.z - 2, Math.PI);
    game.handle({ type: 'target', entityId: p().id, targetId: wolf.id });
    game.handle({ type: 'cast', entityId: p().id, ability: 'strike' });
    expect(errors(game.drainEvents())).toContain('You are not facing your target');
  });

  it('wolves aggro, chase, and reset past the leash', () => {
    const { game, advance, teleport } = setup();
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    teleport(wolf.pos.x, wolf.pos.z - 8);
    advance(200);
    expect(wolf.state === 'chase' || wolf.state === 'attack').toBe(true);
    teleport(wolf.spawn.x + 60, wolf.spawn.z + 40);
    advance(8000);
    expect(['reset', 'idle']).toContain(wolf.state);
    expect(wolf.hp).toBe(wolf.maxHp);
  });

  it('every enemy finds its way back to its post, and can be fought again', { timeout: 20_000 }, () => {
    const { game, advance, p, teleport } = setup();
    const enemies = Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy');
    const { types } = game.cfg.enemies;
    for (let a = 0; a < 16; a++) {
      teleport(0.6, -24.6);
      for (const e of enemies) {
        const angle = (a / 16) * Math.PI * 2;
        const far = types[e.enemyType].leashDistance + 1;
        e.pos = game.world.resolve({ x: e.spawn.x + Math.sin(angle) * far, z: e.spawn.z + Math.cos(angle) * far }, types[e.enemyType].radius);
        e.state = 'chase';
        e.targetId = p().id;
      }
      advance(100);
      expect(enemies.filter((e) => e.state !== 'reset')).toEqual([]);
      advance(20_000);
      expect(enemies.filter((e) => e.state === 'reset').map((e) => `${e.id} from ${a}`)).toEqual([]);
    }
    const ogre = game.state.entities.ogre as EnemyEntity;
    teleport(ogre.pos.x, ogre.pos.z - 5);
    advance(200);
    expect(ogre.targetId).toBe(p().id);
  });

  it('hamstring slows the target', () => {
    const { game, p, teleport } = setup();
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    teleport(wolf.pos.x, wolf.pos.z - 2, 0);
    game.handle({ type: 'target', entityId: p().id, targetId: wolf.id });
    game.handle({ type: 'cast', entityId: p().id, ability: 'hamstring' });
    expect(wolf.auras[0]?.id).toBe('slow');
  });
});

describe('death and the dropped bag', () => {
  it('drops the bag where you fell, and it is gone once picked up', () => {
    const { game, advance, p, teleport } = setup();
    p().bag[0] = { item: 'wood', count: 7 };
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    const deathPos = { x: wolf.pos.x, z: wolf.pos.z - 2 };
    teleport(deathPos.x, deathPos.z);
    p().hp = 1;
    advance(3000);
    expect(p().deaths).toBe(1);
    expect(p().bag.every((s) => !s)).toBe(true);
    expect(p().hp).toBe(p().maxHp);
    const bag = Object.values(game.state.entities).find((e) => e.type === 'bag')!;
    expect(bag.type === 'bag' && bag.pos).toEqual(deathPos);

    advance(20000); // let the wolf go home
    teleport(bag.pos.x, bag.pos.z);
    game.handle({ type: 'interact', entityId: p().id, targetId: bag.id });
    expect(p().bag[0]).toEqual({ item: 'wood', count: 7 });
    advance(100);
    expect(game.state.entities[bag.id]).toBeUndefined();
  });
});

describe('moving stacks', () => {
  let { game, p, teleport } = setup();
  const move = (from: number | Material, to: number | Material, count = 99) => {
    game.handle({ type: 'moveStack', entityId: p().id, from, to, count });
    return game.drainEvents().flatMap((e) => (e.type === 'error' ? [e.message] : []));
  };
  const slots = () => p().bag.map((s) => (s ? `${s.item} ${s.count}` : '-')).join(', ');
  beforeEach(() => {
    ({ game, p, teleport } = setup());
    const { pos } = game.state.entities.stash;
    teleport(pos.x, pos.z + 1.5);
    p().bag = [{ item: 'wood', count: 8 }, { item: 'wood', count: 5 }, { item: 'ore', count: 4 }, { item: 'ironBlade', count: 1 }, null, null];
    Object.assign(game.state.stash, { wood: 25, ore: 0 });
    game.drainEvents();
  });

  it('splits, tops up and swaps within the bag, wherever you are', () => {
    teleport(0, 60);
    move(0, 4, 3);
    expect(slots()).toBe('wood 5, wood 5, ore 4, ironBlade 1, wood 3, -');
    move(1, 0);
    move(4, 0);
    // Full: nothing more goes on.
    expect(slots()).toBe('wood 10, -, ore 4, ironBlade 1, wood 3, -');
    move(2, 3);
    expect(slots()).toBe('wood 10, -, ironBlade 1, ore 4, wood 3, -');
    expect(move(0, 3, 5)).toEqual(['There is something else there']);
    expect(slots()).toBe('wood 10, -, ironBlade 1, ore 4, wood 3, -');
  });

  it('goes between the bag and the stash a stack at a time, and loses nothing', () => {
    move('wood', 4);
    expect(slots()).toBe('wood 8, wood 5, ore 4, ironBlade 1, wood 10, -');
    expect(game.state.stash.wood).toBe(15);
    // On top of other resources, which go in the stash instead.
    move('wood', 2, 2);
    expect(slots()).toBe('wood 8, wood 5, wood 2, ironBlade 1, wood 10, -');
    expect(game.state.stash).toMatchObject({ wood: 13, ore: 4 });
    // Whichever place it is dropped on
    move(1, 'ore', 3);
    expect(game.state.stash).toMatchObject({ wood: 16, ore: 4 });
    expect(move(3, 'wood')).toEqual(['Gear stays with you. Only materials, food and supplies go in the chest']);
    expect(move('wood', 3)).toEqual(['There is something else there']);
    expect(game.state.stash.wood).toBe(16);
  });

  it('refuses what makes no sense', () => {
    const before = slots();
    for (const [from, to, count] of [[0, 0, 1], [0, 6, 1], [-1, 0, 1], [5, 0, 1], [0, 4, 0], [0, 4, -3], [0, 4, NaN], ['wood', 'ore', 1]] as const) move(from, to, count);
    expect(slots()).toBe(before);
    expect(game.state.stash).toMatchObject({ wood: 25, ore: 0 });
    teleport(0, 60);
    expect(move(0, 'wood')).toEqual(['You need to be at the chest']);
  });
});

describe('making and breaking down', () => {
  const at = (id: string) => {
    const s = setup();
    const { pos } = s.game.state.entities[id];
    s.teleport(pos.x, pos.z + 1.5);
    s.game.drainEvents();
    return s;
  };

  it('makes things of what is in the bag and the chest', () => {
    const { game, p, make } = at('forge');
    p().xp.smithing = 1000;
    const order = () => make('forge', 'ironBlade');
    game.cfg.skills.skills.smithing.thrift!.each = 0;
    const { input } = game.cfg.shops.forge.makes.find((m) => m.output === 'ironBlade')!;
    order();
    expect(errors(game.drainEvents())).toEqual(['Not enough materials']);
    p().bag[0] = { item: 'ironIngot', count: 4 };
    Object.assign(game.state.stash, { ironIngot: input.ironIngot! - 4 + 1, woodenHandle: 1 });
    order();
    expect(game.state.stash).toMatchObject({ ironIngot: 1, woodenHandle: 0 });
    // There is a sword in hand already.
    expect(p().bag[0]).toEqual({ item: 'ironBlade', count: 1 });
    game.handle({ type: 'equip', entityId: p().id, bagIndex: 0 });
    expect(p().equipment.mainHand).toBe('ironBlade');
    expect(p().bag[0]).toEqual({ item: 'wornBlade', count: 1 });
  });

  it('puts on what there is an empty place for, and takes nothing when there is no room', () => {
    const { game, p, make } = at('stitcher');
    game.state.stash.pelt = 50;
    const order = () => make('stitcher', 'wolfhideJerkin');
    order();
    expect(p().equipment.chest).toBe('wolfhideJerkin');
    p().bag = p().bag.map(() => ({ item: 'herb', count: 1 }));
    order();
    expect(errors(game.drainEvents())).toEqual(['Bag full']);
    expect(game.state.stash.pelt).toBe(46);
  });

  it('breaks old gear and grave goods down into the chest, metal at the Smelter and hide at the Stitcher', () => {
    const { game, p, teleport } = at('smelter');
    const { gear, relics } = game.cfg.items;
    const salvage = (shop: 'smelter' | 'stitcher', bagIndex: number, item: ItemId) => game.handle({ type: 'salvage', entityId: p().id, shop, bagIndex, item });
    p().bag = [{ item: 'ironShield', count: 1 }, { item: 'burialSword', count: 3 }, { item: 'wolfhideJerkin', count: 1 }, { item: 'ore', count: 10 }, null, null];
    salvage('smelter', 0, 'wornBlade'); // a stale click
    salvage('smelter', 2, 'wolfhideJerkin');
    salvage('smelter', 3, 'ore');
    expect(p().bag.filter(Boolean)).toHaveLength(4);
    salvage('smelter', 0, 'ironShield');
    salvage('smelter', 1, 'burialSword');
    expect(game.state.stash.ore).toBe(3 * relics.burialSword.salvage.ore!);
    expect(game.state.stash.ironIngot).toBe(gear.ironShield.salvage!.ironIngot);
    expect(game.state.stash.wood).toBe(gear.ironShield.salvage!.wood);
    const { pos } = game.state.entities.stitcher;
    teleport(pos.x + 1.6, pos.z);
    salvage('stitcher', 2, 'wolfhideJerkin');
    expect(game.state.stash.pelt).toBe(gear.wolfhideJerkin.salvage!.pelt);
    expect(p().bag.filter(Boolean)).toEqual([{ item: 'ore', count: 10 }]);
    expect(p().equipment.mainHand).toBe('wornBlade');
  });

  it('is only for those who are there', () => {
    const { game, p, teleport } = at('forge');
    game.state.stash.ore = 50;
    p().bag[0] = { item: 'ironShield', count: 1 };
    teleport(0, 40);
    game.handle({ type: 'order', entityId: p().id, shop: 'forge', output: 'ironBlade' });
    game.handle({ type: 'salvage', entityId: p().id, shop: 'forge', bagIndex: 0, item: 'ironShield' });
    expect(errors(game.drainEvents())).toEqual(['Too far away', 'Too far away']);
    expect(game.state.stash.ore).toBe(50);
  });

  it('never gives back as much as a thing took', () => {
    const { items, shops } = loadConfig();
    // Down to what was dug up and cut down
    const made = [...shops.smelter.makes, ...shops.lathe.makes];
    const raw = (x: Partial<Record<Material, number>>) => {
      const all: Partial<Record<Material, number>> = {};
      for (const [m, n] of Object.entries(x)) for (const [r, k] of Object.entries(made.find((w) => w.output === m)?.input ?? { [m]: 1 })) all[r as Material] = (all[r as Material] ?? 0) + k * n;
      return all;
    };
    for (const { makes } of Object.values(shops))
      for (const w of makes) {
        const { output } = w;
        const input = raw(w.input);
        const back = raw(items.gear[output as keyof typeof items.gear]?.salvage ?? {});
        const sum = (x: object) => Object.values(x).reduce((n: number, v: number) => n + v, 0);
        for (const [m, n] of Object.entries(back)) expect(n, output).toBeLessThanOrEqual(input[m as Material] ?? 0);
        expect(sum(back), output).toBeLessThan(sum(input) + (w.takes?.length ?? 0));
      }
  });

  it('has a use for everything that can be carried off', () => {
    const { items } = loadConfig();
    for (const [id, r] of Object.entries(items.relics)) expect(Object.keys(r.salvage).length, id).toBeGreaterThan(0);
    for (const [id, g] of Object.entries(items.gear)) if (id !== 'waystone') expect(g.salvage, id).toBeDefined();
  });
});

describe('leather and armor', () => {
  it('a shield blocks about one blow in ten, and a blocked blow does nothing', () => {
    const { game, p } = setup();
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    const hit = () => (game as unknown as { damagePlayer(e: EnemyEntity, p: PlayerEntity, n: number, a: string | null): void }).damagePlayer(wolf, p(), 10, 'Crushing Blow');
    const blocks = () => {
      let n = 0;
      for (let i = 0; i < 2000; i++) {
        p().hp = p().maxHp;
        game.drainEvents();
        hit();
        const events = game.drainEvents();
        const blocked = events.some((e) => e.type === 'blocked');
        expect(p().hp < p().maxHp).toBe(!blocked);
        expect(events.some((e) => e.type === 'damageDealt')).toBe(!blocked);
        if (blocked) n++;
      }
      return n;
    };
    expect(blocks()).toBe(0);
    p().equipment.offHand = 'ironShield';
    expect(blocks()).toBeGreaterThan(150);
    expect(blocks()).toBeLessThan(250);
  });

  it('armor cuts the damage enemies deal', () => {
    const { game, p } = setup();
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    const hit = (g: Game) => (g as unknown as { damagePlayer(e: EnemyEntity, p: PlayerEntity, n: number, a: null): void });
    const before = p().hp;
    hit(game).damagePlayer(wolf, p(), 100, null);
    const bare = before - p().hp;
    p().hp = before;
    p().equipment.chest = 'wolfhideJerkin';
    hit(game).damagePlayer(wolf, p(), 100, null);
    expect(before - p().hp).toBe(Math.round(bare * (1 - game.cfg.items.gear.wolfhideJerkin.armor!)));
  });
});

describe('tree tiers', () => {
  it('old forest trees cannot be chopped, by click or by E', () => {
    const { game, p, teleport } = setup();
    const i = game.world.trees.findIndex((t) => !t.border);
    game.handle({ type: 'interact', entityId: p().id, treeIndex: i });
    expect(errors(game.drainEvents())).toContain(game.cfg.zone.decor.treeLockedMessage);
    // A tree with nothing else in reach: E reports it as locked instead of "nothing nearby".
    const lonely = game.world.trees.find(
      (t) => !t.border && Object.values(game.state.entities).every((e) => Math.hypot(e.pos.x - t.x, e.pos.z - t.z) > 12),
    )!;
    teleport(lonely.x + 1.5, lonely.z);
    game.handle({ type: 'interact', entityId: p().id });
    expect(errors(game.drainEvents())).toEqual([game.cfg.zone.decor.treeLockedMessage]);
    expect(p().cast).toBe(null);
  });
});

describe('debug teleports', () => {
  it('land just outside the ogre’s notice, facing him, and get you home without a chase', () => {
    const { game, advance, p } = setup();
    const go = (to: 'ogre' | 'base') => game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to } });
    const ogre = () => game.state.entities.ogre as EnemyEntity;
    go('ogre');
    const gap = Math.hypot(p().pos.x - ogre().pos.x, p().pos.z - ogre().pos.z);
    expect(gap).toBeGreaterThan(game.cfg.enemies.types.ogre.aggroRadius);
    expect(gap).toBeLessThan(20);
    const toOgre = Math.atan2(ogre().pos.x - p().pos.x, ogre().pos.z - p().pos.z);
    expect(Math.cos(p().yaw - toOgre)).toBeGreaterThan(0.99);
    advance(5000);
    expect(ogre().targetId).toBe(null);
    expect(p().hp).toBe(p().maxHp);

    p().pos = { x: ogre().pos.x, z: ogre().pos.z - 4 };
    advance(1000);
    expect(ogre().targetId).toBe(p().id);
    go('base');
    expect(game.world.inCamp(p().pos)).toBe(true);
    advance(5000);
    expect(ogre().targetId).toBe(null);
    expect(ogre().hp).toBe(ogre().maxHp);
  });
});

describe('debug shortcuts', () => {
  it('reach the dark iron, the shaman and a glowing pine, with the tools for them', () => {
    const { game, p } = setup();
    const debug = (action: DebugAction) => game.handle({ type: 'debug', entityId: p().id, action });
    debug({ kind: 'openMine' });
    expect(game.state.flags.ogreDefeated).toBe(true);
    debug({ kind: 'giveTools', metal: 'iron' });
    debug({ kind: 'giveTools', metal: 'darkIron' });
    expect(p()).toMatchObject({ equipment: { mainHand: 'darkIronAxe' }, upgrades: ['ironPickaxe', 'darkIronPickaxe'] });
    debug({ kind: 'teleport', to: 'veins' });
    expect(Object.values(game.state.entities).some((e) => e.type === 'node' && e.nodeType === 'darkIron' && Math.hypot(e.pos.x - p().pos.x, e.pos.z - p().pos.z) < 6)).toBe(true);
    debug({ kind: 'teleport', to: 'shaman' });
    const { shaman } = game.cfg.zone.lair.interior;
    expect(Math.hypot(shaman.x - p().pos.x, shaman.z - p().pos.z)).toBeLessThan(13);
    debug({ kind: 'teleport', to: 'heartPine' });
    expect(game.world.trees.some((t) => t.heart && Math.hypot(t.x - p().pos.x, t.z - p().pos.z) < 6)).toBe(true);
  });
});

describe('equipment', () => {
  it('debug gear sets replace everything worn and leave the bag alone', () => {
    const { game, p } = setup();
    const bag = structuredClone(p().bag);
    const equip = (set: 'wolfhide' | 'iron') => game.handle({ type: 'debug', entityId: p().id, action: { kind: 'equipSet', set } });
    equip('iron');
    expect(p().equipment).toEqual({ mainHand: 'ironBlade', offHand: 'ironShield', head: 'ironHelmet', chest: 'ironArmor', neck: null, ranged: null });
    equip('wolfhide');
    expect(p().equipment).toEqual({ mainHand: 'ironBlade', offHand: null, head: null, chest: 'wolfhideJerkin', neck: null, ranged: null });
    expect(p().bag).toEqual(bag);
  });

  it('starts with a Worn Blade and hits harder with the Iron Blade', () => {
    const { game, p } = setup();
    expect(p().equipment.mainHand).toBe('wornBlade');
    const dmg = (g: Game) => (g as unknown as { weaponDamage(p: PlayerEntity): number }).weaponDamage(p());
    expect(dmg(game)).toBe(game.cfg.items.gear.wornBlade.damage);
    p().equipment.mainHand = 'ironBlade';
    expect(dmg(game)).toBe(game.cfg.items.gear.ironBlade.damage);
    p().equipment.mainHand = null;
    expect(dmg(game)).toBe(game.cfg.items.unarmedDamage);
  });

  it('unequips into the bag and refuses when the bag is full', () => {
    const { game, p } = setup();
    game.handle({ type: 'unequip', entityId: p().id, slot: 'mainHand' });
    expect(p().equipment.mainHand).toBe(null);
    expect(p().bag[0]).toEqual({ item: 'wornBlade', count: 1 });
    game.handle({ type: 'equip', entityId: p().id, bagIndex: 0 });
    expect(p().equipment.mainHand).toBe('wornBlade');
    p().bag = p().bag.map(() => ({ item: 'wood', count: 10 }));
    game.drainEvents();
    game.handle({ type: 'unequip', entityId: p().id, slot: 'mainHand' });
    expect(p().equipment.mainHand).toBe('wornBlade');
    expect(errors(game.drainEvents())).toContain('Bag full');
  });

  it('drops equipped gear with the pack on death and re-equips it on pickup', () => {
    const { game, p, teleport } = setup();
    teleport(0, 40);
    (game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(p());
    expect(p().equipment.mainHand).toBe(null);
    const bag = Object.values(game.state.entities).find((e) => e.type === 'bag');
    expect(bag && bag.type === 'bag' && bag.items).toEqual([{ item: 'wornBlade', count: 1 }]);
    teleport(bag!.pos.x, bag!.pos.z - 1);
    game.handle({ type: 'interact', entityId: p().id, targetId: bag!.id });
    expect(p().equipment.mainHand).toBe('wornBlade');
    expect(game.state.entities[bag!.id]).toBeUndefined();
  });

  it('lets somebody who has lost everything make another blade out of next to nothing', () => {
    const { game, p, teleport, make } = setup();
    p().equipment.mainHand = null;
    const { pos } = game.state.entities.forge;
    teleport(pos.x - 2, pos.z);
    p().bag[0] = { item: 'ironIngot', count: 1 };
    p().bag[1] = { item: 'woodenHandle', count: 1 };
    make('forge', 'wornBlade');
    expect(p().equipment.mainHand).toBe('wornBlade');
    expect(p().bag.every((x) => !x)).toBe(true);
  });
});

describe('the Ogre', () => {
  it('telegraphs Crushing Blow and reveals the ridge when killed', () => {
    const { game, advance, p, teleport } = setup();
    const ogre = game.state.entities['ogre'] as EnemyEntity;
    teleport(ogre.pos.x, ogre.pos.z - 3.5, 0);
    p().maxHp = 100000;
    p().hp = 100000;
    advance(7000);
    expect(ogre.cast?.name).toBe('Crushing Blow');
    game.handle({ type: 'target', entityId: p().id, targetId: ogre.id });
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'killTarget' } });
    advance(200);
    expect(game.state.flags.ogreDefeated).toBe(true);
    expect(game.state.map.hexes.find((h) => h.id === 'ridge')!.status).toBe('teaser');
  });
});

describe('wolf flee chance', () => {
  function hitBelowThreshold(fleeChance: number) {
    const config = loadConfig();
    config.enemies.types.wolf.fleeChance = fleeChance;
    const game = new Game({ config, clock: () => 1_000_000, seed: 3 });
    const p = game.state.entities[game.state.playerId] as PlayerEntity;
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    p.pos = { x: wolf.pos.x, z: wolf.pos.z - 2 };
    p.yaw = 0;
    wolf.hp = 20; // below 25% of 75
    game.handle({ type: 'target', entityId: p.id, targetId: wolf.id });
    game.handle({ type: 'cast', entityId: p.id, ability: 'hamstring' });
    const howled = game.drainEvents().some((e) => e.type === 'howl');
    return { wolf, howled };
  }

  it('always howls but never flees at 0% chance', () => {
    const { wolf, howled } = hitBelowThreshold(0);
    expect(howled).toBe(true);
    expect(wolf.state).not.toBe('flee');
  });

  it('flees at 100% chance', () => {
    const { wolf, howled } = hitBelowThreshold(1);
    expect(howled).toBe(true);
    expect(wolf.state).toBe('flee');
  });
});

describe('wolf loot', () => {
  function killWolves(chance: number, ids = ['pack-a-wolf-0']) {
    const config = loadConfig();
    for (const l of config.enemies.types.wolf.loot!) l.chance = chance;
    let t = 1_000_000;
    const game = new Game({ config, clock: () => t, seed: 5 });
    const p = game.state.entities[game.state.playerId] as PlayerEntity;
    const wolves = ids.map((id) => game.state.entities[id] as EnemyEntity);
    for (const w of wolves) {
      p.targetId = w.id;
      game.handle({ type: 'debug', entityId: p.id, action: { kind: 'killTarget' } });
    }
    p.pos = { x: wolves[0].pos.x, z: wolves[0].pos.z - 2 };
    game.drainEvents();
    return { game, p, wolves, advance: (ms: number) => (t += ms) };
  }
  const bagItems = (p: PlayerEntity) => p.bag.filter(Boolean).map((s) => s!.item).sort();

  it('leaves drops on the corpse instead of the bag', () => {
    const { p, wolves } = killWolves(1);
    expect(p.bag.every((s) => !s)).toBe(true);
    expect(wolves[0].loot.map((s) => s.item).sort()).toEqual(['herb', 'meat', 'pelt']);
    expect(wolves[0].lootOwnerId).toBe(p.id);
  });

  it('opens one loot window over every lootable corpse in range', () => {
    const { game, p, wolves } = killWolves(1, ['pack-a-wolf-0', 'pack-a-wolf-1', 'pack-b-wolf-0']);
    wolves[1].pos = { x: wolves[0].pos.x + 3, z: wolves[0].pos.z };
    wolves[2].pos = { x: wolves[0].pos.x + 25, z: wolves[0].pos.z };
    game.handle({ type: 'interact', entityId: p.id, targetId: wolves[0].id });
    const open = game.drainEvents().find((e) => e.type === 'openPanel') as { structureId: string; sourceIds: string[] };
    expect(open).toMatchObject({ panel: 'loot', structureId: wolves[0].id });
    expect(open.sourceIds[0]).toBe(wolves[0].id);
    expect(open.sourceIds.sort()).toEqual([wolves[0].id, wolves[1].id].sort());
    game.handle({ type: 'takeLoot', entityId: p.id, sourceId: wolves[0].id, item: 'pelt' });
    expect(bagItems(p)).toEqual(['pelt']);
    expect(wolves[0].loot.map((s) => s.item).sort()).toEqual(['herb', 'meat']);
    expect(p.targetId).toBe(null);
  });

  it('loot all takes everything from nearby corpses without a window', () => {
    const { game, p, wolves } = killWolves(1, ['pack-a-wolf-0', 'pack-a-wolf-1']);
    wolves[1].pos = { x: wolves[0].pos.x + 3, z: wolves[0].pos.z };
    game.handle({ type: 'interact', entityId: p.id, lootAll: true });
    const events = game.drainEvents();
    expect(events.some((e) => e.type === 'openPanel')).toBe(false);
    expect(wolves.every((w) => w.loot.length === 0)).toBe(true);
    expect(bagItems(p)).toEqual(['herb', 'meat', 'pelt']);
  });

  it('refuses out-of-range takes and clears loot on respawn', () => {
    const { game, p, wolves, advance } = killWolves(1);
    p.pos = { x: wolves[0].pos.x + 30, z: wolves[0].pos.z };
    game.handle({ type: 'takeLoot', entityId: p.id, sourceId: wolves[0].id, item: 'pelt' });
    expect(errors(game.drainEvents())).toContain('Too far away');
    advance(200_000);
    game.tick();
    expect(wolves[0].state).not.toBe('dead');
    expect(wolves[0].loot).toEqual([]);
  });

  it('drops nothing when no roll succeeds', () => {
    const { p, wolves } = killWolves(0);
    expect(wolves[0].loot).toEqual([]);
    expect(wolves[0].lootOwnerId).toBe(null);
    expect(p.bag.every((s) => !s)).toBe(true);
  });
});

describe('sprint', () => {
  it('drains energy while moving, stops at zero, and needs a fresh request to restart', () => {
    let t = 1_000_000;
    const game = new Game({ clock: () => t, seed: 1 });
    const p = game.state.entities[game.state.playerId] as PlayerEntity;
    const pc = game.cfg.player;
    p.pos = { x: -40, z: 30 };
    const step = (sprint: boolean) => {
      t += 100;
      // Move forward at sprint speed for one tick.
      const d = pc.runSpeed * pc.sprintMultiplier * 0.1;
      game.handle({ type: 'move', entityId: p.id, pos: { x: p.pos.x, z: p.pos.z + d }, yaw: 0, sprint });
      game.tick();
    };
    step(true);
    expect(p.sprinting).toBe(true);
    expect(game.drainEvents().some((e) => e.type === 'correction')).toBe(false);
    for (let i = 0; i < 100 && p.sprinting; i++) step(true);
    expect(p.sprinting).toBe(false);
    expect(p.energy).toBeLessThan(pc.sprintMinEnergy);
    // Holding the request while energy regenerates does not restart it.
    for (let i = 0; i < 20; i++) step(true);
    expect(p.sprinting).toBe(false);
    // A fresh double-tap does.
    step(false);
    step(true);
    expect(p.sprinting).toBe(true);
  });

  it('rejects sprint-speed moves when not sprinting', () => {
    let t = 1_000_000;
    const game = new Game({ clock: () => t, seed: 1 });
    const p = game.state.entities[game.state.playerId] as PlayerEntity;
    p.pos = { x: -40, z: 30 };
    p.lastMoveAt = t;
    t += 1000;
    game.handle({ type: 'move', entityId: p.id, pos: { x: -40, z: 30 + 7 * 1.6 * 1.5 + 2 }, yaw: 0 });
    expect(game.drainEvents().some((e) => e.type === 'correction')).toBe(true);
  });
});

describe('stash', () => {
  it('deposits resources but keeps gear in the bag, and withdraws any material', () => {
    const { game, p, teleport } = setup();
    const stash = game.state.entities['stash'];
    teleport(stash.pos.x + 2, stash.pos.z);
    p().bag[0] = { item: 'wornBlade', count: 1 };
    game.handle({ type: 'deposit', entityId: p().id });
    expect(errors(game.drainEvents())).toContain('You have no materials to store');
    p().bag[1] = { item: 'ore', count: 4 };
    game.handle({ type: 'deposit', entityId: p().id });
    expect(p().bag[0]?.item).toBe('wornBlade');
    expect(game.state.stash.ore).toBe(4);
    game.handle({ type: 'withdraw', entityId: p().id, item: 'ore', count: 4 });
    expect(p().bag[1]).toEqual({ item: 'ore', count: 4 });
    // Asking for more than the bag holds takes what fits and leaves the rest.
    game.state.stash.wood = 100;
    game.drainEvents();
    game.handle({ type: 'withdraw', entityId: p().id, item: 'wood', count: 100 });
    expect(game.state.stash.wood).toBe(100 - (game.cfg.player.bagSlots - 2) * 10);
    expect(errors(game.drainEvents())).toContain('Bag full');
  });
});

describe('bandages', () => {
  it('are made of herbs and a pelt, stack, and are used up one at a time', () => {
    const { game, advance, p, teleport, make } = setup();
    const cast = () => game.handle({ type: 'cast', entityId: p().id, ability: 'bandage' });
    p().hp = 100;
    p().bag[0] = { item: 'herb', count: 2 };
    p().bag[1] = { item: 'pelt', count: 1 };
    cast();
    expect(errors(game.drainEvents())).toEqual(['You have none left. Make some at the shop']);
    const { pos } = game.state.entities.stitcher;
    teleport(pos.x + 1.6, pos.z);
    make('stitcher', 'bandage');
    expect(p().bag.filter(Boolean)).toEqual([{ item: 'bandage', count: 3 }]);
    // Out of camp, where nothing else heals
    teleport(0, 25);
    const hp = (p().hp = 60);
    cast();
    expect(p().bag.find((s) => s?.item === 'bandage')?.count).toBe(2);
    advance(6500);
    expect(p().hp).toBeGreaterThan(hp + 50);
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    expect(save).toMatchObject({ hero: { bag: expect.arrayContaining([{ item: 'bandage', count: 2 }]) } });
  });
});

describe('mushrooms', () => {
  it('are picked by hand, red ones by a tree in the forest and glowing ones in the mine, and grow back', () => {
    const { game, advance, p, teleport } = setup();
    const plants = (t: string) => Object.values(game.state.entities).filter((e): e is NodeEntity => e.type === 'node' && e.nodeType === t);
    expect(plants('redcap').length).toBeGreaterThan(6);
    for (const n of plants('redcap')) {
      expect(game.world.trees.some((t) => Math.hypot(t.x - n.pos.x, t.z - n.pos.z) < 2)).toBe(true);
      expect(game.world.resolve(n.pos, 0.5)).toEqual(n.pos);
    }
    for (const n of plants('glowcap')) expect(game.world.below(n.pos)).toBe('mine');
    // Nothing about to spoil it
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', respawnAt: null });
    for (const type of ['redcap', 'glowcap'] as const) {
      const n = plants(type)[0];
      teleport(n.pos.x + 0.6, n.pos.z + 0.6);
      game.handle({ type: 'interact', entityId: p().id, targetId: n.id });
      advance(1700);
      expect(p().bag.find((s) => s?.item === type)?.count).toBeGreaterThan(0);
      expect(n.readyAt).toBeGreaterThan(0);
      advance(game.cfg.nodes[type].respawnSeconds * 1000 + 500);
      expect(n.readyAt).toBe(0);
    }
  });
});

describe('potions', () => {
  it('restore a share of health or energy at once, in a fight too, one at a time', () => {
    const { game, p, teleport, make } = setup();
    p().upgrades = ['thirstyFlask'];
    teleport(0.6, -24.6);
    Object.assign(game.state.stash, { herb: 2, redcap: 2, glowcap: 2 });
    make('flask', 'healthPotion');
    make('flask', 'energyPotion');
    expect(p().bag.filter(Boolean)).toEqual([{ item: 'healthPotion', count: 2 }, { item: 'energyPotion', count: 3 }]);
    teleport(0, 25);
    const wolf = Object.values(game.state.entities).find((e): e is EnemyEntity => e.type === 'enemy' && e.enemyType === 'wolf')!;
    Object.assign(wolf, { state: 'chase', targetId: p().id });
    const drink = (ability: 'healthPotion' | 'energyPotion') => game.handle({ type: 'cast', entityId: p().id, ability });
    game.drainEvents();
    p().hp = p().maxHp;
    drink('healthPotion');
    expect(errors(game.drainEvents())).toEqual(['You are already at full health']);
    p().hp = 100;
    p().energy = 20;
    drink('healthPotion');
    expect(p().hp).toBe(100 + 0.3 * p().maxHp);
    drink('energyPotion');
    expect(errors(game.drainEvents())).toEqual(['Ability is not ready yet']);
    expect(p().energy).toBe(20);
    p().cooldowns = {};
    drink('energyPotion');
    expect(p().energy).toBe(50);
    expect(p().bag.slice(0, 2)).toEqual([{ item: 'healthPotion', count: 1 }, { item: 'energyPotion', count: 2 }]);
  });
});

describe('the Thirsty Flask', () => {
  it('works anywhere, but only on what is in the bag once the chest is out of reach', () => {
    const { game, p, teleport, make } = setup();
    Object.assign(game.state.stash, { herb: 1, redcap: 2 });
    teleport(0.6, -24.6);
    make('flask', 'healthPotion');
    expect(errors(game.drainEvents())).toContain('You need the Thirsty Flask');
    p().upgrades = ['thirstyFlask'];
    teleport(0, 25);
    game.drainEvents();
    make('flask', 'healthPotion');
    expect(errors(game.drainEvents())).toContain('Not enough materials');
    p().bag[0] = { item: 'herb', count: 1 };
    p().bag[1] = { item: 'redcap', count: 2 };
    make('flask', 'healthPotion');
    expect(p().bag.filter(Boolean)).toEqual([{ item: 'healthPotion', count: 2 }]);
    expect(game.state.stash).toMatchObject({ herb: 1, redcap: 2 });
  });
});

describe('alchemy', () => {
  it('is learned by brewing, and brings more potions, a shorter wait, and nothing wasted', () => {
    const { game, p, teleport, make } = setup();
    p().upgrades = ['thirstyFlask'];
    teleport(0.6, -24.6);
    Object.assign(game.state.stash, { herb: 9, redcap: 9 });
    make('flask', 'healthPotion');
    expect(p().xp).toMatchObject({ alchemy: 30, crafting: 0 });
    // Which is level 2
    make('flask', 'healthPotion');
    expect(p().bag[0]).toEqual({ item: 'healthPotion', count: 5 });
    p().xp.alchemy = 80;
    teleport(0, 25);
    p().hp = 50;
    game.handle({ type: 'cast', entityId: p().id, ability: 'healthPotion' });
    expect(p().cooldowns.energyPotion! - game.state.now).toBe(25_000);
  });

  it('gets more out of every potion with a stopper of dark iron, from the forge', () => {
    const { game, p, teleport, make } = setup();
    const { pos } = game.state.entities.forge;
    teleport(pos.x, pos.z - 1.5);
    game.state.forgeTier = 3;
    game.state.stash.darkIronIngot = 4;
    make('forge', 'darkIronStopper');
    expect(p().upgrades).toEqual(['darkIronStopper']);
    teleport(0, 25);
    p().hp = 50;
    p().bag[0] = { item: 'healthPotion', count: 1 };
    game.handle({ type: 'cast', entityId: p().id, ability: 'healthPotion' });
    expect(p().hp).toBe(50 + Math.round(0.45 * p().maxHp));
  });
});

describe('cooked food', () => {
  it('goes in the chest by hand, is left in the bag with the materials put away, and is kept in a save', () => {
    const { game, p, teleport } = setup();
    const { pos } = game.state.entities.stash;
    teleport(pos.x + 2, pos.z);
    p().bag[0] = { item: 'roastMeat', count: 3 };
    p().bag[1] = { item: 'ore', count: 1 };
    game.handle({ type: 'deposit', entityId: p().id });
    expect(p().bag[0]).toEqual({ item: 'roastMeat', count: 3 });
    game.handle({ type: 'moveStack', entityId: p().id, from: 0, to: 'roastMeat', count: 2 });
    expect(game.state.stash.roastMeat).toBe(2);
    expect(game.save().stash.roastMeat).toBe(2);
    game.handle({ type: 'withdraw', entityId: p().id, item: 'roastMeat', count: 1 });
    expect(p().bag[0]).toEqual({ item: 'roastMeat', count: 2 });
    expect(game.state.stash.roastMeat).toBe(1);
  });
});

describe('the Iron Axe', () => {
  it.each(['hand', 'bag'])('fells an old pine with the axe in the %s, and it regrows', (where) => {
    const { game, advance, p, teleport } = setup();
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') delete game.state.entities[e.id];
    if (where === 'hand') p().equipment.mainHand = 'ironAxe';
    else p().bag[0] = { item: 'ironAxe', count: 1 };
    const i = game.world.trees.findIndex((t) => !t.border && !t.heart);
    const tree = game.world.trees[i];
    game.handle({ type: 'interact', entityId: p().id, treeIndex: i });
    expect(errors(game.drainEvents())).toContain('Too far away');
    teleport(tree.x + 2, tree.z);
    game.handle({ type: 'interact', entityId: p().id, treeIndex: i });
    expect(p().cast?.kind).toBe('gather');
    advance(7500);
    const wood = p().bag.find((s) => s?.item === 'wood')!.count;
    expect(wood).toBeGreaterThanOrEqual(5);
    expect(game.state.felledTrees[i]).toBeGreaterThan(0);
    game.handle({ type: 'interact', entityId: p().id, treeIndex: i });
    expect(p().cast).toBeNull();
    advance(181_000);
    expect(game.state.felledTrees[i]).toBeUndefined();
  });
});

describe('auto-targeting', () => {
  it('picks the nearest enemy in range, in front first, and keeps an existing target', () => {
    const { game, p, teleport } = setup();
    const [a, b] = ['pack-a-wolf-0', 'pack-a-wolf-1'].map((id) => game.state.entities[id] as EnemyEntity);
    teleport(a.pos.x, a.pos.z - 3, 0);
    b.pos = { x: a.pos.x, z: a.pos.z - 5 }; // closer, but behind
    game.handle({ type: 'cast', entityId: p().id, ability: 'hamstring' });
    expect(p().targetId).toBe(a.id);
    expect(a.auras[0]?.id).toBe('slow');
    p().gcdUntil = 0;
    p().targetId = b.id;
    game.handle({ type: 'cast', entityId: p().id, ability: 'hamstring' });
    expect(p().targetId).toBe(b.id);
    expect(errors(game.drainEvents())).toEqual(['You are not facing your target']);
  });

  it('says so when nothing is in range, and spends nothing', () => {
    const { game, p } = setup();
    game.handle({ type: 'cast', entityId: p().id, ability: 'strike' });
    expect(errors(game.drainEvents())).toEqual(['No target selected']);
    expect(p().energy).toBe(p().maxEnergy);
    expect(p().gcdUntil).toBe(0);
  });
});

describe('moving while casting', () => {
  const start = (ability: 'heavySwing' | 'bandage') => {
    const s = setup();
    const wolf = s.game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    wolf.hp = wolf.maxHp = 10_000;
    s.p().maxHp = 10_000;
    s.p().hp = 9_000;
    s.p().bag[0] = { item: 'bandage', count: 1 };
    s.p().xp.blade = 80;
    s.teleport(wolf.pos.x, wolf.pos.z - 2.5, 0);
    s.game.handle({ type: 'target', entityId: s.p().id, targetId: wolf.id });
    s.game.handle({ type: 'cast', entityId: s.p().id, ability });
    expect(s.p().cast?.ability).toBe(ability);
    const step = (dx: number, dz: number, yaw = 0) => {
      s.advance(200);
      s.game.handle({ type: 'move', entityId: s.p().id, pos: { x: s.p().pos.x + dx, z: s.p().pos.z + dz }, yaw });
    };
    return { ...s, step };
  };

  it('Heavy Swing carries on, and lands', () => {
    const { game, advance, p, step } = start('heavySwing');
    step(0.4, 0);
    step(-0.4, 0);
    expect(p().cast?.ability).toBe('heavySwing');
    advance(1000);
    expect(game.drainEvents().some((e) => e.type === 'damageDealt' && e.ability === 'Heavy Swing')).toBe(true);
  });

  it('Heavy Swing still needs its target in reach at the end, and costs nothing without', () => {
    const { game, advance, p, step } = start('heavySwing');
    for (let i = 0; i < 4; i++) step(0, -1.1, Math.PI);
    const events = () => game.drainEvents();
    advance(400);
    const seen = events();
    expect(p().cast).toBeNull();
    expect(seen.some((e) => e.type === 'damageDealt' && e.ability === 'Heavy Swing')).toBe(false);
    expect(p().energy).toBe(p().maxEnergy);
  });

  it('Bandage still breaks', () => {
    const { p, step } = start('bandage');
    step(0.4, 0);
    expect(p().cast).toBeNull();
  });
});

describe('interrupting the ogre', () => {
  function fight() {
    const s = setup();
    const ogre = s.game.state.entities['ogre'] as EnemyEntity;
    s.teleport(ogre.pos.x, ogre.pos.z - 3.5, 0);
    s.p().maxHp = s.p().hp = 100_000;
    const until = (ability: string) => {
      for (let i = 0; i < 400 && ogre.cast?.ability !== ability; i++) s.advance(100);
      expect(ogre.cast?.ability).toBe(ability);
      s.game.drainEvents();
    };
    const kick = () => s.game.handle({ type: 'cast', entityId: s.p().id, ability: 'kick' });
    return { ...s, ogre, until, kick };
  }

  it('Kick stops Earthshatter, even during the global cooldown, then has its own', () => {
    const { game, advance, p, ogre, until, kick } = fight();
    until('earthshatter');
    game.handle({ type: 'cast', entityId: p().id, ability: 'hamstring' });
    kick();
    expect(ogre.cast).toBeNull();
    expect(game.drainEvents().some((e) => e.type === 'interrupted')).toBe(true);
    const hp = p().hp;
    advance(1900); // reeling
    expect(p().hp).toBe(hp);
    kick();
    expect(errors(game.drainEvents())).toContain('Ability is not ready yet');
  });

  it('Kick cannot stop Crushing Blow and keeps its cooldown', () => {
    const { game, p, ogre, until, kick } = fight();
    until('crushingBlow');
    kick();
    expect(ogre.cast?.ability).toBe('crushingBlow');
    expect(errors(game.drainEvents())[0]).toMatch(/can't be interrupted/);
    expect(p().cooldowns.kick).toBeUndefined();
  });

  it('Earthshatter hits hard all around him, and misses whoever got clear', () => {
    const lands = (away: number) => {
      const { game, advance, p, teleport, ogre, until } = fight();
      until('earthshatter');
      teleport(ogre.pos.x, ogre.pos.z - away); // behind him counts too
      ogre.yaw = 0;
      advance(3100);
      const events = game.drainEvents();
      const hit = events.find((e) => e.type === 'damageDealt' && e.ability === 'Earthshatter');
      if (hit) expect(hit).toMatchObject({ targetId: p().id, amount: 108 });
      else expect(events.some((e) => e.type === 'missed' && e.text === 'Avoided!')).toBe(true);
      return !!hit;
    };
    const { cfg } = setup().game;
    const ogre = cfg.enemies.types.ogre;
    const reach = ogre.specials!.find((s) => s.id === 'earthshatter')!.range + ogre.radius + cfg.player.radius;
    expect(lands(3.5)).toBe(true);
    expect(lands(reach - 0.3)).toBe(true);
    expect(lands(reach + 0.3)).toBe(false);
  });

  it('Earthshatter can be outrun from his feet, with time to notice it', () => {
    const { cfg } = setup().game;
    const ogre = cfg.enemies.types.ogre;
    const sp = ogre.specials!.find((s) => s.id === 'earthshatter')!;
    expect(sp.castSeconds - sp.range / cfg.player.runSpeed).toBeGreaterThan(0.75);
  });

  it('Earthshatter leaves time for a kick after a Heavy Swing begun just before it', () => {
    const { cfg } = setup().game;
    const { heavySwing, kick } = cfg.abilities.abilities;
    const sp = cfg.enemies.types.ogre.specials!.find((s) => s.id === 'earthshatter')!;
    // At worst the swing takes the last of the energy, and the kick has to wait for its own.
    const wait = heavySwing.castTime + kick.energyCost / cfg.player.energyRegenPerSecond;
    expect(sp.castSeconds - wait).toBeGreaterThanOrEqual(0.5);
  });
});

describe('player name', () => {
  it('takes a cleaned-up name, caps its length, and ignores blanks', () => {
    const { game, p } = setup();
    const rename = (name: string) => game.handle({ type: 'setName', entityId: p().id, name });
    rename('   ');
    expect(p().name).toBe(game.cfg.player.name);
    rename('  Ada \n  of the\tReach ');
    expect(p().name).toBe('Ada of the Reach');
    rename('x'.repeat(50));
    expect(p().name).toHaveLength(game.cfg.player.nameMaxLength);
  });
});

describe('ore placement', () => {
  it('groups deposits in clusters with room to walk between them, clear of wolf aggro', () => {
    const { game } = setup();
    const { nodes, packs } = game.cfg.zone;
    const ore = nodes.filter((n) => n.type === 'rock' || n.type === 'richOre');
    const reach = game.cfg.enemies.types.wolf.aggroRadius;
    for (const n of ore) {
      const gaps = ore.filter((o) => o !== n).map((o) => Math.hypot(o.x - n.x, o.z - n.z));
      expect(Math.min(...gaps)).toBeGreaterThan(3);
      expect(Math.min(...gaps)).toBeLessThan(5);
      for (const w of packs.flatMap((p) => p.wolves)) expect(Math.hypot(w.x - n.x, w.z - n.z)).toBeGreaterThan(reach);
    }
  });
});

describe('the strongbox', () => {
  it('opens with the key Skarn carries, once, and has the lens in it, however full the bag is', () => {
    const { game, advance, p, teleport } = setup();
    p().targetId = 'mine-chief';
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'killTarget' } });
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e.packId === 'mine') e.state = 'dead';
    const { strongbox } = game.cfg.zone;
    const open = () => {
      teleport(strongbox.x + 1.8, strongbox.z);
      game.handle({ type: 'interact', entityId: p().id, targetId: 'strongbox' });
      advance(strongbox.openSeconds * 1000 + 200);
    };
    open();
    expect(errors(game.drainEvents())).toContain(strongbox.lockedMessage);

    const chief = game.state.entities['mine-chief'] as EnemyEntity;
    teleport(chief.pos.x, chief.pos.z - 2);
    game.handle({ type: 'interact', entityId: p().id, targetId: chief.id, lootAll: true });
    expect(p().bag.filter((s) => s?.item === 'mineKey')).toHaveLength(1);
    // Emptying the bag at the stash leaves the key where it is.
    const stash = game.state.entities['stash'];
    teleport(stash.pos.x + 2, stash.pos.z);
    game.handle({ type: 'deposit', entityId: p().id });
    p().bag = p().bag.map((s) => s ?? { item: 'ironShield', count: 1 });
    open();
    open();
    expect(p().bag.some((s) => s?.item === 'mineKey')).toBe(false);
    expect(p().bag.filter((s) => s?.item === 'lens')).toHaveLength(1);
    expect(p().upgrades).toContain('sturdyPack');
    expect(game.state.flags.drawing).toBe(true);
  });
});

describe('Wolfhide Satchel', () => {
  it('adds three bag slots once, keeps the contents, and survives death', () => {
    const { game, p, teleport, make } = setup();
    p().xp.crafting = 1000;
    game.state.stash.pelt = 20;
    game.cfg.skills.skills.crafting.thrift!.each = 0;
    p().bag[0] = { item: 'wood', count: 3 };
    const { stitcher } = game.state.entities;
    teleport(stitcher.pos.x + 1.6, stitcher.pos.z);
    const order = () => make('stitcher', 'wolfhideSatchel');
    order();
    order();
    expect(game.state.stash.pelt).toBe(14);
    expect(errors(game.drainEvents())).toEqual(['You already have one']);
    expect(p().bag).toHaveLength(game.cfg.player.bagSlots + 3);
    expect(p().bag[0]).toEqual({ item: 'wood', count: 3 });
    (game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(p());
    expect(p().bag).toHaveLength(game.cfg.player.bagSlots + 3);
  });
});

describe('Roast Wolf', () => {
  const eatAt = (g: ReturnType<typeof setup>, bagIndex = 0) => g.game.handle({ type: 'eat', entityId: g.p().id, bagIndex });

  it('is roasted at the hearth, and lifts health and energy for fifteen minutes', () => {
    const g = setup();
    const { game, advance, p, teleport } = g;
    const food = game.cfg.items.food.roastMeat;
    const { maxHealth, restingEnergyRegenPerSecond } = game.cfg.player;
    game.state.stash.meat = 2;
    const fire = Object.values(game.state.entities).find((e) => e.type === 'structure' && e.structure === 'campfire')!;
    teleport(fire.pos.x, fire.pos.z + 2);
    for (let i = 0; i < 3; i++) game.handle({ type: 'craft', entityId: p().id, item: 'roastMeat' });
    expect(p().bag[0]).toEqual({ item: 'roastMeat', count: 2 });
    expect(game.state.stash.meat).toBe(0);
    teleport(0, 40);
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
    eatAt(g);
    expect([p().hp, p().maxHp]).toEqual([maxHealth + food.health, maxHealth + food.health]);
    p().energy = 0;
    advance(1000);
    expect(p().energy).toBeCloseTo(restingEnergyRegenPerSecond * food.restMultiplier + food.energyPerSecond, 0);
    // One straight after the last would be wasted.
    eatAt(g);
    expect(p().bag[0]?.count).toBe(1);
    expect(errors(game.drainEvents())).toContain('You are still well fed');
    // A second helping starts the clock again, and neither stacks nor heals.
    advance(61_000);
    p().hp = 100;
    eatAt(g);
    expect([p().hp, p().maxHp]).toEqual([100, maxHealth + food.health]);
    advance(food.seconds * 1000 - 5000);
    expect(p().maxHp).toBe(maxHealth + food.health);
    advance(6000);
    expect([p().hp, p().maxHp]).toEqual([maxHealth, maxHealth]);
    expect(p().auras).toEqual([]);
  });

  it('can not be eaten in a fight, and is lost on dying', () => {
    const g = setup();
    const { game, p } = g;
    p().bag[0] = { item: 'roastMeat', count: 2 };
    eatAt(g);
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    Object.assign(wolf, { state: 'chase', targetId: p().id });
    eatAt(g);
    expect(p().bag[0]?.count).toBe(1);
    expect(errors(game.drainEvents())).toContain("You can't eat in combat");
    (game as unknown as { killPlayer(x: PlayerEntity): void }).killPlayer(p());
    expect([p().hp, p().maxHp]).toEqual([game.cfg.player.maxHealth, game.cfg.player.maxHealth]);
  });
});

describe('recovery between fights', () => {
  /** What a second of rest gives back, `sinceFight` seconds after the last blow. */
  function rest(sinceFight: number, fed: boolean) {
    const { game, p: hero, advance, teleport } = setup();
    teleport(0, 40);
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
    if (fed) {
      hero().bag[0] = { item: 'roastMeat', count: 1 };
      game.handle({ type: 'eat', entityId: hero().id, bagIndex: 0 });
    }
    const p = hero();
    p.hp = 50;
    p.energy = 0;
    p.lastCombatAt = game.state.now - sinceFight * 1000;
    advance(1000);
    return { hp: p.hp - 50, energy: p.energy };
  }

  it('is slow, and quicker on a full stomach', () => {
    expect(rest(60, true).hp).toBeGreaterThan(rest(60, false).hp * 1.4);
    expect(rest(60, true).energy).toBeGreaterThan(rest(60, false).energy * 1.4);
  });

  it('leaves energy in a fight as it was', () => {
    const { player } = setup().game.cfg;
    expect(rest(0, false).hp).toBe(0);
    expect(rest(0, false).energy).toBeCloseTo(player.energyRegenPerSecond, 0);
    expect(rest(60, false).energy).toBeLessThan(player.energyRegenPerSecond);
  });
});
