import { beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { Game } from './game';
import type { EnemyEntity, GameEvent, Material, NodeEntity, PlayerEntity } from './types';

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
  /** Brings in the people who work the buildings. */
  const settle = () => game.handle({ type: 'debug', entityId: p().id, action: { kind: 'settle' } });
  return { game, advance, p, teleport, settle, clock: () => t };
}

const errors = (events: GameEvent[]) => events.filter((e) => e.type === 'error').map((e) => (e as { message: string }).message);

describe('gathering', () => {
  it('gathers a herb into the bag after the cast and depletes the node', () => {
    const { game, advance, p, teleport } = setup();
    const node = game.state.entities['node-herb-25'] as NodeEntity;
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
    const node = game.state.entities['node-herb-25'] as NodeEntity;
    teleport(node.pos.x, node.pos.z - 1.5);
    game.handle({ type: 'interact', entityId: p().id, targetId: node.id });
    expect(p().cast).toBeNull();
    expect(errors(game.drainEvents())).toContain('Bag full');
  });

  it('movement cancels a gather', () => {
    const { game, p, teleport } = setup();
    const node = game.state.entities['node-herb-25'] as NodeEntity;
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
      teleport(0, -20);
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
  it('drops the bag with a rumor and clears it on pickup', () => {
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
    expect(bag).toBeDefined();
    const rumor = game.state.rumors.find((r) => r.pointsTo === bag.id)!;
    expect(rumor.text).toMatch(/near/);

    advance(20000); // let the wolf go home
    teleport(bag.pos.x, bag.pos.z);
    game.handle({ type: 'interact', entityId: p().id, targetId: bag.id });
    expect(p().bag[0]).toEqual({ item: 'wood', count: 7 });
    advance(100);
    expect(game.state.entities[bag.id]).toBeUndefined();
    expect(game.state.rumors.find((r) => r.pointsTo === bag.id)).toBeUndefined();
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
    expect(move(3, 'wood')).toEqual(['Only resources go in the stash']);
    expect(move('wood', 3)).toEqual(['There is something else there']);
    expect(game.state.stash.wood).toBe(16);
  });

  it('refuses what makes no sense', () => {
    const before = slots();
    for (const [from, to, count] of [[0, 0, 1], [0, 6, 1], [-1, 0, 1], [5, 0, 1], [0, 4, 0], [0, 4, -3], [0, 4, NaN], ['wood', 'ore', 1]] as const) move(from, to, count);
    expect(slots()).toBe(before);
    expect(game.state.stash).toMatchObject({ wood: 25, ore: 0 });
    teleport(0, 60);
    expect(move(0, 'wood')).toEqual(['You need to be at the outpost stash']);
  });
});

describe('outpost', () => {
  it('stashes, builds, and runs timestamped work orders', () => {
    const { game, advance, p, teleport, settle } = setup();
    settle();
    game.cfg.supplies = []; // nobody brings any more in
    const stash = game.state.entities['stash'];
    teleport(stash.pos.x + 2, stash.pos.z);
    p().bag[0] = { item: 'wood', count: 10 };
    p().bag[1] = { item: 'wood', count: 10 };
    p().bag[2] = { item: 'wood', count: 3 };
    game.handle({ type: 'deposit', entityId: p().id });
    expect(game.state.stash.wood).toBe(23);

    const plot = game.state.entities['plot-lumberYard'];
    teleport(plot.pos.x, plot.pos.z + 3);
    game.handle({ type: 'build', entityId: p().id, building: 'lumberYard' });
    expect(game.state.stash.wood).toBe(3);
    // It goes up over time, wherever you are, and is paid for only once.
    advance(29_900);
    expect(game.state.buildings.lumberYard.built).toBe(false);
    game.state.stash.wood += 20;
    game.drainEvents();
    game.handle({ type: 'build', entityId: p().id, building: 'lumberYard' });
    game.handle({ type: 'workOrder', entityId: p().id, building: 'lumberYard', output: 'plank', count: 1 });
    expect(errors(game.drainEvents())).toEqual(['Already being worked on', 'Repair the Lumber Yard first']);
    expect(game.state.stash.wood).toBe(23);
    game.state.stash.wood -= 20;
    advance(100);
    expect(game.state.buildings.lumberYard).toMatchObject({ built: true, construction: null });
    game.handle({ type: 'workOrder', entityId: p().id, building: 'lumberYard', output: 'plank', count: 10 });
    expect(game.state.buildings.lumberYard.queue.length).toBe(3);
    advance(41000);
    expect(game.state.stash.plank).toBe(2);
    advance(30000);
    expect(game.state.stash.plank).toBe(3);
  });

  it('crafts and equips the Iron Blade', () => {
    const { game, advance, p, teleport, settle } = setup();
    settle();
    Object.assign(game.state.stash, { plank: 10, ore: 25 });
    const plot = game.state.entities['plot-forge'];
    teleport(plot.pos.x, plot.pos.z + 3);
    game.handle({ type: 'build', entityId: p().id, building: 'forge' });
    advance(30_000);
    game.handle({ type: 'workOrder', entityId: p().id, building: 'forge', output: 'ironBlade', count: 1 });
    advance(60100);
    expect(game.state.buildings.forge.ready).toEqual(['ironBlade']);
    game.handle({ type: 'collect', entityId: p().id, building: 'forge', output: 'ironBlade' });
    // The blade lands in the bag as an item; equipping swaps the Wooden Sword out.
    const i = p().bag.findIndex((s) => s?.item === 'ironBlade');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(p().equipment.mainHand).toBe('woodenSword');
    game.handle({ type: 'equip', entityId: p().id, bagIndex: i });
    expect(p().equipment.mainHand).toBe('ironBlade');
    expect(p().bag[i]).toEqual({ item: 'woodenSword', count: 1 });
  });
});

describe('leather and armor', () => {
  it('stitches pelts into a Wolfhide Jerkin that goes straight onto an empty chest', () => {
    const { game, advance, p, teleport, settle } = setup();
    settle();
    game.state.buildings.forge.built = true;
    game.state.flags.leatherwork = true;
    game.state.stash.pelt = 5;
    const plot = game.state.entities['plot-forge'];
    teleport(plot.pos.x, plot.pos.z + 3);
    game.handle({ type: 'workOrder', entityId: p().id, building: 'forge', output: 'wolfhideJerkin', count: 1 });
    expect(game.state.stash.pelt).toBe(0);
    advance(45100);
    game.handle({ type: 'collect', entityId: p().id, building: 'forge', output: 'wolfhideJerkin' });
    expect(p().equipment.chest).toBe('wolfhideJerkin');
  });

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
    expect(p().pos).toEqual(game.cfg.zone.respawnPoint);
    advance(5000);
    expect(ogre().targetId).toBe(null);
    expect(ogre().hp).toBe(ogre().maxHp);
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
    expect(p().equipment).toEqual({ mainHand: 'ironBlade', offHand: null, head: 'wolfhideHelmet', chest: 'wolfhideJerkin', neck: null, ranged: null });
    expect(p().bag).toEqual(bag);
  });

  it('starts with a Wooden Sword and hits harder with the Iron Blade', () => {
    const { game, p } = setup();
    expect(p().equipment.mainHand).toBe('woodenSword');
    const dmg = (g: Game) => (g as unknown as { weaponDamage(p: PlayerEntity): number }).weaponDamage(p());
    expect(dmg(game)).toBe(game.cfg.items.gear.woodenSword.damage);
    p().equipment.mainHand = 'ironBlade';
    expect(dmg(game)).toBe(game.cfg.items.gear.ironBlade.damage);
    p().equipment.mainHand = null;
    expect(dmg(game)).toBe(game.cfg.items.unarmedDamage);
  });

  it('unequips into the bag and refuses when the bag is full', () => {
    const { game, p } = setup();
    game.handle({ type: 'unequip', entityId: p().id, slot: 'mainHand' });
    expect(p().equipment.mainHand).toBe(null);
    expect(p().bag[0]).toEqual({ item: 'woodenSword', count: 1 });
    game.handle({ type: 'equip', entityId: p().id, bagIndex: 0 });
    expect(p().equipment.mainHand).toBe('woodenSword');
    p().bag = p().bag.map(() => ({ item: 'wood', count: 10 }));
    game.drainEvents();
    game.handle({ type: 'unequip', entityId: p().id, slot: 'mainHand' });
    expect(p().equipment.mainHand).toBe('woodenSword');
    expect(errors(game.drainEvents())).toContain('Bag full');
  });

  it('drops equipped gear with the pack on death and re-equips it on pickup', () => {
    const { game, p, teleport } = setup();
    teleport(0, 40);
    (game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(p());
    expect(p().equipment.mainHand).toBe(null);
    const bag = Object.values(game.state.entities).find((e) => e.type === 'bag');
    expect(bag && bag.type === 'bag' && bag.items).toEqual([{ item: 'woodenSword', count: 1 }]);
    teleport(bag!.pos.x, bag!.pos.z - 1);
    game.handle({ type: 'interact', entityId: p().id, targetId: bag!.id });
    expect(p().equipment.mainHand).toBe('woodenSword');
    expect(game.state.entities[bag!.id]).toBeUndefined();
  });

  it('whittles a Wooden Sword at the campfire from stash wood', () => {
    const { game, p, teleport } = setup();
    p().equipment.mainHand = null;
    const fire = game.state.entities['campfire'];
    teleport(fire.pos.x, fire.pos.z + 2);
    game.handle({ type: 'craft', entityId: p().id, item: 'woodenSword' });
    expect(errors(game.drainEvents())).toContain('Not enough materials');
    game.state.stash.wood = 7;
    game.handle({ type: 'craft', entityId: p().id, item: 'woodenSword' });
    expect(p().equipment.mainHand).toBe('woodenSword');
    expect(game.state.stash.wood).toBe(2);
    game.state.stash.wood = 5;
    game.handle({ type: 'craft', entityId: p().id, item: 'woodenSword' });
    expect(p().bag[0]).toEqual({ item: 'woodenSword', count: 1 });
  });
});

describe('the Mine Ogre', () => {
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
    // The board is for what has been lost.
    expect(game.state.rumors).toEqual([]);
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
    p().bag[0] = { item: 'woodenSword', count: 1 };
    game.handle({ type: 'deposit', entityId: p().id });
    expect(errors(game.drainEvents())).toContain('You have no resources to stash');
    p().bag[1] = { item: 'ore', count: 4 };
    game.handle({ type: 'deposit', entityId: p().id });
    expect(p().bag[0]?.item).toBe('woodenSword');
    expect(game.state.stash.ore).toBe(4);
    game.handle({ type: 'withdraw', entityId: p().id, material: 'ore', count: 4 });
    expect(p().bag[1]).toEqual({ item: 'ore', count: 4 });
    // Asking for more than the bag holds takes what fits and leaves the rest.
    game.state.stash.wood = 100;
    game.drainEvents();
    game.handle({ type: 'withdraw', entityId: p().id, material: 'wood', count: 100 });
    expect(game.state.stash.wood).toBe(60);
    expect(errors(game.drainEvents())).toContain('Bag full');
  });
});

