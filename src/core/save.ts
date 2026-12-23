// Saved progress. A save holds only what the player did: what things are worth, how
// hard they hit and where they stand still comes from the config, so tuning reaches
// old saves too. Whatever is read back is checked, since it may be old or edited.
import { escortOf, livesHere } from './interact';
import { stackCap } from './bag';
import type { GameConfig } from './config';
import { ABILITY_ORDER, EQUIP_SLOTS, FOODS, isFood, isGear, isMaterial, isRelic, MATERIALS, UPGRADES } from './types';
import type { AbilityId, BagEntity, BagSlot, BuildingId, BuildingState, EquipSlot, FoodId, GameState, GearId, ItemId, Material, PlayerEntity, Quest, Stats, UpgradeId, Vec2, WorkOutput } from './types';

/** Raise this when the shape changes, and teach `UPGRADE` to turn the last shape into the new one. */
export const SAVE_VERSION = 2;
/** By version: turns a save of that version into the next. */
const UPGRADE: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {
  // The smith used to go after his cart, and be found there. Now he waits at the outpost for somebody to find it.
  1: (old) => {
    const flags = obj(old.flags);
    const found = flags.smithSaved === true;
    return {
      ...old,
      version: 2,
      flags: { ...flags, cartFound: found, cartAmbushed: flags.cartAmbushed === true && found },
      cluesFound: found ? [...arr(old.cluesFound), 'cart-wreck'] : old.cluesFound,
      // Its steps then: see Edda (not in the oldest saves), chop some wood, show it to her, the lumber yard, the smith, the forge, the blade.
      quests: arr(old.quests).map((q) => {
        const { id, have } = obj(q);
        if (id !== 'charter') return q;
        const [met, , , yard, smith, ...rest] = [...(arr(have).length === 6 ? [1] : []), ...arr(have)];
        return { ...obj(q), have: [met, yard, found ? 1 : 0, smith, ...rest] };
      }),
      told: arr(old.told).map((id) => ({ 'joss-saved': 'joss-cart', 'edda-hello': 'edda-intro' })[id as string] ?? id),
    };
  },
};

export interface Save {
  version: number;
  savedAt: number;
  playedMs: number;
  hero: {
    name: string;
    pos: Vec2;
    yaw: number;
    hp: number;
    bag: (BagSlot | null)[];
    equipment: Record<EquipSlot, GearId | null>;
    quiver: number;
    upgrades: UpgradeId[];
    deaths: number;
    cooldowns: Partial<Record<AbilityId, number>>;
    /** Time left rather than when it ends, so that a meal keeps while the game is closed. */
    meal: { item: FoodId; msLeft: number } | null;
  };
  stash: Record<Material, number>;
  buildings: Record<BuildingId, BuildingState>;
  flags: GameState['flags'];
  cluesFound: string[];
  told: string[];
  jobs: string[];
  /** When each supply next brings something in. */
  supplies: Record<string, number>;
  /** Who has come to live at the outpost. */
  people: string[];
  /** Whoever is out with the player comes back beside them. */
  escorting: boolean;
  quests: { id: string; status: Quest['status']; have: number[] }[];
  /** Packs dropped on dying, each with what the board says of it. */
  packs: { id: string; pos: Vec2; items: BagSlot[]; droppedAt: number; rumor: string }[];
  /** Enemies lying dead: when each comes back, if it does, and what is still on it. */
  dead: Record<string, { pos: Vec2; respawnAt: number | null; loot: BagSlot[] }>;
  /** What has been gathered, and when it is back. */
  nodes: Record<string, number>;
  trees: Record<string, number>;
  explored: string;
  stats: Stats;
}

