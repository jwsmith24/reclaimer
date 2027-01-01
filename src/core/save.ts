// Saved progress. A save holds only what the player did: what things are worth, how
// hard they hit and where they stand still comes from the config, so tuning reaches
// old saves too. Whatever is read back is checked, since it may be old or edited.
import { stackCap } from './bag';
import type { GameConfig } from './config';
import { ABILITY_ORDER, EQUIP_SLOTS, FOODS, INGOTS, isAmmo, isGear, isRelic, isStored, STORED, SKILLS, UPGRADES } from './types';
import type { AbilityId, BagEntity, BagSlot, EquipSlot, FoodId, GameState, GearId, ItemId, PlayerEntity, SkillId, Stats, UpgradeId, Vec2, Wares } from './types';

/** Raise this when the shape changes, and teach `UPGRADE` to turn the last shape into the new one. */
export const SAVE_VERSION = 22;
/**
 * By version: turns a save of that version into the next. Up to 6 the camp was already standing, there was nothing to
 * learn and nobody had ordered anything, and there is no making this game of that. In 7, Crafting was
 * Leatherworking, the crypt held an amulet, and home only wanted heartwood.
 * In 8, the Dark Iron Blade was the Broad Blade. Up to 11 there was only the forest. Up to 12 there was a Wolfhide Helmet.
 */
