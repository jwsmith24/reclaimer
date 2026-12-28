import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { nearestInteraction } from './interact';
import { readSave } from './save';
import type { EnemyEntity, GameEvent, PlayerEntity, StructureEntity, Vec2 } from './types';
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
beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
});

/** Everywhere that can be walked to from the campfire, on a grid. */
function reachable(g: Game) {
  const STEP = 0.8;
  const start = g.cfg.zone.respawnPoint;
  const key = (i: number, k: number) => `${i} ${k}`;
  const seen = new Map<string, Vec2>([[key(0, 0), start]]);
  const queue: [number, number][] = [[0, 0]];
  while (queue.length) {
    const [i, k] = queue.pop()!;
    for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [ni, nk] = [i + di, k + dk];
      const at = { x: start.x + ni * STEP, z: start.z + nk * STEP };
      if (seen.has(key(ni, nk)) || at.z > 6 || dist(g.world.resolve(at, g.cfg.player.radius), at) > 0.05) continue;
      seen.set(key(ni, nk), at);
      queue.push([ni, nk]);
    }
  }
  return [...seen.values()];
}

/** Lights the fire and goes for a walk, which is when Bess comes. */
const bessComes = () => {
  game.state.flags.fireLit = true;
  p().pos = { x: 0, z: 46 };
  run(1.1);
  p().pos = { ...game.cfg.zone.respawnPoint };
  run(0.2);
};

describe('the camp', () => {
  it('has everything where it can be walked up to, before and after the wagon comes', () => {
    const { people, zone } = game.cfg;
    const check = () => {
      const spots = reachable(game);
      const close = (at: Vec2, r: number) => spots.some((s) => dist(s, at) < r);
      for (const s of zone.structures) expect(close(s, s.structure === 'shop' ? 2.4 : 3), s.id).toBe(true);
      for (const n of zone.nodes.filter((n) => n.z < 5)) expect(close(n, 2.2), `tree at ${n.x}, ${n.z}`).toBe(true);
      expect(close({ x: 0, z: 5 }, 1.5)).toBe(true);
      return close;
    };
    check();
    bessComes();
    const close = check();
    for (const who of people) expect(close(who, 1.6), who.id).toBe(true);
    expect(close(zone.town.wagon, 2.6)).toBe(true);
  });

  it('has wood enough for the fire just outside', () => {
    const { nodes, fire, town } = game.cfg.zone;
    const near = nodes.filter((n) => n.type === 'tree' && Math.abs(n.x) < 12 && n.z < town.maxZ + 18);
    expect(near.length).toBeGreaterThanOrEqual(fire.wood);
  });

  it('is safe: nothing follows you in, or lies in wait near it', () => {
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && !game.world.below(e.spawn)) expect(e.spawn.z).toBeGreaterThan(20);
    wolf.spawn = { x: 0, z: 8 };
    wolf.pos = { x: 0, z: 5 };
    p().pos = { x: 0, z: 2 };
    run(0.3);
    expect(wolf.targetId).toBe(p().id);
    p().pos = { x: 0, z: -4 };
    for (let i = 0; i < 50; i++) {
      run(0.1);
      expect(wolf.pos.z).toBeGreaterThanOrEqual(0);
    }
    expect(wolf.targetId).toBeNull();
    expect(p().hp).toBe(p().maxHp);
  });

  it('lets you trade at the wagon or with Bess by the fire', () => {
    bessComes();
    const { pos } = thing('bess');
    expect(nearestInteraction(game.state, game.world, game.cfg, p().id, { x: pos.x - 1, z: pos.z - 1 })).toMatchObject({ entity: { id: 'bess' } });
    const { wagon } = game.cfg.zone.town;
    const beside = game.world.resolve({ x: wagon.x - 1.6, z: wagon.z }, 0.5);
    expect(nearestInteraction(game.state, game.world, game.cfg, p().id, beside)).toMatchObject({ entity: { id: 'wagon' } });
    p().gold = 50;
    for (const at of [beside, { x: pos.x - 1, z: pos.z - 1 }]) {
      p().pos = at;
      game.handle({ type: 'buy', entityId: p().id, shop: 'wagon', item: 'arrow' });
    }
    expect(p().quiver).toBe(20);
  });
});

