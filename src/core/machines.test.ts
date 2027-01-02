import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { beltAt, beltsAt, burningAt, channelAt, fightOf, furnaceAt, gapTo, laneOf, middleOf, platesAt, pressAt, stampAt, stampOf } from './machines';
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
const [, , line] = m.lines;
const [blast] = m.furnaces;
const { floor: f } = m;

beforeEach(() => {
  now = 1e9;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  // Nothing but the machines
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e.id !== 'magma-golem') Object.assign(e, { state: 'dead', respawnAt: null, loot: [] });
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'foundryFloor' } });
});

describe('where the machines are', () => {
  const parts: Rect[] = [...m.lines.flatMap((l) => [l.belt, l.press]), ...m.furnaces.map((f) => f.burns), ...m.channels.at, ...Array.from({ length: f.lanes }, (_, i) => laneOf(i, f))];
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
    for (const a of m.furnaces) for (const o of m.furnaces) if (a !== o) expect(gapTo(middleOf(a.burns), o.burns)).toBeGreaterThan(2.3 + 3);
  });

  it('leaves somewhere dry between every two channels, all the time', () => {
    for (let t = 0; t < m.channels.every * 1000; t += 100) {
      const full = m.channels.at.map((_, i) => channelAt(t, i, m.channels) === 1);
      for (let i = 1; i < full.length; i++) expect(full[i] && full[i - 1]).toBe(false);
    }
  });
});