const UPGRADE: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {
  7: (old) => {
    const hero = old.hero as Record<string, unknown>;
    const xp = (hero.xp ?? {}) as Record<string, unknown>;
    const now = { ...old, hero: { ...hero, xp: { ...xp, crafting: xp.leatherworking } }, sent: { heartwood: old.sent } };
    // Wherever the amulet is, worn, in the bag or in a lost pack
    return JSON.parse(JSON.stringify(now).replaceAll('"morvaneAmulet"', '"waystone"'));
  },
  8: (old) => JSON.parse(JSON.stringify(old).replaceAll('"broadBlade"', '"darkIronBlade"')),
  // Camps used to be built from nothing, starting with the fire, and potions came out of a cauldron over it.
  10: (old) => {
    const flags = old.flags as Record<string, unknown> | undefined;
    const now = { ...old, flags: { ...flags, campUp: flags?.fireLit === true || arr(old.built).length > 0 } };
    const next = JSON.parse(JSON.stringify(now).replaceAll('"darkIronCauldron"', '"darkIronStopper"'));
    return arr(old.built).includes('cauldron') ? { ...next, sent: { ...next.sent, redcap: 3 } } : next;
  },
  11: (old) => ({ ...old, zone: 'thornwood' }),
  // Whoever has one, worn, in the bag or in a lost pack, gets back the pelts it was made of. The helmets themselves are left out below.
  12: (old) => {
    const [hero, stash] = [obj(old.hero), obj(old.stash)];
    const held = [...arr(hero.bag), ...arr(old.packs).flatMap((p) => arr(obj(p).items))].filter((x) => obj(x).item === 'wolfhideHelmet').length;
    const helmets = held + (obj(hero.equipment).head === 'wolfhideHelmet' ? 1 : 0);
    return { ...old, stash: { ...stash, pelt: int(stash.pelt) + helmets * 3 } };
  },
  // There used to be a camp, on whichever side of the gate you were, and the mage sent what he owed in crates. Now the shop is home.
  13: (old) => {
    const [hero, flags] = [obj(old.hero), obj(old.flags)];
    const owed = arr(old.parcels);
    const upgrades = [...arr(hero.upgrades), ...(owed.includes('darkIron') ? ['sturdyPack'] : [])];
    const { x, z } = vec(hero.pos);
    // Anybody in the clearing was at camp.
    const camped = Math.abs(x) <= 14 && ((z >= -34 && z <= -9) || (z >= -1034 && z <= -1009));
    return { ...old, flags: { ...flags, orderFilled: flags.orderFilled === true || owed.includes('heartwood') }, hero: { ...hero, upgrades, pos: camped ? { x: 0.3, z: 599.1 } : hero.pos } };
  },
  // The mage used to ask for things in passing, and you handed them over without a word. Whoever had the lantern or the forge is past those.
  14: (old) => {
    const hero = obj(old.hero);
    const has = (id: string) => arr(old.built).includes(id);
    const lit = arr(hero.upgrades).includes('lantern');
    const [worn, carried] = [obj(hero.equipment).neck, arr(hero.bag)];
    const stone = worn === 'waystone' || carried.some((x) => obj(x).item === 'waystone');
    // He had asked for everything on his list from the first day.
    const busy = lit || has('forge') || Object.values(obj(old.sent)).some((n) => int(n) > 0) || carried.some((x) => obj(x).item === 'lens');
    const quests = lit ? { bench: 'done', lens: 'done', crypt: stone ? 'done' : 'active' } : busy ? { bench: 'done', lens: 'active' } : { bench: 'active' };
    return { ...old, quests };
  },
  // The camp could be put up anywhere, and the forge, fire and chest were in the shop. Now they are all in the clearing.
  15: (old) => {
    const hero = obj(old.hero);
    return { ...old, hero: vec(hero.pos).z > 400 && arr(old.built).length ? { ...hero, pos: { x: 0.6, z: -24.6 } } : hero };
  },
  // The forge took raw ore, and made whatever you were good enough for. Whoever had one gets the Smelter with it, and keeps what they could make.
  16: (old) => {
    const built = arr(old.built);
    const made = arr(obj(old.hero).made).map(String);
    const forgeTier = made.some((w) => w.startsWith('darkIron')) ? 3 : made.some((w) => ['ironHelmet', 'ironShield', 'ironArmor', 'heartwoodAxe'].includes(w)) ? 2 : 1;
    return { ...old, built: built.includes('forge') ? [...built, 'smelter'] : built, forgeTier };
  },
  // The mage sent you for things, and gave you others for them. The chain he wanted was on the wraith, where his waystone is now.
  17: (old) => {
    const [hero, flags] = [obj(old.hero), obj(old.flags)];
    const volcanoOpen = flags.volcanoOpen === true || flags.orderFilled === true || flags.ogreDefeated === true;
    const upgrades = flags.strongboxOpened === true ? [...arr(hero.upgrades), 'sturdyPack'] : hero.upgrades;
    return JSON.parse(JSON.stringify({ ...old, flags: { ...flags, volcanoOpen }, hero: { ...hero, upgrades } }).replaceAll('"spectralChain"', '"waystone"'));
  },
  // The lens was on the goblins, and is in the strongbox now. Whoever has emptied that already still gets it.
  18: (old) => {
    const hero = obj(old.hero);
    const bag = arr(hero.bag);
    const has = arr(hero.upgrades).includes('lantern') || bag.some((x) => obj(x).item === 'lens');
    if (obj(old.flags).strongboxOpened !== true || has) return old;
    const free = bag.findIndex((x) => !x);
    const lens = { item: 'lens', count: 1 };
    return { ...old, hero: { ...hero, bag: free < 0 ? [...bag, lens] : bag.map((x, i) => (i === free ? lens : x)) } };
  },
  // The foundry was a volcano, and the raiders had their powder in kegs already.
  19: (old) => {
    const [flags, hero, stash] = [obj(old.flags), obj(old.hero), obj(old.stash)];
    const kegs = int(hero.kegs, 9);
    return {
      ...old,
      flags: { ...flags, foundryOpen: flags.volcanoOpen, foundrySeen: flags.volcanoSeen },
      stash: { ...stash, blastingPowder: int(stash.blastingPowder) + kegs, wood: int(stash.wood) + kegs * 2 },
    };
  },
  // The tools were handed over, the camp was up before you got there, and the Thirsty Flask was in your bag. There was a Heartwood Axe, which was an iron one
  // with a better handle: whoever has any gets the iron one, and the handle back for a dark iron one.
  20: (old) => {
    const [hero, stash] = [obj(old.hero), obj(old.stash)];
    const held = [...arr(hero.bag), ...arr(old.packs).flatMap((p) => arr(obj(p).items))].filter((x) => obj(x).item === 'heartwoodAxe').length;
    const axes = held + (obj(hero.equipment).mainHand === 'heartwoodAxe' ? 1 : 0);
    const flags = { ...obj(old.flags), tools: true, campUp: true, cooked: true, taught: true };
    return JSON.parse(JSON.stringify({ ...old, flags, stash: { ...stash, heartwoodHandle: int(stash.heartwoodHandle) + axes } }).replaceAll('"heartwoodAxe"', '"ironAxe"'));
  },
  // An axe was a weapon, and took up room in the bag. Now it hangs from the belt for good. Any more than one of a kind are broken down into the chest,
  // and whoever fought with one draws a blade instead.
  21: (old) => {
    const [hero, stash, worn] = [obj(old.hero), obj(old.stash), obj(obj(old.hero).equipment)];
    const found = { ironAxe: 0, darkIronAxe: 0 };
    const isAxe = (x: unknown): x is keyof typeof found => x === 'ironAxe' || x === 'darkIronAxe';
    const take = (slots: unknown) =>
      arr(slots).map((s) => {
        const { item } = obj(s);
        if (!isAxe(item)) return s;
        found[item]++;
        return null;
      });
    const bag = take(hero.bag);
    const packs = arr(old.packs).map((p) => ({ ...obj(p), items: take(obj(p).items) }));
    let { mainHand } = worn;
    if (isAxe(mainHand)) {
      found[mainHand]++;
      const spare = ['darkIronBlade', 'ironBlade', 'wornBlade'].map((b) => bag.findIndex((s) => obj(s).item === b)).find((i) => i >= 0);
      mainHand = spare === undefined ? 'wornBlade' : obj(bag[spare]).item;
      if (spare !== undefined) bag[spare] = null;
    }
    const more = (n: number) => Math.max(0, n - 1);
    return {
      ...old,
      packs,
      hero: { ...hero, bag, equipment: { ...worn, mainHand }, upgrades: [...arr(hero.upgrades), ...Object.entries(found).flatMap(([axe, n]) => (n ? [axe] : []))] },
      stash: {
        ...stash,
        ironIngot: int(stash.ironIngot) + more(found.ironAxe) * 2,
        wood: int(stash.wood) + more(found.ironAxe),
        darkIronIngot: int(stash.darkIronIngot) + more(found.darkIronAxe) * 3,
        heartwood: int(stash.heartwood) + more(found.darkIronAxe),
      },
    };
  },
  9: (old) => {
    // Burning the goblins' totem used to end them for good.
    const dead = Object.entries((old.dead ?? {}) as Record<string, unknown>).filter(([id]) => !id.startsWith('clearing-') || !arr(old.jobs).includes('goblin-totem'));
    return JSON.parse(JSON.stringify({ ...old, dead: Object.fromEntries(dead) }).replaceAll('Tonic"', 'Potion"'));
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
    xp: Record<SkillId, number>;
    made: Wares[];
    deaths: number;
    cooldowns: Partial<Record<AbilityId, number>>;
    /** Time left rather than when it ends, so that a meal keeps while the game is closed. */
    meal: { item: FoodId; msLeft: number } | null;
  };
  stash: GameState['stash'];
  flags: GameState['flags'];
  /** Which side of the mage's gate the camp is on. */
  jobs: string[];
  /** Parts of the camp that have been built, by id. */
  built: string[];
  smelter: GameState['smelter'];
  forgeTier: number;
  waymark: GameState['waymark'];
  /** Packs dropped on dying. */
  packs: { id: string; pos: Vec2; items: BagSlot[]; droppedAt: number }[];
  /** Enemies lying dead: when each comes back, if it does, and what is still on it. */
  dead: Record<string, { pos: Vec2; respawnAt: number | null; loot: BagSlot[] }>;
  /** What has been gathered, and when it is back. */
  nodes: Record<string, number>;
  trees: Record<string, number>;
  explored: string;
  stats: Stats;
}