describe('forge work orders', () => {
  it('lays out what is finished on a table, to be taken all at once, as far as there is room', () => {
    const { game, advance, p, teleport } = setup();
    const table = game.state.entities['goods-forge'];
    const take = () => {
      teleport(table.pos.x, table.pos.z + 1.5);
      game.handle({ type: 'interact', entityId: p().id, targetId: table.id });
    };
    expect(table).toMatchObject({ spent: true });
    game.state.buildings.forge.built = true;
    game.state.buildings.forge.ready = ['ironShield', 'ironHelmet', 'ironHelmet', 'ironHelmet'];
    advance(100);
    expect(table).toMatchObject({ spent: false });
    p().bag = [null, { item: 'wood', count: 1 }];
    game.drainEvents();
    take();
    // The shield and one helmet are put on, and one goes in the bag.
    expect(p().equipment).toMatchObject({ offHand: 'ironShield', head: 'ironHelmet' });
    expect(p().bag[0]?.item).toBe('ironHelmet');
    expect(game.state.buildings.forge.ready).toEqual(['ironHelmet']);
    expect(errors(game.drainEvents())).toEqual(['Bag full']);
    p().bag[1] = null;
    take();
    advance(100);
    expect(table).toMatchObject({ spent: true });
  });

  it('keeps those tables clear of the people and of each other', () => {
    const { game } = setup();
    const { people, zone } = game.cfg;
    const tables = zone.structures.flatMap((s) => (s.goods ? [s.goods] : []));
    expect(tables).toHaveLength(2);
    const taken = [...people.flatMap((w) => [w, ...(w.work ? [w.work] : [])]), ...zone.structures.filter((s) => s.structure !== 'plot')];
    for (const t of tables) {
      expect(game.world.inOutpost(t)).toBe(true);
      for (const o of taken) expect(Math.hypot(o.x - t.x, o.z - t.z)).toBeGreaterThan(2);
    }
  });

  it('runs several orders one after another and collects each by name', () => {
    const { game, advance, p, teleport, settle } = setup();
    settle();
    game.state.buildings.forge.built = true;
    game.state.flags.notesRead = true;
    Object.assign(game.state.stash, { ore: 100, plank: 20, pelt: 10 });
    const plot = game.state.entities['plot-forge'];
    teleport(plot.pos.x, plot.pos.z + 3);
    for (const output of ['ironShield', 'ironHelmet', 'ironArmor'] as const)
      game.handle({ type: 'workOrder', entityId: p().id, building: 'forge', output, count: 1 });
    // He has not said yet that he works leather.
    game.handle({ type: 'workOrder', entityId: p().id, building: 'forge', output: 'wolfhideHelmet', count: 1 });
    expect(game.state.stash).toMatchObject({ ore: 100 - 8 - 8 - 16, plank: 16, pelt: 10 - 1 - 2 - 4 });
    advance(46_000);
    expect(game.state.buildings.forge.ready).toEqual(['ironShield']);
    advance(120_000);
    for (const output of ['ironArmor', 'ironShield', 'ironHelmet'] as const)
      game.handle({ type: 'collect', entityId: p().id, building: 'forge', output });
    expect(p().equipment).toEqual({ mainHand: 'woodenSword', offHand: 'ironShield', head: 'ironHelmet', chest: 'ironArmor', neck: null, ranged: null });
    expect(game.state.buildings.forge.ready).toEqual([]);
    const before = p().hp;
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    (game as unknown as { damagePlayer(e: EnemyEntity, p: PlayerEntity, n: number, a: null): void }).damagePlayer(wolf, p(), 100, null);
    expect(before - p().hp).toBe(55);
  });
});