describe('the fire', () => {
  const light = () => game.handle({ type: 'interact', entityId: p().id, targetId: 'campfire' });
  const beside = () => {
    const { pos } = thing('campfire');
    p().pos = { x: pos.x, z: pos.z - 2 };
  };

  it('is out to begin with, and takes wood to light', () => {
    const { fire } = game.cfg.zone;
    beside();
    p().bag[1] = { item: 'meat', count: 1 };
    game.handle({ type: 'craft', entityId: p().id, item: 'roastMeat' });
    light();
    run(3);
    expect(game.state.flags.fireLit).toBe(false);
    expect(events).toContainEqual({ type: 'error', entityId: p().id, message: 'The fire is out' });
    expect(events.filter((e) => e.type === 'notice').map((e) => e.type === 'notice' && e.message)).toEqual([fire.cold]);
    // Some from the bag and the rest from the chest
    p().bag[0] = { item: 'wood', count: 1 };
    game.state.stash.wood = fire.wood;
    light();
    run(fire.seconds + 0.2);
    expect(game.state.flags.fireLit).toBe(true);
    expect(game.state.stash.wood).toBe(1);
    expect(events.some((e) => e.type === 'fireLit')).toBe(true);
    events = [];
    light();
    run();
    expect(events).toContainEqual(expect.objectContaining({ type: 'openPanel', panel: 'campfire' }));
  });

  it('is needed for the forge as well', () => {
    const { pos } = thing('forge');
    p().pos = { x: pos.x - 2, z: pos.z };
    p().bag = p().bag.map(() => ({ item: 'ore', count: 10 }));
    game.handle({ type: 'interact', entityId: p().id, targetId: 'forge' });
    game.handle({ type: 'order', entityId: p().id, shop: 'forge', output: 'ironBlade' });
    run();
    expect(events.some((e) => e.type === 'openPanel' || e.type === 'traded')).toBe(false);
    expect(events).toContainEqual(expect.objectContaining({ type: 'notice', message: game.cfg.zone.fire.coldForge }));
  });

  it('brings Bess, but only while nobody is looking', () => {
    const { comes } = game.cfg.people[0];
    const told = () => events.filter((e) => e.type === 'notice' && e.message === comes.notice).length;
    p().pos = { x: 0, z: 60 };
    run(1.1);
    expect(thing('bess')).toBeUndefined();
    p().pos = { ...game.cfg.zone.respawnPoint };
    game.state.flags.fireLit = true;
    run(30);
    expect(thing('bess')).toBeUndefined();
    p().pos = { x: 0, z: 46 };
    run(1.1);
    expect(thing('bess')).toBeDefined();
    expect(thing('wagon')).toMatchObject({ structure: 'shop' });
    expect(told()).toBe(0);
    p().pos = { x: 0, z: -10 };
    run(1.1);
    run(1.1);
    expect(told()).toBe(1);
    // In the way, as anybody is
    const { pos } = thing('bess');
    expect(dist(game.world.resolve(pos, 0.5), pos)).toBeGreaterThan(0.3);
  });

  it('is still lit after a save, with Bess beside it', () => {
    bessComes();
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    game = new Game({ clock: () => now, seed: 1 });
    game.load(save);
    expect(game.state.flags.fireLit).toBe(true);
    expect(thing('bess')).toBeDefined();
    expect(thing('wagon')).toBeDefined();
  });
});

describe('losing your pack', () => {
  it('is a quest only if you take it up, and over once you have it back', () => {
    p().pos = { x: 5, z: 50 };
    p().bag[0] = { item: 'ore', count: 4 };
    (game as unknown as { killPlayer(x: PlayerEntity): void }).killPlayer(p());
    run();
    const [quest] = game.state.quests;
    expect(quest).toMatchObject({ status: 'offered', pointsTo: 'bag-1' });
    p().pos = { ...thing('board').pos };
    game.handle({ type: 'acceptQuest', entityId: p().id, questId: quest.id });
    expect(game.state.quests[0].status).toBe('active');
    p().pos = { ...thing('bag-1').pos };
    game.handle({ type: 'interact', entityId: p().id, targetId: 'bag-1' });
    run();
    expect(game.state.quests).toEqual([]);
    expect(events.filter((e) => e.type === 'questCompleted')).toHaveLength(1);
  });
});

