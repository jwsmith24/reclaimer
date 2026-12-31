import { describe, expect, it } from 'vitest';
import { Game } from './game';
import { atHand, crowded, hasAbility } from './interact';
import { readSave } from './save';
import { harderHits, wholeArrows } from './skills';
import { ABILITY_ORDER } from './types';
import type { AbilityId, EnemyEntity, GameEvent, PlayerEntity } from './types';

/** Alone with one wolf, `gap` meters in front of the hero. */
function setup(gap = 2.5) {
  let t = 1_000_000;
  const game = new Game({ clock: () => t, seed: 1 });
  const p = game.state.entities[game.state.playerId] as PlayerEntity;
  const wolf = game.state.entities['pack-a-wolf-0'] as EnemyEntity;
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e !== wolf) e.state = 'dead';
  p.equipment.mainHand = 'ironBlade';
  p.equipment.ranged = 'huntersBow';
  p.quiver = 10;
  p.pos = { x: wolf.pos.x, z: wolf.pos.z - gap };
  p.yaw = 0;
  p.targetId = wolf.id;
  const events: GameEvent[] = [];
  const advance = (ms: number) => {
    for (const end = t + ms; t < end; ) {
      t += 100;
      game.tick();
    }
    events.push(...game.drainEvents());
  };
  const cast = (ability: AbilityId) => {
    p.wielding = game.cfg.abilities.abilities[ability].weapon ?? p.wielding;
    game.handle({ type: 'cast', entityId: p.id, ability });
    events.push(...game.drainEvents());
  };
  const xp = () => ({ blade: p.xp.blade, archery: p.xp.archery });
  const errors = () => events.flatMap((e) => (e.type === 'error' ? [e.message] : []));
  return { game, p, wolf, events, advance, cast, xp, errors };
}

