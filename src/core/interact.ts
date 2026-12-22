// What the player can interact with, and how far away it is. Shared by the core
// (the E key picks this) and the client (the action prompt shows it), so the
// prompt always names the thing E would use.
import type { BuildingConfig, GameConfig, PersonConfig } from './config';
import { bagCount } from './bag';
import type { AbilityId, EnemyEntity, Entity, GameState, ItemId, Material, PlayerEntity, StructureEntity, Vec2, When } from './types';
import { isGear, isRelic } from './types';
import { dist, isFacing, type World } from './world';

/** Collision radius used for edge-to-edge reach checks. */
export function radiusOf(e: Entity, cfg: GameConfig): number {
  if (e.type === 'player') return cfg.player.radius;
  if (e.type === 'enemy') return cfg.enemies.types[e.enemyType].radius;
  if (e.type === 'node') return e.nodeType === 'richOre' ? 1.2 : e.nodeType === 'herb' ? 0.4 : 0.8;
  if (e.type === 'structure') return e.structure === 'plot' ? 3 : e.structure === 'tomb' ? 1.5 : 1;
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
  const need = cfg.nodes.oldTree.axeTier ?? 1;
  const carried = [...Object.values(p.equipment), ...p.bag.map((s) => s?.item)];
  return carried.some((i) => !!i && isGear(i) && (cfg.items.gear[i].axeTier ?? 0) >= need);
}

/** True when an ability is yours to use: either everyone has it, or you are wearing the gear that grants it. */
export function hasAbility(equipment: PlayerEntity['equipment'], id: AbilityId, cfg: GameConfig): boolean {
  if (!Object.values(cfg.items.gear).some((g) => g.grants === id)) return true;
  return Object.values(equipment).some((g) => g && cfg.items.gear[g].grants === id);
}

/** What one of an item gives when broken down at the stash, if it can be. */
export const scrapOf = (item: ItemId, cfg: GameConfig): Partial<Record<Material, number>> | undefined =>
  isGear(item) ? cfg.items.gear[item].scrap : isRelic(item) ? cfg.items.relics[item].scrap : undefined;

/** How much of a material there is to craft with: the stash and the bag together. */
export const stockOf = (state: Pick<GameState, 'stash'>, p: PlayerEntity, m: Material) => state.stash[m] + bagCount(p.bag, m);

/** Whether what a job takes is in the bag. */
export const canPay = (p: PlayerEntity, cost: Partial<Record<Material, number>> = {}) => Object.entries(cost).every(([m, n]) => bagCount(p.bag, m as Material) >= n);

/** Such as "4 planks and 8 iron ore". */
export const costText = (cost: Partial<Record<Material, number>>) =>
  Object.entries(cost)
    .map(([m, n]) => `${n} ${m === 'plank' ? 'planks' : m === 'ore' ? 'iron ore' : m}`)
    .join(' and ');

/** The campfire recipes that are known. */
export const knownRecipes = (flags: GameState['flags'], cfg: GameConfig) =>
  cfg.items.campfireRecipes.filter((r) => !r.requires || flags[r.requires]);

/** Whether somebody has come to live at the outpost. */
export const livesHere = (id: string, s: Pick<GameState, 'entities'>) => {
  const e = s.entities[id];
  return e?.type === 'structure' && !!e.settled;
};

/** Whether somebody has gone to where their work is. */
export const isWorking = (id: string, s: Pick<GameState, 'entities'>) => {
  const e = s.entities[id];
  return e?.type === 'structure' && !!e.working;
};

/** Whether a building has the one who works it, if it takes somebody in particular, and they are ready to. */
export const hasWorker = (b: BuildingConfig, s: Pick<GameState, 'entities' | 'flags'>) => (!b.worker || livesHere(b.worker, s)) && (!b.after || s.flags[b.after]);

/** Whoever is out with the player, if anybody is. */
export const escortOf = (s: Pick<GameState, 'entities'>, cfg: GameConfig) => {
  const e = s.entities[cfg.zone.crypt.escort.who];
  return e?.type === 'structure' && e.escort ? (e as StructureEntity & { escort: NonNullable<StructureEntity['escort']> }) : undefined;
};

/** How far somebody can be from their work and still be the one to ask about it. */
const TENDS = 8;

/** Whoever is there to be asked about a structure, in place of using it yourself. */
export const tenderOf = (structure: Entity, s: Pick<GameState, 'entities' | 'buildings'>, cfg: GameConfig) => {
  // A ruin is nobody's to ask about: whoever wants it repaired sees to the ruin itself.
  if (structure.type === 'structure' && structure.plot && !s.buildings[structure.plot].built) return undefined;
  const who = cfg.people.find((x) => x.trade?.at === structure.id && livesHere(x.id, s));
  const e = who && s.entities[who.id];
  return e && dist(e.pos, structure.pos) <= TENDS ? e : undefined;
};

const out = (id: string, s: Pick<GameState, 'entities'>) => {
  const e = s.entities[id];
  return e?.type === 'structure' && !!e.escort;
};

