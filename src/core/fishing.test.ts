import { describe, expect, it } from 'vitest';
import { Game } from './game';
import { nearestInteraction } from './interact';
import { dist } from './world';
import type { GameEvent, ItemId, PlayerEntity } from './types';

function setup(seed = 1) {
  let t = 1_000_000;
  const game = new Game({ clock: () => t, seed });
  const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
  const pond = game.world.streams[0].pond!;
  p().pos = { x: pond.x, z: pond.z - pond.r - 1.5 };
  p().yaw = 0;
  p().upgrades = ['fishingRod'];
  const events: GameEvent[] = [];
  const wait = (ms: number) => {
    for (const end = t + ms; t < end; ) {
      t += 50;
      game.tick();
      events.push(...game.drainEvents());
    }
  };
  const press = () => {
    game.handle({ type: 'interact', entityId: p().id });
    events.push(...game.drainEvents());
  };
  const said = () => events.flatMap((e) => (e.type === 'error' || e.type === 'notice' ? [e.message] : []));
  /** Casts, waits for the bite, and pulls in whatever it is. */
  const fish = () => {
    press();
    wait(p().cast!.fishing!.bitesAt - t + 100);
    press();
  };
  return { game, p, wait, press, fish, said, events, pond, now: () => t };
}

describe('fishing', () => {
  it('needs a rod, and says so', () => {
    const { p, press, said } = setup();
    p().upgrades = [];
    press();
    expect(p().cast).toBeNull();
    expect(said()).toEqual(['You need a fishing rod. Make one at the Auto-lathe.']);
  });

  it('lands the float on open water in front of you, and a press in time brings in a catch', () => {
    const { game, p, fish, press, events, pond } = setup();
    press();
    const { at } = p().cast!.fishing!;
    expect(dist(at, pond)).toBeLessThan(pond.r);
    expect(dist(at, p().pos)).toBeLessThanOrEqual(game.cfg.fishing.cast[1] + 1);
    game.handle({ type: 'cancel', entityId: p().id });
    fish();
    expect(p().cast).toBeNull();
    expect(p().bag.filter(Boolean)).toHaveLength(1);
    expect(p().xp.fishing).toBeGreaterThan(0);
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['lineCast', 'fishBit', 'reeledIn', 'itemAdded']));
  });

  it('never loses a fish: too soon or too late, the line stays out for another bite', () => {
    const { p, press, wait, said, now } = setup();
    press();
    wait(500);
    press();
    expect(said()).toEqual(['Too soon. Wait for the float to go under.']);
    expect(p().cast!.fishing!.bitesAt).toBeGreaterThan(now() + 1000);
    wait(p().cast!.endsAt - now() + 100);
    expect(said()[1]).toBe('Missed it. Wait for another bite.');
    expect(p().cast!.fishing).toMatchObject({ bitten: false });
    wait(p().cast!.fishing!.bitesAt - now() + 100);
    press();
    expect(p().bag.filter(Boolean)).toHaveLength(1);
  });

  it('is over on walking off', () => {
    const { game, p, press, wait } = setup();
    press();
    wait(200);
    game.handle({ type: 'move', entityId: p().id, pos: { x: p().pos.x, z: p().pos.z - 0.4 }, yaw: 0 });
    expect(p().cast).toBeNull();
    expect(p().bag.every((s) => !s)).toBe(true);
  });

  it('is offered at the water, but not away from it or in the mine', () => {
    const { game, p, pond } = setup();
    const near = (x: number, z: number) => nearestInteraction(game.state, game.world, game.cfg, p().id, { x, z });
    expect(near(pond.x, pond.z - pond.r - 1)).toMatchObject({ kind: 'water' });
    expect(near(0, -10)?.kind).not.toBe('water');
    // Right beside a tree it is the tree.
    const tree = game.world.trees.find((t) => !t.border && game.world.toWater(t) < 4 && game.world.toWater(t) > 1)!;
    expect(near(tree.x, tree.z)).toMatchObject({ kind: 'tree' });
  });

  it('ripples in a few places that can be walked up to, and somewhere else later', () => {
    const { game, p, press } = setup();
    const { ripples } = game.cfg.fishing;
    const [now, later] = [0, ripples.moveSeconds * 1000].map((t) => game.world.ripplesAt(t, ripples));
    expect(now).toHaveLength(ripples.count);
    expect(game.world.ripplesAt(ripples.moveSeconds * 999, ripples)).toEqual(now);
    expect(later).not.toEqual(now);
    const [spot] = game.world.ripplesAt(game.now, ripples);
    p().pos = game.world.resolve({ x: spot.x, z: spot.z - 5 }, 0.5);
    press();
    expect(p().cast!.fishing).toMatchObject({ ripples: true });
    expect(p().cast!.fishing!.bitesAt - game.now).toBeLessThanOrEqual(ripples.biteAfter[1] * 1000);
  });

  it('bites sooner with skill', () => {
    const { game, p, press, now } = setup();
    game.cfg.fishing.biteAfter = [10, 10];
    game.cfg.fishing.ripples.count = 0;
    const waits = [0, 1000].map((xp) => {
      p().xp.fishing = xp;
      press();
      const wait = p().cast!.fishing!.bitesAt - now();
      game.handle({ type: 'cancel', entityId: p().id });
      return Math.round(wait);
    });
    expect(waits).toEqual([10_000, 5_500]);
  });

  it('always brings something in, and with skill there are more moonfins, and small chests', () => {
    const haul = (xp: number) => {
      const { game, p, fish, events } = setup(4);
      game.cfg.fishing.biteAfter = [1, 1];
      game.cfg.fishing.ripples.count = 0;
      const all: Partial<Record<ItemId, number>> = {};
      let chests = 0;
      for (let i = 0; i < 300; i++) {
        p().xp.fishing = xp;
        fish();
        for (const s of p().bag) if (s) all[s.item] = (all[s.item] ?? 0) + s.count;
        p().bag.fill(null);
        p().quiver = 0;
      }
      chests = events.filter((e) => e.type === 'reeledIn' && e.item === 'chest').length;
      return { all, chests };
    };
    const [{ all: new_, chests: none }, { all: old, chests }] = [haul(0), haul(1000)];
    expect(none).toBe(0);
    expect(chests).toBeGreaterThan(8);
    expect(chests).toBeLessThan(45);
    expect(Object.keys(new_).sort()).toEqual(['burialBuckle', 'moonfin', 'mudwhisker', 'trout', 'wood']);
    const caught = (x: typeof new_) => Object.values(x).reduce((a, n) => a + n, 0);
    expect(caught(new_)).toBe(300);
    // About half are mudwhiskers, however good you are.
    const small = (x: typeof new_) => x.mudwhisker! / (x.mudwhisker! + x.trout!);
    expect(small(new_)).toBeGreaterThan(0.4);
    expect(small(new_)).toBeLessThan(0.6);
    expect(small(old)).toBeGreaterThan(0.4);
    expect(new_.moonfin!).toBeLessThan(35);
    expect(old.moonfin!).toBeGreaterThan(new_.moonfin! * 1.5);
  });
});
