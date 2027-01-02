// The map of the Reach. Walking lifts the haze from it, and marks what is there: the names of places, and what is to be
// had at them. Shared by the map (M) and the one on the table in the shop.
import type { PictureId } from './scrap';
import { useMemo } from 'react';
import type { BagEntity, GameState, Material, PlayerEntity, Vec2, Wares } from '../core/types';
import { stockOf } from '../core/interact';
import { GREAT, stageOf } from '../core/story';
import { direction, dist } from '../core/world';
import { config, gameStore, localPlayer, useGame, world } from './store';

type Chart = GameState['map'];
const { zone } = config;
const f = zone.forest;

export const isExplored = (map: Chart, x: number, z: number) => map.explored[Math.floor((z - f.minZ) / map.cellSize) * map.cols + Math.floor((x - f.minX) / map.cellSize)] === 1;

/** Every place that has a name. */
export const PLACES: { name: string; x: number; z: number }[] = zone.areas;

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
export const whereabouts = (pos: Vec2) => `${world.below(pos) || world.zoneAt(pos) === 'foundry' ? 'in' : 'by'} ${world.nearestAreaName(pos)}`;

/** Where the story goes next. */
export interface Goal {
  at: Vec2;
  /** What to do there, and how far off it is once that is known: "north-west, 90 m". */
  title: string;
  step: string;
  /** How that is done, while there is still something to learn: with a mouse and keyboard, and by touch. */
  tip?: [mouse: string, touch: string];
  /** Close enough to find it without being told (meters). */
  near: number;
  /** Something to work out, so nothing points to it. */
  unsaid?: boolean;
  /** Something a goblin drew, to look at again. */
  note?: PictureId;
}

