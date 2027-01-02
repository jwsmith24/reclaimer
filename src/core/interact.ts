// What the player can interact with, and how far away it is. Shared by the core
// (the E key picks this) and the client (the action prompt shows it), so the
// prompt always names the thing E would use.
import type { GameConfig } from './config';
import { bagCount } from './bag';
import type { AbilityId, EnemyEntity, Entity, GameState, ItemId, Material, PlayerEntity, ShopId, Vec2, Wares } from './types';
import { isGear, isPlant, isRelic, isStory, isUpgrade } from './types';
import { axeTier } from './skills';
import { dist, isFacing, type World } from './world';

/** Collision radius used for edge-to-edge reach checks. */
export function radiusOf(e: Entity, cfg: GameConfig): number {
  if (e.type === 'player') return cfg.player.radius;
  if (e.type === 'enemy') return cfg.enemies.types[e.enemyType].radius;
  if (e.type === 'node') return e.nodeType === 'oreCart' ? 1 : e.nodeType === 'richOre' || e.nodeType === 'darkIron' || e.nodeType === 'ember' ? 1.2 : isPlant(e.nodeType) ? 0.4 : 0.8;
  if (e.type === 'structure') return e.structure === 'shop' ? 1.2 : 0.8;
  return 0.5;
}

export function isLootableBy(e: Entity, playerId: string): e is EnemyEntity {
  return e.type === 'enemy' && e.state === 'dead' && e.loot.length > 0 && e.lootOwnerId === playerId;
}

function isInteractable(e: Entity, playerId: string) {
  return (e.type === 'node' && !e.readyAt) || e.type === 'bag' || (e.type === 'structure' && !e.spent && !e.packed && e.structure !== 'tent') || isLootableBy(e, playerId);
}

/** What the Auto-forge has come to be called, if anything else. */
export const forgeName = (cfg: GameConfig, tier: number) => cfg.shops.forge.tiers!.slice(0, tier).reverse().find((t) => t.name)?.name;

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
  const { weapon, upgrade } = cfg.abilities.abilities[id];
  return hasAbility(p.equipment, id, cfg) && (!weapon || weapon === p.wielding) && (!upgrade || p.upgrades.includes(upgrade));
}

/** True when the bow is out and an enemy that is after you is close enough for a blade. */
export const crowded = (entities: Record<string, Entity>, p: PlayerEntity, cfg: GameConfig): boolean =>
  p.wielding === 'bow' &&
  Object.values(entities).some((e) => e.type === 'enemy' && e.targetId === p.id && (e.state === 'chase' || e.state === 'attack') && dist(e.pos, p.pos) - radiusOf(e, cfg) - radiusOf(p, cfg) <= cfg.player.meleeRange);

/** What one of an item breaks down into, and where that is done: metal at the Smelter, wood at the Auto-lathe, and hide at the Stitcher. */
export function salvageOf(item: ItemId, cfg: GameConfig): { at: ShopId; into: Partial<Record<Material, number>> } | undefined {
  const into = isGear(item) ? cfg.items.gear[item].salvage : isRelic(item) ? cfg.items.relics[item].salvage : undefined;
  return into && { at: into.ore || into.ironIngot || into.darkIronIngot || into.emberIngot ? 'smelter' : into.wood ? 'lathe' : 'stitcher', into };
}

/** How much of a material there is to craft with, in the bag and in the chest. */
export const stockOf = (state: Pick<GameState, 'stash'>, p: PlayerEntity, m: Material) => state.stash[m] + bagCount(p.bag, m);

export const hasLens = (p: PlayerEntity) => p.bag.some((s) => s?.item === 'lens');
/** Whether there is no use for another: some things are one of a kind, and the frame goes into the lantern. */
export const hasEnough = (p: PlayerEntity, w: Wares) =>
  (isUpgrade(w) && p.upgrades.includes(w)) || (isStory(w) && p.bag.some((s) => s?.item === w)) || (w === 'lanternFrame' && p.upgrades.includes('lantern'));
/** True when the key to the miners' strongbox is in the bag. */
export const hasStrongboxKey = (p: PlayerEntity) => p.bag.some((s) => s?.item === 'mineKey');

/** Fraction of incoming damage absorbed by worn gear, capped well short of immunity. */
export function totalArmor(equipment: PlayerEntity['equipment'], cfg: GameConfig): number {
  const sum = Object.values(equipment).reduce((n, g) => n + (g ? (cfg.items.gear[g].armor ?? 0) : 0), 0);
  return Math.min(0.75, sum);
}

/** How much of the harm done by fire gets through what is worn. */
export const fireLeft = (equipment: PlayerEntity['equipment'], cfg: GameConfig) =>
  1 - Math.min(0.75, Object.values(equipment).reduce((n, g) => n + (g ? (cfg.items.gear[g].fireResist ?? 0) : 0), 0));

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
  for (const e of Object.values(state.entities)) {
    if (!isInteractable(e, playerId)) continue;
    const gap = dist(pos, e.pos) - radiusOf(e, cfg) - pr;
    // Fresh out of it, nobody means to go straight back. One has to walk up to it for that.
    if (e.type === 'structure' && e.structure === 'gate' && gap > range / 2) continue;
    if (gap <= range && (!best || gap < best.gap)) best = { kind: 'entity', entity: e, gap };
  }
  if (best) return best;
  world.trees.forEach((t, index) => {
    if (t.border || state.felledTrees[index]) return;
    const gap = treeGap(world, cfg, index, pos);
    if (gap <= range && (!best || gap < best.gap)) best = { kind: 'tree', index, gap };
  });
  const tree = best as Reachable | null;
  const water = world.inside(pos) ? Infinity : world.zoneAt(pos) === 'foundry' ? world.toLava(pos) : world.toWater(pos);
  return water <= cfg.fishing.reach && (!tree || water < tree.gap) ? { kind: 'water', gap: water } : tree;
}
