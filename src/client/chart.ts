// The map of the Reach. Walking lifts the haze from it. Once Anna has reason to be grateful she inks in what is
// there: the names of places, and what is to be had at them. Shared by the map (M) and the one on her table.
import type { GameState } from '../core/types';
import { config } from './store';

type Chart = GameState['map'];
const { zone } = config;
const f = zone.forest;

/** Whether Anna has put names on the player's own map. */
export const isMapped = (s: Pick<GameState, 'told'>) => s.told.includes(config.zone.crypt.escort.home);

export const isExplored = (map: Chart, x: number, z: number) => map.explored[Math.floor((z - f.minZ) / map.cellSize) * map.cols + Math.floor((x - f.minX) / map.cellSize)] === 1;

/** Every place that has a name. */
export const PLACES: { name: string; x: number; z: number }[] = [...zone.areas, { x: zone.crypt.door.x, z: zone.crypt.door.z, name: zone.crypt.name }];

/** What is worth going back for, or worth keeping away from. */
export const FINDS = [
  { kind: 'ore', label: 'Iron ore', color: '#c9c2b8', at: zone.nodes.filter((n) => n.type === 'rock' || n.type === 'richOre') },
  { kind: 'herb', label: 'Herbs', color: '#a6e07a', at: zone.nodes.filter((n) => n.type === 'herb') },
  { kind: 'wolf', label: 'Wolves', color: '#ff9a7a', at: zone.packs.map((p) => ({ x: p.wolves.reduce((n, w) => n + w.x, 0) / p.wolves.length, z: p.wolves.reduce((n, w) => n + w.z, 0) / p.wolves.length })) },
] as const;

/** How much of the forest has been walked, from 0 to 1. */
export const charted = (map: Chart) => map.explored.reduce((n, v) => n + v, 0) / map.explored.length;
