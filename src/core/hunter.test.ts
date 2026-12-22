import { describe, expect, it } from 'vitest';
import { arrowsOf } from './bag';
import { loadConfig } from './config';
import { Game } from './game';
import { nearestInteraction } from './interact';
import type { EnemyEntity, GameEvent, ItemId, PlayerEntity } from './types';
import { direction, dist, World, yawTo } from './world';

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
  const p = game.state.entities[game.state.playerId] as PlayerEntity;
  const stand = (x: number, z: number, yaw = 0) => {
    p.pos = { x, z };
    p.yaw = yaw;
  };
  const use = (targetId: string) => game.handle({ type: isPerson(game, targetId) ? 'chat' : 'interact', entityId: p.id, targetId });
  const enemy = (id: string) => game.state.entities[id] as EnemyEntity;
  const findHunter = () => {
    const { hunter } = game.cfg.zone;
    stand(hunter.x + 2, hunter.z);
    use('hunter');
  };
  const craft = (item: ItemId) => {
    const fire = game.state.entities['campfire'].pos;
    stand(fire.x, fire.z + 2);
    game.handle({ type: 'craft', entityId: p.id, item });
  };
  /** Stands a wolf up in the open, well within bowshot. */
  const mark = (gap = 14) => {
    const wolf = enemy('pack-a-wolf-0');
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e !== wolf) e.state = 'dead';
    p.equipment.ranged = 'huntersBow';
    stand(wolf.pos.x, wolf.pos.z - gap);
    return wolf;
  };
  const shoot = () => game.handle({ type: 'cast', entityId: p.id, ability: 'shoot' });
  const arrows = () => arrowsOf(p);
  return { game, advance, p, stand, use, enemy, findHunter, craft, mark, shoot, arrows };
}

const errors = (events: GameEvent[]) => events.flatMap((e) => (e.type === 'error' ? [e.message] : []));

