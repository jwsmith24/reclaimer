import { beforeEach, describe, expect, it } from 'vitest';
import { nearestInteraction, nextTalk } from './interact';
import { Game } from './game';
import { readSave } from './save';
import type { GameEvent, PlayerEntity } from './types';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const go = (x: number, z: number) => {
  p().pos = { x, z };
};
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
  events.push(...game.drainEvents());
};
const settle = () => game.handle({ type: 'debug', entityId: p().id, action: { kind: 'settle' } });
const roast = () => {
  game.handle({ type: 'craft', entityId: p().id, item: 'roastMeat' });
  run(0.2);
};
const has = (item: string) => p().bag.some((s) => s?.item === item);
const talkTo = (id: string) => {
  game.handle({ type: 'interact', entityId: p().id, targetId: id });
  run(0.1);
  const last = events.filter((e) => e.type === 'openPanel').at(-1);
  return last?.type === 'openPanel' ? last.talk : undefined;
};
/** Away and back again, which is when people come. */
const outAndBack = () => {
  go(0, 45);
  run(1.5);
  go(-1.6, -16.6);
  run(1.5);
};

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
});

describe('people of the outpost', () => {
  it('has nobody at first', () => {
    outAndBack();
    expect(game.state.entities.bess).toBeUndefined();
    expect(game.state.entities.anna).toBeUndefined();
  });

  it('brings Bess after the first roast, while you are away', () => {
    p().bag[0] = { item: 'meat', count: 2 };
    go(0, -12.6);
    roast();
    run(1);
    expect(game.state.flags.roasted).toBe(true);
    expect(game.state.entities.bess).toBeUndefined();
    go(0, 45);
    run(1.5);
    expect(game.state.entities.bess).toBeDefined();
    expect(events.some((e) => e.type === 'notice' && /campfire, stirring/.test(e.message))).toBe(false);
    go(0, -11);
    run(1.5);
    expect(events.filter((e) => e.type === 'notice' && /campfire, stirring/.test(e.message))).toHaveLength(1);
  });

  it('gets a roast out of one piece of meat once Bess cooks', () => {
    go(0, -12.6);
    p().bag[0] = { item: 'meat', count: 1 };
    roast();
    expect(has('roastMeat')).toBe(false);
    settle();
    roast();
    expect(has('roastMeat')).toBe(true);
    expect(has('meat')).toBe(false);
  });

  it('tells Bess about Ferrow, for whose sake she comes too', () => {
    game.state.flags.hunterFound = true;
    outAndBack();
    expect(talkTo('bess')).toBe('bess-hello');
    expect(talkTo('bess')).toMatch(/^\d$/);
    game.state.flags.bowMended = true;
    expect(nextTalk(game.cfg.people[0], game.state)?.id).toBe('bess-ferrow');
    expect(talkTo('bess')).toBe('bess-ferrow');
    expect(game.state.told).toContain('bess-ferrow');
  });

  it('has Anna hear about her sister in two parts, then only small talk', () => {
    game.state.cluesFound.push('clue-maud');
    outAndBack();
    expect(game.state.entities.anna).toBeUndefined();
    game.state.flags.amuletFound = true;
    outAndBack();
    go(-4.4, -8.6);
    expect(talkTo('anna')).toBe('anna-hello');
    expect(talkTo('anna')).toBe('anna-maud');
    const small = [talkTo('anna'), talkTo('anna'), talkTo('anna')];
    expect(small[0]).not.toBe(small[1]);
    expect(small[2]).toBe(small[0]);
  });

  it('keeps who has come and what they have been told', () => {
    settle();
    go(-4.4, -8.6);
    talkTo('anna');
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    const next = new Game();
    next.load(save);
    expect(next.state.told).toEqual(['anna-hello']);
    expect(next.state.entities.anna).toBeDefined();
    expect(next.world.people).toHaveLength(2);
  });

  it('reads saves from before there was anybody, and ignores strangers', () => {
    const old = JSON.parse(JSON.stringify(game.save()));
    delete old.told;
    delete old.people;
    delete old.flags.roasted;
    expect(readSave(old, game.cfg)).toMatchObject({ told: [], people: [], flags: { roasted: false } });
    expect(readSave({ ...old, told: ['x', 3], people: ['wolf', 'bess'] }, game.cfg)).toMatchObject({ told: [], people: ['bess'] });
  });

  it('puts everybody where they can be reached, and nowhere in the way', () => {
    settle();
    for (const who of game.cfg.people) {
      go(who.x + Math.sin(who.yaw - 1.6), who.z + Math.cos(who.yaw - 1.6));
      expect(nearestInteraction(game.state, game.world, game.cfg, p().id, p().pos), who.id).toMatchObject({ entity: { id: who.id } });
      for (const t of who.talks) for (const need of t.when?.told ?? []) expect(who.talks.map((x) => x.id)).toContain(need);
      expect(who.smallTalk.some((t) => !t.when)).toBe(true);
    }
  });
});