/** The first day: a little of everything there is to do, one thing at a time. The ore and the two cold machines are the end of it. */
function lesson(s: GameState, p: PlayerEntity): Goal | null {
  const { rack, 'shop-gate': gate, jar, lathe, stitcher, campfire } = s.entities;
  const title = LESSON;
  const has = (m: Material) => stockOf(s, p, m);
  if (!s.flags.tools) return { at: rack.pos, title, step: 'Take the axe and the pickaxe from the rack by the fire', near: 3, tip: ['Walk with W A S D. Hold the right mouse button and move the mouse to look around. E uses what is in front of you.', 'Walk with the stick, and drag anywhere else to look around. The round button uses what is in front of you.'] };
  if (!s.flags.campUp && world.inShop(p.pos)) return { at: gate.pos, title, step: 'Go through the gate to the Thornwood', near: 2.5 };
  if (!s.flags.campUp) {
    const { trees, wolves } = zone.jar;
    const alive = wolves.map((_, i) => s.entities[`jar-wolf-${i}`]).filter((e) => e?.type === 'enemy' && e.state !== 'dead');
    const standing = trees.map((_, i) => s.entities[`jar-tree-${i}`]).filter((e) => e?.type === 'node' && !e.readyAt);
    if (alive.length) return { at: nearest(p.pos, alive.map((e) => e.pos)), title, step: `Kill the wolves in the clearing. ${wolves.length - alive.length}/${wolves.length}`, near: 6, tip: WOLVES };
    if (standing.length) return { at: nearest(p.pos, standing.map((e) => e.pos)), title, step: `Chop down the young pines, to make room for your camp. ${trees.length - standing.length}/${trees.length}`, near: 4, tip: PINES };
    return { at: jar.pos, title, step: 'Open the jar in the ring of light', near: 3, tip: ['Stand in the ring and press E.', 'Stand in the ring and tap the button.'] };
  }
  const need = (w: Wares, at: 'lathe' | 'stitcher') => Object.entries(config.shops[at].makes.find((x) => x.output === w)!.input)[0] as [Material, number];
  if (!p.made.includes('woodenHandle')) {
    const [, n] = need('woodenHandle', 'lathe');
    if (has('wood') < n) return { at: nearest(p.pos, zone.nodes.filter((x) => x.type === 'tree')), title, step: `Chop down a young pine. Wood ${has('wood')}/${n}`, near: 6, tip: PINES };
    return { at: lathe.pos, title, step: 'Make a Wooden Handle at the Auto-lathe', near: 4, tip: TAGS };
  }
  if (!p.made.includes('wolfhideJerkin')) {
    const [, n] = need('wolfhideJerkin', 'stitcher');
    if (has('pelt') < n) return { at: nearest(p.pos, FINDS.find((x) => x.kind === 'wolf')!.at), title, step: `Hunt wolves. Pelts ${has('pelt')}/${n}`, near: 18, tip: ['Press E on a dead wolf to take its pelt, and come home to heal.', 'Tap a dead wolf to take its pelt, and come home to heal.'] };
    return { at: stitcher.pos, title, step: 'Make a Wolfhide Jerkin at the Stitcher', near: 4, tip: ['You put it on as soon as it is made.', 'You put it on as soon as it is made.'] };
  }
  if (!s.flags.cooked) {
    if (!has('meat')) return { at: nearest(p.pos, FINDS.find((x) => x.kind === 'wolf')!.at), title, step: 'Bring home some wolf meat', near: 18 };
    return { at: campfire.pos, title, step: 'Roast your wolf meat in the Cookpot', near: 4, tip: ['Then click it in your bag to eat it. It makes you tougher for a good while.', 'Then tap it in your bag to eat it. It makes you tougher for a good while.'] };
  }
  return null;
}
const LESSON = 'Finding Your Feet';
const WOLVES: [string, string] = ['Tab picks the nearest enemy. 1 strikes, 2 slows it down. Press E on a dead wolf to take its pelt.', 'Tap a wolf to pick it, and use the buttons to strike. Tap it once it is dead to take its pelt.'];
const PINES: [string, string] = ['Press E beside a small tree, and stand still while you work. The big old ones need a better axe.', 'Tap the button beside a small tree, and stand still while you work. The big old ones need a better axe.'];
const TAGS: [string, string] = ['The tag on each machine says what it takes and what it makes. It can use what is in your bag and in your chest.', 'The tag on each machine says what it takes and what it makes. It can use what is in your bag and in your chest.'];
const SPIDERS: [string, string] = ['Spiders live here. Go in slowly, so that they come one at a time. 3 stops an attack with a gold bar.', 'Spiders live here. Go in slowly, so that they come one at a time.'];
const nearest = (from: Vec2, all: readonly Vec2[]) => all.reduce((a, b) => (dist(b, from) < dist(a, from) ? b : a));

export function goalOf(s: GameState): Goal | null {
  const g = nextOf(s);
  return g && !g.note && s.flags.drawing ? { ...g, note: 'drawing' } : g;
}

