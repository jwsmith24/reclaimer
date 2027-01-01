import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { channelAt, furnaceAt, gapTo, middleOf, pressAt } from './machines';
import type { Rect } from './config';
import type { EnemyEntity, GameEvent, PlayerEntity, Vec2 } from './types';
import { dist } from './world';

let game: Game;
let events: GameEvent[];
let now: number;
const { shift, nodes, rooms, machines: m } = new Game().cfg.zone.foundry;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const foreman = () => game.state.entities['magma-golem'] as EnemyEntity;
const skeleton = () => Object.values(game.state.entities).find((e) => e.type === 'enemy' && e.enemyType === 'flamingSkeleton') as EnemyEntity;
const there = (at: Vec2) => ({ x: at.x + shift.x, z: at.z + shift.z });
const from = (at: Vec2) => ({ x: at.x - shift.x, z: at.z - shift.z });
const stand = (where: Rect, by: Vec2 = { x: 0, z: 0 }) => {
  const at = there(middleOf(where));
  p().pos = { x: at.x + by.x, z: at.z + by.z };
};
const until = (ready: () => boolean) => {
  for (let i = 0; i < 400 && !ready(); i++) now += 100;
  expect(ready()).toBe(true);
};
const run = (seconds: number, each = () => {}) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    each();
    game.tick();
    events.push(...game.drainEvents());
  }
};
const [, , line, his] = m.lines;
const [blast] = m.furnaces;
const off = { on: false, hard: false };

beforeEach(() => {
  now = 1e9;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  // Nothing but the machines
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e.id !== 'magma-golem') Object.assign(e, { state: 'dead', respawnAt: null, loot: [] });
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'foundryFloor' } });
});

describe('where the machines are', () => {
  const parts: Rect[] = [...m.lines.flatMap((l) => [l.belt, l.press]), ...m.furnaces.map((f) => f.burns), ...m.channels.at];
  it('is ground one can stand on, each in one room, and not where the ore is', () => {
    for (const r of parts) {
      const at = there(middleOf(r));
      expect(dist(game.world.resolve(at, 0.5), at), JSON.stringify(r)).toBeLessThan(0.05);
      expect(rooms.some((o) => r.minX >= o.minX && r.maxX <= o.maxX && r.minZ >= o.minZ && r.maxZ <= o.maxZ), JSON.stringify(r)).toBe(true);
      for (const n of nodes) expect(gapTo(n, r), `${n.type} at ${n.x}, ${n.z}`).toBeGreaterThan(1.2);
    }
  });

  it('is shut in by its own machines only where there is no other way', () => {
    // The belts that cross the way have somewhere to stand before and after them.
    for (const f of m.furnaces) for (const o of m.furnaces) if (f !== o && !f.foreman && !o.foreman) expect(gapTo(middleOf(f.burns), o.burns)).toBeGreaterThan(2.3 + 3);
  });

  it('leaves somewhere dry between every two channels, all the time', () => {
    for (let t = 0; t < m.channels.every * 1000; t += 100) {
      const full = m.channels.at.map((c, i) => !c.foreman && channelAt(t, i, m.channels, off) === 1);
      for (let i = 1; i < full.length; i++) expect(full[i] && full[i - 1]).toBe(false);
    }
  });
});

describe('the line', () => {
  it('carries you into the press, which comes down on you once a round', () => {
    for (const l of m.lines.filter((l) => !l.foreman)) {
      stand(l.belt);
      const gap = gapTo(from(p().pos), l.press);
      run(1);
      expect(gapTo(from(p().pos), l.press)).toBeLessThan(gap - 1.5);
    }
    stand(line.press);
    until(() => pressAt(now, m.press) === 0);
    const { hp } = p();
    run(m.press.every, () => stand(line.press));
    const hits = events.filter((e) => e.type === 'damageDealt' && e.targetId === p().id);
    expect(hits).toHaveLength(1);
    expect(p().hp).toBeLessThan(hp * 0.7);
  });

  it('can be walked against', () => {
    expect(game.cfg.player.runSpeed).toBeGreaterThan(m.beltSpeed * 1.5);
  });

  it('crushes a skeleton that follows you through', () => {
    const s = skeleton();
    Object.assign(s, { state: 'chase', hp: s.maxHp, targetId: p().id, pos: there(middleOf(line.press)) });
    stand(line.press, { x: 4, z: 0 });
    run(m.press.every, () => s.state !== 'dead' && (s.pos = there(middleOf(line.press))));
    expect(s.hp).toBeLessThan(s.maxHp * 0.4);
  });
});