export function makeSave(state: GameState, cfg: GameConfig): Save {
  const p = state.entities[state.playerId] as PlayerEntity;
  const { now } = state;
  const all = Object.values(state.entities);
  const fed = p.auras.find((a) => a.id === 'fed');
  const save: Save = {
    version: SAVE_VERSION,
    savedAt: now,
    playedMs: now - state.startedAt,
    hero: {
      name: p.name,
      // There is no going back to the road.
      pos: state.road ? cfg.zone.respawnPoint : p.pos,
      yaw: p.yaw,
      hp: p.hp,
      bag: p.bag,
      equipment: p.equipment,
      quiver: p.quiver,
      upgrades: p.upgrades,
      deaths: p.deaths,
      cooldowns: Object.fromEntries(Object.entries(p.cooldowns).filter(([, at]) => at > now)),
      meal: fed?.meal ? { item: fed.meal.item, msLeft: fed.expiresAt - now } : null,
    },
    stash: state.stash,
    buildings: state.buildings,
    flags: state.flags,
    cluesFound: state.cluesFound,
    told: state.told,
    jobs: state.jobs,
    supplies: state.supplies,
    people: cfg.people.map((x) => x.id).filter((id) => livesHere(id, state)),
    escorting: !!escortOf(state, cfg)?.escort.following,
    quests: state.quests.map((q) => ({ id: q.id, status: q.status, have: q.steps.map((s) => s.have) })),
    packs: all
      .filter((e): e is BagEntity => e.type === 'bag')
      .map((b) => ({ id: b.id, pos: b.pos, items: b.items, droppedAt: b.droppedAt, rumor: state.rumors.find((r) => r.pointsTo === b.id)?.text ?? '' })),
    dead: Object.fromEntries(all.flatMap((e) => (e.type === 'enemy' && e.state === 'dead' ? [[e.id, { pos: e.pos, respawnAt: e.respawnAt, loot: e.loot }]] : []))),
    nodes: Object.fromEntries(all.flatMap((e) => (e.type === 'node' && e.readyAt > now ? [[e.id, e.readyAt]] : []))),
    trees: { ...state.felledTrees },
    explored: state.map.explored.join(''),
    stats: state.stats,
  };
  // A copy of its own, which the game going on does not change.
  return structuredClone(save);
}

// ----------------------------------------------------------------------------
// Reading. Nothing is taken on trust: anything missing or odd becomes what a new
// game has, and items that no longer exist are left out.

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : {});
const arr = (v: unknown, max = 500): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const num = (v: unknown, or = 0, min = 0, max = 1e15) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or);
const int = (v: unknown, max = 1e6) => Math.floor(num(v, 0, 0, max));
const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '');
const has = <T extends string>(all: readonly T[], v: unknown): v is T => (all as readonly unknown[]).includes(v);
const vec = (v: unknown): Vec2 => ({ x: num(obj(v).x, 0, -1e4, 1e4), z: num(obj(v).z, 0, -1e4, 1e4) });
const times = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries(obj(v)).slice(0, 2000).map(([k, at]) => [k, num(at)]));

export type SaveProblem = 'unreadable' | 'newer';