describe('the line', () => {
  it('carries you into the press, which comes down on you once a round', () => {
    for (const l of m.lines) {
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

  it('burn a cloaked man less, which a press does not', () => {
    p().equipment.back = 'emberwardCloak';
    const { fireResist } = game.cfg.items.gear.emberwardCloak;
    const lost = (where: Rect, every: number) => {
      p().hp = p().maxHp;
      events = [];
      run(every, () => stand(where));
      return events.find((e) => e.type === 'damageDealt' && e.targetId === p().id);
    };
    expect(lost(blast.burns, m.furnace.every)).toMatchObject({ amount: Math.round(p().maxHp * m.furnace.hurts * game.cfg.enemies.damageMultiplier * (1 - fireResist!)) });
    expect(lost(line.press, m.press.every)).toMatchObject({ amount: Math.round(p().maxHp * m.press.hurts * game.cfg.enemies.damageMultiplier) });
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
    until(() => channelAt(now, 0, m.channels) === 0);
    const { hp } = p();
    run(0.1);
    expect(p().hp).toBe(hp);
    until(() => channelAt(now, 0, m.channels) === 1);
    run(1);
    expect(p().hp).toBeLessThan(hp);
  });
});

describe('the Foreman', () => {
  /** His fight, with so much of his health left, and him where he can't get at you. */
  const fight = (hp = 1) => {
    game.cfg.enemies.types.magmaGolem.speed = 0;
    game.cfg.enemies.types.magmaGolem.specials = [];
    foreman().hp = Math.round(foreman().maxHp * hp);
    stand(laneOf(1, f), { x: 8, z: 0 });
    foreman().pos = there({ x: -33, z: 58 });
    (game as unknown as { aggro(e: EnemyEntity, id: string): void }).aggro(foreman(), p().id);
    run(0.1);
  };
  const current = () => fightOf(game.state)!;
  /** Ten times a second for so long, in each phase. */
  const moments = (phase: number, seconds: number) => Array.from({ length: seconds * 10 }, (_, i) => [1e6 + i * 100, { since: 0, phase, at: 1e6, run: 0 }] as const);

  it('has nothing on his floor going until he fights', () => {
    game.cfg.enemies.types.magmaGolem.aggroRadius = 0;
    const { hp } = p();
    for (const where of [f.flood, laneOf(0, f), stampOf(7, f)]) {
      stand(where);
      const at = { ...p().pos };
      run(12);
      expect(p().pos).toEqual(at);
    }
    expect(p().hp).toBe(hp);
  });

  it('leaves nowhere on his floor to stand about', () => {
    game.cfg.enemies.damageMultiplier = 0.01;
    fight();
    // The way in floods, the belts take you to the fire at the end of them, and every piece of belt is stamped sooner or later.
    run(f.flood.after);
    expect(burningAt(middleOf(f.flood), now, m, current())).toBeGreaterThan(0);
    for (let i = 0; i < f.lanes; i++) {
      stand(laneOf(i, f));
      run(8);
      expect(burningAt(from(p().pos), now, m, current()), `belt ${i}`).toBe(f.endsHurt);
    }
    for (const phase of [0, 1, 2]) {
      const hit = new Set(moments(phase, 60).flatMap(([t, one]) => stampAt(t, m, one)?.cells ?? []));
      expect(hit.size).toBe(f.lanes * f.columns);
    }
  });

  it('always leaves somewhere to go, right beside whatever is stamped, and time to get there', () => {
    for (const phase of [0, 1, 2])
      for (const [t, one] of moments(phase, 80)) {
        const stamp = stampAt(t, m, one);
        for (const c of stamp?.cells ?? []) {
          const here = middleOf(stampOf(c, f));
          const free = Array.from({ length: f.lanes * f.columns }, (_, i) => i).filter((i) => !stamp!.cells.includes(i));
          expect(Math.min(...free.map((i) => dist(here, middleOf(stampOf(i, f)))))).toBeLessThan(6);
        }
      }
    // Half of a piece of belt, against the way it runs
    const far = (stampOf(0, f).maxX - stampOf(0, f).minX) / 2 + game.cfg.player.radius;
    expect(far / (game.cfg.player.runSpeed - m.beltSpeed)).toBeLessThan(f.burst.warns - 0.3);
  });

  it('has belts that go opposite ways, and turn round without a jump once he is nearly done', () => {
    fight();
    expect(beltAt(middleOf(laneOf(0, f)), now, m, current())!.x).toBe(m.beltSpeed);
    expect(beltAt(middleOf(laneOf(1, f)), now, m, current())!.x).toBe(-m.beltSpeed);
    let was = 0;
    const speeds = moments(2, 45).map(([t, one]) => {
      const { run, speed } = beltsAt(t, m, one);
      expect(Math.abs(run - was)).toBeLessThan(m.beltSpeed * 0.1 + 0.01);
      was = run;
      return speed;
    });
    expect(Math.min(...speeds)).toBe(-m.beltSpeed);
    expect(Math.max(...speeds)).toBe(m.beltSpeed);
  });

  it('sends hot plates down the belts later on, with room to get by', () => {
    for (const [t, one] of moments(0, 60)) expect(platesAt(t, m, one)).toEqual([]);
    for (const [t, one] of moments(1, 60))
      for (const r of platesAt(t, m, one)) {
        const lane = laneOf(Math.floor((middleOf(r).z - f.minZ) / f.wide), f);
        expect(Math.max(r.minZ - lane.minZ, lane.maxZ - r.maxZ)).toBeGreaterThan(game.cfg.player.radius * 2 + 0.5);
      }
    fight(0.6);
    run(5);
    const [plate] = platesAt(now, m, current());
    expect(burningAt(middleOf(plate), now, m, current())).toBeGreaterThan(0);
  });

  it('moves on as he weakens, with a rush of presses each time', () => {
    game.cfg.enemies.damageMultiplier = 0;
    fight();
    for (const [phase, hp] of [[1, 0.65], [2, 0.3]]) {
      foreman().hp = Math.round(foreman().maxHp * hp);
      events = [];
      run(0.1);
      expect(current().phase).toBe(phase);
      expect(events).toContainEqual(expect.objectContaining({ type: 'notice', message: f.phases[phase].says }));
      run(f.burst.after + f.burst.count * f.burst.every);
      expect(events.filter((e) => e.type === 'machine' && e.what === 'press' && e.at.z > there({ x: 0, z: 27 }).z).length).toBeGreaterThanOrEqual(f.burst.count);
    }
  });

  it('comes down on you, and on him, which leaves him reeling', () => {
    fight();
    for (let i = 0; i < 300 && !stampAt(now + 100, m, current())?.down; i++) run(0.1);
    const [cell] = stampAt(now + 100, m, current())!.cells;
    foreman().pos = there(middleOf(stampOf(cell, f)));
    p().hp = p().maxHp;
    run(f.stamp.falls + f.stamp.lies, () => stand(stampOf(cell, f)));
    expect(foreman().maxHp - foreman().hp).toBe(Math.round(foreman().maxHp * f.stamp.foremanShare));
    expect(foreman().staggeredUntil).toBeGreaterThan(now + 1000);
    expect(events.filter((e) => e.type === 'damageDealt' && e.targetId === p().id && e.ability === 'Press')).toHaveLength(1);
  });

  it('gives it up, and mends, when you leave his floor', () => {
    fight(0.5);
    p().pos = there({ x: 5, z: 36 });
    run(20);
    expect(fightOf(game.state)).toBeNull();
    expect(foreman().hp).toBe(foreman().maxHp);
  });
});
