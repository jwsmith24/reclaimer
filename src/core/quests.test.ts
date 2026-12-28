import { beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { Game } from './game';
import { newsOf, noticesUp } from './interact';
import { currentStep } from './quests';
import { readSave } from './save';
import { pastOpening } from './testing';
import type { EnemyEntity, GameEvent, PlayerEntity, StructureEntity } from './types';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const run = (seconds = 0.1) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
  events.push(...game.drainEvents());
};
const go = (id: string) => {
  const { pos } = game.state.entities[id];
  p().pos = { x: pos.x + 0.9, z: pos.z + 0.9 };
};
/** As with E, or a click: whoever has something to say or to pay for comes to that first. */
const see = (id: string) => {
  go(id);
  game.handle({ type: 'interact', entityId: p().id, targetId: id });
  run();
};
const chat = (id: string) => {
  go(id);
  game.handle({ type: 'chat', entityId: p().id, targetId: id });
  run();
};
const quest = (id: string) => game.state.quests.find((q) => q.id === id)!;
const accept = (questId: string) => {
  go('board');
  game.handle({ type: 'acceptQuest', entityId: p().id, questId });
  run();
};
const up = () => noticesUp(game.state, game.cfg).map((q) => q.id);
const news = () => events.splice(0).flatMap((e) => (e.type === 'questStarted' || e.type === 'questCompleted' ? [`${e.type} ${e.questId}`] : []));
const mark = (id: string) => newsOf(game.cfg.people.find((w) => w.id === id)!, game.state);
const kill = (...ids: string[]) => {
  for (const id of ids) {
    p().targetId = id;
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'killTarget' } });
  }
  run();
};
const quiet = () => {
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', respawnAt: now + 1e9 });
};
const burn = (...ids: string[]) => {
  for (const id of ids) {
    const { pos } = game.state.entities[id];
    p().pos = { x: pos.x, z: pos.z - 1.6 };
    game.handle({ type: 'interact', entityId: p().id, targetId: id });
    run(3);
  }
};

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  pastOpening(game);
  run();
});

describe('before Pell has been seen', () => {
  it('there is only his contract, and nobody else has anything for you', () => {
    game = new Game({ clock: () => now, seed: 1 });
    const others = game.cfg.people.map((w) => w.id).filter((id) => id !== 'pell');
    expect(mark('pell')).toBe('turnIn');
    expect(others.filter(mark)).toEqual([]);
    expect(up()).toEqual([]);
    accept('wood');
    see('anna');
    see('anna');
    expect(game.state.quests.filter((q) => q.status === 'active').map((q) => q.id)).toEqual(['gear']);
    // Whoever keeps a shop still keeps it.
    events = [];
    see('joss');
    expect(events.flatMap((e) => (e.type === 'openPanel' ? [[e.structureId, e.talk]] : []))).toEqual([['joss', undefined]]);
    see('pell');
    expect(mark('pell')).toBeNull();
    expect(mark('joss')).toBe('turnIn');
    expect(currentStep(quest('gear'))).toBe(1);
    expect(mark('anna')).toBe('quest');
    expect(mark('wick')).toBe('talk');
    expect(up()).toContain('wood');
  });
});

describe('the opening', () => {
  const order = () => {
    go('joss');
    p().pos = { ...p().pos, x: p().pos.x - 1 };
    game.handle({ type: 'order', entityId: p().id, shop: 'forge', output: 'wolfhideJerkin' });
    run();
  };
  const loot = (...ids: string[]) => {
    kill(...ids);
    return ids.flatMap((id) => (game.state.entities[id] as EnemyEntity).loot.filter((l) => l.item === 'pelt')).length;
  };

  it('goes from Pell to the forge, to the wolves and back, and ends with the contract for the mine', () => {
    game = new Game({ clock: () => now, seed: 1 });
    run();
    const { gold } = p();
    see('pell');
    expect(p().gold).toBe(gold + 10);
    expect(mark('pell')).toBeNull();
    expect(quest('mine').status).toBe('offered');
    expect(up()).not.toContain('mine');
    see('joss');
    expect(currentStep(quest('gear'))).toBe(2);
    // Every one of them has a pelt, until there are enough.
    const wolves = Object.values(game.state.entities).flatMap((e) => (e.type === 'enemy' && e.enemyType === 'wolf' ? [e.id] : []));
    expect(loot(...wolves.slice(0, 5))).toBe(5);
    p().bag[0] = { item: 'pelt', count: 5 };
    run();
    expect(currentStep(quest('gear'))).toBe(3);
    expect(loot(...wolves.slice(5))).toBeLessThan(wolves.length - 5);
    // Lost on the way back, they are to be had again.
    p().bag[0] = null;
    for (const id of wolves) Object.assign(game.state.entities[id], { state: 'idle', hp: 75 });
    expect(loot(...wolves.slice(0, 5))).toBe(5);
    p().bag[0] = { item: 'pelt', count: 5 };
    order();
    expect(p().equipment.chest).toBe('wolfhideJerkin');
    expect(p().gold).toBe(gold);
    expect(currentStep(quest('gear'))).toBe(4);
    expect(mark('pell')).toBe('turnIn');
    news();
    see('pell');
    expect(news()).toEqual(['questCompleted gear', 'questStarted mine']);
    expect(p().gold).toBe(gold + 10);
    expect(currentStep(quest('mine'))).toBe(0);
  });

  it('is not needed to have the ogre dead count', () => {
    game = new Game({ clock: () => now, seed: 1 });
    see('pell');
    quiet();
    (game.state.entities.ogre as EnemyEntity).state = 'idle';
    kill('ogre');
    burn('nest-hall', 'nest-side', 'nest-seam');
    expect(mark('pell')).toBeNull();
    p().equipment.chest = 'wolfhideJerkin';
    run();
    see('pell');
    expect(mark('pell')).toBe('turnIn');
    see('pell');
    expect(quest('mine').status).toBe('done');
  });
});