/** Checks and repairs a save, bringing an old one up to date. Says what is wrong if there is no using it. */
export function readSave(raw: unknown, cfg: GameConfig): Save | SaveProblem {
  let s = obj(raw);
  if (typeof s.version !== 'number' || !Number.isInteger(s.version) || s.version < 1 || !s.hero) return 'unreadable';
  if (s.version > SAVE_VERSION) return 'newer';
  while ((s.version as number) < SAVE_VERSION) s = UPGRADE[s.version as number](s);

  const isItem = (v: unknown): v is ItemId =>
    typeof v === 'string' && (isMaterial(v as ItemId) || isGear(v as ItemId) || isRelic(v as ItemId) || isFood(v as ItemId) || v === 'arrow' || Object.hasOwn(cfg.items.keys, v));
  const slot = (v: unknown): BagSlot | null => {
    const { item, count } = obj(v);
    return isItem(item) && int(count) > 0 ? { item, count: Math.min(int(count), stackCap(item, cfg.player.stackSize)) } : null;
  };
  const slots = (v: unknown) => arr(v, 100).map(slot).filter((x) => x !== null);
  const isOutput = (v: unknown): v is WorkOutput => typeof v === 'string' && (isMaterial(v as ItemId) || v === 'arrow' || isGear(v as ItemId) || has(UPGRADES, v));

  const h = obj(s.hero);
  const equipment = obj(h.equipment);
  const upgrades = UPGRADES.filter((u) => arr(h.upgrades).includes(u));
  const room = cfg.player.bagSlots + upgrades.reduce((n, u) => n + cfg.items.upgrades[u].bagSlots, 0);
  const bag = arr(h.bag, 100).map(slot);
  // If bags have since become smaller, what was in them is still there.
  const kept = bag.length > room ? bag.filter((b, i) => i < room || b) : bag;
  while (kept.length < room) kept.push(null);
  const meal = obj(h.meal);
  const flags = obj(s.flags);
  const stats = obj(s.stats);
  const stash = obj(s.stash);
  const tannery = obj(obj(s.buildings).tannery);

  return {
    version: SAVE_VERSION,
    savedAt: num(s.savedAt),
    playedMs: num(s.playedMs),
    hero: {
      name: str(h.name, 100),
      pos: vec(h.pos),
      yaw: num(h.yaw, 0, -100, 100),
      hp: num(h.hp, cfg.player.maxHealth, 1),
      bag: kept,
      equipment: Object.fromEntries(
        EQUIP_SLOTS.map((e) => {
          const g = equipment[e];
          return [e, isItem(g) && isGear(g) && cfg.items.gear[g].slot === e ? g : null];
        }),
      ) as Save['hero']['equipment'],
      quiver: int(h.quiver, stackCap('arrow', cfg.player.stackSize)),
      upgrades,
      deaths: int(h.deaths),
      cooldowns: Object.fromEntries(Object.entries(times(h.cooldowns)).filter(([id]) => has(ABILITY_ORDER, id))),
      meal: has(FOODS, meal.item) ? { item: meal.item, msLeft: num(meal.msLeft, 0, 0, cfg.items.food[meal.item].seconds * 1000) } : null,
    },
    // Bowstrings used to be made by hand, of 4 silk each.
    stash: Object.fromEntries(MATERIALS.map((m) => [m, int(stash[m]) + (m === 'silk' ? 4 * int(stash.bowstring) : 0)])) as Save['stash'],
    buildings: Object.fromEntries(
      (Object.keys(cfg.buildings.buildings) as BuildingId[]).map((id) => {
        const b = obj(obj(s.buildings)[id]);
        const c = obj(b.construction);
        // What the old tannery had finished, or was still at, is at the forge.
        const moved = id === 'forge' ? [...arr(tannery.ready), ...arr(tannery.queue).map((q) => obj(q).output)] : [];
        return [
          id,
          {
            built: b.built === true,
            construction: b.construction && !b.built ? { startedAt: num(c.startedAt), endsAt: num(c.endsAt) } : null,
            queue: arr(b.queue).flatMap((q) => {
              const { output, endsAt } = obj(q);
              return isOutput(output) ? [{ output, endsAt: num(endsAt) }] : [];
            }),
            ready: [...arr(b.ready), ...moved].filter(isOutput),
          },
        ];
      }),
    ) as Save['buildings'],
    flags: {
      ogreDefeated: flags.ogreDefeated === true,
      recipesFound: flags.recipesFound === true,
      // Saves from before the notes had to be read by anybody have none of this.
      notesRead: (flags.notesRead ?? flags.recipesFound) === true,
      ironBladeCrafted: flags.ironBladeCrafted === true,
      tombUnsealed: flags.tombUnsealed === true || flags.amuletFound === true,
      amuletFound: flags.amuletFound === true,
      hunterFound: flags.hunterFound === true,
      bowMended: flags.bowMended === true,
      cartAmbushed: flags.cartAmbushed === true,
      cartFound: flags.cartFound === true,
      // Leather used to have a workshop of its own.
      leatherwork: (flags.leatherwork ?? tannery.built) === true,
    },
    cluesFound: cfg.zone.cart.clues.map((c) => c.id).filter((id) => arr(s.cluesFound).includes(id)).sort((a, b) => arr(s.cluesFound).indexOf(a) - arr(s.cluesFound).indexOf(b)),
    told: cfg.people.flatMap((x) => x.talks.map((t) => t.id)).filter((id) => arr(s.told).includes(id)),
    jobs: cfg.jobs.map((j) => j.id).filter((id) => arr(s.jobs).includes(id)),
    supplies: Object.fromEntries(Object.entries(times(s.supplies)).filter(([id]) => cfg.supplies.some((x) => x.id === id))),
    people: cfg.people.map((x) => x.id).filter((id) => arr(s.people).includes(id)),
    escorting: s.escorting === true,
    quests: arr(s.quests).flatMap((v) => {
      const q = obj(v);
      const status = q.status;
      return has(['offered', 'active', 'done'] as const, status) ? [{ id: str(q.id), status, have: arr(q.have).map((n) => int(n)) }] : [];
    }),
    packs: arr(s.packs, 100).flatMap((v) => {
      const b = obj(v);
      const items = slots(b.items);
      return /^bag-\d{1,9}$/.test(str(b.id)) && items.length ? [{ id: str(b.id), pos: vec(b.pos), items, droppedAt: num(b.droppedAt), rumor: str(b.rumor) }] : [];
    }),
    dead: Object.fromEntries(
      Object.entries(obj(s.dead)).slice(0, 500).filter(([, v]) => obj(v).pos).map(([id, v]) => {
        const d = obj(v);
        return [id, { pos: vec(d.pos), respawnAt: typeof d.respawnAt === 'number' ? num(d.respawnAt) : null, loot: slots(d.loot) }];
      }),
    ),
    nodes: times(s.nodes),
    trees: times(s.trees),
    explored: str(s.explored, 100_000),
    stats: {
      autoAttackDamage: num(stats.autoAttackDamage),
      abilityDamage: num(stats.abilityDamage),
      enemiesKilled: int(stats.enemiesKilled),
      bagsRecovered: int(stats.bagsRecovered),
    },
  };
}
