import { describe, expect, it } from 'vitest';
import { Game } from './game';
import type { EnemyEntity, PlayerEntity } from './types';

function setup() {
  let t = 1_000_000;
  const game = new Game({ clock: () => t, seed: 1 });
  const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
  const advance = (ms: number) => {
    for (const end = t + ms; t < end; ) {
      t = Math.min(end, t + 100);
      game.tick();
    }
  };
  /** Moves the clock without playing out the time between. */
  const skip = (ms: number) => (t += ms);
  const enemy = (id: string) => game.state.entities[id] as EnemyEntity;
  const inside = game as unknown as { killEnemy(e: EnemyEntity, p: PlayerEntity): void; killPlayer(p: PlayerEntity): void; damageEnemy(p: PlayerEntity, e: EnemyEntity, n: number, a: string | null, auto: boolean, s: null): void };
  const camp = (id: string) => Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.packId === id);
  const at = (x: number, z: number, yaw = 0) => Object.assign(p(), { pos: { x, z }, yaw });
  const withLens = () => (p().bag[0] = { item: 'lens', count: 1 });
  const lit = () => void p().upgrades.push('lantern');
  const lensOn = () => Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.loot.some((l) => l.item === 'lens'));
  return { game, p, advance, skip, enemy, inside, camp, at, withLens, lit, lensOn };
}

describe('the lens', () => {
  it('is with no goblin, and the last of the scouts to fall says where it went, once', () => {
    const { game, p, camp, inside, lensOn } = setup();
    for (const id of ['clearing', 'raiders', 'mine']) {
      game.drainEvents();
      for (const e of camp(id)) inside.killEnemy(e, p());
      const said = game.drainEvents().filter((e) => e.type === 'notice' && e.message === game.cfg.zone.clues.scoutNote);
      expect(said, id).toHaveLength(id === 'clearing' ? 1 : 0);
    }
    expect(lensOn()).toEqual([]);
    expect(game.state.flags.scoutNote).toBe(true);
  });

  it('stays with you when you die, as the lantern does, and the rest does not', () => {
    const { game, p, inside, withLens, lit } = setup();
    withLens();
    p().bag[1] = { item: 'ore', count: 3 };
    p().bag[2] = { item: 'lanternFrame', count: 1 };
    lit();
    inside.killPlayer(p());
    expect(p().bag.filter(Boolean).map((s) => s!.item)).toEqual(['lens', 'lanternFrame']);
    expect(p().upgrades).toContain('lantern');
    const bag = Object.values(game.state.entities).find((e) => e.type === 'bag')!;
    expect(bag.type === 'bag' && bag.items.map((s) => s.item)).not.toContain('lens');
  });
});