describe('the board', () => {
  it('has work on it from the start, each with somebody behind it and what it pays', () => {
    const { quests, people } = loadConfig();
    for (const q of quests) {
      expect(people.some((w) => w.id === q.from), q.id).toBe(true);
      if (q.kind === 'found') continue;
      expect(q.reward?.gold, q.id).toBeGreaterThan(0);
      const last = q.steps.at(-1)!.doneWhen;
      // It is always whoever posted it who pays.
      if (last.type === 'paid') expect(last.who, q.id).toBe(q.from);
      if (last.type === 'told') expect(people.find((w) => w.id === q.from)!.talks.some((t) => t.id === last.talk), q.id).toBe(true);
      if (last.type === 'paid') expect(q.paid?.length, q.id).toBeGreaterThan(0);
    }
    expect(up()).toEqual(expect.arrayContaining(['escort', 'clearing', 'wolves', 'wood', 'ore', 'pelts', 'herbs']));
    // What nobody would post yet, what was only stumbled on, and what has been taken
    for (const id of ['silk', 'goblins', 'hunter', 'mine']) expect(up()).not.toContain(id);
    expect(quest('mine').status).toBe('active');
  });

  it('has to be stood at, and gives each notice once', () => {
    p().pos = { x: 0, z: 40 };
    game.handle({ type: 'acceptQuest', entityId: p().id, questId: 'wood' });
    run();
    expect(news()).toEqual([]);
    accept('wood');
    accept('wood');
    accept('silk');
    accept('hunter');
    expect(news()).toEqual(['questStarted wood']);
    expect(up()).not.toContain('wood');
  });

  it('buys raw materials so much at a time, and wants more only after a while', () => {
    accept('wood');
    const { gold } = p();
    p().bag[0] = { item: 'wood', count: 10 };
    game.state.stash.wood = 15;
    run();
    expect(currentStep(quest('wood'))).toBe(1);
    expect(mark('edda')).toBe('turnIn');
    // Spent on something else first
    game.state.stash.wood = 5;
    run();
    expect(currentStep(quest('wood'))).toBe(0);
    game.state.stash.wood = 15;
    run();
    news();
    see('edda');
    expect(events.filter((e) => e.type === 'openPanel' && e.talk === 'paid-wood')).toHaveLength(1);
    expect(news()).toEqual(['questCompleted wood']);
    expect(p().gold).toBe(gold + quest('wood').reward!.gold);
    expect(p().bag[0]).toBeNull();
    expect(game.state.stash.wood).toBe(5);
    expect(up()).not.toContain('wood');
    accept('wood');
    expect(quest('wood').status).toBe('offered');
    // It is back in its time, also after a save.
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    now += quest('wood').repeat! * 1000 - 5000;
    game.load(save);
    run();
    expect(up()).not.toContain('wood');
    run(6);
    expect(up()).toContain('wood');
    expect(quest('wood').steps.map((s) => s.have)).toEqual([5, 0]); // what is still in the chest
  });

  it('counts only what has been killed since a bounty was taken', () => {
    const wolves = Object.values(game.state.entities).flatMap((e) => (e.type === 'enemy' && e.enemyType === 'wolf' ? [e.id] : []));
    expect(wolves.length).toBeGreaterThan(8);
    kill(wolves[0], wolves[1]);
    accept('wolves');
    kill(...wolves.slice(2, 6));
    expect(quest('wolves').steps[0].have).toBe(4);
    see('wick');
    expect(quest('wolves').status).toBe('active');
    kill('ogre', ...wolves.slice(6, 9));
    expect(quest('wolves').steps[0].have).toBe(6);
    const { gold } = p();
    see('wick');
    expect(p().gold).toBe(gold + quest('wolves').reward!.gold);
  });

  it('pays for the clearing even if it was cleared before anybody asked, and then has more goblins to kill', () => {
    const { goblins } = game.cfg.zone.camps.find((c) => c.id === 'clearing')!;
    kill(...goblins.map((g) => g.id));
    burn('goblin-totem');
    accept('clearing');
    expect(currentStep(quest('clearing'))).toBe(2);
    see('wick');
    expect(quest('clearing').status).toBe('done');
    expect(up()).toContain('goblins');
    accept('goblins');
    kill('raiders-0', 'raiders-1', 'raiders-archer', 'goblin-0', 'goblin-brute');
    expect(mark('wick')).toBe('turnIn');
  });
});

