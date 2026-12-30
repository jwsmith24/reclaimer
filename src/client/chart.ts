// The map of the Reach. Walking lifts the haze from it, and marks what is there: the names of places, and what is to be
// had at them. Shared by the map (M) and the one on the table at camp.
import { useMemo } from 'react';
import type { BagEntity, GameState, Vec2 } from '../core/types';
import { config, gameStore, useGame, world } from './store';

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
