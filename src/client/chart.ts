// The map of the Reach. Walking lifts the haze from it, and marks what is there: the names of places, and what is to be
// had at them. Shared by the map (M) and the one on the table in the shop.
import { useMemo } from 'react';
import type { BagEntity, GameState, ItemId, Material, Vec2 } from '../core/types';
import { stockOf } from '../core/interact';
import { nextTalk, underWay } from '../core/quests';
import { direction, dist } from '../core/world';
import { config, gameStore, localPlayer, useGame, world } from './store';

type Chart = GameState['map'];
const { zone } = config;
const f = zone.forest;

export const isExplored = (map: Chart, x: number, z: number) => map.explored[Math.floor((z - f.minZ) / map.cellSize) * map.cols + Math.floor((x - f.minX) / map.cellSize)] === 1;

/** Every place that has a name. */
export const PLACES: { name: string; x: number; z: number }[] = [...zone.areas, { x: zone.crypt.door.x, z: zone.crypt.door.z, name: zone.crypt.name }];

/** What is worth going back for, or worth keeping away from. */
export const FINDS = [
  { kind: 'ore', label: 'Iron ore', color: '#c9c2b8', at: zone.nodes.filter((n) => n.type === 'rock' || n.type === 'richOre') },
  { kind: 'herb', label: 'Herbs', color: '#a6e07a', at: zone.nodes.filter((n) => n.type === 'herb') },
  { kind: 'mushroom', label: 'Mushrooms', color: '#e8604a', at: zone.nodes.filter((n) => n.type === 'redcap') },
  { kind: 'wolf', label: 'Wolves', color: '#ff9a7a', at: zone.packs.map((p) => ({ x: p.wolves.reduce((n, w) => n + w.x, 0) / p.wolves.length, z: p.wolves.reduce((n, w) => n + w.z, 0) / p.wolves.length })) },
  { kind: 'spider', label: 'Spiders', color: '#c9a6ff', at: [zone.spiderRocks] },
] as const;

/** How much of the forest has been walked, from 0 to 1. */
export const charted = (map: Chart) => map.explored.reduce((n, v) => n + v, 0) / map.explored.length;

/** The packs lying where the player fell. The same list until there is one more or one fewer. */
export function useLostPacks(): BagEntity[] {
  const ids = useGame((s) => Object.keys(s.entities).filter((id) => s.entities[id].type === 'bag').join());
  return useMemo(() => (ids ? ids.split(',').map((id) => gameStore.get()!.entities[id] as BagEntity) : []), [ids]);
}

/** Said of something lying there: "by the old mine". */
export const whereabouts = (pos: Vec2) => `${world.below(pos) || world.zoneAt(pos) === 'volcano' ? 'in' : 'by'} ${world.nearestAreaName(pos)}`;

/** Where the story goes next. */
export interface Goal {
  at: Vec2;
  /** What to do there, and how far off it is once that is known: "north-west, 90 m". */
  title: string;
  step: string;
  /** Close enough to find it without being told (meters). */
  near: number;
}

