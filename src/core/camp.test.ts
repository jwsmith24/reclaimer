import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import type { EnemyEntity, GameEvent, PlayerEntity, StructureEntity } from './types';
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

describe('the goblins', () => {
  const kill = (id: string) => {
    p().targetId = id;
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'killTarget' } });
  };

  it('have archers with them everywhere, or a shaman, who may drop a bow worth less than a good one', () => {
    const packs = new Map<string, string[]>();
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && (e.enemyType.startsWith('goblin') || e.enemyType === 'shaman')) packs.set(e.packId!, [...(packs.get(e.packId!) ?? []), e.enemyType]);
    expect(packs.size).toBeGreaterThanOrEqual(3);
    for (const [pack, types] of packs) if (types.length > 1) expect(types.includes('goblinArcher') || types.includes('shaman'), pack).toBe(true);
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

  it('have one by the stream who fishes, and may have caught something', () => {
    const fisher = game.state.entities['clearing-2'] as EnemyEntity;
    const { x, z } = fisher.spawn;
    expect(game.world.toWater(fisher.spawn)).toBeGreaterThan(0);
    // As far as the net goes
    expect(game.world.toWater({ x: x + Math.sin(fisher.spawnYaw) * 1.55, z: z + Math.cos(fisher.spawnYaw) * 1.55 })).toBeLessThan(0);
    run(20);
    expect(dist(fisher.pos, fisher.spawn)).toBe(0);
    const caught = Array.from({ length: 40 }, () => {
      Object.assign(fisher, { state: 'idle', hp: fisher.maxHp });
      kill(fisher.id);
      return fisher.loot.map((l) => l.item);
    }).flat();
    expect(caught).toEqual(expect.arrayContaining(['trout', 'mudwhisker']));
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