describe('combat skills', () => {
  it('a kill teaches the weapon that made it, by blow, ability or arrow', () => {
    const auto = setup();
    auto.wolf.hp = 1;
    auto.advance(200);
    expect(auto.wolf.state).toBe('dead');
    expect(auto.xp()).toEqual({ blade: 10, archery: 0 });

    const strike = setup();
    strike.p.swingReadyAt = Infinity;
    strike.wolf.hp = 1;
    strike.cast('strike');
    expect(strike.xp()).toEqual({ blade: 10, archery: 0 });

    const shot = setup(12);
    shot.wolf.hp = 1;
    shot.cast('shoot');
    shot.advance(2000);
    expect(shot.wolf.state).toBe('dead');
    expect(shot.xp()).toEqual({ blade: 0, archery: 10 });
  });

  it('nothing is learned without a kill, with bare hands, or from the debug panel', () => {
    const hurt = setup();
    hurt.cast('strike');
    expect(hurt.wolf.hp).toBeLessThan(hurt.wolf.maxHp);
    expect(hurt.xp()).toEqual({ blade: 0, archery: 0 });

    const bare = setup();
    bare.p.equipment.mainHand = null;
    bare.wolf.hp = 1;
    bare.cast('strike');
    expect(bare.wolf.state).toBe('dead');
    expect(bare.xp()).toEqual({ blade: 0, archery: 0 });

    const debug = setup();
    debug.game.handle({ type: 'debug', entityId: debug.p.id, action: { kind: 'killTarget' } });
    expect(debug.wolf.state).toBe('dead');
    expect(debug.xp()).toEqual({ blade: 0, archery: 0 });
  });

  it('the heavy attacks wait for level 3 of their own skill', () => {
    for (const [ability, skill, other, says] of [
      ['heavySwing', 'blade', 'archery', 'Heavy Swing takes Blade level 3'],
      ['focusedShot', 'archery', 'blade', 'Focused Shot takes Archery level 3'],
    ] as const) {
      const { p, cast, errors } = setup();
      p.xp[other] = 1000;
      p.xp[skill] = 79;
      cast(ability);
      expect(p.cast).toBeNull();
      expect(errors()).toEqual([says]);
      p.xp[skill] = 80;
      cast(ability);
      expect(p.cast?.ability).toBe(ability);
    }
  });

  it('Focused Shot takes a bow, uses an arrow and energy, and hits far harder than Shoot', () => {
    const hit = (ability: AbilityId) => {
      const s = setup(12);
      s.p.xp.archery = 80;
      s.wolf.hp = s.wolf.maxHp = 10_000;
      s.cast(ability);
      s.advance(s.game.cfg.abilities.abilities[ability].castTime * 1000 + 600);
      expect(s.p.quiver).toBe(9);
      return s.events.flatMap((e) => (e.type === 'damageDealt' && e.sourceId === s.p.id && e.ability ? [e.amount] : []))[0];
    };
    expect(hit('focusedShot') / hit('shoot')).toBeGreaterThan(2);
    const { game, p } = setup();
    p.equipment.ranged = null;
    expect(hasAbility(p.equipment, 'focusedShot', game.cfg)).toBe(false);
  });

  it('moving spoils Focused Shot, at no cost', () => {
    const { game, p, advance, cast } = setup(12);
    p.xp.archery = 80;
    cast('focusedShot');
    advance(500);
    game.handle({ type: 'move', entityId: p.id, pos: { x: p.pos.x + 0.5, z: p.pos.z }, yaw: 0 });
    expect(p.cast).toBeNull();
    expect(p.quiver).toBe(10);
    expect(p.energy).toBe(p.maxEnergy);
  });

  it('levels bring damage, energy for a kill, and whole arrows', () => {
    const { game, p, wolf, cast } = setup();
    expect(harderHits(p, 'blade', game.cfg)).toBe(1);
    p.xp.blade = p.xp.archery = 1000;
    expect(harderHits(p, 'blade', game.cfg)).toBeCloseTo(1.25);
    expect(wholeArrows(p, game.cfg)).toBeCloseTo(0.5);
    wolf.hp = 1;
    cast('strike');
    expect(p.energy).toBe(p.maxEnergy - 40 + 30);
  });

  it('is saved, and a save from before there was any starts from nothing', () => {
    const { game, p } = setup();
    p.xp.blade = 90;
    const save = JSON.parse(JSON.stringify(game.save()));
    expect(readSave(save, game.cfg)).toMatchObject({ hero: { xp: { blade: 90, archery: 0 } } });
    delete save.hero.xp.blade;
    delete save.hero.xp.archery;
    expect(readSave(save, game.cfg)).toMatchObject({ hero: { xp: { blade: 0, archery: 0 } } });
  });

  it('swapping changes which abilities there are, and only the blade swings by itself', () => {
    const { game, p, wolf, advance, errors } = setup();
    wolf.hp = wolf.maxHp = 10_000;
    const send = (ability: AbilityId) => game.handle({ type: 'cast', entityId: p.id, ability });
    const swap = () => game.handle({ type: 'swapWeapon', entityId: p.id });
    send('shoot');
    expect(p.cast).toBeNull();
    swap();
    expect(p.wielding).toBe('bow');
    send('strike');
    advance(3000);
    expect(wolf.hp).toBe(10_000);
    expect(crowded(game.state.entities, p, game.cfg)).toBe(true);
    send('shoot');
    advance(1000);
    send('shoot');
    expect(p.cast?.ability).toBe('shoot');
    swap();
    advance(0);
    expect(p.wielding).toBe('bow');
    advance(100);
    expect(errors()).toContain('You are busy');
    advance(2000);
    swap();
    expect(p.wielding).toBe('blade');
    expect(crowded(game.state.entities, p, game.cfg)).toBe(false);
    const { hp } = wolf;
    advance(2500);
    expect(wolf.hp).toBeLessThan(hp);
    swap();
    p.equipment.ranged = null;
    advance(100);
    expect(p.wielding).toBe('blade');
    swap();
    expect(p.wielding).toBe('blade');
  });

  it('Pinning Shot slows once it lands, and can be shot on the move', () => {
    const { game, p, wolf, cast, advance } = setup(18);
    cast('pinningShot');
    expect(p.cast).toBeNull();
    expect(p.quiver).toBe(9);
    expect(wolf.auras).toEqual([]);
    advance(600);
    expect(wolf.auras).toMatchObject([{ id: 'slow', magnitude: 0.5 }]);
    expect(wolf.hp).toBeLessThan(wolf.maxHp);
    advance(game.cfg.abilities.abilities.pinningShot.slowDuration! * 1000);
    expect(wolf.auras).toEqual([]);
  });

  it('no two abilities at hand share a key', () => {
    const { game, p } = setup();
    p.equipment.neck = 'waystone';
    for (const w of ['blade', 'bow'] as const) {
      p.wielding = w;
      const keys = ABILITY_ORDER.filter((id) => atHand(p, id, game.cfg)).map((id) => game.cfg.abilities.abilities[id].key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
