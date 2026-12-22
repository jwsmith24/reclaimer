import { expect, it } from 'vitest';
import { loadConfig } from './config';
import { Game } from './game';
import { currentStep } from './quests';
import { readSave } from './save';
import type { EnemyEntity, PlayerEntity } from './types';

function setup() {
  let t = 1_000_000;
  const game = new Game({ clock: () => t, seed: 1 });
  const p = game.state.entities[game.state.playerId] as PlayerEntity;
  const tick = () => {
    t += 100;
    game.tick();
  };
  const at = (pos: { x: number; z: number }) => {
    p.pos = { x: pos.x, z: pos.z };
    tick();
  };
  const readBoard = () => {
    const b = game.state.entities['board'].pos;
    at({ x: b.x, z: b.z + 1.8 });
    game.handle({ type: 'interact', entityId: p.id, targetId: 'board' });
  };
  const accept = (questId: string) => {
    readBoard();
    game.handle({ type: 'acceptQuest', entityId: p.id, questId });
  };
  const quest = (id: string) => game.state.quests.find((q) => q.id === id)!;
  const news = () => game.drainEvents().flatMap((e) => (e.type === 'questStarted' || e.type === 'questCompleted' ? [`${e.type} ${e.questId}`] : []));
  return { game, p, tick, at, readBoard, accept, quest, news };
}

it('has somebody to give every quest', () => {
  const { people, quests } = loadConfig();
  const given = new Set(people.flatMap((w) => w.talks.flatMap((t) => t.starts ?? [])));
  expect([...given].sort()).toEqual(quests.map((q) => q.id).sort());
});

it('starts with a corporal with the charter, who goes once it is handed over', () => {
  const { game, p, tick, at, readBoard, news } = setup();
  const wick = () => game.state.entities.wick;
  const away = () => {
    at({ x: 0, z: 45 });
    for (let i = 0; i < 15; i++) tick();
  };
  const start = { ...p.pos };
  expect(game.state.rumors).toEqual([]);
  expect(game.state.quests.every((q) => q.status === 'offered')).toBe(true);
  // He waits, however long it takes.
  away();
  expect(wick()).toBeDefined();
  // Within reach of where you start.
  at(start);
  game.handle({ type: 'interact', entityId: p.id, targetId: 'wick' });
  expect(news()).toEqual(['questStarted charter']);
  for (let i = 0; i < 15; i++) tick();
  // Not even when you wake up beside him.
  game.handle({ type: 'debug', entityId: p.id, action: { kind: 'teleport', to: 'base' } });
  tick();
  expect(wick()).toBeDefined();
  away();
  expect(wick()).toBeUndefined();
  readBoard();
  for (let i = 0; i < 15; i++) tick();
  expect(wick()).toBeUndefined();
  expect(news()).toEqual([]);
});

it('still has the corporal waiting in a save from before you spoke to him', () => {
  const { game, quest } = setup();
  game.load(game.save());
  expect(game.state.entities.wick).toBeDefined();
  expect(quest('charter').status).toBe('offered');
});

it('goes on with the charter in a save from before there was anybody to hand it over', () => {
  const { game, quest } = setup();
  const save = game.save();
  save.people = [];
  save.quests = [];
  game.load(save);
  expect(quest('charter').status).toBe('active');
  expect(game.state.entities.wick).toBeUndefined();
});

it('takes the charter in order, though the smith may be met first', () => {
  const { game, p, tick, quest, news } = setup();
  const at = () => currentStep(quest('charter'));
  quest('charter').status = 'active';
  game.state.told.push('joss-saved');
  tick();
  expect(at()).toBe(0);
  game.state.told.push('edda-intro');
  tick();
  expect(at()).toBe(1);
  p.bag[0] = { item: 'wood', count: 8 };
  tick();
  p.bag[0] = null;
  tick();
  expect(at()).toBe(2);
  // A save from before there was a step for going to see her
  const old = JSON.parse(JSON.stringify(game.save()));
  const [charter] = old.quests.filter((q: { id: string }) => q.id === 'charter');
  charter.have.shift();
  const read = readSave(old, game.cfg);
  expect(typeof read === 'object' && read.quests.find((q) => q.id === 'charter')!.have.slice(0, 3)).toEqual([1, 8, 0]);
  game.state.told.push('edda-hello');
  tick();
  expect(at()).toBe(3);
  game.state.buildings.lumberYard.built = true;
  tick();
  expect(at()).toBe(5);
  game.state.buildings.forge.built = true;
  game.state.flags.ironBladeCrafted = true;
  tick();
  expect(news()).toEqual(['questCompleted charter']);
});

it('counts earlier progress, never undoes a step, and says nothing of what was over before it was asked for', () => {
  const { game, p, tick, at, quest, news } = setup();
  const { camp, ridge } = game.cfg.zone;
  at({ x: camp.x, z: camp.z - 14 });
  p.targetId = 'ogre';
  game.handle({ type: 'debug', entityId: p.id, action: { kind: 'killTarget' } });
  tick();
  expect(currentStep(quest('mine'))).toBe(2);
  p.bag[0] = { item: 'mineKey', count: 1 };
  tick();
  p.bag[0] = null;
  tick();
  expect(currentStep(quest('mine'))).toBe(3);
  game.state.flags.recipesFound = true;
  tick();
  expect(currentStep(quest('mine'))).toBe(4);
  game.state.flags.notesRead = true;
  tick();
  at(ridge);
  expect(news()).toEqual([]);
  expect(quest('mine')).toBeUndefined();
  expect(quest('ridge')).toBeUndefined();
});

it('says nothing, on opening an older save, of a charter that is long since done', () => {
  const { game, tick, quest, news } = setup();
  game.state.flags.ironBladeCrafted = true;
  const save = game.save();
  save.quests = [];
  game.load(save);
  tick();
  expect(news()).toEqual([]);
  expect(quest('charter')).toBeUndefined();
});

it('moves on past steps that were skipped', () => {
  const { game, p, tick, quest } = setup();
  game.handle({ type: 'debug', entityId: p.id, action: { kind: 'settle' } });
  game.state.buildings.lumberYard.built = true;
  const { pos } = game.state.entities.anna;
  Object.assign(p.pos, { x: pos.x + 1, z: pos.z + 1 });
  for (let i = 0; i < 2; i++) game.handle({ type: 'chat', entityId: p.id, targetId: 'anna' });
  expect(quest('escort').status).toBe('active');
  expect(currentStep(quest('escort'))).toBe(0);
  game.state.flags.amuletFound = true;
  tick();
  expect(currentStep(quest('escort'))).toBe(3);
  game.state.told.push('anna-back');
  tick();
  expect(quest('escort').status).toBe('active');
  game.state.buildings.study.built = true;
  tick();
  expect(quest('escort').status).toBe('done');
});

it('opens a quest for a dropped pack and closes it when the pack is recovered', () => {
  const { game, p, at, accept, news } = setup();
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') (e as EnemyEntity).state = 'dead';
  at({ x: 0, z: 40 });
  (game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(p);
  const lost = game.state.quests.find((q) => q.name === 'Your Lost Pack')!;
  accept(lost.id);
  expect(lost.status).toBe('active');
  const bagId = lost.id.replace('quest-', '');
  news();
  at(game.state.entities[bagId].pos);
  game.handle({ type: 'interact', entityId: p.id, targetId: bagId });
  at(p.pos);
  expect(news()).toEqual([`questCompleted ${lost.id}`]);
  expect(game.state.quests).not.toContain(lost);
});
