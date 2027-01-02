// Static world geometry shared by the core (authoritative validation, AI) and
// the client (movement prediction, rendering). No Three.js imports here.
import type { Rect, JobConfig, ZoneConfig } from './config';
import type { Inside, Vec2, ZoneId } from './types';
import { foundryHeight, nextStop } from './foundry';

export interface Circle {
  x: number;
  z: number;
  r: number;
  /** The thing it belongs to. Nothing is in the way until that has been built, or once it is gone. */
  of?: string;
}

export interface Box extends Rect {
  of?: string;
}

export interface DecorTree {
  x: number;
  z: number;
  scale: number;
  /** Border trees sit outside the walkable area and have no collider. */
  border: boolean;
  /** Has heartwood in it. */
  heart?: boolean;
}

// --------------------------------------------------------------------------
// Math helpers

export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);

/** Forward vector for a yaw. yaw 0 faces +z. */
export const forward = (yaw: number): Vec2 => ({ x: Math.sin(yaw), z: Math.cos(yaw) });

export const yawTo = (from: Vec2, to: Vec2) => Math.atan2(to.x - from.x, to.z - from.z);

/** Compass heading of a yaw in degrees, clockwise from north. North is +z and east is -x. */
export const heading = (yaw: number) => (((-yaw * 180) / Math.PI) % 360 + 360) % 360;

export const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

/** The nearest of the eight compass points from one place to another. */
export const direction = (from: Vec2, to: Vec2) => COMPASS[Math.round(heading(yawTo(from, to)) / 45) % 8];

