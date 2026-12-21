// What the player can interact with, and how far away it is. Shared by the core
// (the E key picks this) and the client (the action prompt shows it), so the
// prompt always names the thing E would use.
import type { GameConfig } from './config';
import type { EnemyEntity, Entity, Vec2 } from './types';
import { dist, type World } from './world';

/** Collision radius used for edge-to-edge reach checks. */
export function radiusOf(e: Entity, cfg: GameConfig): number {
  if (e.type === 'player') return cfg.player.radius;
  if (e.type === 'enemy') return cfg.enemies.types[e.enemyType].radius;
  if (e.type === 'node') return e.nodeType === 'richOre' ? 1.2 : e.nodeType === 'herb' ? 0.4 : 0.8;
  if (e.type === 'structure') return e.structure === 'plot' ? 3 : 1;
  return 0.5;
}

export function isLootableBy(e: Entity, playerId: string): e is EnemyEntity {
  return e.type === 'enemy' && e.state === 'dead' && e.loot.length > 0 && e.lootOwnerId === playerId;
}

function isInteractable(e: Entity, playerId: string) {
  return (e.type === 'node' && !e.readyAt) || e.type === 'bag' || e.type === 'structure' || isLootableBy(e, playerId);
}

export type Reachable = { kind: 'entity'; entity: Entity; gap: number } | { kind: 'tree'; index: number; gap: number };

/**
 * The nearest thing within interact range of `pos`. Entities win over decor
 * trees, which only answer when nothing else is in reach.
 */
export function nearestInteraction(
  entities: Record<string, Entity>,
  world: World,
  cfg: GameConfig,
  playerId: string,
  pos: Vec2,
): Reachable | null {
  const range = cfg.player.interactRange;
  const pr = cfg.player.radius;
  let best: Reachable | null = null;
  for (const e of Object.values(entities)) {
    if (!isInteractable(e, playerId)) continue;
    const gap = dist(pos, e.pos) - radiusOf(e, cfg) - pr;
    if (gap <= range && (!best || gap < best.gap)) best = { kind: 'entity', entity: e, gap };
  }
  if (best) return best;
  world.trees.forEach((t, index) => {
    if (t.border) return;
    const gap = dist(pos, t) - cfg.zone.decor.treeRadius * t.scale - pr;
    if (gap <= range && (!best || gap < best.gap)) best = { kind: 'tree', index, gap };
  });
  return best;
}