function nextOf(s: GameState): Goal | null {
  const p = localPlayer(s);
  if (!p) return null;
  const first = s.flags.taught ? null : lesson(s, p);
  if (first) return first;
  const stage = stageOf(s, p);
  const title = s.flags.taught ? 'A Light in the Dark' : LESSON;
  const costOf = (id: string) => zone.structures.find((x) => x.id === id)!.build!.cost;
  const lacks = (needs: Partial<Record<Material, number>>, where: Partial<Record<Material, string>>) =>
    (Object.entries(needs) as [Material, number][]).flatMap(([m, n]) => (stockOf(s, p, m) < n ? [`${m === 'ore' ? 'Ore' : 'Wood'} ${stockOf(s, p, m)}/${n}, ${where[m]}`] : [])).join('. ');
  // The ore is on the way to being able to face the goblins, so that comes first. Whoever goes to them first is not stopped.
  if (stage === 'frame') {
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
    if (stockOf(s, p, 'ore') < needs.ore) return { at: zone.spiderRocks, title, step: short, near: 14, tip: s.flags.taught ? undefined : SPIDERS };
    if (short) return { at: smelter.pos, title, step: short, near: Infinity };
    if (toBuild(smelter)) return { at: smelter.pos, title, step: 'Feed the Smelter its first ore, to wake it', near: 4 };
    if (left) return { at: smelter.pos, title, step: 'Put your ore in the Smelter', near: 4 };
    if (have < ingots) return { at: smelter.pos, title, step: have + ready.ironIngot >= ingots ? 'Collect your ingots from the Smelter' : 'The Smelter is working on your ingots', near: 4 };
    return { at: forge.pos, title, step: toBuild(forge) ? 'Feed the Auto-forge some iron, to wake it' : 'Make a Lantern Frame at the Auto-forge', near: 4 };
  }
  if (stage === 'lens') {
    const { scoutNote } = s.flags;
    const mine = zone.camps.find((c) => c.id === 'mine')!;
    if (p.bag.some((x) => x?.item === 'mineKey')) return { at: s.entities.strongbox.pos, title, step: 'Open the strongbox with Skarn’s key', near: 4 };
    // The scouts are only there to show where to go. Whoever finds the mine first has no need of them.
    if (dist(p.pos, mine) > 30)
      return scoutNote ? { at: mine, title, step: 'Find where the goblins took the artificer’s lens', near: Infinity, unsaid: true, note: 'note' } : { at: zone.camps[0], title, step: 'The goblins have the artificer’s lens. Start with the scouts in their clearing', near: 16 };
    return { at: mine, title, step: 'Take the key to the strongbox from Skarn, outside the old mine', near: 16, note: scoutNote ? 'note' : undefined };
  }
  if (stage === 'lantern') return { at: s.entities.forge.pos, title, step: 'Make the Everburning Lantern at the Auto-forge', near: 4 };
  const mine = 'The Old Mine';
  if (stage === 'lair') return { at: zone.mine.door, title: mine, step: world.below(p.pos) ? 'Find the altar the goblins built, in their lair off the side of the mine' : 'Go down into the dark with your lantern', near: 6 };
  if (stage === 'hook') {
    const { forge } = s.entities;
    const rope = stockOf(s, p, 'silkRope');
    const { silk } = config.shops.stitcher.makes.find((w) => w.output === 'silkRope')!.input;
    const ingots = config.shops.forge.makes.find((w) => w.output === 'grapplingHook')!.input.darkIronIngot!;
    if (!rope && stockOf(s, p, 'silk') < silk!) return { at: zone.spiderRocks, title: mine, step: `Silk ${stockOf(s, p, 'silk')}/${silk}, from spiders, for a rope`, near: 14 };
    if (!rope) return { at: s.entities.stitcher.pos, title: mine, step: 'Spin a Silk Rope at the Stitcher', near: 4 };
    if (stockOf(s, p, 'darkIronIngot') < ingots) return { at: s.entities.smelter.pos, title: mine, step: 'Smelt your dark iron', near: 4 };
    return { at: forge.pos, title: mine, step: 'Make a Grappling Hook at the Auto-forge', near: 4 };
  }
  if (stage === 'heart') {
    const { forge, smelter } = s.entities;
    const { input } = config.shops.forge.tiers![s.forgeTier];
    const great = 'The Great Forge';
    // It has to be as good as it gets without one first.
    if (s.forgeTier < GREAT - 1) return { at: forge.pos, title: great, step: `The heart goes in the Auto-forge, once that is tier ${GREAT - 1}`, near: 4 };
    const short = (Object.entries(input) as [Material, number][]).filter(([m, n]) => stockOf(s, p, m) < n).map(([m, n]) => `${m === 'emberIngot' ? 'Ember' : 'Dark iron'} ingots ${stockOf(s, p, m)}/${n}`);
    return short.length ? { at: smelter.pos, title: great, step: short.join('. '), near: 4 } : { at: forge.pos, title: great, step: 'Put the foundry’s heart in the Auto-forge', near: 4 };
  }
  if (stage === 'chasm') return { at: zone.mine.door, title: mine, step: 'Cross the chasm in the mine, and see what is on the other side', near: 6 };
  return null;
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
