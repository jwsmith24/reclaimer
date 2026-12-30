import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import type { GameEvent, NodeEntity, PlayerEntity, Vec2 } from './types';
import { onPath, REFUGE } from './volcano';
import { dist } from './world';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
  events.push(...game.drainEvents());
};
const { shift, crater, swell, nodes } = new Game().cfg.zone.volcano;
const inCrater = (at: Vec2) => ({ x: at.x + crater.x + shift.x, z: at.z + crater.z + shift.z });
const round = (swell.low + swell.up + swell.high + swell.down) * 1000;
const told = (text: string) => events.some((e) => e.type === 'notice' && e.message === text);

beforeEach(() => {
  // The lava has just gone down.
  now = round * 1000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'craterFloor' } });
});

describe('the path into the crater', () => {
  /** Everywhere one can get to from the ledge on foot, on a grid. */
  const walked = () => {
    const STEP = 0.7;
    const from = { x: shift.x, z: shift.z };
    const seen = new Map<string, Vec2>([['0 0', from]]);
    const queue: [number, number][] = [[0, 0]];
    while (queue.length) {
      const [i, k] = queue.pop()!;
      for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${i + di} ${k + dk}`;
        const at = { x: from.x + (i + di) * STEP, z: from.z + (k + dk) * STEP };
        if (seen.has(key) || dist(game.world.resolve(at, 0.5), at) > 0.05) continue;
        seen.set(key, at);
        queue.push([i + di, k + dk]);
      }
    }
    return [...seen.values()];
  };

  it('goes all the way down, past every vein, to the high rock', () => {
    const spots = walked();
    const near = (at: Vec2, r: number) => spots.some((s) => dist(s, at) < r);
    for (let turn = 0.02; turn < 1.75; turn += 0.05) expect(near(inCrater(onPath(turn)), 1.5), `after ${turn} turns`).toBe(true);
    for (const n of nodes) expect(near({ x: n.x + shift.x, z: n.z + shift.z }, 2.6), `${n.type} at ${n.x}, ${n.z}`).toBe(true);
    expect(near(inCrater(REFUGE), 1)).toBe(true);
  });

  it('has no steps in it, and no way down the wall', () => {
    const spots = walked();
    for (const s of spots)
      for (const [dx, dz] of [[0.7, 0], [0, 0.7]]) {
        const to = { x: s.x + dx, z: s.z + dz };
        if (dist(game.world.resolve(to, 0.5), to) < 0.05) expect(Math.abs(game.world.heightAt(to.x, to.z) - game.world.heightAt(s.x, s.z)), `${s.x}, ${s.z}`).toBeLessThan(1.1);
      }
  });

  it('never throws anyone far', () => {
    for (let turn = 0; turn < 1.75; turn += 0.01)
      for (const aside of [-4.5, 0, 4.5]) {
        const at = game.world.resolve(inCrater(onPath(turn, aside)), 0.5);
        for (let a = 0; a < 6.28; a += 0.7) {
          const to = { x: at.x + Math.sin(a) * 0.4, z: at.z + Math.cos(a) * 0.4 };
          expect(dist(game.world.resolve(to, 0.5), at), `${turn}, ${aside}`).toBeLessThan(1.6);
        }
      }
  });
});

describe('the lava', () => {
  it('leaves time to work on the floor, but not for ever', () => {
    run(15);
    expect(p().hp).toBe(p().maxHp);
    expect(p().heat).toBeGreaterThan(0.4);
    run(6);
    expect(told(game.cfg.zone.volcano.heat.warning)).toBe(true);
    expect(p().hp).toBeLessThan(p().maxHp);
  });

  it('comes over the floor, and says so first', () => {
    for (let i = 0; i < swell.low - swell.warnSeconds - 1; i++) {
      p().heat = 0;
      run(1);
    }
    expect(told(swell.coming)).toBe(false);
    run(2);
    expect(told(swell.coming)).toBe(true);
    expect(p().deaths).toBe(0);
    p().heat = 0;
    run(swell.warnSeconds + swell.up);
    expect(p().deaths).toBe(1);
    // Out of there, and not still burning
    expect(p().heat).toBe(0);
    expect(p().hp).toBe(p().maxHp);
  });

  it('never gets to the high rock', () => {
    p().pos = game.world.resolve(inCrater(REFUGE), 0.5);
    for (let i = 0; i < swell.low + swell.up + swell.high + swell.down; i++) {
      p().heat = 0;
      run(1);
    }
    expect(p().hp).toBe(p().maxHp);
    expect(told(swell.over)).toBe(true);
  });

  it('is no trouble at the top of the path, where it cools off', () => {
    p().heat = 0.6;
    p().pos = inCrater(onPath(0.15));
    run(6);
    expect(p().heat).toBe(0);
  });
});

it('ember takes a dark iron pickaxe', () => {
  const vein = Object.values(game.state.entities).find((e) => e.type === 'node' && e.nodeType === 'ember') as NodeEntity;
  const dig = (metal: 'iron' | 'darkIron') => {
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'giveTools', metal } });
    p().pos = game.world.resolve({ x: vein.pos.x + 1, z: vein.pos.z - 1 }, 0.5);
    game.handle({ type: 'interact', entityId: p().id, targetId: vein.id });
    run(15);
  };
  dig('iron');
  expect(events).toContainEqual(expect.objectContaining({ type: 'error', message: 'You need a Dark Iron Pickaxe to mine this' }));
  dig('darkIron');
  expect(p().bag.some((s) => s?.item === 'ember')).toBe(true);
});

describe('what the crater has for those who come prepared', () => {
  const shore = () => {
    p().pos = game.world.resolve({ x: crater.x + shift.x + 18.5, z: crater.z + shift.z + 1 }, 0.4);
    p().yaw = -Math.PI / 2;
  };
  const quiet = () => {
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', hp: 0, respawnAt: null });
  };

  it('has warriors where they can be walked up to', () => {
    const them = Object.values(game.state.entities).filter((e) => e.type === 'enemy' && e.enemyType === 'ashenWarrior');
    expect(them).toHaveLength(5);
    for (const e of them) expect(dist(game.world.resolve(e.pos, 0.8), e.pos)).toBeLessThan(0.05);
  });

  it('lets the lava be fished at level 10', () => {
    quiet();
    game.cfg.fishing.biteAfter = [2, 2];
    p().upgrades = ['fishingRod'];
    shore();
    game.handle({ type: 'interact', entityId: p().id });
    run(0.1);
    expect(events).toContainEqual(expect.objectContaining({ type: 'error', message: game.cfg.fishing.lava.locked }));
    p().xp.fishing = 1000;
    const caught = new Set<string>();
    for (let i = 0; i < 25; i++) {
      now = round * 1000 + i * round;
      p().heat = 0;
      p().hp = p().maxHp;
      game.handle({ type: 'interact', entityId: p().id });
      expect(p().cast?.fishing).toMatchObject({ lava: true });
      expect(game.world.toLava(p().cast!.fishing!.at)).toBeLessThan(0);
      run(1.3);
      game.handle({ type: 'interact', entityId: p().id });
      for (const s of p().bag) if (s) caught.add(s.item);
      p().bag.fill(null);
    }
    expect([...caught].sort()).toEqual(['cinderback', 'ember']);
  });

  it('gives up a heart that lets the flask make fire potions, which keep the heat off', () => {
    quiet();
    const { stash } = game.state;
    const make = (output: 'fieryFlask' | 'firePotion') => {
      game.handle({ type: 'order', entityId: p().id, shop: 'flask', output });
      run(12);
    };
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'teleport', to: 'base' } });
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'buildCamp' } });
    p().upgrades = ['thirstyFlask'];
    p().pos = game.world.resolve({ x: (game.state.entities.stash as { pos: Vec2 }).pos.x + 1.5, z: (game.state.entities.stash as { pos: Vec2 }).pos.z }, 0.4);
    game.state.flags.volcanoSeen = true;
    Object.assign(stash, { ember: 5, herb: 5, emberHeart: 1 });
    make('firePotion');
    expect(p().bag.some((s) => s?.item === 'firePotion')).toBe(false);
    make('fieryFlask');
    expect(p().upgrades).toContain('fieryFlask');
    make('firePotion');
    // Putting the heart in taught enough alchemy for one more than the usual two.
    expect(p().bag).toContainEqual({ item: 'firePotion', count: 3 });

    const heatOf = (drink: boolean) => {
      p().pos = inCrater({ x: 20, z: 1 });
      p().heat = 0;
      now = round * 2000;
      if (drink) game.handle({ type: 'cast', entityId: p().id, ability: 'firePotion' });
      run(8);
      return p().heat;
    };
    const bare = heatOf(false);
    expect(heatOf(true)).toBeCloseTo(bare * 0.3, 2);
    // Somewhere cool, or the heat would have the last word
    p().pos = inCrater(onPath(0.15));
    p().heat = 0;
    run(60);
    expect(told('Your fire potion has worn off.')).toBe(true);
  });
});