describe('the furnaces', () => {
  it('burn whoever stands before them, once a blast, and glow first', () => {
    until(() => furnaceAt(now, 0, m.furnace).blasting);
    until(() => furnaceAt(now, 0, m.furnace).glow === 0);
    stand(blast.burns);
    const { hp } = p();
    run(m.furnace.every - m.furnace.lasts - 0.2);
    expect(p().hp).toBe(hp);
    expect(furnaceAt(now, 0, m.furnace).glow).toBeGreaterThan(0.5);
    run(m.furnace.lasts + 0.1);
    expect(hp - p().hp).toBe(Math.round(p().maxHp * m.furnace.hurts * game.cfg.enemies.damageMultiplier));
  });

  it('take turns', () => {
    for (let t = 0; t < m.furnace.every * 1000; t += 50) expect([0, 1, 2].filter((i) => furnaceAt(t, i, m.furnace).blasting).length).toBeLessThan(2);
  });

  it('get a dead skeleton up again, but only once, and not one that has been robbed', () => {
    const s = skeleton();
    const pos = there(middleOf(blast.burns));
    const lie = (loot: EnemyEntity['loot']) => Object.assign(s, { state: 'dead', hp: 0, respawnAt: now + 1e6, pos: { ...pos }, loot });
    stand(blast.burns, { x: 0, z: 4 });
    lie([]);
    run(m.furnace.every);
    expect(s.state).toBe('dead');
    lie([{ item: 'ember', count: 1 }]);
    for (let i = 0; i < 100 && s.state === 'dead'; i++) run(0.1);
    expect(s.hp).toBe(Math.round(s.maxHp * m.furnace.relights));
    lie([{ item: 'ember', count: 1 }]);
    run(m.furnace.every * 2);
    expect(s.state).toBe('dead');
  });
});

describe('the casting floor', () => {
  it('burns only in a channel that is full', () => {
    const [c] = m.channels.at;
    stand(c);
    until(() => channelAt(now, 0, m.channels, off) === 0);
    const { hp } = p();
    run(0.1);
    expect(p().hp).toBe(hp);
    until(() => channelAt(now, 0, m.channels, off) === 1);
    run(1);
    expect(p().hp).toBeLessThan(hp);
  });
});

describe('the Foreman', () => {
  const wake = () => Object.assign(foreman(), { state: 'chase', targetId: p().id });

  it('has the floor’s own press and furnace going only while he fights', () => {
    const { hp } = p();
    run(m.press.every * 2, () => stand(his.press));
    expect(p().hp).toBe(hp);
    game.cfg.enemies.types.magmaGolem.speed = 0;
    wake();
    run(m.press.every, () => stand(his.press));
    expect(p().hp).toBeLessThan(hp);
  });

  it('can be got under his own press, which leaves him reeling', () => {
    game.cfg.enemies.damageMultiplier = 0;
    wake();
    stand(his.press, { x: 6, z: 0 });
    until(() => pressAt(now, m.press) === 0);
    for (let i = 0; i < 80 && foreman().hp === foreman().maxHp; i++) {
      foreman().pos = there(middleOf(his.press));
      run(0.1);
    }
    expect(foreman().maxHp - foreman().hp).toBe(Math.round(foreman().maxHp * m.press.foremanShare));
    expect(foreman().staggeredUntil).toBeGreaterThan(now + 2000);
    // It jams, so there is no keeping him there.
    const { hp } = foreman();
    const inPlace = () => void (foreman().pos = there(middleOf(his.press)));
    run(m.press.every * m.press.jams, inPlace);
    expect(foreman().hp).toBe(hp);
    run(m.press.every, inPlace);
    expect(foreman().hp).toBeLessThan(hp);
  });
});
