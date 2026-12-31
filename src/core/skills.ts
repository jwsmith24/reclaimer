// What the player has learned by doing, and what it is good for.
import type { GameConfig, NodeConfig, ShopConfig, WareConfig } from './config';
import { ABILITY_ORDER, isGear, isPotion, isSupply, isUpgrade, type AbilityId, type EquipSlot, type GearId, type PlayerEntity, type SkillId, type UpgradeId, type Wares } from './types';

export const MAX_LEVEL = (cfg: GameConfig) => cfg.skills.xpForLevel.length;

/** From 1 up. */
export function levelFor(xp: number, cfg: GameConfig): number {
  return cfg.skills.xpForLevel.filter((need) => xp >= need).length;
}
export const levelOf = (p: PlayerEntity, skill: SkillId, cfg: GameConfig) => levelFor(p.xp[skill], cfg);

const reached = (levels: number[] | undefined, level: number) => (levels ?? []).filter((at) => level >= at).length;

/** The best axe there is to hand, worn or in the bag, which is the one that gets used. With none it is the old hatchet. */
export function bestAxe(p: PlayerEntity, cfg: GameConfig): GearId | null {
  const tier = (g: GearId) => cfg.items.gear[g].axeTier ?? 0;
  const carried = [...Object.values(p.equipment), ...p.bag.map((s) => s?.item)].filter((i): i is GearId => !!i && isGear(i) && tier(i) > 0);
  return carried.sort((a, b) => tier(b) - tier(a))[0] ?? null;
}
/** The best pickaxe made so far. */
export function bestPick(p: PlayerEntity, cfg: GameConfig): UpgradeId | null {
  const tier = (u: UpgradeId) => cfg.items.upgrades[u].pickTier ?? 0;
  return p.upgrades.filter((u) => tier(u) > 0).sort((a, b) => tier(b) - tier(a))[0] ?? null;
}
/** What everyone starts with is 1. */
export const axeTier = (p: PlayerEntity, cfg: GameConfig) => cfg.items.gear[bestAxe(p, cfg)!]?.axeTier ?? 1;
export const pickTier = (p: PlayerEntity, cfg: GameConfig) => cfg.items.upgrades[bestPick(p, cfg)!]?.pickTier ?? 1;

/** How many blows something takes from start to finish. Only a better tool makes it fewer: skill brings luck instead, so that work never turns into one swing. */
export function blowsFor(p: PlayerEntity, nc: NodeConfig, cfg: GameConfig): number {
  if (!nc.blows || !nc.skill) return 0;
  const tier = nc.skill === 'woodcutting' ? axeTier(p, cfg) : pickTier(p, cfg);
  // The best that is listed for a tool of this tier or a lesser one
  const base = Math.min(...Object.entries(nc.blows).filter(([t]) => Number(t) <= tier).map(([, n]) => n));
  return base;
}

/** How many come of it on top of the usual. */
export function extraYield(p: PlayerEntity, nc: NodeConfig, cfg: GameConfig): number {
  if (!nc.skill) return 0;
  const { extraYield: at, cleanHeartwood } = cfg.skills.skills[nc.skill];
  const level = levelOf(p, nc.skill, cfg);
  if (nc.material === 'heartwood') return cleanHeartwood && level >= cleanHeartwood ? 1 : 0;
  return reached(at, level);
}

/** Whether the player is good enough yet to make something. */
export const canWork = (p: PlayerEntity, shop: ShopConfig, w: WareConfig, cfg: GameConfig) => levelOf(p, shop.skill, cfg) >= (w.level ?? 1);

/** The skill and level an ability still waits for, or null once it can be used. */
export function lockedBy(p: PlayerEntity, id: AbilityId, cfg: GameConfig): { skill: SkillId; level: number } | null {
  const { unlock } = cfg.abilities.abilities[id];
  return unlock && levelOf(p, unlock.skill, cfg) < unlock.level ? unlock : null;
}

/** What fighting with the weapon in a slot teaches. Nothing with bare hands. */
export function weaponSkill(p: PlayerEntity, slot: EquipSlot): SkillId | null {
  if (!p.equipment[slot]) return null;
  return slot === 'ranged' ? 'archery' : slot === 'mainHand' ? 'blade' : null;
}