describe('the old hunter', () => {
  it('lies east of the gate, closer than the first rocks, away from any wolves', () => {
    const { zone, enemies } = loadConfig();
    const gate = { x: 0, z: 0 };
    expect(zone.hunter.x).toBeLessThan(-15);
    expect(direction(gate, zone.hunter)).toContain('east');
    for (const n of zone.nodes.filter((n) => n.type === 'rock')) expect(dist(gate, zone.hunter)).toBeLessThan(dist(gate, n));
    for (const w of zone.packs.flatMap((k) => k.wolves)) expect(dist(w, zone.hunter)).toBeGreaterThan(enemies.types.wolf.aggroRadius + 5);
    expect(new World(zone).trees.every((t) => dist(t, zone.hunter) >= zone.hunter.clear)).toBe(true);
  });

  it('teaches you to make arrows, once', () => {
    const { game, findHunter, craft, p } = setup();
    p.bag[0] = { item: 'wood', count: 2 };
    p.bag[1] = { item: 'ore', count: 1 };
    craft('arrow');
    expect(p.bag[0]?.item).toBe('wood');
    findHunter();
    const notices = () => game.drainEvents().filter((e) => e.type === 'notice').length;
    expect(notices()).toBe(1);
    findHunter();
    expect(notices()).toBe(0);
    craft('arrow');
    expect(p.quiver).toBe(10);
    expect(p.bag.every((x) => !x)).toBe(true);
  });

  it('has Edda string the bow, from silk in the bag and the stash together, only once', () => {
    const { game, findHunter, advance, use, stand, p } = setup();
    game.handle({ type: 'debug', entityId: p.id, action: { kind: 'settle' } });
    const { edda } = game.state.entities;
    stand(edda.pos.x, edda.pos.z + 1.5);
    const strung = () => p.equipment.ranged;
    game.state.stash.wood = 8;
    use('edda');
    use('edda');
    findHunter();
    stand(edda.pos.x, edda.pos.z + 1.5);
    use('edda');
    expect(game.state.told).toEqual(['edda-intro', 'edda-hello', 'edda-bow']);
    p.bag[0] = { item: 'silk', count: 3 };
    use('edda');
    expect(strung()).toBeNull();
    game.state.stash.silk = 2;
    use('edda');
    expect(strung()).toBe('huntersBow');
    expect(game.state.flags.bowMended).toBe(true);
    expect(game.state.stash.silk).toBe(1);
    expect(p.bag[0]).toBeNull();
    game.state.stash.silk = 9;
    use('edda');
    advance(100);
    expect(game.state.stash.silk).toBe(9);
  });

  it('has Edda make more bows once she has seen that one, and twice the arrows you would', () => {
    const { game, advance, stand, p } = setup();
    game.handle({ type: 'debug', entityId: p.id, action: { kind: 'settle' } });
    game.state.buildings.lumberYard.built = true;
    game.cfg.supplies = []; // nobody brings any more in
    Object.assign(game.state.stash, { plank: 4, silk: 4, wood: 2, ore: 1 });
    const { pos } = game.state.entities['plot-lumberYard'];
    stand(pos.x, pos.z + 3);
    const order = (output: 'arrow' | 'huntersBow') => game.handle({ type: 'workOrder', entityId: p.id, building: 'lumberYard', output, count: 1 });
    order('huntersBow');
    order('arrow');
    expect(errors(game.drainEvents())).toEqual(["You don't know how to make that yet", "You don't know how to make that yet"]);
    game.state.flags.hunterFound = game.state.flags.bowMended = true;
    order('huntersBow');
    order('arrow');
    advance(91_000);
    expect(game.state.stash).toMatchObject({ plank: 0, silk: 0, wood: 0, ore: 0 });
    for (const output of ['arrow', 'huntersBow'] as const) game.handle({ type: 'collect', entityId: p.id, building: 'lumberYard', output });
    expect(p.quiver).toBe(20);
    expect(p.equipment.ranged).toBe('huntersBow');
    expect(game.state.buildings.lumberYard.ready).toEqual([]);
  });

  it('makes nothing, and takes nothing, when the bag has no room', () => {
    const { game, findHunter, craft, p } = setup();
    findHunter();
    p.quiver = 25;
    p.bag = p.bag.map(() => ({ item: 'meat', count: 10 }));
    game.state.stash.wood = 2;
    game.state.stash.ore = 1;
    game.drainEvents();
    craft('arrow');
    expect(errors(game.drainEvents())).toEqual(['Bag full']);
    expect(game.state.stash).toMatchObject({ wood: 2, ore: 1 });
  });

  it('runs the whole quest from the story Bess tells to the finished bow', () => {
    const { game, findHunter, advance, stand, use, p } = setup();
    const quest = () => game.state.quests.find((q) => q.id === 'hunter')!;
    const have = () => quest().steps.map((s) => s.have);
    game.handle({ type: 'debug', entityId: p.id, action: { kind: 'settle' } });
    const { bess, edda } = game.state.entities;
    const see = (who: typeof bess) => {
      stand(who.pos.x + 1, who.pos.z + 1);
      use(who.id);
      advance(100);
    };
    see(bess); // who says who she is first
    expect(quest().status).toBe('offered');
    see(bess);
    expect(quest().status).toBe('active');
    findHunter();
    advance(100);
    expect(have()).toEqual([1, 0, 0, 0, 0, 0]);
    game.state.told.push('edda-intro', 'edda-hello');
    see(edda);
    expect(have()).toEqual([1, 1, 0, 0, 0, 0]);
    game.state.flags.ogreDefeated = true;
    const { door } = game.cfg.zone.mine;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
    stand(door.x, door.z - 3);
    use('mine-door');
    advance(1500);
    p.bag[0] = { item: 'silk', count: 3 };
    advance(100);
    expect(have()).toEqual([1, 1, 1, 3, 0, 0]);
    p.bag[0].count = 4;
    advance(100);
    see(edda);
    expect(quest().status).toBe('active');
    see(bess);
    expect(quest().status).toBe('done');
  });
});

