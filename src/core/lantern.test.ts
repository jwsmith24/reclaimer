import { describe, expect, it } from 'vitest';
import { Game } from './game';
import { readSave } from './save';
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
  it('is with no goblin, and the scouts have a drawing of where it went, which nobody explains', () => {
    const { game, p, camp, inside, at, lensOn } = setup();
    expect(lensOn()).toEqual([]);
    const { note } = game.cfg.zone;
    at(note.x + 1, note.z);
    const pickUp = () => {
      game.drainEvents();
      game.handle({ type: 'interact', entityId: p().id, targetId: 'note' });
      return game.drainEvents();
    };
    // Not with one of them at your throat
    const [scout] = camp('clearing');
    Object.assign(scout, { state: 'chase', targetId: p().id });
    expect(pickUp().map((e) => e.type)).toEqual(['error']);
    expect(game.state.flags.scoutNote).toBe(false);
    for (const e of camp('clearing')) inside.killEnemy(e, p());
    const events = pickUp();
    expect(events).toContainEqual(expect.objectContaining({ type: 'openPanel', panel: 'note' }));
    expect(events.filter((e) => e.type === 'notice')).toEqual([]);
    expect(game.state.flags.scoutNote).toBe(true);
    expect(game.state.entities.note).toMatchObject({ spent: true });
    // It is still gone from there after coming back to the game.
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    const again = setup().game;
    again.load(save);
    expect(again.state.entities.note).toMatchObject({ spent: true });
  });

  it('is what makes the spiders in the mine a fair fight', () => {
    const { game, p, enemy, inside, at, advance, lit } = setup();
    const spider = enemy('spider-0');
    const hurt = game as unknown as { damagePlayer(e: EnemyEntity, p: PlayerEntity, n: number, a: null): void };
    const trade = () => {
      Object.assign(spider, { hp: spider.maxHp, pos: { ...spider.spawn } });
      p().hp = p().maxHp;
      hurt.damagePlayer(spider, p(), 20, null);
      inside.damageEnemy(p(), spider, 50, null, true, null);
      return [p().maxHp - p().hp, spider.maxHp - spider.hp];
    };
    at(spider.pos.x, spider.pos.z - 5);
    const { damage, feels, notices } = game.cfg.enemies.types.spider.inTheDark!;
    expect(trade()).toEqual([20 * damage, 50 * feels]);
    // It knows you are there from further off, too.
    const { aggroRadius } = game.cfg.enemies.types.spider;
    const off = aggroRadius * ((1 + notices) / 2);
    const { world } = game;
    // Somewhere on the floor with nothing in between
    const spot = Array.from({ length: 64 }, (_, i) => ({ x: spider.spawn.x + Math.sin(i / 10) * off, z: spider.spawn.z + Math.cos(i / 10) * off })).find((q) => {
      const r = world.resolve(q, 0.5);
      return Math.hypot(r.x - q.x, r.z - q.z) < 0.01 && world.clearShot(spider.spawn, q);
    })!;
    const sees = () => {
      for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e !== spider) Object.assign(e, { state: 'dead', respawnAt: null });
      Object.assign(spider, { state: 'idle', targetId: null, hp: spider.maxHp, pos: { ...spider.spawn } });
      at(spot.x, spot.z);
      advance(100);
      return spider.state !== 'idle';
    };
    const dark = sees();
    lit();
    expect([dark, sees()]).toEqual([true, false]);
    at(spider.pos.x, spider.pos.z - 5);
    expect(trade()).toEqual([20, 50]);
  });

  it('stays with you when you die, as the lantern does, and the rest does not', () => {
    const { game, p, inside, withLens, lit } = setup();
    withLens();
    p().bag[1] = { item: 'ore', count: 3 };
    p().bag[2] = { item: 'lanternFrame', count: 1 };
    p().bag[3] = { item: 'foundryHeart', count: 1 };
    lit();
    inside.killPlayer(p());
    expect(p().bag.filter(Boolean).map((s) => s!.item)).toEqual(['lens', 'lanternFrame', 'foundryHeart']);
    expect(p().upgrades).toContain('lantern');
    const bag = Object.values(game.state.entities).find((e) => e.type === 'bag')!;
    expect(bag.type === 'bag' && bag.items.map((s) => s.item)).not.toContain('lens');
  });
});