export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** True when `to` lies inside a cone of `coneDeg` degrees centred on `yaw`. */
export function isFacing(from: Vec2, yaw: number, to: Vec2, coneDeg: number): boolean {
  if (dist(from, to) < 0.01) return true;
  return Math.abs(angleDiff(yaw, yawTo(from, to))) <= ((coneDeg / 2) * Math.PI) / 180;
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function distToRect(x: number, z: number, r: Rect) {
  const dx = Math.max(r.minX - x, 0, x - r.maxX);
  const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
  return Math.hypot(dx, dz);
}

/** The point between a and b closest to p. */
function nearestOn({ a, b }: { a: Vec2; b: Vec2 }, p: Vec2): Vec2 {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
  return { x: a.x + dx * t, z: a.z + dz * t };
}

export const moved = (r: Rect, by: Vec2): Rect => ({ minX: r.minX + by.x, maxX: r.maxX + by.x, minZ: r.minZ + by.z, maxZ: r.maxZ + by.z });

export const inRect = (p: Vec2, r: Rect) => p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;

// --------------------------------------------------------------------------

/** How far from its middle a stream has worn the ground down, and how deep the water is. In meters. */
const VALLEY = 3.6;
const BED = 0.3;

export interface Stream {
  /** The middle of it, a point to every meter or so, and how high the water stands there. */
  points: (Vec2 & { level: number })[];
  pond?: Circle;
  /** All of its valley a few points at a time, so that whatever is nowhere near can be passed over quickly. */
  stretches: (Rect & { from: number; to: number })[];
}

const STRETCH = 8;

/** Nothing that belongs to the forest lies beyond this. */
const FAR_SOUTH = -500;
const NOWHERE: Vec2 = { x: 0, z: 0 };
/** The gate can't be walked into. One goes in when it is open. */
const RIFT = 0.45;

export class World {
  readonly zone: ZoneConfig;
  readonly walkable: Rect[];
  readonly circles: Circle[] = [];
  readonly boxes: Box[] = [];
  readonly trees: DecorTree[] = [];
  readonly streams: Stream[];
  /** Things in the camp that are not built yet, by id. */
  missing = new Set<string>();
  /** Nobody has a camp in the forest's clearing yet, so anything may walk into it. */
  wild = false;
  /** Ground that lies level, whatever the hills do. */
  private readonly level: Rect[];

  constructor(zone: ZoneConfig, jobs: JobConfig[] = []) {
    this.zone = zone;
    const { town } = zone;
    this.walkable = [zone.forest, town, town.pass, zone.shop.room, ...zone.lair.interior.rooms, ...zone.mine.interior.rooms];
    const { shift, rooms, columns, basin, nodes: veins } = zone.foundry;
    this.walkable.push(...rooms.map((r) => moved(r, shift)));
    for (const c of columns) this.circles.push({ x: c.x + shift.x, z: c.z + shift.z, r: 0.95 });
    this.circles.push({ x: basin.x + shift.x, z: basin.z + shift.z, r: basin.r });
    this.level = [town, town.pass];

    // The gate opens on a clearing in the forest and a hall in the foundry, which are laid out alike: old trees in the one, and columns in the other.
    for (const by of [NOWHERE, shift]) for (const t of [...town.trees, { ...zone.gate, r: RIFT }]) this.circles.push({ x: t.x + by.x, z: t.z + by.z, r: t.r });
    this.boxes.push(...zone.shop.solid, ...town.solid);
    this.circles.push({ x: zone.shop.gate.x, z: zone.shop.gate.z, r: RIFT });
    for (const s of zone.structures) {
      if (s.structure === 'stash') this.circles.push({ x: s.x, z: s.z, r: 0.75, of: s.id });
      if (s.structure === 'campfire') this.circles.push({ x: s.x, z: s.z, r: 0.9, of: s.id });
      if (s.structure === 'tent') this.circles.push({ x: s.x, z: s.z, r: 1.4, of: s.id });
      if (s.structure === 'map') this.circles.push({ x: s.x, z: s.z, r: 1.0, of: s.id });
    }
    const { interior } = zone.lair;
    this.boxes.push({ ...zone.mine.interior.rockfall.solid, of: 'rockfall' }, zone.mine.interior.foundryDoor.solid);
    this.circles.push({ x: zone.strongbox.x, z: zone.strongbox.z, r: 0.8 });
    this.circles.push({ x: zone.note.x, z: zone.note.z, r: 0.4 });
    for (const b of interior.barricade) this.circles.push({ x: b.x, z: b.z, r: 0.55 });
    for (const p of interior.pillars) this.circles.push({ x: p.x, z: p.z, r: 0.6 });
    // The foot of a slide is shallow enough to walk on.
    for (const p of interior.rubble) this.circles.push({ x: p.x, z: p.z, r: p.look === 'slide' ? p.r * 0.7 : p.r });
    for (const f of interior.braziers) for (const s of [-1, 1]) this.circles.push({ x: f.x + s * f.side, z: f.z, r: 0.4 });
    this.boxes.push({ minX: interior.altar.x - 1, maxX: interior.altar.x + 1, minZ: interior.altar.z - 1.6, maxZ: interior.altar.z + 1.6 });
    const mine = zone.mine.interior;
    for (const p of mine.props) this.circles.push({ x: p.x, z: p.z, r: 0.35 });
    zone.jar.trees.forEach((t, i) => this.circles.push({ x: t.x, z: t.z, r: 0.6, of: `jar-tree-${i}` }));
    this.circles.push(...zone.spiderRocks.solid);
    for (const c of zone.spiderRocks.cocoons) this.circles.push({ x: c.x, z: c.z, r: 0.6 });
    for (const c of mine.cocoons) this.circles.push({ x: c.x, z: c.z, r: c.r });
    for (const c of zone.camps) this.circles.push({ ...c.fire, r: 0.8 }, ...c.tents.map((t) => ({ x: t.x, z: t.z, r: 1.3 })), ...(c.totem ? [{ x: c.totem.x, z: c.totem.z, r: 0.85 }] : []));
    for (const j of jobs) this.circles.push({ x: j.x, z: j.z, r: 0.85 });
    // Gatherable trees and rocks block movement; plants do not.
    for (const n of [...zone.nodes, ...mine.nodes, ...veins.map((n) => ({ ...n, x: n.x + shift.x, z: n.z + shift.z }))]) {
      if (n.type === 'tree') this.circles.push({ x: n.x, z: n.z, r: 0.6 });
      if (n.type === 'rock') this.circles.push({ x: n.x, z: n.z, r: 0.9 });
      if (n.type === 'oreCart') this.circles.push({ x: n.x, z: n.z, r: 1 });
      if (n.type === 'richOre' || n.type === 'darkIron' || n.type === 'ember') this.circles.push({ x: n.x, z: n.z, r: 1.2 });
    }
    this.streams = [];
    for (const { way, pond } of zone.streams) this.streams.push(this.runStream(way, pond));
    this.generateTrees();
  }

  /** Lets the water find its level: below the ground on both sides, and never uphill. */
  private runStream(way: [number, number][], pond?: Circle): Stream {
    const points: Vec2[] = [];
    // A smooth line through all of them
    for (let i = 1; i < way.length; i++) {
      const [a, b, c, d] = [way[i - 2] ?? way[i - 1], way[i - 1], way[i], way[i + 1] ?? way[i]];
      const steps = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 1.1);
      for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
        const t = k / steps;
        const on = (n: 0 | 1) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t);
        points.push({ x: on(0), z: on(1) });
      }
    }
    let level = Infinity;
    const stream = points.map((p) => {
      // As low as the lower bank, and the pond as low as all of its shore
      const inPond = pond && dist(p, pond) < pond.r;
      const [mid, reach] = inPond ? [pond, pond.r + 2.4] : [p, 2.2];
      const round = Array.from({ length: 16 }, (_, k) => this.hillsAt(mid.x + Math.cos((k * Math.PI) / 8) * reach, mid.z + Math.sin((k * Math.PI) / 8) * reach));
      // On a steep fall the ground downhill is no bank.
      const banks = Math.max(Math.min(...round), inPond ? -Infinity : this.hillsAt(p.x, p.z) - 0.5);
      level = Math.min(level - 0.004, Math.min(banks, this.hillsAt(p.x, p.z)) - 0.3);
      return { ...p, level };
    });
    const stretches = [];
    for (let from = 0; from < stream.length - 1; from += STRETCH) {
      const to = Math.min(from + STRETCH, stream.length - 1);
      const some = stream.slice(from, to + 1);
      const [xs, zs] = [some.map((p) => p.x), some.map((p) => p.z)];
      stretches.push({ from, to, minX: Math.min(...xs) - VALLEY, maxX: Math.max(...xs) + VALLEY, minZ: Math.min(...zs) - VALLEY, maxZ: Math.max(...zs) + VALLEY });
    }
    return { points: stream, pond, stretches };
  }

  /** How far it is to the middle of a stream, or to the open water of its pond, and how high the water stands there. Null well away from it. */
  toStream(p: Vec2): { gap: number; level: number } | null {
    let best: { gap: number; level: number } | null = null;
    for (const { points, pond, stretches } of this.streams) {
      const shore = pond ? Math.max(0, dist(p, pond) - pond.r) : Infinity;
      if (shore < VALLEY && (!best || shore < best.gap)) best = { gap: shore, level: points[points.length - 1].level };
      for (const s of stretches) {
        if (!inRect(p, s)) continue;
        for (let i = s.from; i < s.to; i++) {
          const a = points[i];
          const b = points[i + 1];
          const at = nearestOn({ a, b }, p);
          const gap = dist(at, p);
          if (gap < VALLEY && (!best || gap < best.gap)) best = { gap, level: a.level + (b.level - a.level) * (dist(a, at) / dist(a, b)) };
        }
      }
    }
    return best;
  }

  /** The middle of a stream, or somewhere on a pond well out from the shore. */
  private isOpenWater(p: Vec2) {
    return (this.toStream(p)?.gap ?? 9) < 0.35 && !this.streams.some(({ pond }) => pond && dist(p, pond) > pond.r - 0.8 && dist(p, pond) < pond.r + 0.8);
  }

  /** How far it is to the water's edge, and less than nothing in it. */
  toWater(p: Vec2): number {
    let gap = Infinity;
    for (const { points, pond } of this.streams) {
      if (pond) gap = Math.min(gap, dist(p, pond) - pond.r);
      for (const q of points) gap = Math.min(gap, dist(p, q) - 1.1);
    }
    return gap;
  }

  /** The same for the basin of molten metal. */
  toLava(p: Vec2): number {
    const { shift, basin } = this.zone.foundry;
    return Math.hypot(p.x - basin.x - shift.x, p.z - basin.z - shift.z) - basin.r;
  }

  /** Where to make for on the way to somewhere: straight there, except in the foundry, which goes round and down. */
  wayTo(from: Vec2, to: Vec2): Vec2 {
    if (this.zoneAt(from) !== 'foundry' || this.zoneAt(to) !== 'foundry') return to;
    const { shift } = this.zone.foundry;
    const next = nextStop({ x: from.x - shift.x, z: from.z - shift.z }, { x: to.x - shift.x, z: to.z - shift.z }, this.zone.foundry);
    return { x: next.x + shift.x, z: next.z + shift.z };
  }

  /** Whether one is on a floor well above or below the other, where neither would take any notice. */
  storeysApart(a: Vec2, b: Vec2): boolean {
    return this.zoneAt(a) === 'foundry' && Math.abs(this.heightAt(a.x, a.z) - this.heightAt(b.x, b.z)) > 2.5;
  }

  /** Where a float lands that is cast from here, between `near` and `far` out: in the `ripples` if they are in reach, else ahead, else wherever there is water. */
  floatFrom(p: Vec2, yaw: number, [near, far]: number[], ripples: Vec2[]): Vec2 | null {
    const open = this.zoneAt(p) === 'foundry' ? (at: Vec2) => this.toLava(at) < -1 : (at: Vec2) => this.isOpenWater(at);
    const there = ripples.filter((r) => dist(r, p) <= far + 1).sort((a, b) => dist(a, p) - dist(b, p))[0];
    if (there) return { ...there };
    for (let turn = 0; turn <= Math.PI; turn += Math.PI / 12) {
      for (const side of turn ? [1, -1] : [1]) {
        const f = forward(yaw + turn * side);
        for (let out = (near + far) / 2; out <= far; out += 0.25) if (open({ x: p.x + f.x * out, z: p.z + f.z * out })) return { x: p.x + f.x * out, z: p.z + f.z * out };
        for (let out = (near + far) / 2; out >= near; out -= 0.25) if (open({ x: p.x + f.x * out, z: p.z + f.z * out })) return { x: p.x + f.x * out, z: p.z + f.z * out };
      }
    }
    return null;
  }

  /** Where the water ripples at this time. The same everywhere for everyone, so nobody has to be told. */
  ripplesAt(now: number, { count, moveSeconds }: { count: number; moveSeconds: number }): Vec2[] {
    const spots = (this.rippling ??= this.streams.flatMap(({ points, pond }) => [
      // Quiet water that can be walked up to, and a few places around the pond
      ...points.filter((p, i) => i % 3 === 0 && points[i + 1] && p.level - points[i + 1].level < 0.06 && this.walkable.some((r) => inRect(p, r)) && this.isOpenWater(p) && !(pond && dist(p, pond) < pond.r + 1)),
      ...(pond ? [0, 1, 2, 3, 4].map((k) => ({ x: pond.x + Math.cos(k * 1.26) * pond.r * 0.5, z: pond.z + Math.sin(k * 1.26) * pond.r * 0.5 })) : []),
    ]).map(({ x, z }) => ({ x, z })));
    const rand = mulberry32(Math.floor(now / 1000 / moveSeconds));
    const left = [...spots];
    return Array.from({ length: Math.min(count, left.length) }, () => left.splice(Math.floor(rand() * left.length), 1)[0]);
  }
  private rippling?: Vec2[];

  private generateTrees() {
    const { decor, forest, spiderRocks } = this.zone;
    const rand = mulberry32(decor.seed);
    const keepClear: Circle[] = [
      ...decor.clearings,
      // Redcaps grow at the foot of a tree.
      ...this.zone.nodes.filter((n) => n.type !== 'redcap' && !(n.type === 'rock' && dist(n, spiderRocks) < spiderRocks.r)).map((n) => ({ x: n.x, z: n.z, r: 4 })),
      ...this.zone.packs.flatMap((p) => p.wolves.map((w) => ({ x: w.x, z: w.z, r: 5 }))),
      ...this.zone.areas.filter((a) => a.clear !== false).map((a) => ({ x: a.x, z: a.z, r: 3 })),
      { x: this.zone.ridge.x, z: this.zone.ridge.z, r: 8 },
    ];
    const { camps, town } = this.zone;
    const cleared = [spiderRocks, ...camps.flatMap((c) => c.clearings)];
    const spots: Vec2[] = [];
    let attempts = 0;
    let placed = 0;
    while (placed < decor.treeCount && attempts < decor.treeCount * 20) {
      attempts++;
      const x = forest.minX + 3 + rand() * (forest.maxX - forest.minX - 6);
      const z = forest.minZ + 3 + rand() * (forest.maxZ - forest.minZ - 6);
      if (Math.abs(x) < 6 && z < 24) continue; // the track out of camp
      if (keepClear.some((c) => Math.hypot(c.x - x, c.z - z) < c.r)) continue;
      if (spots.some((t) => Math.hypot(t.x - x, t.z - z) < 3.2)) continue;
      const scale = 0.8 + rand() * 0.6;
      spots.push({ x, z });
      placed++;
      // Dropped only now, so clearing ground here leaves every other tree where it was.
      if (cleared.some((c) => Math.hypot(c.x - x, c.z - z) < c.r) || (this.toStream({ x, z })?.gap ?? 9) < 3) continue;
      this.trees.push({ x, z, scale, border: false });
      this.circles.push({ x, z, r: decor.treeRadius * scale });
    }
    // The best of the old pines, well spread out, wherever there is a big one
    const hearts: DecorTree[] = [];
    const { heartPines } = decor;
    for (const t of [...this.trees].sort((a, b) => b.scale - a.scale)) {
      if (hearts.length >= heartPines.count) break;
      if (t.z < heartPines.minZ || hearts.some((o) => dist(o, t) < heartPines.apart)) continue;
      t.heart = true;
      hearts.push(t);
    }
    // Dense border rows frame the forest and the town.
    const s = decor.borderTreeSpacing;
    const border = (x: number, z: number, deep = 3) => {
      for (let row = 0; row < deep; row++) {
        const jx = (rand() - 0.5) * 2.5;
        const jz = (rand() - 0.5) * 2.5;
        const scale = 0.9 + rand() * 0.7;
        if ((this.toStream({ x: x + jx, z: z + jz })?.gap ?? 9) < 2.6) continue;
        this.trees.push({ x: x + jx, z: z + jz, scale, border: true });
      }
    };
    for (let x = forest.minX - 4; x <= forest.maxX + 4; x += s) {
      border(x, forest.maxZ + 3 + rand() * 6);
      if (x < town.pass.minX - 2 || x > town.pass.maxX + 2) border(x, forest.minZ - 3 - rand() * 4, 2);
    }
    for (let z = forest.minZ - 10; z <= forest.maxZ + 4; z += s) {
      border(forest.minX - 3 - rand() * 6, z);
      border(forest.maxX + 3 + rand() * 6, z);
    }
    // Close in round the camp
    for (let z = town.minZ - 2; z <= town.maxZ + 2; z += s) {
      border(town.minX - 2.5 - rand() * 4, z);
      border(town.maxX + 2.5 + rand() * 4, z);
    }
    for (let x = town.minX - 6; x <= town.maxX + 6; x += s) border(x, town.minZ - 2.5 - rand() * 5);
    // And a few deep all the way round that, so that there is no seeing out
    for (let i = 0; i < 90; i++) {
      const [x, z] = [(rand() - 0.5) * 110, town.minZ + 30 - rand() * 75];
      if (distToRect(x, z, town) > 9 && z < this.zone.forest.minZ - 8) border(x, z, 1);
    }
  }

  /** Gentle rolling terrain, flat in camp, rising past the edges of what can be walked. */
  heightAt(x: number, z: number): number {
    if (this.inside({ x, z })) return 0;
    if (z < FAR_SOUTH) {
      const { shift } = this.zone.foundry;
      return foundryHeight({ x: x - shift.x, z: z - shift.z }, this.zone.foundry);
    }
    const hills = this.hillsAt(x, z) + this.craterAt(x, z);
    const s = this.toStream({ x, z });
    return s ? Math.min(hills, s.level - BED + (hills - s.level + BED) * smoothstep(0.7, VALLEY, s.gap)) : hills;
  }

  /** A dish with a low rim. */
  private craterAt(x: number, z: number): number {
    for (const { crater: c } of this.zone.camps) {
      if (!c) continue;
      const t = Math.hypot(x - c.x, z - c.z) / c.r;
      if (t < 1.5) return 0.16 * smoothstep(0.5, 1, t) * (1 - smoothstep(1, 1.5, t)) - 0.6 * (1 - smoothstep(0.1, 1, t));
    }
    return 0;
  }

  private hillsAt(x: number, z: number): number {
    let h =
      1.4 * Math.sin(x * 0.045 + 1) * Math.cos(z * 0.038) +
      0.7 * Math.sin((x + z) * 0.07) +
      0.3 * Math.sin(x * 0.16 - z * 0.13);
    // Asked many times a frame, and for every point of the ground as the game loads, so it makes no lists.
    let dOut = Infinity;
    for (const r of this.level) dOut = Math.min(dOut, distToRect(x, z, r));
    h *= smoothstep(0, 14, dOut);
    const c = this.zone.camp;
    const dCamp = Math.hypot(x - c.x, z - c.z);
    h = h * (0.4 + 0.6 * smoothstep(c.radius * 0.5, c.radius * 1.2, dCamp));
    let outside = dOut;
    for (const r of this.walkable) outside = Math.min(outside, distToRect(x, z, r));
    if (outside > 1) h += (outside - 1) * 0.55 + Math.sin(x * 0.3) * Math.cos(z * 0.27) * Math.min(outside * 0.2, 1.5);
    return h;
  }

  /** Whether nothing comes here that means any harm. In the forest that takes a camp. */
  isSafe(p: Vec2): boolean {
    return this.inTown(p) && !(this.wild && !this.inside(p) && this.zoneAt(p) === 'thornwood');
  }

  /** The shop, the clearing, and the open ground before the woods. */
  inTown(p: Vec2): boolean {
    const inside = this.inside(p);
    if (inside) return inside === 'shop';
    return this.zoneAt(p) === 'foundry' ? this.inClearing(p) : p.z < this.zone.forest.minZ;
  }

  /** Whether this is in the clearing round the gate, or as near it in the foundry's hall. */
  inClearing(p: Vec2): boolean {
    const by = this.shiftAt(p);
    return inRect({ x: p.x - by.x, z: p.z - by.z }, this.zone.town);
  }

  /** Whether this is in your camp, in the forest's clearing. */
  inCamp(p: Vec2): boolean {
    return !this.inside(p) && this.zoneAt(p) === 'thornwood' && this.inClearing(p);
  }

  /** Which of the places the mage's gate goes to this is in. The shop counts with the forest. */
  zoneAt(p: Vec2): ZoneId {
    return p.z < FAR_SOUTH ? 'foundry' : 'thornwood';
  }

  /** How far the clearing there is from where the config has it. */
  shiftOf(zone: ZoneId): Vec2 {
    return zone === 'foundry' ? this.zone.foundry.shift : NOWHERE;
  }

  shiftAt = (p: Vec2) => this.shiftOf(this.zoneAt(p));

  /** Which place with a roof over it this is in, if any. The lair's rooms lie well west of anything else, the mine's well east, and the shop well north. */
  inside(p: Vec2): Inside | null {
    return p.x > 200 ? 'lair' : p.x < -200 ? 'mine' : p.z > 400 ? 'shop' : null;
  }

  /** The same, for only the dark ones under the ground. */
  below(p: Vec2): Exclude<Inside, 'shop'> | null {
    const at = this.inside(p);
    return at === 'shop' ? null : at;
  }

  /** Whether this is in the mage's shop. */
  inShop(p: Vec2): boolean {
    return this.inside(p) === 'shop';
  }

  /** Whether an arrow can fly from one point to another without a wall in between. Woods are open enough. */
  clearShot(a: Vec2, b: Vec2): boolean {
    if (!this.below(a)) return true;
    const steps = Math.ceil(dist(a, b) / 0.5);
    for (let i = 1; i < steps; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / steps, z: a.z + ((b.z - a.z) * i) / steps };
      if (!this.walkable.some((r) => inRect(p, r))) return false;
    }
    return true;
  }

  inForest(p: Vec2): boolean {
    return inRect(p, this.zone.forest);
  }

  /** Whether this is somewhere one could be, were nothing standing there. */
  canWalk(p: Vec2): boolean {
    return dist(this.clampWalkable(p), p) < 0.01;
  }

  /** Clamp a point onto the walkable area (camp, forest, and the open ground between). */
  clampWalkable(p: Vec2): Vec2 {
    if (this.walkable.some((r) => inRect(p, r))) return p;
    let best = p;
    let bestD = Infinity;
    for (const r of this.walkable) {
      const c = { x: Math.min(r.maxX, Math.max(r.minX, p.x)), z: Math.min(r.maxZ, Math.max(r.minZ, p.z)) };
      const d = dist(c, p);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  /**
   * Push a circle of `radius` at `p` out of every static collider (and any
   * extra dynamic circles), then clamp to walkable space.
   */
  resolve(p: Vec2, radius: number, extra: Circle[] = []): Vec2 {
    let x = p.x;
    let z = p.z;
    for (let iter = 0; iter < 3; iter++) {
      for (const list of [this.circles, extra]) {
        for (const c of list) {
          if (c.of && this.missing.has(c.of)) continue;
          const dx = x - c.x;
          const dz = z - c.z;
          const min = c.r + radius;
          if (Math.abs(dx) > min || Math.abs(dz) > min) continue;
          const d = Math.hypot(dx, dz);
          if (d >= min) continue;
          if (d < 1e-4) {
            x += min;
            continue;
          }
          x = c.x + (dx / d) * min;
          z = c.z + (dz / d) * min;
        }
      }
      for (const b of this.boxes) {
        if (b.of && this.missing.has(b.of)) continue;
        const cx = Math.min(b.maxX, Math.max(b.minX, x));
        const cz = Math.min(b.maxZ, Math.max(b.minZ, z));
        const dx = x - cx;
        const dz = z - cz;
        const d = Math.hypot(dx, dz);
        if (d >= radius) continue;
        if (d < 1e-4) {
          // Centre inside the box: push out along the shortest axis.
          const opts = [
            { x: b.minX - radius, z, d: x - b.minX },
            { x: b.maxX + radius, z, d: b.maxX - x },
            { x, z: b.minZ - radius, d: z - b.minZ },
            { x, z: b.maxZ + radius, d: b.maxZ - z },
          ].sort((a, c) => a.d - c.d);
          x = opts[0].x;
          z = opts[0].z;
          continue;
        }
        x = cx + (dx / d) * radius;
        z = cz + (dz / d) * radius;
      }
      const c = this.clampWalkable({ x, z });
      x = c.x;
      z = c.z;
    }
    return { x, z };
  }

  /** Name of the closest named area, to say where something is. */
  nearestAreaName(p: Vec2): string {
    const { lair, mine, foundry, areas } = this.zone;
    const below = this.below(p);
    if (this.inShop(p)) return this.zone.shop.name;
    if (below) return below === 'lair' ? lair.name : `the tunnels of ${mine.name}`;
    if (this.zoneAt(p) === 'foundry') return foundry.name;
    let best = areas[0];
    for (const a of areas) if (dist(a, p) < dist(best, p)) best = a;
    if (this.inTown(p)) return this.zone.town.name;
    return best.name;
  }
}