describe('the quiver', () => {
  it('fills before the bag, is used after it, and tips out and back', () => {
    const { game, advance, p, findHunter, craft, mark, shoot, arrows } = setup();
    findHunter();
    game.state.stash.wood = game.state.stash.ore = 50;
    for (let i = 0; i < 4; i++) craft('arrow');
    expect(p.quiver).toBe(30);
    expect(p.bag[0]).toEqual({ item: 'arrow', count: 10 });
    mark();
    shoot();
    advance(1300);
    expect(p.quiver).toBe(30);
    expect(p.bag[0]).toEqual({ item: 'arrow', count: 9 });
    game.handle({ type: 'unequip', entityId: p.id, slot: 'quiver' });
    expect(p.quiver).toBe(0);
    expect(arrows()).toBe(39);
    game.handle({ type: 'equip', entityId: p.id, bagIndex: 0 });
    expect(p.quiver).toBe(30);
    expect(arrows()).toBe(39);
  });

  it('keeps its arrows when the bag is full, and drops them on death', () => {
    const { game, p } = setup();
    p.quiver = 12;
    p.bag = p.bag.map(() => ({ item: 'wood', count: 10 }));
    game.drainEvents();
    game.handle({ type: 'unequip', entityId: p.id, slot: 'quiver' });
    expect(p.quiver).toBe(12);
    expect(errors(game.drainEvents())).toEqual(['Bag full']);
    (game as unknown as { killPlayer(x: PlayerEntity): void }).killPlayer(p);
    expect(p.quiver).toBe(0);
    const pack = Object.values(game.state.entities).find((e) => e.type === 'bag');
    expect(pack?.type === 'bag' && pack.items).toContainEqual({ item: 'arrow', count: 12 });
    p.pos = { ...pack!.pos };
    game.handle({ type: 'interact', entityId: p.id, targetId: pack!.id });
    expect(p.quiver).toBe(12);
  });
});

describe('the bow', () => {
  it('takes an arrow and does its damage when the arrow lands', () => {
    const { game, advance, p, mark, shoot, arrows } = setup();
    const wolf = mark();
    p.bag[0] = { item: 'arrow', count: 2 };
    shoot();
    expect(p.targetId).toBe(wolf.id);
    advance(1200);
    expect(arrows()).toBe(1);
    expect(wolf.hp).toBe(wolf.maxHp);
    const shot = game.drainEvents().find((e) => e.type === 'shot');
    expect(shot).toMatchObject({ targetId: wolf.id });
    advance(400);
    expect(wolf.hp).toBeLessThan(wolf.maxHp);
    expect(wolf.state).not.toBe('idle');
  });

  it('leaves about a fifth of the arrows that hit whole on the body', () => {
    const { game, advance, p, mark } = setup();
    const wolf = mark();
    const hit = (n: number) => {
      wolf.state = 'chase';
      wolf.hp = wolf.maxHp;
      wolf.arrowsIn = n;
      wolf.hp = 1;
      (game as unknown as { damageEnemy(...a: unknown[]): void }).damageEnemy(p, wolf, 5, null, false);
      return wolf.loot.find((s) => s.item === 'arrow')?.count ?? 0;
    };
    const found = hit(2000);
    expect(found).toBeGreaterThan(340);
    expect(found).toBeLessThan(460);
    expect(wolf.lootOwnerId).toBe(p.id);
    // Killed by hand the next time, it has none left in it.
    expect(wolf.arrowsIn).toBe(0);
    expect(hit(0)).toBe(0);
    // One that lands counts; one that is shrugged off on the way home does not.
    wolf.state = 'idle';
    wolf.hp = wolf.maxHp = 1e6;
    p.bag[0] = { item: 'arrow', count: 2 };
    p.energy = 100;
    game.handle({ type: 'cast', entityId: p.id, ability: 'shoot' });
    advance(1900);
    expect(wolf.arrowsIn).toBe(1);
  });

  it('needs arrows, the bow, range, and steady feet', () => {
    const { game, advance, p, mark, shoot, arrows } = setup();
    const wolf = mark();
    shoot();
    expect(errors(game.drainEvents())).toEqual(['You are out of arrows']);
    p.bag[0] = { item: 'arrow', count: 5 };
    shoot();
    advance(500);
    game.handle({ type: 'move', entityId: p.id, pos: { x: p.pos.x + 0.4, z: p.pos.z }, yaw: 0 });
    advance(1500);
    expect(arrows()).toBe(5);
    p.targetId = wolf.id;
    p.pos.z = wolf.pos.z - 30;
    game.drainEvents();
    shoot();
    expect(errors(game.drainEvents())).toEqual(['Out of range']);
    p.equipment.ranged = null;
    p.pos.z = wolf.pos.z - 14;
    shoot();
    expect(p.cast).toBeNull();
  });

  it('carries thirty arrows to a slot, which the stash leaves alone', () => {
    const { game, p, stand } = setup();
    game.handle({ type: 'debug', entityId: p.id, action: { kind: 'giveBow' } });
    game.handle({ type: 'unequip', entityId: p.id, slot: 'quiver' });
    expect(p.bag.filter(Boolean)).toEqual([{ item: 'arrow', count: 30 }]);
    const stash = game.state.entities['stash'].pos;
    stand(stash.x, stash.z + 2);
    p.bag[1] = { item: 'silk', count: 2 };
    game.handle({ type: 'deposit', entityId: p.id });
    expect(p.bag.filter(Boolean)).toEqual([{ item: 'arrow', count: 30 }]);
    expect(game.state.stash.silk).toBe(2);
  });
});

