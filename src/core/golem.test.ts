import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { GREAT, stageOf } from './story';
import type { AbilityId, EnemyEntity, GameEvent, PlayerEntity, Vec2 } from './types';
import { dist, forward, yawTo } from './world';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const golem = () => game.state.entities['magma-golem'] as EnemyEntity;
const { shift, nodes, golem: post } = new Game().cfg.zone.foundry;
const there = (x: number, z: number) => ({ x: x + shift.x, z: z + shift.z });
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
const cast = (ability: AbilityId) => game.handle({ type: 'cast', entityId: p().id, ability });

beforeEach(() => {
  now = 1e9;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'equipSet', set: 'iron' } });
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'golem' } });
});

describe('the magma golem', () => {
  it('stands on his floor, clear of the way in', () => {
    const { aggroRadius, radius } = game.cfg.enemies.types.magmaGolem;
    expect(dist(game.world.resolve(golem().pos, radius), golem().pos)).toBeLessThan(0.05);
    expect(dist(p().pos, golem().pos)).toBeGreaterThan(aggroRadius);
    expect(dist(there(-4, 36), golem().pos)).toBeGreaterThan(aggroRadius);
    for (const n of nodes) expect(dist(n, post), `${n.type} at ${n.x}, ${n.z}`).toBeGreaterThan(3);
    run(3);
    expect(golem().state).toBe('idle');
  });

  it('comes after you round the basin, and says so', () => {
    game.cfg.enemies.damageMultiplier = 0;
    face();
    run(1);
    expect(told(post.wakes)).toBe(1);
    stand(there(-8, 48));
    run(15, () => expect(game.world.canWalk(golem().pos)).toBe(true));
    expect(golem().targetId).toBe(p().id);
    expect(dist(golem().pos, p().pos)).toBeLessThan(5);
  });

  it('goes home and mends if whoever is shooting at him is up on a gallery', () => {
    game.cfg.enemies.damageMultiplier = 0;
    face();
    run(1);
    golem().hp -= 300;
    stand(there(-25, 24));
    run(60);
    expect(golem().hp).toBe(golem().maxHp);
    expect(golem().state).toBe('idle');
    expect(dist(golem().pos, golem().spawn)).toBeLessThan(0.5);
  });

  it('has a fist to step away from and an eruption to kick', () => {
    game.cfg.enemies.damageMultiplier = 0;
    face();
    const until = (ability: string) => {
      for (let i = 0; i < 400 && golem().cast?.ability !== ability; i++) run(0.1);
      expect(golem().cast?.ability).toBe(ability);
    };
    // Without his floor, which would get in the way of him too
    run(0.1);
    delete golem().fight;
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
    expect(golem().loot.map((l) => l.item).sort()).toEqual(['darkIron', 'ember', 'foundryHeart']);
    expect(golem().respawnAt! - now).toBeGreaterThan((game.cfg.enemies.types.magmaGolem.respawnSeconds! - 1) * 1000);
  });

  it('has the foundry’s heart in him until you have it, and no longer', () => {
    const dies = () => {
      Object.assign(golem(), { state: 'idle', hp: 10, loot: [] });
      face();
      game.handle({ type: 'debug', entityId: p().id, action: { kind: 'killTarget' } });
      run(0.2);
      return golem().loot.some((l) => l.item === 'foundryHeart');
    };
    expect(dies()).toBe(true);
    // Left where it was, it is there the next time.
    expect(dies()).toBe(true);
    game.handle({ type: 'takeLoot', entityId: p().id, sourceId: golem().id, item: 'foundryHeart' });
    run(0.1);
    expect(p().bag.some((s) => s?.item === 'foundryHeart')).toBe(true);
    expect(told(game.cfg.items.keys.foundryHeart.found!)).toBe(1);
    expect(stageOf(game.state, p())).toBe('heart');
    expect(dies()).toBe(false);
    p().bag = p().bag.map(() => null);
    game.state.forgeTier = GREAT;
    expect(dies()).toBe(false);
  });

  it('does a cloaked man less harm, by as much as it says', () => {
    const hurt = (back: 'emberwardCloak' | null) => {
      game = new Game({ clock: () => now, seed: 7 });
      game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'golem' } });
      p().equipment.back = back;
      game.cfg.enemies.types.magmaGolem.damageMin = game.cfg.enemies.types.magmaGolem.damageMax = 100;
      game.cfg.enemies.types.magmaGolem.specials = [];
      p().hp = p().maxHp = 1e6;
      events = [];
      face(2.5);
      run(6, () => stand({ x: golem().pos.x + 2, z: golem().pos.z }));
      return events.find((e) => e.type === 'damageDealt' && e.sourceId === golem().id && e.targetId === p().id);
    };
    expect(hurt(null)).toMatchObject({ amount: Math.round(100 * game.cfg.enemies.damageMultiplier) });
    expect(hurt('emberwardCloak')).toMatchObject({ amount: Math.round(85 * game.cfg.enemies.damageMultiplier) });
  });
});