describe('the contract', () => {
  it('runs from Pell to the ogre and the nests, and back for the money, and the miners go to work', () => {
    const { gold } = p();
    expect(currentStep(quest('mine'))).toBe(0);
    const { camp } = game.cfg.zone;
    quiet();
    p().pos = { x: camp.x, z: camp.z - 12 };
    run();
    expect(currentStep(quest('mine'))).toBe(1);
    (game.state.entities.ogre as EnemyEntity).state = 'idle';
    kill('ogre');
    expect(currentStep(quest('mine'))).toBe(2);
    see('pell');
    expect(game.state.told).toEqual(['pell-hello', 'pell-ready']);
    burn('nest-hall', 'nest-side', 'nest-seam');
    expect(mark('pell')).toBe('turnIn');
    news();
    see('pell');
    expect(news()).toEqual(['questCompleted mine']);
    expect(p().gold).toBe(gold + quest('mine').reward!.gold);
    // Not while you are looking
    run(3);
    expect(game.state.entities.tam).not.toMatchObject({ working: true });
    p().pos = { x: 0, z: 60 };
    run(1.5);
    for (const id of ['tam', 'hob']) expect(game.state.entities[id]).toMatchObject({ working: true });
  });

  it('keeps spiders from coming back once their nest has burnt, and only those', () => {
    quiet();
    game.state.flags.ogreDefeated = true;
    const [near, deep] = [game.state.entities['spider-0'], game.state.entities['spider-4']] as EnemyEntity[];
    for (const e of [near, deep]) e.respawnAt = now + 5000;
    burn('nest-hall');
    run(6);
    expect(near.state).toBe('dead');
    expect(deep.state).not.toBe('dead');
  });
});

describe('the escort', () => {
  it('can be had from the notice or from Anna, who says what it is about before she comes along', () => {
    accept('escort');
    const ask = () => game.handle({ type: 'escort', entityId: p().id, who: 'anna', come: true });
    go('anna');
    ask();
    expect((game.state.entities.anna as StructureEntity).escort).toBeUndefined();
    see('anna');
    see('anna');
    expect(game.state.told).toContain('anna-crypt');
    expect(events.some((e) => e.type === 'turnedIn')).toBe(false);
    ask();
    expect((game.state.entities.anna as StructureEntity).escort).toBeDefined();

    const other = new Game({ clock: () => now, seed: 1 });
    game = other;
    see('pell');
    chat('anna');
    chat('anna');
    chat('anna');
    expect(quest('escort').status).toBe('active');
    expect(currentStep(quest('escort'))).toBe(1);
  });

  it('pays on coming home', () => {
    accept('escort');
    see('anna');
    see('anna');
    game.state.flags.amuletFound = true;
    run();
    expect(currentStep(quest('escort'))).toBe(4);
    const { gold } = p();
    see('anna');
    expect(quest('escort').status).toBe('done');
    expect(p().gold).toBe(gold + quest('escort').reward!.gold);
  });
});

it('opens a quest for a dropped pack and closes it when the pack is recovered', () => {
  quiet();
  p().pos = { x: 0, z: 40 };
  run();
  (game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(p());
  const lost = game.state.quests.find((q) => q.name === 'Your Lost Pack')!;
  accept(lost.id);
  expect(lost.status).toBe('active');
  const bagId = lost.id.replace('quest-', '');
  news();
  p().pos = { ...game.state.entities[bagId].pos };
  game.handle({ type: 'interact', entityId: p().id, targetId: bagId });
  run();
  expect(news()).toEqual([`questCompleted ${lost.id}`]);
  expect(game.state.quests).not.toContain(lost);
});
