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
  const quest = (id: string) => game.state.quests.find((q) => q.id === id)!;
  const news = () => game.drainEvents().flatMap((e) => (e.type === 'questStarted' || e.type === 'questCompleted' ? [`${e.type} ${e.questId}`] : []));
  return { game, p, tick, at, readBoard, quest, news };
}

it('gives every scripted lead a quest', () => {
  const { rumors, quests } = loadConfig();
  expect(quests.map((q) => q.lead).sort()).toEqual(rumors.scripted.map((r) => r.id).sort());
});

it('starts quests when the board is read, once', () => {
  const { game, quest, readBoard, news } = setup();
  expect(game.state.quests.every((q) => q.status === 'offered')).toBe(true);
  readBoard();
  readBoard();
  expect(news()).toEqual(['questStarted mine', 'questStarted crypt']);
  expect(quest('mine').status).toBe('active');
});

it('starts and follows the mine quest from progress alone, and keeps a step once done', () => {
  const { game, p, tick, at, quest, news } = setup();
  const { camp, ridge } = game.cfg.zone;
  at({ x: camp.x, z: camp.z - 14 });
  expect(news()).toEqual(['questStarted mine']);
  expect(currentStep(quest('mine'))).toBe(1);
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
  expect(news()).toEqual(['questCompleted mine']);
  // The ridge lead only came up after the ogre
  at(ridge);
  expect(news()).toEqual(['questCompleted ridge']);
});

it('counts clues, and moves on past the ones that were skipped', () => {
  const { game, tick, quest } = setup();
  game.state.cluesFound.push('clue-spoils');
  tick();
  expect(currentStep(quest('crypt'))).toBe(3);
  game.state.cluesFound.push('clue-hesk');
  tick();
  expect(quest('crypt').steps[4]).toMatchObject({ have: 1, need: 2 });
  game.state.flags.amuletFound = true;
  tick();
  expect(quest('crypt').status).toBe('done');
});

it('opens a quest for a dropped pack and closes it when the pack is recovered', () => {
  const { game, p, at, readBoard, news } = setup();
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') (e as EnemyEntity).state = 'dead';
  at({ x: 0, z: 40 });
  (game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(p);
  readBoard();
  const lost = game.state.quests.find((q) => q.name === 'Your Lost Pack')!;
  expect(lost.status).toBe('active');
  const bagId = lost.id.replace('quest-', '');
  news();
  at(game.state.entities[bagId].pos);
  game.handle({ type: 'interact', entityId: p.id, targetId: bagId });
  at(p.pos);
  expect(news()).toEqual([`questCompleted ${lost.id}`]);
  expect(game.state.quests).not.toContain(lost);
});
