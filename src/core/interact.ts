// What the player can interact with, and how far away it is. Shared by the core
// (the E key picks this) and the client (the action prompt shows it), so the
// prompt always names the thing E would use.
import type { GameConfig } from './config';
import { bagCount } from './bag';
import type { AbilityId, EnemyEntity, Entity, GameState, ItemId, Material, PlayerEntity, ShopId, Vec2, When } from './types';
import { isGear, isPlant, isRelic } from './types';
import { axeTier } from './skills';
import { dist, isFacing, type World } from './world';

/** Collision radius used for edge-to-edge reach checks. */
export function radiusOf(e: Entity, cfg: GameConfig): number {
  if (e.type === 'player') return cfg.player.radius;
  if (e.type === 'enemy') return cfg.enemies.types[e.enemyType].radius;
  if (e.type === 'node') return e.nodeType === 'richOre' || e.nodeType === 'darkIron' || e.nodeType === 'ember' ? 1.2 : isPlant(e.nodeType) ? 0.4 : 0.8;
  if (e.type === 'structure') return e.structure === 'shop' ? 2.4 : e.structure === 'tomb' ? 1.5 : 1;
  return 0.5;
}

export function isLootableBy(e: Entity, playerId: string): e is EnemyEntity {
  return e.type === 'enemy' && e.state === 'dead' && e.loot.length > 0 && e.lootOwnerId === playerId;
}

function isInteractable(e: Entity, playerId: string) {
  return (e.type === 'node' && !e.readyAt) || e.type === 'bag' || (e.type === 'structure' && !e.spent) || isLootableBy(e, playerId);
}

/** Edge-to-edge distance from a player at `pos` to a decor tree. */
export function treeGap(world: World, cfg: GameConfig, index: number, pos: Vec2) {
  const t = world.trees[index];
  return dist(pos, t) - cfg.zone.decor.treeRadius * t.scale - cfg.player.radius;
}

/** True when the player's gear, worn or in the bag, can fell the old decor trees. */
export function canFellOldTrees(p: PlayerEntity, cfg: GameConfig): boolean {
  return axeTier(p, cfg) >= (cfg.nodes.oldTree.axeTier ?? 1);
}

/** True when what you wear lets you use an ability: most need nothing, some a bow, and some the very thing that grants them. It may still take more skill: see `lockedBy`. */
export function hasAbility(equipment: PlayerEntity['equipment'], id: AbilityId, cfg: GameConfig): boolean {
  const { weaponSlot } = cfg.abilities.abilities[id];
  if (weaponSlot) return !!equipment[weaponSlot];
  if (!Object.values(cfg.items.gear).some((g) => g.grants === id)) return true;
  return Object.values(equipment).some((g) => g && cfg.items.gear[g].grants === id);
}

/** True when an ability is there to use right now: what you wear lets you, and it goes with the weapon that is out. */
export function atHand(p: PlayerEntity, id: AbilityId, cfg: GameConfig): boolean {
  const { weapon } = cfg.abilities.abilities[id];
  return hasAbility(p.equipment, id, cfg) && (!weapon || weapon === p.wielding);
}

/** True when the bow is out and an enemy that is after you is close enough for a blade. */
export const crowded = (entities: Record<string, Entity>, p: PlayerEntity, cfg: GameConfig): boolean =>
  p.wielding === 'bow' &&
  Object.values(entities).some((e) => e.type === 'enemy' && e.targetId === p.id && (e.state === 'chase' || e.state === 'attack') && dist(e.pos, p.pos) - radiusOf(e, cfg) - radiusOf(p, cfg) <= cfg.player.meleeRange);

/** What one of an item breaks down into, and where that is done: iron at the forge, and the rest at the workbench. */
export function salvageOf(item: ItemId, cfg: GameConfig): { at: ShopId; into: Partial<Record<Material, number>> } | undefined {
  const into = isGear(item) ? cfg.items.gear[item].salvage : isRelic(item) ? cfg.items.relics[item].salvage : undefined;
  return into && { at: into.ore || into.darkIron ? 'forge' : 'workbench', into };
}

/** How much of a material there is to craft with: the bag and, unless it is out of reach, the chest. */
export const stockOf = (state: Pick<GameState, 'stash'>, p: PlayerEntity, m: Material, chest = true) => (chest ? state.stash[m] : 0) + bagCount(p.bag, m);