export function makeSave(state: GameState): Save {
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
      pos: p.pos,
      yaw: p.yaw,
      hp: p.hp,
      bag: p.bag,
      equipment: p.equipment,
      quiver: p.quiver,
      upgrades: p.upgrades,
      xp: p.xp,
      made: p.made,
      deaths: p.deaths,
      cooldowns: Object.fromEntries(Object.entries(p.cooldowns).filter(([, at]) => at > now)),
      meal: fed?.meal ? { item: fed.meal.item, msLeft: fed.expiresAt - now } : null,
    },
    stash: state.stash,
    flags: state.flags,
    jobs: state.jobs,
    built: all.flatMap((e) => (e.type === 'structure' && e.unbuilt === false ? [e.id] : [])),
    smelter: state.smelter,
    forgeTier: state.forgeTier,
    waymark: state.waymark,
    packs: all
      .filter((e): e is BagEntity => e.type === 'bag')
      .map((b) => ({ id: b.id, pos: b.pos, items: b.items, droppedAt: b.droppedAt })),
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

export type SaveProblem = 'unreadable' | 'newer' | 'outdated';

/** Checks and repairs a save, bringing an old one up to date. Says what is wrong if there is no using it. */
export function readSave(raw: unknown, cfg: GameConfig): Save | SaveProblem {
  let s = obj(raw);
  if (typeof s.version !== 'number' || !Number.isInteger(s.version) || s.version < 1 || !s.hero) return 'unreadable';
  if (s.version > SAVE_VERSION) return 'newer';
  while ((s.version as number) < SAVE_VERSION) {
    const next = UPGRADE[s.version as number];
    if (!next) return 'outdated';
    s = { ...next(s), version: (s.version as number) + 1 };
  }

  const isItem = (v: unknown): v is ItemId =>
    typeof v === 'string' && (isStored(v as ItemId) || isGear(v as ItemId) || isRelic(v as ItemId) || isAmmo(v as ItemId) || Object.hasOwn(cfg.items.keys, v));
  const slot = (v: unknown): BagSlot | null => {
    const { item, count } = obj(v);
    return isItem(item) && int(count) > 0 ? { item, count: Math.min(int(count), stackCap(item, cfg.player.stackSize)) } : null;
  };
  const slots = (v: unknown) => arr(v, 100).map(slot).filter((x) => x !== null);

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
      xp: Object.fromEntries(SKILLS.map((k) => [k, int(obj(h.xp)[k])])) as Save['hero']['xp'],
      made: Object.values(cfg.shops).flatMap((x) => x.makes.map((w) => w.output)).filter((w) => arr(h.made).includes(w)),
      deaths: int(h.deaths),
      cooldowns: Object.fromEntries(Object.entries(times(h.cooldowns)).filter(([id]) => has(ABILITY_ORDER, id))),
      meal: has(FOODS, meal.item) ? { item: meal.item, msLeft: num(meal.msLeft, 0, 0, cfg.items.food[meal.item].seconds * 1000) } : null,
    },
    stash: Object.fromEntries(STORED.map((m) => [m, int(stash[m])])) as Save['stash'],
    flags: {
      ogreDefeated: flags.ogreDefeated === true,
      strongboxOpened: flags.strongboxOpened === true,
      foundryOpen: flags.foundryOpen === true,
      foundrySeen: flags.foundrySeen === true,
      powderTaken: flags.powderTaken === true,
      tunnelOpen: flags.tunnelOpen === true,
      scoutNote: flags.scoutNote === true,
      drawing: flags.drawing === true,
      barred: flags.barred === true,
      edge: flags.edge === true,
      tools: flags.tools === true,
      campUp: flags.campUp === true,
      cooked: flags.cooked === true,
      taught: flags.taught === true,
    },
    jobs: cfg.jobs.map((j) => j.id).filter((id) => arr(s.jobs).includes(id)),
    built: cfg.zone.structures.filter((x) => x.build && arr(s.built).includes(x.id)).map((x) => x.id),
    smelter: {
      queue: Object.fromEntries(INGOTS.map((i) => [i, int(obj(obj(s.smelter).queue)[i])])) as GameState['smelter']['queue'],
      ready: Object.fromEntries(INGOTS.map((i) => [i, int(obj(obj(s.smelter).ready)[i])])) as GameState['smelter']['ready'],
      nextAt: num(obj(s.smelter).nextAt),
    },
    forgeTier: Math.max(1, int(s.forgeTier, cfg.shops.forge.tiers!.length)),
    waymark: obj(s.waymark).pos ? { pos: vec(obj(s.waymark).pos), yaw: num(obj(s.waymark).yaw, 0, -100, 100) } : null,
    packs: arr(s.packs, 100).flatMap((v) => {
      const b = obj(v);
      const items = slots(b.items);
      return /^bag-\d{1,9}$/.test(str(b.id)) && items.length ? [{ id: str(b.id), pos: vec(b.pos), items, droppedAt: num(b.droppedAt) }] : [];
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
