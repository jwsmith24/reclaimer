import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import type { EnemyEntity, GameEvent, PlayerEntity } from './types';
import { dist, forward, yawTo } from './world';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const all = () => Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.enemyType === 'flamingSkeleton');
const it0 = () => all()[0];
const run = (seconds: number, each = () => {}) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    each();
    game.tick();
    events.push(...game.drainEvents());
  }
};
/** Puts you in front of the first of them, or behind it, with your sword out. */
const face = (side: 1 | -1 = 1) => {
  const s = it0();
  const f = forward(s.yaw);
  p().pos = { x: s.pos.x + f.x * 2 * side, z: s.pos.z + f.z * 2 * side };
  p().yaw = yawTo(p().pos, s.pos);
  game.handle({ type: 'target', entityId: p().id, targetId: s.id });
};
const blocked = () => events.filter((e) => e.type === 'blocked' && e.targetId === it0().id).length;

beforeEach(() => {
  now = 1e9;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'equipSet', set: 'iron' } });
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'skeletons' } });
});

describe('the flaming skeletons', () => {
  it('stand on the path, with room between them', () => {
    expect(all()).toHaveLength(3);
    const reach = game.cfg.enemies.types.flamingSkeleton.aggroRadius;
    for (const a of all()) {
      expect(game.world.canWalk(a.pos), a.id).toBe(true);
      expect(dist(game.world.resolve(a.pos, 0.5), a.pos), a.id).toBeLessThan(0.05);
      for (const b of all()) if (a !== b) expect(dist(a.pos, b.pos)).toBeGreaterThan(reach * 2);
    }
  });

  it('let you be until you come close, then come for you along the path', () => {
    run(2);
    expect(it0().state).toBe('idle');
    const f = forward(it0().yaw);
    p().pos = { x: it0().pos.x + f.x * 6, z: it0().pos.z + f.z * 6 };
    run(3, () => expect(game.world.canWalk(it0().pos)).toBe(true));
    expect(it0().state).toBe('attack');
    expect(p().hp).toBeLessThan(p().maxHp);
  });

  it('catch some blows on the shield, and none while winding up or reeling', () => {
    game.cfg.enemies.types.flamingSkeleton.blockChance = 1;
    game.cfg.enemies.types.flamingSkeleton.specials = [];
    game.cfg.enemies.damageMultiplier = 0;
    face();
    run(8);
    // The first can land before it knows you are there.
    expect(blocked()).toBeGreaterThan(1);
    const { hp } = it0();
    it0().staggeredUntil = now + 5000;
    run(4);
    expect(it0().hp).toBeLessThan(hp);
  });

  it('wind up a cleave that a kick stops', () => {
    game.cfg.enemies.damageMultiplier = 0;
    face();
    for (let i = 0; i < 150 && !it0().cast; i++) run(0.1);
    expect(it0().cast?.ability).toBe('moltenCleave');
    game.handle({ type: 'cast', entityId: p().id, ability: 'kick' });
    run(0.2);
    expect(it0().cast).toBeNull();
    expect(it0().staggeredUntil).toBeGreaterThan(now);
  });

  // One fight is down to luck, so it takes several.
  it('can be beaten in iron with nothing but your sword more often than not, though not without a scratch', () => {
    const won = Array.from({ length: 15 }, (_, seed) => {
      now = 1e9;
      game = new Game({ clock: () => now, seed: seed + 1 });
      events = [];
      game.handle({ type: 'debug', entityId: p().id, action: { kind: 'equipSet', set: 'iron' } });
      game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'skeletons' } });
      face();
      let least = p().maxHp;
      for (let i = 0; i < 60 && !events.some((e) => e.type === 'died'); i++)
        run(1, () => {
          if (it0().state !== 'dead') p().yaw = yawTo(p().pos, it0().pos);
          least = Math.min(least, p().hp);
        });
      const fell = events.find((e) => e.type === 'died');
      const beaten = !!fell && 'entityId' in fell && fell.entityId === it0().id;
      if (beaten) expect(least).toBeLessThan(p().maxHp);
      return beaten;
    }).filter(Boolean).length;
    expect(won).toBeGreaterThan(7);
  });
});
