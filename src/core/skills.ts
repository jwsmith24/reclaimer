// What the player has learned by doing, and what it is good for.
import type { GameConfig, NodeConfig, ShopConfig, WareConfig } from './config';
import { isGear, type PlayerEntity, type SkillId } from './types';

export const MAX_LEVEL = (cfg: GameConfig) => cfg.skills.xpForLevel.length;

/** From 1 up. */
export function levelFor(xp: number, cfg: GameConfig): number {
  return cfg.skills.xpForLevel.filter((need) => xp >= need).length;
}
export const levelOf = (p: PlayerEntity, skill: SkillId, cfg: GameConfig) => levelFor(p.xp[skill], cfg);

const reached = (levels: number[] | undefined, level: number) => (levels ?? []).filter((at) => level >= at).length;

/** The best axe there is to hand, worn or in the bag. Everyone has a hatchet, which is 1. */
export function axeTier(p: PlayerEntity, cfg: GameConfig): number {
  const carried = [...Object.values(p.equipment), ...p.bag.map((s) => s?.item)];
  return Math.max(1, ...carried.map((i) => (i && isGear(i) ? (cfg.items.gear[i].axeTier ?? 1) : 1)));
}
const pickTier = (p: PlayerEntity, cfg: GameConfig) => Math.max(1, ...p.upgrades.map((u) => cfg.items.upgrades[u].pickTier ?? 1));

/** How many blows something takes from start to finish. */
export function blowsFor(p: PlayerEntity, nc: NodeConfig, cfg: GameConfig): number {
  if (!nc.blows || !nc.skill) return 0;
  const tier = nc.skill === 'woodcutting' ? axeTier(p, cfg) : pickTier(p, cfg);
  // The best that is listed for a tool of this tier or a lesser one
  const base = Math.min(...Object.entries(nc.blows).filter(([t]) => Number(t) <= tier).map(([, n]) => n));
  return Math.max(1, base - reached(cfg.skills.skills[nc.skill].fewerBlows, levelOf(p, nc.skill, cfg)));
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

/** What each level of a skill brings, for those that bring anything. */
export function perksOf(skill: SkillId, cfg: GameConfig): { level: number; text: string; when?: WareConfig['when'] }[] {
  const s = cfg.skills.skills[skill];
  const thing = skill === 'woodcutting' ? 'tree' : 'rock';
  const perks: { level: number; text: string; when?: WareConfig['when'] }[] = [
    ...(s.fewerBlows ?? []).map((level) => ({ level, text: `Every ${thing} takes one swing less` })),
    ...(s.extraYield ?? []).map((level) => ({ level, text: skill === 'woodcutting' ? 'One more wood from every tree' : 'One more ore from every rock' })),
    ...(s.cleanHeartwood ? [{ level: s.cleanHeartwood, text: 'A clean cut: one more length from every heartwood pine' }] : []),
    ...(s.richFind ? [{ level: s.richFind.level, text: `A ${Math.round(s.richFind.chance * 100)}% chance that a rock holds twice as much` }] : []),
  ];
  for (const shop of Object.values(cfg.shops)) {
    if (shop.skill !== skill) continue;
    for (const w of shop.makes) {
      const item = w.output;
      const name = isGear(item as never) ? cfg.items.gear[item as keyof typeof cfg.items.gear].name : item in cfg.items.upgrades ? cfg.items.upgrades[item as keyof typeof cfg.items.upgrades].name : 'Arrows';
      if (w.level) perks.push({ level: w.level, text: `You can make: ${name}`, when: w.when });
    }
  }
  return perks.sort((a, b) => a.level - b.level);
}
