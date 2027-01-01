import { expect, it } from 'vitest';
import { Game } from './game';
import type { EnemyEntity, PlayerEntity } from './types';

/** Three wolves standing in front at 5, 10 and 15 m, and nobody else. */
function setup() {
  let t = 1_000_000;
  const game = new Game({ clock: () => t, seed: 1 });
  const p = game.state.entities[game.state.playerId] as PlayerEntity;
  const all = Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy');
  for (const e of all) e.state = 'dead';
  Object.assign(p, { pos: { x: 0, z: 20 }, yaw: 0 });
  const [a, b, c] = all.filter((e) => e.enemyType === 'wolf');
  [a, b, c].forEach((e, i) => Object.assign(e, { state: 'idle', pos: { x: 0, z: 25 + i * 5 } }));
  const tab = () => {
    game.handle({ type: 'tabTarget', entityId: p.id });
    return p.targetId;
  };
  return { p, a, b, c, tab, wait: (ms: number) => void (t += ms) };
}

it('Tab takes the nearest first, then each further one, and round again', () => {
  const { a, b, c, tab } = setup();
  expect([tab(), tab(), tab(), tab()]).toEqual([a.id, b.id, c.id, a.id]);
});

it('Tab goes for the nearest again after a pause, or when one has come closer', () => {
  const { a, b, c, tab, wait } = setup();
  tab();
  tab();
  wait(3000);
  expect(tab()).toBe(a.id);
  wait(3000);
  c.pos.z = 22;
  expect(tab()).toBe(c.id);
  expect(tab()).toBe(b.id);
});

it('Tab finds what is at you from behind, but not what only stands there', () => {
  const { p, a, b, tab } = setup();
  a.pos.z = 17;
  expect(tab()).toBe(b.id);
  p.targetId = null;
  Object.assign(a, { state: 'chase', targetId: p.id });
  expect(tab()).toBe(a.id);
});
