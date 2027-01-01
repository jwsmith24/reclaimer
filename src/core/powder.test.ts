import { describe, expect, it } from 'vitest';
import { Game } from './game';
import { readSave, type Save } from './save';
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
  const enemy = (id: string) => game.state.entities[id] as EnemyEntity;
  const camp = (id: string) => Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.packId === id);
  const at = (x: number, z: number, yaw = 0) => Object.assign(p(), { pos: { x, z }, yaw });
  const { powder } = game.cfg.zone;
  const take = () => {
    for (const e of camp('raiders')) e.state = 'dead';
    at(powder.x - 1.5, powder.z);
    game.handle({ type: 'interact', entityId: p().id, targetId: 'powder' });
  };
  const set = () => game.handle({ type: 'setKeg', entityId: p().id });
  return { game, p, advance, enemy, camp, at, powder, take, set };
}
const errors = (events: GameEvent[]) => events.flatMap((e) => (e.type === 'error' ? [e.message] : []));

describe('blasting powder', () => {
  it('is by the raiders’ tents, where it can be walked up to, and there is only so much', () => {
    const { game, p, powder, take } = setup();
    expect(game.world.resolve({ x: powder.x - 1.5, z: powder.z }, 0.5)).toEqual({ x: powder.x - 1.5, z: powder.z });
    take();
    expect(p().kegs).toBe(powder.count);
    take();
    expect(p().kegs).toBe(powder.count);
    const again = new Game({ clock: () => 2_000_000 });
    again.load(readSave(JSON.parse(JSON.stringify(game.save())), game.cfg) as Save);
    expect((again.state.entities['player-1'] as PlayerEntity).kegs).toBe(powder.count);
    expect(again.state.entities.powder).toMatchObject({ spent: true });
  });

  it('goes off after its fuse, and hurts whoever is near, you too', () => {
    const { game, p, advance, enemy, camp, at, powder, set } = setup();
    const wolf = enemy('pack-a-wolf-0');
    for (const e of camp('pack-a').slice(1)) e.state = 'dead';
    at(0, 30);
    set();
    expect(errors(game.drainEvents())).toContain('You have no blasting powder');
    p().kegs = 2;
    set();
    Object.assign(wolf, { hp: 999, maxHp: 999 });
    const hp = p().hp;
    advance(powder.fuseSeconds * 1000 - 200);
    expect(p().hp).toBe(hp);
    // Only there for the bang, or it would bite
    Object.assign(wolf, { pos: { x: 4, z: 33 } });
    advance(400);
    expect(p().hp).toBeLessThan(hp);
    expect(wolf.hp).toBe(999 - powder.damage);
    expect(game.state.lit).toEqual([]);
    // From far enough off it is only loud.
    Object.assign(p(), { hp: p().maxHp });
    wolf.state = 'dead';
    set();
    at(0, 30 - powder.radius - 3);
    advance(powder.fuseSeconds * 1000 + 200);
    expect(p().hp).toBe(p().maxHp);
    expect(p().kegs).toBe(0);
  });

  it('can’t be lit in the camp or the shop', () => {
    const { game, p, at, set } = setup();
    p().kegs = 1;
    at(0, -20);
    set();
    expect(p().kegs).toBe(1);
    expect(game.state.lit).toEqual([]);
  });

  it('staggers the ogre, stops what he was doing, and takes a good part of his health', () => {
    const { game, p, advance, enemy, at, powder, set } = setup();
    const ogre = enemy('ogre');
    game.cfg.enemies.damageMultiplier = 0;
    p().kegs = 1;
    at(ogre.pos.x, ogre.pos.z - 3.5);
    set();
    advance(powder.fuseSeconds * 1000 + 100);
    expect(ogre.hp).toBeCloseTo(ogre.maxHp * (1 - powder.ogreShare));
    expect(ogre.cast).toBeNull();
    expect(ogre.staggeredUntil).toBeGreaterThan(game.now + 2000);
  });

  it('is tried out by the raiders once in every fight, at your feet', () => {
    const { game, p, advance, at, camp, powder } = setup();
    game.cfg.enemies.damageMultiplier = 0;
    const [first] = camp('raiders');
    const fuses = () => game.drainEvents().filter((e) => e.type === 'fuse').length;
    at(first.pos.x, first.pos.z - 4);
    advance(powder.throwAfterSeconds * 1000 - 500);
    expect(fuses()).toBe(0);
    advance(1000);
    expect(fuses()).toBe(1);
    advance(12_000);
    expect(fuses()).toBe(0);
    expect(p().kegs).toBe(0);
  });
});

describe('a save from when the goblins had the lens', () => {
  it('gives it to whoever has already emptied the strongbox, and nobody else', () => {
    const { game } = setup();
    const now = game.save();
    const old = (opened: boolean, more: object = {}) => ({ ...now, version: 18, flags: { ...now.flags, strongboxOpened: opened }, hero: { ...now.hero, ...more } });
    const lenses = (s: unknown) => (readSave(s, game.cfg) as Save).hero.bag.filter((x) => x?.item === 'lens').length;
    expect(lenses(old(true))).toBe(1);
    expect(lenses(old(false))).toBe(0);
    expect(lenses(old(true, { upgrades: ['lantern'] }))).toBe(0);
  });
});
