import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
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

const build = () => game.handle({ type: 'debug', entityId: p().id, action: { kind: 'buildCamp' } });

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

describe('the camp', () => {
  it.each(['bare', 'built'])('has everything where it can be walked up to when it is %s', (state) => {
    const { zone } = game.cfg;
    if (state === 'built') build();
    const start = { ...p().pos };
    const spots = reachable(game);
    const close = (at: Vec2, r: number) => spots.some((s) => dist(s, at) < r);
    for (const s of zone.structures) expect(close(s, s.structure === 'shop' ? 2.4 : s.structure === 'crate' ? 1.9 : 3), s.id).toBe(true);
    for (const n of zone.nodes.filter((n) => n.z < 5)) expect(close(n, 2.2), `tree at ${n.x}, ${n.z}`).toBe(true);
    expect(close({ x: 0, z: 5 }, 1.5)).toBe(true);
    expect(close(start, 1)).toBe(true);
  });

  it('is safe: nothing follows you in, or lies in wait near it', () => {
    const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && game.world.zoneAt(e.pos) === 'thornwood' && !game.world.below(e.spawn)) expect(e.spawn.z).toBeGreaterThan(20);
    // On the volcano they keep to the crater, well out of reach of the camp on its rim.
    const { shift } = game.cfg.zone.volcano;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && game.world.zoneAt(e.pos) === 'volcano') expect(dist(e.pos, shift), e.id).toBeGreaterThan(25);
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
});

describe('the camp in a bottle', () => {
  const parts = ['campfire', 'stash', 'tent', 'map', 'crate'];

  it('goes up from anywhere in the clearing, once the cork is out', () => {
    const { bottle } = game.cfg.zone;
    game.handle({ type: 'interact', entityId: p().id });
    run(bottle.seconds / 2);
    expect(game.state.flags.campUp).toBe(false);
    for (const id of parts) expect(thing(id).unbuilt, id).toBe(true);
    run(bottle.seconds);
    expect(game.state.flags.campUp).toBe(true);
    for (const id of parts) expect(thing(id).unbuilt, id).toBe(false);
    // Those are still to be built.
    for (const id of ['forge', 'workbench']) expect(thing(id).unbuilt, id).toBe(true);
    expect(events.filter((e) => e.type === 'campUp')).toHaveLength(1);
    expect(game.world.resolve(p().pos, game.cfg.player.radius)).toEqual(p().pos);
  });

  it('stays shut out in the forest', () => {
    p().pos = { x: 0, z: 40 };
    game.handle({ type: 'interact', entityId: p().id });
    run(2);
    expect(game.state.flags.campUp).toBe(false);
  });

  it('comes before the forge, which has no place until then', () => {
    p().pos = { x: thing('forge').pos.x - 3, z: thing('forge').pos.z };
    game.handle({ type: 'interact', entityId: p().id });
    run(2);
    expect(game.state.flags.campUp).toBe(true);
  });

  it('is still up after a save, and in an old one with a fire', () => {
    const reopen = (raw: unknown) => {
      const save = readSave(JSON.parse(JSON.stringify(raw)), game.cfg);
      if (typeof save === 'string') throw new Error(save);
      game = new Game({ clock: () => now, seed: 1 });
      game.load(save);
    };
    reopen(game.save());
    expect(game.state.flags.campUp).toBe(false);
    game.state.flags.campUp = true;
    const save = game.save();
    reopen(save);
    for (const id of parts) expect(thing(id).unbuilt, id).toBe(false);
    reopen({ ...save, version: 10, built: [], flags: { fireLit: true } });
    for (const id of parts) expect(thing(id).unbuilt, id).toBe(false);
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

  it('are safe from fire, but a nest of spiders can be burnt: only those from there stop coming back', () => {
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

  it('come back to the clearing, after ten minutes', () => {
    const { goblins } = game.cfg.zone.camps.find((c) => c.id === 'clearing')!;
    for (const { id } of goblins) kill(id);
    run(0.1);
    const start = now;
    now = start + 590_000;
    run(0.1);
    for (const { id } of goblins) expect(thing(id)).toMatchObject({ state: 'dead' });
    now = start + 601_000;
    run(0.1);
    for (const { id } of goblins) expect(thing(id)).toMatchObject({ state: 'idle' });
  });
});