/** How likely a swing is to count twice, a tree or rock to give twice as much, and so on. */
const chance = (p: PlayerEntity, skill: SkillId, of: 'luckySwing' | 'thrift' | 'richFind' | 'quickBite' | 'doubleCatch' | 'rareCatch' | 'harderHits' | 'secondWind' | 'wholeArrows', cfg: GameConfig) => {
  const { levels, each } = cfg.skills.skills[skill][of] ?? { levels: [], each: 0 };
  return reached(levels, levelOf(p, skill, cfg)) * each;
};
export const luckySwing = (p: PlayerEntity, skill: SkillId, cfg: GameConfig) => chance(p, skill, 'luckySwing', cfg);
export const thrift = (p: PlayerEntity, skill: SkillId, cfg: GameConfig) => chance(p, skill, 'thrift', cfg);
export const richFind = (p: PlayerEntity, skill: SkillId, cfg: GameConfig) => chance(p, skill, 'richFind', cfg);
/** How much of the wait for a bite is left, from 0 to 1. */
export const biteWait = (p: PlayerEntity, cfg: GameConfig) => 1 - chance(p, 'fishing', 'quickBite', cfg);
export const findsChests = (p: PlayerEntity, cfg: GameConfig) => levelOf(p, 'fishing', cfg) >= (cfg.skills.skills.fishing.sunkenThings ?? Infinity);
export const fishesLava = (p: PlayerEntity, cfg: GameConfig) => levelOf(p, 'fishing', cfg) >= (cfg.skills.skills.fishing.lavaLine ?? Infinity);
export const doubleCatch = (p: PlayerEntity, cfg: GameConfig) => chance(p, 'fishing', 'doubleCatch', cfg);
export const rareCatch = (p: PlayerEntity, cfg: GameConfig) => chance(p, 'fishing', 'rareCatch', cfg);
/** What skill multiplies a weapon's damage by. */
export const harderHits = (p: PlayerEntity, skill: SkillId, cfg: GameConfig) => 1 + chance(p, skill, 'harderHits', cfg);
/** Energy back for a kill. */
export const secondWind = (p: PlayerEntity, skill: SkillId, cfg: GameConfig) => chance(p, skill, 'secondWind', cfg);
/** How likely an arrow that hit is to be found whole. */
export const wholeArrows = (p: PlayerEntity, cfg: GameConfig) => (cfg.abilities.abilities.shoot.arrowRecoverChance ?? 0) + chance(p, 'archery', 'wholeArrows', cfg);
export const quickHands = (p: PlayerEntity, skill: SkillId, cfg: GameConfig) => levelOf(p, skill, cfg) >= (cfg.skills.skills[skill].quickHands ?? Infinity);

/** How many of a thing one go at making it gives. */
export function madeAtOnce(p: PlayerEntity, skill: SkillId, w: WareConfig, cfg: GameConfig): number {
  const { moreArrows, morePotions } = cfg.skills.skills[skill];
  const more = w.output === 'arrow' ? moreArrows : isPotion(w.output) ? morePotions : undefined;
  return (w.count ?? 1) + (more ? reached(more.levels, levelOf(p, skill, cfg)) * more.each : 0);
}

/** How much of your health or energy a potion gives back. A better stopper makes better potions. */
export const potionShare = (p: PlayerEntity, cfg: GameConfig) =>
  Math.max(cfg.abilities.abilities.healthPotion.healPercent!, ...p.upgrades.map((u) => cfg.items.upgrades[u].potionPercent ?? 0));

/** Seconds before an ability can be used again. */
export function cooldownOf(p: PlayerEntity, id: AbilityId, cfg: GameConfig): number {
  const cooldown = cfg.abilities.abilities[id].cooldown ?? 0;
  if (!isPotion(id)) return cooldown;
  const { levels, each } = cfg.skills.skills.alchemy.soonerAgain!;
  return cooldown - reached(levels, levelOf(p, 'alchemy', cfg)) * each;
}

export type PerkKind = 'arrows' | 'bait' | 'chest' | 'lava' | 'double' | 'rare' | 'potions' | 'sooner' | 'lucky' | 'yield' | 'clean' | 'windfall' | 'rich' | 'thrift' | 'quick' | 'damage' | 'draw' | 'wind' | 'whole' | 'ability' | 'recipe';
export interface Perk {
  level: number;
  kind: PerkKind;
  name: string;
  text: string;
  /** What can be made from then on, for a recipe. */
  item?: Wares;
  /** What can be done from then on, for an ability. */
  ability?: AbilityId;
  when?: WareConfig['when'];
}

const percent = (n: number) => `${Math.round(n * 100)}%`;

export const SECOND_WIND = 'Second Wind';

const RANKS = ['I', 'II', 'III', 'IV', 'V'];

