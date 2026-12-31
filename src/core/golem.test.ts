import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import type { AbilityId, EnemyEntity, GameEvent, PlayerEntity, Vec2 } from './types';
import { LAVA, onPath, REFUGE } from './volcano';
import { dist, forward, yawTo } from './world';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const golem = () => game.state.entities['magma-golem'] as EnemyEntity;
const { shift, crater, swell, nodes, golem: post } = new Game().cfg.zone.volcano;
const inCrater = (at: Vec2) => ({ x: at.x + crater.x + shift.x, z: at.z + crater.z + shift.z });
const round = (swell.low + swell.up + swell.high + swell.down) * 1000;
const told = (text: string) => events.filter((e) => e.type === 'notice' && e.message === text).length;
const run = (seconds: number, each = () => {}) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    each();
    game.tick();
    events.push(...game.drainEvents());
  }
};
const stand = (at: Vec2) => void (p().pos = game.world.resolve(at, 0.5));
/** Puts you within reach of him. */
const face = (gap = 3) => {
  const f = forward(golem().yaw);
  stand({ x: golem().pos.x + f.x * gap, z: golem().pos.z + f.z * gap });
  p().yaw = yawTo(p().pos, golem().pos);
  game.handle({ type: 'target', entityId: p().id, targetId: golem().id });
};
/** The lava stays where it is. */
const calm = () => void (game.cfg.zone.volcano.swell.by = 0);
const cast = (ability: AbilityId) => game.handle({ type: 'cast', entityId: p().id, ability });

beforeEach(() => {
  // The lava has just gone down.
  now = round * 1000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'equipSet', set: 'iron' } });
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'golem' } });
});

describe('the magma golem', () => {
  it('stands on the floor, clear of the end of the path', () => {
    const { aggroRadius, radius } = game.cfg.enemies.types.magmaGolem;
    expect(dist(game.world.resolve(golem().pos, radius), golem().pos)).toBeLessThan(0.05);
    expect(dist(p().pos, golem().pos)).toBeGreaterThan(aggroRadius);
    for (let turn = 0; turn <= 1.75; turn += 0.01) expect(dist(inCrater(onPath(turn)), golem().pos), `after ${turn} turns`).toBeGreaterThan(aggroRadius);
    for (const n of nodes) expect(dist(n, post), `${n.type} at ${n.x}, ${n.z}`).toBeGreaterThan(3);
    run(3);
    expect(golem().state).toBe('idle');
  });

  it('draws in the heat while he is after you, and says so', () => {
    calm();
    game.cfg.enemies.damageMultiplier = 0;
    p().heat = 0.5;
    run(2);
    expect(p().heat).toBeGreaterThan(0.55);
    face();
    run(20);
    expect(told(post.wakes)).toBe(1);
    expect(p().heat).toBeLessThan(0.3);
    // No worse than his fists
    expect(events.some((e) => e.type === 'died')).toBe(false);
  });

  it('comes after you onto the high rock, and up the path when the lava rises', () => {
    game.cfg.enemies.damageMultiplier = 0;
    face();
    run(1);
    stand(inCrater(REFUGE));
    run(8);
    expect(golem().state).toBe('attack');
    // The first of the path that stays dry
    stand(inCrater(onPath(1.65)));
    expect(game.world.heightAt(p().pos.x, p().pos.z)).toBeGreaterThan(LAVA + swell.by + 0.1);
    run(20, () => expect(game.world.canWalk(golem().pos)).toBe(true));
    expect(golem().targetId).toBe(p().id);
    expect(dist(golem().pos, p().pos)).toBeLessThan(5);
  });

  it('goes home and mends if he would have to go all the way round to whoever is shooting at him', () => {
    calm();
    game.cfg.enemies.damageMultiplier = 0;
    face();
    run(1);
    golem().hp -= 300;
    // On the path, straight above him
    stand(inCrater(onPath(0.96)));
    run(60);
    expect(golem().hp).toBe(golem().maxHp);
    expect(golem().state).toBe('idle');
    expect(dist(golem().pos, golem().spawn)).toBeLessThan(0.5);
  });

  it('has a fist to step away from and an eruption to kick', () => {
    calm();
    game.cfg.enemies.damageMultiplier = 0;
    face();
    const until = (ability: string) => {
      for (let i = 0; i < 400 && golem().cast?.ability !== ability; i++) run(0.1);
      expect(golem().cast?.ability).toBe(ability);
    };
    until('moltenFist');
    expect(golem().cast!.interruptible).toBe(false);
    const f = forward(golem().yaw);
    stand({ x: golem().pos.x - f.x * 3, z: golem().pos.z - f.z * 3 });
    run(2.5);
    expect(events).toContainEqual(expect.objectContaining({ type: 'missed', text: 'Avoided!' }));
    until('eruption');
    p().yaw = yawTo(p().pos, golem().pos);
    cast('kick');
    run(0.2);
    expect(golem().cast).toBeNull();
    expect(golem().staggeredUntil).toBeGreaterThan(now);
  });

  it('leaves ember and dark iron, and is a long time coming back', () => {
    face();
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'killTarget' } });
    run(0.2);
    expect(told(post.dies)).toBe(1);
    expect(golem().loot.map((l) => l.item).sort()).toEqual(['darkIron', 'ember']);
    expect(golem().respawnAt! - now).toBeGreaterThan((game.cfg.enemies.types.magmaGolem.respawnSeconds! - 1) * 1000);
  });
});