export function goalOf(s: GameState): Goal | null {
  const p = localPlayer(s);
  if (!p) return null;
  const talk = nextTalk(s, p, config);
  // One thing at a time: whatever he is to hear about comes first.
  if (talk) return { at: s.entities.mage.pos, title: talk.what === 'handIn' ? config.quests[talk.quest].title : 'The Mage', step: talk.what === 'handIn' ? 'Done. Talk to the mage' : 'Talk to the mage. He has something for you', near: 3 };
  const q = underWay(s);
  if (!q) return null;
  const { title } = config.quests[q];
  const costOf = (id: string) => zone.structures.find((x) => x.id === id)!.build!.cost;
  const lacks = (needs: Partial<Record<Material, number>>, where: Partial<Record<Material, string>>) =>
    (Object.entries(needs) as [Material, number][]).flatMap(([m, n]) => (stockOf(s, p, m) < n ? [`${m === 'ore' ? 'Ore' : 'Wood'} ${stockOf(s, p, m)}/${n}, ${where[m]}`] : [])).join('. ');
  if (q === 'lens') {
    // The ore is on the way to being able to face the goblins, so that comes first. Whoever goes to them first is not stopped.
    const has = (item: ItemId) => p.bag.some((x) => x?.item === item);
    if (!has('lanternFrame')) {
      const { smelter, forge } = s.entities;
      const toBuild = (e: typeof forge) => e.type === 'structure' && !!e.unbuilt;
      const { queue, ready } = s.smelter;
      const each = config.shops.smelter.makes.find((w) => w.output === 'ironIngot')!.input.ore!;
      const ingots = (toBuild(forge) ? costOf('forge').ironIngot! : 0) + config.shops.forge.makes.find((w) => w.output === 'lanternFrame')!.input.ironIngot!;
      const have = stockOf(s, p, 'ironIngot');
      const left = Math.max(0, ingots - have - queue.ironIngot - ready.ironIngot);
      // Enough for all of it at once, to save the walk
      const needs = {
        ore: (toBuild(smelter) ? costOf('smelter').ore! : 0) + left * each,
        wood: (toBuild(smelter) ? costOf('smelter').wood! : 0) + (toBuild(forge) ? costOf('forge').wood! : 0),
      };
      const short = lacks(needs, { ore: 'from the spider rocks', wood: 'from young pines' });
      if (stockOf(s, p, 'ore') < needs.ore) return { at: zone.spiderRocks, title, step: short, near: 14 };
      if (short) return { at: smelter.pos, title, step: short, near: Infinity };
      if (toBuild(smelter)) return { at: smelter.pos, title, step: 'Build the Smelter in your camp', near: 4 };
      if (left) return { at: smelter.pos, title, step: 'Put your ore in the Smelter', near: 4 };
      if (have < ingots) return { at: smelter.pos, title, step: have + ready.ironIngot >= ingots ? 'Collect your ingots from the Smelter' : 'The Smelter is working on your ingots', near: 4 };
      return { at: forge.pos, title, step: toBuild(forge) ? 'Build the Auto-forge in your camp' : 'Make a Lantern Frame at the Auto-forge', near: 4 };
    }
    return { at: zone.camps[0], title, step: 'Kill everyone in the goblins’ camp to get the lens back', near: 16 };
  }
  const w = s.entities.wraith;
  return { at: zone.crypt.door, title, step: w?.type === 'enemy' && w.state === 'dead' ? 'Take the chain the wraith wore' : 'Flash the lantern (R) at the wraith, then strike', near: 8 };
}

/** What to make for to get there: the place itself, or the gate, if it is on the far side of that. */
function headFor(g: Goal, from: Vec2): { at: Vec2; gate: boolean; near: number } {
  const [home, other] = [world.inShop(from), world.inShop(g.at)];
  if (home === other && world.zoneAt(from) === world.zoneAt(g.at)) return { at: g.at, gate: false, near: g.near };
  const { shop, gate } = zone;
  const by = world.shiftAt(from);
  return { at: home ? shop.gate : { x: gate.x + by.x, z: gate.z + by.z }, gate: true, near: 2.5 };
}

/** Which way to go, for the compass, unless it is right there or one is under the ground. */
export function bearingTo(g: Goal, from: Vec2): Vec2 | null {
  const { at, near } = headFor(g, from);
  return world.below(from) || dist(at, from) <= near ? null : at;
}

/** In words: "north-west, 90 m", to the nearest ten, or through the gate. */
export function wayTo(g: Goal, from: Vec2): string {
  const { at, gate, near } = headFor(g, from);
  if (world.below(from) || (!gate && dist(at, from) <= near)) return '';
  if (gate && world.inShop(from)) return 'Through the gate';
  const way = `${direction(from, at)}, ${Math.max(10, Math.round(dist(at, from) / 10) * 10)} m`;
  return gate ? `Gate: ${way}` : way;
}
