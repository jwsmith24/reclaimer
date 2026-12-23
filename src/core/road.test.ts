import { describe, expect, it } from 'vitest';
import { Game, TICK_MS } from './game';
import { readSave } from './save';
import type { EnemyEntity, GameEvent, PlayerEntity, Vec2 } from './types';
import { dist, yawTo } from './world';

function setup(seed = 7) {
  let t = 1_000_000;
  const game = new Game({ clock: () => t, seed });
  const events: GameEvent[] = [];
  const p = () => game.state.entities['player-1'] as PlayerEntity;
  const step = () => {
    t += TICK_MS;
    game.tick();
    events.push(...game.drainEvents());
  };
  const until = (done: () => boolean, seconds: number, each = () => {}) => {
    for (let i = 0; i < seconds * 10 && !done(); i++) {
      each();
      step();
    }
    expect(done()).toBe(true);
  };
  const go = (to: Vec2, yaw = yawTo(p().pos, to)) => {
    const d = dist(p().pos, to);
    const k = Math.min(1, 0.62 / (d || 1));
    game.handle({ type: 'move', entityId: p().id, pos: { x: p().pos.x + (to.x - p().pos.x) * k, z: p().pos.z + (to.z - p().pos.z) * k }, yaw, sprint: false });
  };
  const foes = () => Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.packId === 'road' && e.state !== 'dead');
  /** Somebody who knows which button is which, but doesn't dodge. */
  const fight = () => {
    const foe = foes().sort((a, b) => dist(a.pos, p().pos) - dist(b.pos, p().pos))[0];
    if (!foe) return;
    if (p().targetId !== foe.id) game.handle({ type: 'target', entityId: p().id, targetId: foe.id });
    if (dist(foe.pos, p().pos) > 1.9) go(foe.pos);
    else game.handle({ type: 'move', entityId: p().id, pos: p().pos, yaw: yawTo(p().pos, foe.pos), sprint: false });
    game.handle({ type: 'cast', entityId: p().id, ability: 'strike' });
  };
  const said = () => events.flatMap((e) => (e.type === 'said' ? [e.text] : []));
  game.takeTheRoad();
  return { game, events, p, step, until, go, foes, fight, said, road: game.cfg.zone.road, now: () => t };
}

describe('the road to the outpost', () => {
  it('takes everybody up it on foot, with you on the wagon', () => {
    const s = setup();
    const from = s.p().pos.z;
    s.go({ x: 5, z: from });
    s.until(() => s.game.state.road?.phase === 'fight', 16);
    expect(s.p().pos.z).toBeGreaterThan(from + 20);
    expect(s.said().slice(0, s.road.ride.length)).toEqual(s.road.ride.map((l) => l.text));
    for (const who of s.game.cfg.people) expect(dist(s.game.state.entities[who.id].pos, s.p().pos)).toBeLessThan(12);
    expect(s.foes().map((f) => f.enemyType)).toContain('goblinArcher');
  });

  it('can be won by somebody who has only just picked up a sword, and costs the smith his cart', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = setup(seed);
      s.until(() => s.game.state.road?.phase === 'after', 120, s.fight);
      expect(s.p().hp).toBeGreaterThan(0);
      if (process.env.SHOW) console.log(seed, s.p().hp, s.p().maxHp, (s.now() - 1_013_500) / 1000);
      expect(s.game.state.road!.cartGone).toBe(true);
      s.until(() => !(s.game.state.entities.wagon as { spent?: boolean }).spent, 14);
      expect(s.game.state.entities.joss).toBeUndefined();
      s.until(() => dist(s.p().pos, { x: 0, z: s.road.stop }) < 3, 20, () => s.go({ x: 0, z: s.road.stop }));
      s.game.handle({ type: 'interact', entityId: 'player-1', targetId: 'wagon' });
      s.step();
      expect(s.game.state.road).toBeNull();
      expect(s.game.world.inOutpost(s.p().pos)).toBe(true);
    }
  }, 30_000);

  it('ends at the outpost whichever way it goes, with everybody where they would be', () => {
    const plain = new Game({ clock: () => 1_000_000 });
    const places = (g: Game) => Object.fromEntries(Object.values(g.state.entities).filter((e) => e.type !== 'player').map((e) => [e.id, [e.pos, e.type === 'structure' && !!e.spent]]));
    const s = setup();
    s.until(() => s.game.state.road?.phase === 'fight', 16);
    // Nobody lifts a finger.
    s.until(() => !s.game.state.road, 200);
    expect(s.p().hp).toBe(Math.ceil(s.p().maxHp / 2));
    expect(s.p().equipment.mainHand).toBeTruthy();
    expect(Object.keys(places(s.game)).sort()).toEqual(Object.keys(places(plain)).sort());
    const early = setup();
    early.step();
    early.game.handle({ type: 'skipRoad', entityId: 'player-1' });
    for (const who of early.game.cfg.people) expect(places(early.game)[who.id]).toEqual(places(plain)[who.id]);
    expect(early.p().hp).toBe(early.p().maxHp);
  });

  it('is behind you once you come back from a save', () => {
    const s = setup();
    s.until(() => s.game.state.road?.phase === 'fight', 16);
    s.until(() => false || s.now() > 1_020_000, 20);
    const save = readSave(JSON.parse(JSON.stringify(s.game.save())), s.game.cfg);
    if (!save || typeof save === 'string') throw new Error('no save');
    s.game.load(save);
    expect(s.game.state.road).toBeNull();
    expect(s.game.world.inOutpost(s.p().pos)).toBe(true);
    expect(s.game.state.entities['road-0-0']).toBeUndefined();
  });

  it('lets you step out of the way of an arrow, and stop one being loosed', () => {
    const s = setup();
    s.until(() => s.game.state.road?.phase === 'fight', 16);
    const archer = s.foes().find((f) => f.enemyType === 'goblinArcher')!;
    for (const f of s.foes()) if (f !== archer) Object.assign(f, { state: 'dead', targetId: null });
    s.game.state.road!.waves = 3;
    const shots = () => s.events.filter((e) => e.type === 'shot');
    const hurt = () => s.events.filter((e) => e.type === 'damageDealt' && e.targetId === 'player-1' && e.ability === 'Arrow');
    s.until(() => shots().length === 1, 12);
    s.until(() => hurt().length === 1, 2);
    const to = { x: -2.3, z: s.road.stop - 5 };
    s.until(() => shots().length === 2, 8);
    s.until(() => s.events.some((e) => e.type === 'missed' && e.targetId === 'player-1'), 2, () => s.go(to));
    expect(hurt()).toHaveLength(1);
    // Up close it can be kicked in the middle of drawing.
    s.until(() => s.events.some((e) => e.type === 'interrupted'), 20, () => {
      s.game.handle({ type: 'target', entityId: 'player-1', targetId: archer.id });
      if (dist(archer.pos, s.p().pos) > 1.7) s.go(archer.pos);
      else if (archer.cast) s.game.handle({ type: 'cast', entityId: 'player-1', ability: 'kick' });
    });
  });
});
