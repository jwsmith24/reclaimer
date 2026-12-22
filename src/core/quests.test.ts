import { expect, it } from 'vitest';
import { loadConfig } from './config';
import { Game } from './game';
import { currentStep } from './quests';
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

it('gives every scripted lead a quest', () => {
  const { rumors, quests } = loadConfig();
  expect(quests.map((q) => q.lead).sort()).toEqual(rumors.scripted.map((r) => r.id).sort());
});

it('starts a quest only when it is accepted at the board', () => {
  const { game, p, at, quest, readBoard, accept, news } = setup();
  readBoard();
  expect(news()).toEqual([]);
  expect(game.state.quests.every((q) => q.status === 'offered')).toBe(true);
  at({ x: 0, z: 10 });
  game.handle({ type: 'acceptQuest', entityId: p.id, questId: 'mine' });
  expect(quest('mine').status).toBe('offered');
  accept('mine');
  accept('mine');
  expect(news()).toEqual(['questStarted mine']);
  expect(quest('hunter').status).toBe('offered');
});

it('counts earlier progress on accepting, keeps the lead pinned until then, and never undoes a step', () => {
  const { game, p, tick, at, accept, quest, news } = setup();
  const { camp, ridge } = game.cfg.zone;
  const pinned = () => game.state.rumors.map((r) => r.id);
  at({ x: camp.x, z: camp.z - 14 });
  p.targetId = 'ogre';
  game.handle({ type: 'debug', entityId: p.id, action: { kind: 'killTarget' } });
  tick();
  expect(news()).toEqual([]);
  expect(pinned()).toContain('rumor-miners');
  accept('mine');
  expect(currentStep(quest('mine'))).toBe(2);
  tick();
  expect(pinned()).not.toContain('rumor-miners');
  p.bag[0] = { item: 'mineKey', count: 1 };
  tick();
  p.bag[0] = null;
  tick();
  expect(currentStep(quest('mine'))).toBe(3);
  game.state.flags.recipesFound = true;
  tick();
  expect(news()).toEqual(['questStarted mine', 'questCompleted mine']);
  // Finishing one that was never picked up leaves no trace
  at(ridge);
  expect(news()).toEqual([]);
  expect(quest('ridge')).toBeUndefined();
  expect(pinned()).toEqual(['rumor-hunter']);
});

it('counts clues, and moves on past the ones that were skipped', () => {
  const { game, p, tick, quest } = setup();
  game.handle({ type: 'debug', entityId: p.id, action: { kind: 'settle' } });
  const { pos } = game.state.entities.anna;
  Object.assign(p.pos, { x: pos.x + 1, z: pos.z + 1 });
  for (let i = 0; i < 2; i++) game.handle({ type: 'interact', entityId: p.id, targetId: 'anna' });
  expect(quest('crypt').status).toBe('active');
  game.state.cluesFound.push('clue-spoils');
  tick();
  expect(currentStep(quest('crypt'))).toBe(3);
  game.state.cluesFound.push('clue-hesk');
  tick();
  expect(quest('crypt').steps[4]).toMatchObject({ have: 1, need: 2 });
  game.state.flags.amuletFound = true;
  tick();
  expect(quest('crypt').status).toBe('active');
  expect(quest('crypt').steps[currentStep(quest('crypt'))].text).toContain('Anna');
  game.state.told.push('anna-maud');
  tick();
  expect(quest('crypt').status).toBe('done');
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