describe('the goblins', () => {
  const kill = (id: string) => {
    p().targetId = id;
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'killTarget' } });
  };

  it('have archers with them everywhere, who may drop a bow worth less than a good one', () => {
    const packs = new Map<string, string[]>();
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e.enemyType.startsWith('goblin')) packs.set(e.packId!, [...(packs.get(e.packId!) ?? []), e.enemyType]);
    expect(packs.size).toBeGreaterThanOrEqual(3);
    for (const [pack, types] of packs) if (types.length > 1) expect(types, pack).toContain('goblinArcher');
    const { gear } = game.cfg.items;
    expect(gear.goblinBow.grants).toBe('shoot');
    expect(gear.goblinBow.damage).toBeLessThan(gear.huntersBow.damage!);
    const drops = Array.from({ length: 200 }, () => {
      const e = game.state.entities['clearing-archer'] as EnemyEntity;
      Object.assign(e, { state: 'idle', hp: e.maxHp });
      kill(e.id);
      return e.loot.map((l) => l.item);
    });
    const bows = drops.filter((d) => d.includes('goblinBow')).length;
    expect(bows).toBeGreaterThan(35);
    expect(bows).toBeLessThan(90);
    expect(drops.some((d) => d.includes('arrow'))).toBe(true);
  });

  it('loose arrows that can be stepped out of the way of, and kicked in the middle of drawing', () => {
    const archer = game.state.entities['clearing-archer'] as EnemyEntity;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e !== archer) Object.assign(e, { state: 'dead', respawnAt: null });
    const until = (done: () => boolean, each = () => {}) => {
      for (let i = 0; i < 300 && !done(); i++) {
        each();
        run(0.1);
      }
      expect(done()).toBe(true);
    };
    const shots = () => events.filter((e) => e.type === 'shot').length;
    const hurt = () => events.filter((e) => e.type === 'damageDealt' && e.targetId === p().id && e.ability === 'Arrow').length;
    const at = { x: archer.pos.x + 9, z: archer.pos.z };
    p().pos = { ...at };
    until(() => shots() === 1);
    until(() => hurt() === 1);
    until(() => shots() === 2);
    p().pos = { x: at.x, z: at.z + 3 };
    until(() => events.some((e) => e.type === 'missed' && e.targetId === p().id));
    expect(hurt()).toBe(1);
    until(() => !!archer.cast);
    p().pos = { x: archer.pos.x + 1.5, z: archer.pos.z };
    p().yaw = -Math.PI / 2;
    p().targetId = archer.id;
    game.handle({ type: 'cast', entityId: p().id, ability: 'kick' });
    run();
    expect(events.some((e) => e.type === 'interrupted')).toBe(true);
  });

  it('stand on open ground, by their fires', () => {
    for (const c of game.cfg.zone.camps) for (const g of c.goblins) {
      expect(dist(game.world.resolve(g, 0.5), g), g.id).toBeLessThan(0.05);
      expect(dist(g, c), g.id).toBeLessThan(12);
    }
  });

  it('are not the only ones whose nest can be burnt: spiders stop coming back too, but only those from there', () => {
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', respawnAt: now + 1e9 });
    const [near, deep] = [game.state.entities['spider-0'], game.state.entities['spider-4']] as EnemyEntity[];
    for (const e of [near, deep]) e.respawnAt = now + 5000;
    const { pos } = thing('nest-hall');
    p().pos = { x: pos.x, z: pos.z - 1.6 };
    game.handle({ type: 'interact', entityId: p().id, targetId: 'nest-hall' });
    run(6);
    expect(near.state).toBe('dead');
    expect(deep.state).not.toBe('dead');
  });

  it('come back to the clearing until their totem burns', () => {
    const { goblins } = game.cfg.zone.camps.find((c) => c.id === 'clearing')!;
    for (const { id } of goblins) kill(id);
    run(0.1);
    const back = (game.state.entities[goblins[0].id] as EnemyEntity).respawnAt!;
    now = back + 100;
    run(0.1);
    for (const { id } of goblins) expect(thing(id)).toMatchObject({ state: 'idle' });
    for (const { id } of goblins) kill(id);
    const { pos } = thing('goblin-totem');
    p().pos = { x: pos.x, z: pos.z - 1.6 };
    game.handle({ type: 'interact', entityId: p().id, targetId: 'goblin-totem' });
    run(2);
    expect(game.state.jobs).toEqual(['goblin-totem']);
    now += 86_400_000;
    run(0.1);
    for (const { id } of goblins) expect(thing(id)).toMatchObject({ state: 'dead' });
  });
});