type Story = Pick<GameState, 'flags' | 'cluesFound' | 'told' | 'quests' | 'buildings' | 'entities' | 'jobs' | 'stash' | 'playerId'>;

/** Whether something that depends on what has happened so far holds. */
export const holds = (when: When | undefined, s: Story): boolean =>
  !when ||
  ((when.flags ?? []).every((f) => s.flags[f]) &&
    (when.clues ?? []).every((c) => s.cluesFound.includes(c)) &&
    (when.told ?? []).every((t) => s.told.includes(t)) &&
    (when.quests ?? []).every((id) => s.quests.some((q) => q.id === id && q.status !== 'offered')) &&
    (when.built ?? []).every((b) => s.buildings[b].built) &&
    !(when.notBuilt ?? []).some((b) => s.buildings[b].built) &&
    Object.entries(when.have ?? {}).every(([m, n]) => stockOf(s, s.entities[s.playerId] as PlayerEntity, m as Material) >= n) &&
    (when.here ?? []).every((id) => livesHere(id, s)) &&
    (when.working ?? []).every((id) => isWorking(id, s)) &&
    !(when.idle ?? []).some((id) => isWorking(id, s)) &&
    (when.jobs ?? []).every((id) => s.jobs.includes(id)) &&
    !(when.notHere ?? []).some((id) => livesHere(id, s)) &&
    !(when.unless ?? []).some((f) => s.flags[f]) &&
    (!when.any || when.any.some((w) => holds(w, s))));

/** Whether hearing this is what a quest that is under way is waiting for. */
export const turnsIn = (t: PersonConfig['talks'][number] | undefined, s: Pick<GameState, 'quests'>) => !!t && s.quests.some((q) => q.status === 'active' && t.turnsIn?.includes(q.id));

/** What somebody has to say that they haven't yet. A quest to hand in comes before anything else. */
export const nextTalk = (who: PersonConfig, s: Story) => {
  // Out on the road there are other things to talk about.
  if (out(who.id, s)) return undefined;
  const all = who.talks.filter((t) => !s.told.includes(t.id) && holds(t.when, s));
  return all.find((t) => turnsIn(t, s)) ?? all[0];
};

/** What to go to somebody for: to hand in a quest, to be given one, even if it takes them a while to get to it, or only to listen. */
export function newsOf(who: PersonConfig, s: Story): 'turnIn' | 'quest' | 'talk' | null {
  const first = nextTalk(who, s);
  if (!first) return null;
  if (turnsIn(first, s)) return 'turnIn';
  const told = [...s.told];
  for (let t: typeof first | undefined = first; t && !turnsIn(t, s); t = nextTalk(who, { ...s, told })) {
    if (t.starts) return 'quest';
    told.push(t.id);
  }
  return 'talk';
}

/** Whether somebody with a trade can be asked for it: their workshop is up, or they are waiting to be taken somewhere. */
export const canAskOf = (who: PersonConfig, s: Pick<GameState, 'entities' | 'buildings' | 'quests' | 'flags'>, cfg: GameConfig) => {
  const { escort } = cfg.zone.crypt;
  if (who.id === escort.who && (out(who.id, s) || (!s.flags.amuletFound && s.quests.some((q) => q.id === escort.quest && q.status === 'active')))) return true;
  const at = who.trade && s.entities[who.trade.at];
  return !!at && livesHere(who.id, s) && (at.type !== 'structure' || !at.plot || s.buildings[at.plot].built);
};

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

export type Reachable = { kind: 'entity'; entity: Entity; gap: number } | { kind: 'tree'; index: number; gap: number };

/**
 * The nearest thing within interact range of `pos`. Entities win over decor
 * trees, which only answer when nothing else is in reach.
 */
/** In meters. */
const BESIDE = 1.9;

export function nearestInteraction(
  state: Pick<GameState, 'entities' | 'felledTrees' | 'buildings'>,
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
    // Somebody at your heels would be in the way of everything else.
    if (e.type === 'structure' && e.escort?.following && !e.escort.down) continue;
    let gap = dist(pos, e.pos) - radiusOf(e, cfg) - pr;
    // Right beside somebody, it is them you mean and not what they are working at.
    if (e.type === 'structure' && e.structure === 'person' && dist(pos, e.pos) < BESIDE) gap -= 10;
    if (gap <= range && (!best || gap < best.gap)) best = { kind: 'entity', entity: e, gap };
  }
  // A workshop and the one who works it are the same thing to use, whichever is closer.
  const tender = best?.kind === 'entity' && tenderOf(best.entity, state, cfg);
  if (best && tender) return { ...best, entity: tender };
  if (best) return best;
  world.trees.forEach((t, index) => {
    if (t.border || state.felledTrees[index]) return;
    const gap = treeGap(world, cfg, index, pos);
    if (gap <= range && (!best || gap < best.gap)) best = { kind: 'tree', index, gap };
  });
  return best;
}