/** What each level of a skill brings, in order. What comes more than once is numbered, and says what it adds up to by then. */
export function perksOf(skill: SkillId, cfg: GameConfig): Perk[] {
  const s = cfg.skills.skills[skill];
  const wood = skill === 'woodcutting';
  const [thing, stuff] = wood ? ['tree', 'wood'] : ['rock', 'ore'];
  const perks: Perk[] = [
    ...(s.luckySwing?.levels ?? []).map((level, i) => ({ level, kind: 'lucky' as const, name: 'Lucky Swing', text: `${percent(s.luckySwing!.each * (i + 1))} chance for a swing to count twice` })),
    ...(s.extraYield ?? []).map((level, i) => ({ level, kind: 'yield' as const, name: 'Big Haul', text: `+${i + 1} ${stuff} from every ${thing}` })),
    ...(s.cleanHeartwood ? [{ level: s.cleanHeartwood, kind: 'clean' as const, name: 'Clean Cut', text: '+1 heartwood from every heartwood pine' }] : []),
    ...(s.richFind?.levels ?? []).map((level, i) => ({ level, kind: wood ? ('windfall' as const) : ('rich' as const), name: wood ? 'Windfall' : 'Motherlode', text: `${percent(s.richFind!.each * (i + 1))} chance for a ${thing} to give double ${stuff}` })),
    ...(s.thrift?.levels ?? []).map((level, i) => ({ level, kind: 'thrift' as const, name: 'Nothing Wasted', text: `${percent(s.thrift!.each * (i + 1))} chance to use no materials` })),
    ...(s.moreArrows?.levels ?? []).map((level, i) => ({ level, kind: 'arrows' as const, name: 'Full Quiver', text: `+${s.moreArrows!.each * (i + 1)} arrows every time you make them` })),
    ...(s.morePotions?.levels ?? []).map((level, i) => ({ level, kind: 'potions' as const, name: 'Bigger Brew', text: `+${s.morePotions!.each * (i + 1)} potion${s.morePotions!.each * (i + 1) > 1 ? 's' : ''} from every brew` })),
    ...(s.soonerAgain?.levels ?? []).map((level, i) => ({ level, kind: 'sooner' as const, name: 'Iron Stomach', text: `You can drink again ${s.soonerAgain!.each * (i + 1)} seconds sooner` })),
    ...(s.quickBite?.levels ?? []).map((level, i) => ({ level, kind: 'bait' as const, name: 'Quick Bite', text: `Fish bite ${percent(s.quickBite!.each * (i + 1))} sooner` })),
    ...(s.sunkenThings ? [{ level: s.sunkenThings, kind: 'chest' as const, name: 'Sunken Things', text: 'Now and then you pull up a small chest' }] : []),
    ...(s.lavaLine ? [{ level: s.lavaLine, kind: 'lava' as const, name: 'Lava Line', text: 'You can fish in lava. Something lives in there' }] : []),
    ...(s.doubleCatch?.levels ?? []).map((level, i) => ({ level, kind: 'double' as const, name: 'Two on the Line', text: `${percent(s.doubleCatch!.each * (i + 1))} chance to catch two fish at once` })),
    ...(s.rareCatch?.levels ?? []).map((level, i) => ({ level, kind: 'rare' as const, name: 'Moonlit Water', text: `+${percent(s.rareCatch!.each * (i + 1))} chance to catch a moonfin` })),
    ...(s.quickHands ? [{ level: s.quickHands, kind: 'quick' as const, name: 'Quick Hands', text: 'Making things takes 1 fewer hit' }] : []),
    ...(s.harderHits?.levels ?? []).map((level, i) => ({ level, kind: skill === 'archery' ? ('draw' as const) : ('damage' as const), name: skill === 'archery' ? 'Strong Draw' : 'Keen Edge', text: `+${percent(s.harderHits!.each * (i + 1))} damage with ${skill === 'archery' ? 'a bow' : 'swords and axes'}` })),
    ...(s.secondWind?.levels ?? []).map((level, i) => ({ level, kind: 'wind' as const, name: SECOND_WIND, text: `A kill gives back ${s.secondWind!.each * (i + 1)} energy` })),
    ...(s.wholeArrows?.levels ?? []).map((level, i) => ({ level, kind: 'whole' as const, name: 'Good as New', text: `+${percent(s.wholeArrows!.each * (i + 1))} chance to find each arrow whole` })),
  ];
  for (const id of ABILITY_ORDER) {
    const { name, unlock } = cfg.abilities.abilities[id];
    if (unlock?.skill === skill) perks.push({ level: unlock.level, kind: 'ability', name, text: 'New ability', ability: id });
  }
  for (const shop of Object.values(cfg.shops)) {
    if (shop.skill !== skill) continue;
    for (const { output: item, level, when } of shop.makes) {
      if (!level) continue;
      const name = isGear(item) ? cfg.items.gear[item].name : isUpgrade(item) ? cfg.items.upgrades[item].name : isSupply(item) ? cfg.items.supplies[item].name : cfg.items.ammo.arrow.name;
      perks.push({ level, kind: 'recipe', name, text: 'New recipe', item, when });
    }
  }
  return perks
    .map((p) => {
      const series = perks.filter((o) => o.name === p.name);
      return series.length > 1 ? { ...p, name: `${p.name} ${RANKS[series.indexOf(p)]}` } : p;
    })
    .sort((a, b) => a.level - b.level);
}
