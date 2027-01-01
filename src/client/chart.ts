// The map of the Reach. Walking lifts the haze from it, and marks what is there: the names of places, and what is to be
// had at them. Shared by the map (M) and the one on the table in the shop.
import { useMemo } from 'react';
import type { BagEntity, GameState, ItemId, Material, Vec2, Wares } from '../core/types';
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
    (Object.entries(needs) as [Material, number][]).flatMap(([m, n]) => (stockOf(s, p, m) < n ? [`${m === 'pelt' ? 'Pelts' : m === 'ore' ? 'Ore' : 'Wood'} ${stockOf(s, p, m)}/${n}, ${where[m]}`] : [])).join('. ');
  if (q === 'bench') {
    const bench = s.entities.workbench;
    const broken = bench.type === 'structure' && !!bench.unbuilt;
    const costs = (item: Wares) => config.shops.workbench.makes.find((w) => w.output === item)!.input;
    const dressed = p.made.includes('wolfhideJerkin') || !!p.equipment.chest;
    const needs: Partial<Record<Material, number>> = {};
    for (const cost of [broken && costOf('workbench'), !dressed && costs('wolfhideJerkin'), !p.bag.some((x) => x?.item === 'tent') && costs('tent')])
      if (cost) for (const [m, n] of Object.entries(cost) as [Material, number][]) needs[m] = (needs[m] ?? 0) + n;
    const short = lacks(needs, { wood: 'from young pines', pelt: 'from wolves' });
    // There are pines all the way to the wolves, so those are what to point at.
    if (stockOf(s, p, 'pelt') < (needs.pelt ?? 0)) return { at: WOLVES, title, step: short, near: 14 };
    if (short) return { at: bench.pos, title, step: short, near: Infinity };
    return { at: bench.pos, title, step: broken ? 'Repair the workbench' : dressed ? 'Make a Tent at the workbench' : 'Make a Wolfhide Jerkin at the workbench', near: 4 };
  }
  if (q === 'lens') {
    // The ore is on the way to being able to face the goblins, so that comes first. Whoever goes to them first is not stopped.
    const has = (item: ItemId) => p.bag.some((x) => x?.item === item);
    if (!has('lanternFrame')) {
      const { forge } = s.entities;
      const build = forge.type === 'structure' && !!forge.unbuilt;
      const frame = config.shops.forge.makes.find((w) => w.output === 'lanternFrame')!.input;
      // Enough for both at once, to save the walk
      const needs = build ? { ...costOf('forge'), ore: costOf('forge').ore! + frame.ore! } : frame;
      const short = lacks(needs, { ore: 'from the spider rocks', wood: 'from young pines' });
      if (stockOf(s, p, 'ore') < needs.ore!) return { at: zone.spiderRocks, title, step: short, near: 14 };
      if (short) return { at: forge.pos, title, step: short, near: Infinity };
      return { at: forge.pos, title, step: build ? 'Build the forge beside the hearth' : 'Make a Lantern Frame at the forge', near: 4 };
    }
    return { at: zone.camps[0], title, step: 'Kill everyone in the goblins’ camp to get the lens back', near: 16 };
  }
  const w = s.entities.wraith;
  return { at: zone.crypt.door, title, step: w?.type === 'enemy' && w.state === 'dead' ? 'Take the chain the wraith wore' : 'Flash the lantern (R) at the wraith, then strike', near: 8 };
}

/** The nearest of them to the gate. */
const WOLVES: Vec2 = FINDS.find((x) => x.kind === 'wolf')!.at[0];

/** What to make for to get there: the place itself, or the gate, if it is on the far side of that. */
function headFor(g: Goal, from: Vec2): { at: Vec2; gate: boolean; near: number } {
  const [home, other] = [world.isHome(from), world.isHome(g.at)];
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
  if (gate && world.isHome(from)) return 'Through the gate';
  const way = `${direction(from, at)}, ${Math.max(10, Math.round(dist(at, from) / 10) * 10)} m`;
  return gate ? `Gate: ${way}` : way;
}