describe('the mine', () => {
  const inside = () => {
    const s = setup();
    s.game.handle({ type: 'debug', entityId: s.p.id, action: { kind: 'teleport', to: 'insideMine' } });
    return s;
  };

  it('stays shut until the ogre is dead, then lets you in and out', () => {
    const { game, advance, stand, use, p } = setup();
    const { door } = game.cfg.zone.mine;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
    stand(door.x, door.z - 3);
    use('mine-door');
    expect(errors(game.drainEvents())).toEqual([door.lockedMessage]);
    game.state.flags.ogreDefeated = true;
    use('mine-door');
    advance(1300);
    expect(game.world.below(p.pos)).toBe('mine');
    use('mine-exit');
    expect(game.world.below(p.pos)).toBe(null);
    expect(nearestInteraction(game.state, game.world, game.cfg, p.id, p.pos)).toMatchObject({ entity: { id: 'mine-door' } });
  });

  it('has room to reach every vein and spider, on open floor', () => {
    const { game } = setup();
    const { nodes, spiders, cocoons, glows, entry, rooms } = game.cfg.zone.mine.interior;
    const free = (q: { x: number; z: number }, r: number) => dist(game.world.resolve(q, r), q) < 0.01;
    expect(free(entry, 0.5)).toBe(true);
    for (const s of spiders) expect(free(s, 0.8)).toBe(true);
    for (const n of [...nodes, ...cocoons, ...glows]) expect(rooms.some((r) => n.x >= r.minX && n.x <= r.maxX && n.z >= r.minZ && n.z <= r.maxZ)).toBe(true);
    for (const n of nodes) {
      const spots = Array.from({ length: 16 }, (_, i) => ({ x: n.x + Math.sin(i * 0.393) * 2.4, z: n.z + Math.cos(i * 0.393) * 2.4 }));
      expect(spots.some((q) => free(q, 0.5))).toBe(true);
    }
    // Far richer than the forest
    expect(nodes.length).toBeGreaterThan(game.cfg.zone.nodes.filter((n) => n.type === 'richOre').length * 3);
  });

  it('spiders hide until you are close, then drop silk, and come back', () => {
    const { game, advance, p, stand, enemy } = inside();
    const spider = enemy('spider-0');
    p.equipment.ranged = 'huntersBow';
    p.bag[0] = { item: 'arrow', count: 5 };
    stand(spider.pos.x + 2.5, spider.pos.z - 10, 0);
    game.handle({ type: 'cast', entityId: p.id, ability: 'shoot' });
    expect(errors(game.drainEvents())).toContain('No target selected');
    stand(spider.pos.x, spider.pos.z - 6, 0);
    advance(200);
    expect(spider.state).toBe('chase');
    const { x, z } = spider.pos;
    advance(700);
    expect(spider.pos).toEqual({ x, z });
    let silk = 0;
    for (let i = 0; i < 7; i++) {
      const s = enemy(`spider-${i}`);
      p.targetId = s.id;
      game.handle({ type: 'debug', entityId: p.id, action: { kind: 'killTarget' } });
      silk += s.loot.reduce((n, l) => n + (l.item === 'silk' ? l.count : 0), 0);
    }
    expect(silk).toBeGreaterThanOrEqual(4);
    stand(-300, 2);
    advance(241_000);
    expect(spider.state).toBe('idle');
  });

  it('arrows do not go through the walls', () => {
    const { game, p, stand, enemy } = inside();
    const far = enemy('spider-3');
    p.equipment.ranged = 'huntersBow';
    p.bag[0] = { item: 'arrow', count: 5 };
    const from = { x: -308, z: 27 };
    stand(from.x, from.z, yawTo(from, far.pos));
    p.targetId = far.id;
    game.handle({ type: 'cast', entityId: p.id, ability: 'shoot' });
    expect(errors(game.drainEvents())).toEqual(['There is no clear shot']);
  });
});
