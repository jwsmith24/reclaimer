import { describe, expect, it } from 'vitest';
import { atHand } from './interact';
import { Game } from './game';
import { readSave } from './save';
import type { EnemyEntity, GameEvent, PlayerEntity } from './types';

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
  const flash = () => game.handle({ type: 'cast', entityId: p().id, ability: 'flash' });
  const withLens = () => (p().bag[0] = { item: 'lens', count: 1 });
  const lit = () => void p().upgrades.push('lantern');
  const lensOn = () => Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.loot.some((l) => l.item === 'lens'));
  return { game, p, advance, skip, enemy, inside, camp, at, flash, withLens, lit, lensOn };
}
const texts = (events: GameEvent[]) => events.flatMap((e) => (e.type === 'missed' ? [e.text] : []));

describe('the lens', () => {
  it('is on the last goblin to fall in either camp, and only once', () => {
    for (const id of ['clearing', 'raiders']) {
      const { game, p, camp, inside, at, lensOn } = setup();
      const all = camp(id);
      for (const e of all.slice(1)) inside.killEnemy(e, p());
      expect(lensOn()).toEqual([]);
      inside.killEnemy(all[0], p());
      expect(lensOn()).toEqual([all[0]]);
      for (const e of camp(id === 'clearing' ? 'raiders' : 'clearing')) inside.killEnemy(e, p());
      expect(lensOn()).toHaveLength(1);
      at(all[0].pos.x, all[0].pos.z);
      game.handle({ type: 'takeLoot', entityId: p().id, sourceId: all[0].id, item: 'lens' });
      expect(p().bag).toContainEqual({ item: 'lens', count: 1 });
      expect(lensOn()).toEqual([]);
    }
  });

  it('is there again if the goblins come back before it was taken', () => {
    const { p, camp, inside, advance, skip, lensOn } = setup();
    for (const e of camp('raiders')) inside.killEnemy(e, p());
    skip(600_000);
    advance(1000);
    expect(lensOn()).toEqual([]);
    for (const e of camp('raiders')) inside.killEnemy(e, p());
    expect(lensOn()).toHaveLength(1);
  });

  it('is handed to the mage for the lantern, and there is only the one', () => {
    const { game, p, at, inside, camp, withLens } = setup();
    withLens();
    p().bag[1] = { item: 'lanternFrame', count: 1 };
    at(-1.7, 600.4);
    game.state.quests = { bench: 'done', lens: 'active' };
    game.handle({ type: 'quest', entityId: p().id, quest: 'lens' });
    expect(p().upgrades).toContain('lantern');
    expect(p().bag.some((s) => s?.item === 'lens')).toBe(false);
    expect(game.drainEvents().some((e) => e.type === 'questDone' && e.quest === 'lens')).toBe(true);
    for (const e of camp('raiders')) inside.killEnemy(e, p());
    expect(camp('raiders').some((e) => e.loot.some((l) => l.item === 'lens'))).toBe(false);
  });

  it('stays with you when you die, as the lantern does, and the rest does not', () => {
    const { game, p, inside, withLens, lit } = setup();
    withLens();
    p().bag[1] = { item: 'ore', count: 3 };
    p().bag[2] = { item: 'spectralChain', count: 1 };
    lit();
    inside.killPlayer(p());
    expect(p().bag.filter(Boolean).map((s) => s!.item)).toEqual(['lens', 'spectralChain']);
    expect(p().upgrades).toContain('lantern');
    const bag = Object.values(game.state.entities).find((e) => e.type === 'bag')!;
    expect(bag.type === 'bag' && bag.items.map((s) => s.item)).not.toContain('lens');
  });
});

describe('the flash', () => {
  it('takes the lantern, and then a rest', () => {
    const { game, p, flash, lit, advance } = setup();
    expect(atHand(p(), 'flash', game.cfg)).toBe(false);
    flash();
    expect(game.drainEvents().some((e) => e.type === 'flashed')).toBe(false);
    lit();
    flash();
    flash();
    expect(game.drainEvents().filter((e) => e.type === 'flashed')).toHaveLength(1);
    advance(12_100);
    flash();
    expect(game.drainEvents().filter((e) => e.type === 'flashed')).toHaveLength(1);
  });

  it('makes the dead reel where they stand, but wakes none of them, and is nothing to a goblin', () => {
    const { enemy, at, flash, lit, advance, p } = setup();
    lit();
    const z = enemy('zombie-0');
    at(z.pos.x - 4, z.pos.z);
    advance(3000);
    const still = enemy('zombie-1');
    flash();
    const from = { ...z.pos };
    advance(2500);
    expect(z.pos).toEqual(from);
    expect(still.state).toBe('idle');
    at(z.pos.x - 6, z.pos.z);
    advance(1500);
    expect(z.pos).not.toEqual(from);
    const g = enemy('goblin-scout');
    at(g.pos.x - 4, g.pos.z);
    p().cooldowns = {};
    advance(200);
    flash();
    expect(g.staggeredUntil).toBeLessThanOrEqual(0);
  });
});

describe('the wraith', () => {
  const facing = () => {
    const s = setup();
    const w = s.enemy('wraith');
    s.at(w.pos.x, w.pos.z - 2.2);
    s.p().hp = s.p().maxHp = 1e6;
    s.game.handle({ type: 'target', entityId: s.p().id, targetId: 'wraith' });
    return { ...s, w };
  };

  it('can not be hurt without the light', () => {
    const { game, w, advance } = facing();
    advance(6000);
    expect(w.hp).toBe(w.maxHp);
    expect(texts(game.drainEvents())).toContain('Goes right through');
    expect(w.targetId).not.toBeNull();
  });

  it('can be for as long as the flash is on it, and stops what it was doing', () => {
    const { w, advance, flash, lit, inside, p } = facing();
    lit();
    for (let i = 0; i < 150 && !w.cast; i++) advance(100);
    expect(w.cast?.ability).toBe('graveChain');
    flash();
    expect(w.cast).toBeNull();
    inside.damageEnemy(p(), w, 10, null, true, null);
    const { hp } = w;
    expect(hp).toBeLessThan(w.maxHp);
    advance(5100);
    const left = w.hp;
    inside.damageEnemy(p(), w, 10, null, true, null);
    expect(w.hp).toBe(left);
  });

  it('gives up its chain, and stays dead', () => {
    const { game, w, flash, lit, inside, p, advance, skip } = facing();
    lit();
    flash();
    inside.damageEnemy(p(), w, 1e4, null, true, null);
    expect(w.state).toBe('dead');
    skip(3_000_000);
    advance(200);
    expect(w.loot).toEqual([{ item: 'spectralChain', count: 1 }]);
    game.load(readSave(JSON.parse(JSON.stringify(game.save())), game.cfg) as never);
    expect(game.state.entities.wraith).toMatchObject({ state: 'dead', loot: [{ item: 'spectralChain', count: 1 }] });
  });
});
