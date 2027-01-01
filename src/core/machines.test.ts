import { beforeEach, describe, expect, it } from 'vitest';
import { REFUGE, turnsDown } from './foundry';
import { Game } from './game';
import { across, channelAt, furnaceAt, middleOf, pressAt, roundAt, turnAt } from './machines';
import type { EnemyEntity, GameEvent, PlayerEntity, Vec2 } from './types';
import { dist } from './world';

let game: Game;
let events: GameEvent[];
let now: number;
const { shift, crater, swell, nodes, machines: m } = new Game().cfg.zone.foundry;
const mid = { x: crater.x + shift.x, z: crater.z + shift.z };
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const foreman = () => game.state.entities['magma-golem'] as EnemyEntity;
const skeleton = () => Object.values(game.state.entities).find((e) => e.type === 'enemy' && e.enemyType === 'flamingSkeleton') as EnemyEntity;
const there = (at: Vec2) => ({ x: at.x + mid.x, z: at.z + mid.z });
const turnOf = (at: Vec2) => turnAt({ x: at.x - mid.x, z: at.z - mid.z })!;
const stand = (from: number, to = from) => void (p().pos = there(middleOf([from, to])));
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
const [line, his] = m.lines;

beforeEach(() => {
  now = (swell.low + swell.up + swell.high + swell.down) * 1e6;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  // Nothing but the machines
  game.cfg.zone.foundry.swell.by = 0;
  game.cfg.zone.foundry.heat = { ...game.cfg.zone.foundry.heat, rim: 0, path: [0, 0], floor: 0 };
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e.id !== 'magma-golem') Object.assign(e, { state: 'dead', respawnAt: null, loot: [] });
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'craterFloor' } });
  p().heat = 0;
});

describe('where the machines are', () => {
  it('is ground one can stand on, and not where the ore or the high rock is', () => {
    const spans = [...m.lines.flatMap((l) => [l.belt, l.press]), ...m.furnaces.map((f) => [f.at, f.at] as const), ...m.channels.at.map((c) => [c, c] as const)];
    for (const s of spans) {
      const at = there(middleOf(s));
      expect(dist(game.world.resolve(at, 0.5), at), `${s}`).toBeLessThan(0.05);
      expect(turnOf(at)).toBeCloseTo((s[0] + s[1]) / 2, 2);
    }
    const rock = turnsDown(REFUGE.x, REFUGE.z);
    const meters = (a: number, b: number) => Math.abs(a - b) * roundAt(a);
    for (const c of m.channels.at) {
      expect(meters(c, rock)).toBeGreaterThan(5);
      for (const n of nodes) expect(meters(c, turnOf({ x: n.x + shift.x, z: n.z + shift.z })), `${c} and ${n.type}`).toBeGreaterThan(2);
    }
  });

  it('leaves somewhere dry between every two channels, all the time', () => {
    for (const hard of [false, true])
      for (let t = 0; t < m.channels.every * 1000; t += 100) {
        const full = m.channels.at.map((_, i) => channelAt(t, i, m.channels, hard) === 1);
        for (let i = 1; i < full.length; i++) expect(full[i] && full[i - 1]).toBe(false);
      }
  });
});

describe('the line', () => {
  it('carries you into the press, which comes down on you once a round', () => {
    stand(line.belt[1] - 0.01);
    const from = turnOf(p().pos);
    run(1);
    expect(turnOf(p().pos)).toBeGreaterThan(from);
    stand(...line.press);
    until(() => pressAt(now, m.press) === 0);
    const { hp } = p();
    run(m.press.every, () => stand(...line.press));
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
    stand(line.press[1] + 0.05);
    run(m.press.every, () => s.state !== 'dead' && (s.pos = there(middleOf(line.press))));
    expect(s.hp).toBeLessThan(s.maxHp * 0.4);
  });
});

describe('the furnaces', () => {
  it('burn whoever stands before them, once a blast, and glow first', () => {
    const { at } = m.furnaces[0];
    until(() => furnaceAt(now, m.furnace).blasting);
    until(() => furnaceAt(now, m.furnace).glow === 0);
    stand(at);
    const { hp } = p();
    run(m.furnace.every - m.furnace.lasts - 0.2);
    expect(p().hp).toBe(hp);
    expect(furnaceAt(now, m.furnace).glow).toBeGreaterThan(0.5);
    run(m.furnace.lasts + 0.1);
    expect(hp - p().hp).toBe(Math.round(p().maxHp * m.furnace.hurts * game.cfg.enemies.damageMultiplier));
    expect(p().heat).toBeCloseTo(m.furnace.heat);
  });

  it('get a dead skeleton up again, but only once, and not one that has been robbed', () => {
    const s = skeleton();
    const pos = there(middleOf([m.furnaces[0].at, m.furnaces[0].at]));
    const lie = (loot: EnemyEntity['loot']) => Object.assign(s, { state: 'dead', hp: 0, respawnAt: now + 1e6, pos: { ...pos }, loot });
    stand(m.furnaces[0].at + 0.05);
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
    until(() => channelAt(now, 0, m.channels, false) === 0);
    const { hp } = p();
    run(0.1);
    expect(p().hp).toBe(hp);
    until(() => channelAt(now, 0, m.channels, false) === 1);
    run(1);
    expect(p().hp).toBeLessThan(hp);
  });
});

describe('the Foreman', () => {
  const wake = () => Object.assign(foreman(), { state: 'chase', targetId: p().id });

  it('has the floor’s own press and furnace going only while he fights', () => {
    const [near, far] = across(his.press[0]);
    expect(far - near).toBeGreaterThan(5);
    const { hp } = p();
    run(m.press.every * 2, () => stand(...his.press));
    expect(p().hp).toBe(hp);
    game.cfg.enemies.types.magmaGolem.speed = 0;
    wake();
    run(m.press.every, () => stand(...his.press));
    expect(p().hp).toBeLessThan(hp);
  });

  it('can be got under his own press, which leaves him reeling', () => {
    game.cfg.enemies.damageMultiplier = 0;
    wake();
    stand(1.79);
    until(() => pressAt(now, m.press) === 0);
    for (let i = 0; i < 80 && foreman().hp === foreman().maxHp; i++) {
      foreman().pos = there(middleOf(his.press));
      run(0.1);
    }
    expect(foreman().maxHp - foreman().hp).toBe(Math.round(foreman().maxHp * m.press.foremanShare));
    expect(foreman().staggeredUntil).toBeGreaterThan(now + 2000);
  });
});
