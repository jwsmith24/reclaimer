// Whether what you make at the forge matters. The fighter here swings, strikes and kicks, and never steps out of the way.
import { describe, expect, it } from 'vitest';
import { Game } from './game';
import type { EnemyEntity, GearId, PlayerEntity } from './types';
import { dist, yawTo } from './world';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Everyone in a pack at once, and how much health is left after it, from 0 to 1. */
function fight(pack: string, seed: number, ...[mainHand, chest = null, offHand = null, head = null]: (GearId | null)[]): number {
  let now = 1_000_000;
  const game = new Game({ clock: () => now, seed });
  const p = game.state.entities[game.state.playerId] as PlayerEntity;
  const all = Object.values(game.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy');
  const foes = all.filter((e) => e.packId === pack);
  for (const e of all) if (!foes.includes(e)) Object.assign(e, { state: 'dead', respawnAt: null });
  Object.assign(p.equipment, { mainHand, chest, offHand, head });
  p.pos = { x: foes[0].pos.x, z: foes[0].pos.z - 4 };
  const entityId = p.id;
  for (let i = 0; i < 1500; i++) {
    now += 100;
    game.tick();
    if (game.drainEvents().some((e) => e.type === 'died' && e.entityId === p.id)) return 0;
    const near = foes.filter((e) => e.state !== 'dead').sort((a, b) => dist(a.pos, p.pos) - dist(b.pos, p.pos));
    if (!near.length) return p.hp / p.maxHp;
    const winding = near.find((e) => e.cast && dist(e.pos, p.pos) < 3.4);
    const foe = winding && !p.cooldowns.kick ? winding : near[0];
    const gap = dist(foe.pos, p.pos);
    const yaw = yawTo(p.pos, foe.pos);
    const step = gap > 2.2 ? Math.min(0.55, gap - 2) : 0;
    if (p.targetId !== foe.id) game.handle({ type: 'target', entityId, targetId: foe.id });
    game.handle({ type: 'move', entityId, pos: { x: p.pos.x + Math.sin(yaw) * step, z: p.pos.z + Math.cos(yaw) * step }, yaw });
    if (gap > 3.4) continue;
    if (winding) game.handle({ type: 'cast', entityId, ability: 'kick' });
    if (p.energy >= 40) game.handle({ type: 'cast', entityId, ability: 'strike' });
  }
  return 0;
}
const won = (...args: [string, ...(GearId | null)[]]) => SEEDS.filter((seed) => fight(args[0], seed, ...args.slice(1) as GearId[]) > 0).length;

describe('the forge', () => {
  it('is not needed for the first wolves', () => {
    expect(won('pack-a', 'wornBlade')).toBe(SEEDS.length);
  });

  it('is what the goblins take: the worn blade is not enough, and any one thing made of iron about is', () => {
    expect(won('clearing', 'wornBlade', 'wolfhideJerkin')).toBeLessThanOrEqual(2);
    expect(won('clearing', 'ironBlade', 'wolfhideJerkin')).toBeGreaterThanOrEqual(8);
    expect(won('clearing', 'wornBlade', 'wolfhideJerkin', 'ironShield')).toBeGreaterThanOrEqual(6);
  });

  it('is needed more than once for the raiders', () => {
    expect(won('raiders', 'ironBlade', 'wolfhideJerkin')).toBeLessThanOrEqual(3);
    expect(won('raiders', 'ironBlade', 'wolfhideJerkin', 'ironShield', 'ironHelmet')).toBeGreaterThanOrEqual(8);
  });
});