describe('the Iron Axe', () => {
  it.each(['hand', 'bag'])('fells an old pine with the axe in the %s, and it regrows', (where) => {
    const { game, advance, p, teleport } = setup();
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') delete game.state.entities[e.id];
    if (where === 'hand') p().equipment.mainHand = 'ironAxe';
    else p().bag[0] = { item: 'ironAxe', count: 1 };
    const i = game.world.trees.findIndex((t) => !t.border);
    const tree = game.world.trees[i];
    game.handle({ type: 'interact', entityId: p().id, treeIndex: i });
    expect(errors(game.drainEvents())).toContain('Too far away');
    teleport(tree.x + 2, tree.z);
    game.handle({ type: 'interact', entityId: p().id, treeIndex: i });
    expect(p().cast?.kind).toBe('gather');
    advance(3600);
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
    s.p().bag[0] = { item: 'herb', count: 1 };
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

describe('forge recipes from the ogre', () => {
  it('only the Iron Blade is known until the ogre\'s key opens the strongbox', () => {
    const { game, advance, p, teleport, settle } = setup();
    settle();
    game.state.buildings.forge.built = true;
    game.state.stash.ore = 100;
    game.state.stash.plank = 100;
    const plot = game.state.entities['plot-forge'];
    teleport(plot.pos.x, plot.pos.z + 3);
    const queue = game.state.buildings.forge.queue;
    const order = (output: 'ironBlade' | 'ironAxe' | 'ironShield' | 'ironHelmet' | 'ironArmor') =>
      game.handle({ type: 'workOrder', entityId: p().id, building: 'forge', output, count: 1 });
    const locked = ['ironAxe', 'ironShield', 'ironHelmet', 'ironArmor'] as const;
    locked.forEach(order);
    expect(queue).toEqual([]);
    expect(game.state.stash.ore).toBe(100);
    expect(errors(game.drainEvents())).toContain("You don't know how to make that yet");
    order('ironBlade');
    expect(queue.map((q) => q.output)).toEqual(['ironBlade']);

    p().targetId = 'ogre';
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'killTarget' } });
    locked.forEach(order);
    expect(queue).toHaveLength(1);

    // The box stays shut without the key
    const { strongbox } = game.cfg.zone;
    const open = () => {
      teleport(strongbox.x + 1.8, strongbox.z);
      game.handle({ type: 'interact', entityId: p().id, targetId: 'strongbox' });
      advance(strongbox.openSeconds * 1000 + 200);
    };
    game.drainEvents();
    open();
    expect(errors(game.drainEvents())).toContain(strongbox.lockedMessage);
    expect(game.state.flags.recipesFound).toBe(false);

    const ogre = game.state.entities['ogre'] as EnemyEntity;
    teleport(ogre.pos.x, ogre.pos.z - 2);
    game.handle({ type: 'interact', entityId: p().id, targetId: 'ogre', lootAll: true });
    expect(p().bag.filter((s) => s?.item === 'mineKey')).toHaveLength(1);

    // Emptying the bag at the stash leaves the key where it is
    const stash = game.state.entities['stash'];
    teleport(stash.pos.x + 2, stash.pos.z);
    game.handle({ type: 'deposit', entityId: p().id });
    expect(p().bag.some((s) => s?.item === 'mineKey')).toBe(true);

    game.drainEvents();
    open();
    const notices = () => game.drainEvents().flatMap((e) => (e.type === 'notice' ? [e.message] : []));
    expect(notices().join()).toContain('smithing notes');
    expect(p().bag.some((s) => s?.item === 'mineKey')).toBe(false);

    // They are only paper until a smith has read them
    teleport(plot.pos.x, plot.pos.z + 3);
    locked.forEach(order);
    expect(queue).toHaveLength(1);
    game.state.told.push('joss-cart');
    const joss = game.state.entities.joss;
    teleport(joss.pos.x, joss.pos.z + 1.5);
    game.handle({ type: 'chat', entityId: p().id, targetId: 'joss' });
    expect(game.state.told).toContain('joss-notes');
    expect(notices()).toContain('Joss can now make: Iron Axe, Iron Shield, Iron Helmet, Iron Armor.');

    // Iron goes over hide.
    game.state.stash.pelt = 7;

    teleport(plot.pos.x, plot.pos.z + 3);
    locked.forEach(order);
    expect(queue.map((q) => q.output)).toEqual(['ironBlade', ...locked]);
  });
});

describe('scrapping gear', () => {
  it('turns bag gear into stash materials, only at the stash', () => {
    const { game, p, teleport } = setup();
    p().bag[0] = { item: 'woodenSword', count: 1 };
    p().bag[1] = { item: 'ironShield', count: 1 };
    const scrap = (bagIndex: number, item: 'woodenSword' | 'ironShield') =>
      game.handle({ type: 'scrap', entityId: p().id, bagIndex, item });
    teleport(0, 40);
    scrap(0, 'woodenSword');
    expect(errors(game.drainEvents())).toContain('You need to be at the outpost stash');
    expect(p().bag[0]).not.toBeNull();
    const stash = game.state.entities['stash'];
    teleport(stash.pos.x + 2, stash.pos.z);
    scrap(1, 'woodenSword'); // stale click: the slot holds something else
    expect(p().bag[1]?.item).toBe('ironShield');
    scrap(0, 'woodenSword');
    scrap(0, 'woodenSword');
    scrap(1, 'ironShield');
    expect(game.state.stash).toMatchObject({ wood: 2, ore: 4, plank: 2 });
    expect(p().bag.every((s) => !s)).toBe(true);
    expect(p().equipment.mainHand).toBe('woodenSword');
  });

  it('never gives back more than the item cost', () => {
    const { items, buildings } = loadConfig();
    const costs = [
      ...Object.values(buildings.buildings).flatMap((b) => b.workOrders.map((w) => [w.output, w.input] as const)),
      ...items.campfireRecipes.map((r) => [r.output, r.cost] as const),
    ];
    for (const [out, cost] of costs) {
      const scrap = items.gear[out as keyof typeof items.gear]?.scrap ?? {};
      for (const [m, n] of Object.entries(scrap)) expect(n).toBeLessThan(cost[m as keyof typeof cost] ?? 0);
    }
  });
});

describe('Wolfhide Satchel', () => {
  it('adds three bag slots once, keeps the contents, and survives death', () => {
    const { game, advance, p, teleport, settle } = setup();
    settle();
    game.state.buildings.forge.built = true;
    game.state.flags.leatherwork = true;
    game.state.stash.pelt = 20;
    p().bag[0] = { item: 'wood', count: 3 };
    const plot = game.state.entities['plot-forge'];
    teleport(plot.pos.x, plot.pos.z + 3);
    const order = () =>
      game.handle({ type: 'workOrder', entityId: p().id, building: 'forge', output: 'wolfhideSatchel', count: 5 });
    order();
    order();
    expect(game.state.stash.pelt).toBe(14);
    expect(errors(game.drainEvents())).toEqual(['You only need one of those']);
    advance(60_100);
    game.handle({ type: 'collect', entityId: p().id, building: 'forge', output: 'wolfhideSatchel' });
    expect(p().bag).toHaveLength(9);
    expect(p().bag[0]).toEqual({ item: 'wood', count: 3 });
    order();
    expect(game.state.stash.pelt).toBe(14);
    (game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(p());
    expect(p().bag).toHaveLength(9);
  });
});

describe('Roast Wolf', () => {
  const eatAt = (g: ReturnType<typeof setup>, bagIndex = 0) => g.game.handle({ type: 'eat', entityId: g.p().id, bagIndex });

  it('is roasted at the campfire, and lifts health and energy for fifteen minutes', () => {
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
    expect(errors(game.drainEvents())).toContain('You are too full to eat another yet');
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
    expect(errors(game.drainEvents())).toContain("You can't eat in the middle of a fight");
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