/** Whether what is made there can use what is in the chest. The flask goes everywhere with you, and the chest doesn't. */
export const chestInReach = (p: PlayerEntity, at: ShopId, world: World) => at !== 'flask' || world.inCamp(p.pos);

/** Whether something that depends on what has happened so far holds. */
export const holds = (when: When | undefined, s: Pick<GameState, 'flags'>): boolean => (when?.flags ?? []).every((f) => s.flags[f]) && !(when?.unless ?? []).some((f) => s.flags[f]);

/** True when the key to the miners' strongbox is in the bag. */
export const hasStrongboxKey = (p: PlayerEntity) => p.bag.some((s) => s?.item === 'mineKey');

/** Fraction of incoming damage absorbed by worn gear, capped well short of immunity. */
export function totalArmor(equipment: PlayerEntity['equipment'], cfg: GameConfig): number {
  const sum = Object.values(equipment).reduce((n, g) => n + (g ? (cfg.items.gear[g].armor ?? 0) : 0), 0);
  return Math.min(0.75, sum);
}

/**
 * Who an ability hits when nothing hostile is selected: the nearest living enemy
 * within `range`, preferring those in front. Shared so the action bar agrees with the core.
 */
export function autoTarget(
  entities: Record<string, Entity>,
  cfg: GameConfig,
  pos: Vec2,
  yaw: number,
  range: number,
): EnemyEntity | null {
  let best: EnemyEntity | null = null;
  let bestScore = Infinity;
  for (const e of Object.values(entities)) {
    if (e.type !== 'enemy' || e.state === 'dead' || e.state === 'reset') continue;
    const gap = dist(pos, e.pos) - radiusOf(e, cfg) - cfg.player.radius;
    // Whatever is still hiding is not given away.
    if (e.state === 'idle' && cfg.enemies.types[e.enemyType].riseSeconds && gap > cfg.player.meleeRange) continue;
    if (gap > range) continue;
    const score = gap + (isFacing(pos, yaw, e.pos, cfg.abilities.facingConeDegrees) ? 0 : 1000);
    if (score < bestScore) {
      best = e;
      bestScore = score;
    }
  }
  return best;
}

export type Reachable = { kind: 'entity'; entity: Entity; gap: number } | { kind: 'tree'; index: number; gap: number } | { kind: 'water'; gap: number };

/**
 * The nearest thing within interact range of `pos`. Entities win over decor
 * trees and water, which only answer when nothing else is in reach.
 */
export function nearestInteraction(
  state: Pick<GameState, 'entities' | 'felledTrees'>,
  world: World,
  cfg: GameConfig,
  playerId: string,
  pos: Vec2,
): Reachable | null {
  const range = cfg.player.interactRange;
  const pr = cfg.player.radius;
  let best: Reachable | null = null;
  const fire = state.entities.campfire;
  const camped = fire?.type === 'structure' && !fire.unbuilt;
  for (const e of Object.values(state.entities)) {
    if (!isInteractable(e, playerId)) continue;
    // There is no place for a forge yet.
    if (e.type === 'structure' && e.unbuilt && !camped) continue;
    const gap = dist(pos, e.pos) - radiusOf(e, cfg) - pr;
    // Out of the gate, the bottle comes first. One has to walk up to it to go back.
    if (e.type === 'structure' && e.structure === 'gate' && gap > range / 2) continue;
    if (gap <= range && (!best || gap < best.gap)) best = { kind: 'entity', entity: e, gap };
  }
  if (best) return best;
  // Anywhere in the clearing will do for pulling the cork.
  if (fire && !camped && world.inTown(pos)) return { kind: 'entity', entity: fire, gap: 0 };
  world.trees.forEach((t, index) => {
    if (t.border || state.felledTrees[index]) return;
    const gap = treeGap(world, cfg, index, pos);
    if (gap <= range && (!best || gap < best.gap)) best = { kind: 'tree', index, gap };
  });
  const tree = best as Reachable | null;
  const water = world.below(pos) ? Infinity : world.zoneAt(pos) === 'volcano' ? world.toLava(pos) : world.toWater(pos);
  return water <= cfg.fishing.reach && (!tree || water < tree.gap) ? { kind: 'water', gap: water } : tree;
}
