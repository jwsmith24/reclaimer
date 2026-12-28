// Static world geometry shared by the core (authoritative validation, AI) and
// the client (movement prediction, rendering). No Three.js imports here.
import type { Rect, JobConfig, ZoneConfig } from './config';
import { onWagon } from './road';
import type { Below, Vec2 } from './types';

export interface Circle {
  x: number;
  z: number;
  r: number;
}

export interface Box extends Rect {}

export interface DecorTree {
  x: number;
  z: number;
  scale: number;
  /** Border trees sit outside the walkable area and have no collider. */
  border: boolean;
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

export const inRect = (p: Vec2, r: Rect) => p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;

// --------------------------------------------------------------------------

/** How far from its middle a stream has worn the ground down, and how deep the water is. In meters. */
const VALLEY = 3.6;
const BED = 0.3;
/** Of a house, along its front and from front to back. */
const HOUSE = { w: 6.6, d: 5.2 };

export interface Stream {
  /** The middle of it, a point to every meter or so, and how high the water stands there. */
  points: (Vec2 & { level: number })[];
  pond?: Circle;
  /** All of its valley a few points at a time, so that whatever is nowhere near can be passed over quickly. */
  stretches: (Rect & { from: number; to: number })[];
}

const STRETCH = 8;

export class World {
  readonly zone: ZoneConfig;
  readonly walkable: Rect[];
  readonly circles: Circle[] = [];
  /** Those who live in town, who take up room too. */
  people: Circle[] = [];
  readonly boxes: Box[] = [];
  readonly trees: DecorTree[] = [];
  readonly streams: Stream[];
  /** Ground that lies level, whatever the hills do. */
  private readonly level: Rect[];

  constructor(zone: ZoneConfig, jobs: JobConfig[] = []) {
    this.zone = zone;
    const { town, road } = zone;
    this.walkable = [zone.forest, town, town.pass, ...zone.crypt.interior.rooms, ...zone.mine.interior.rooms];
    this.level = [town, town.pass, town.hollow, road.level];

    // Structures get small colliders so the player walks around them.
    for (const s of zone.structures) {
      if (s.structure === 'stash') this.circles.push({ x: s.x, z: s.z, r: 0.9 });
      if (s.structure === 'board') this.circles.push({ x: s.x, z: s.z, r: 0.8 });
      if (s.structure === 'campfire') this.circles.push({ x: s.x, z: s.z, r: 1.0 });
    }
    const { bank, interior } = zone.crypt;
    this.boxes.push(...bank);
    this.circles.push({ x: zone.strongbox.x, z: zone.strongbox.z, r: 0.8 });
    for (const p of interior.pillars) this.circles.push({ x: p.x, z: p.z, r: 0.6 });
    // The foot of a slide is shallow enough to walk on.
    for (const p of interior.rubble) this.circles.push({ x: p.x, z: p.z, r: p.look === 'slide' ? p.r * 0.7 : p.r });
    for (const f of interior.braziers) for (const s of [-1, 1]) this.circles.push({ x: f.x + s * f.side, z: f.z, r: 0.4 });
    this.boxes.push({ minX: interior.tomb.x - 1, maxX: interior.tomb.x + 1, minZ: interior.tomb.z - 1.6, maxZ: interior.tomb.z + 1.6 });
    this.circles.push({ x: zone.hunter.x, z: zone.hunter.z, r: 0.7 });
    const mine = zone.mine.interior;
    for (const p of mine.props) this.circles.push({ x: p.x, z: p.z, r: 0.35 });
    for (const c of mine.cocoons) this.circles.push({ x: c.x, z: c.z, r: c.r });
    this.circles.push(...zone.mill.solid, ...town.trees, { ...town.well, r: 1.1 }, { ...zone.mill.wheel, r: 1.1 });
    for (const c of zone.camps) this.circles.push({ ...c.fire, r: 0.8 }, ...c.tents.map((t) => ({ x: t.x, z: t.z, r: 1.3 })));
    this.boxes.push(...town.solid);
    for (const h of town.houses) {
      const [w, d] = Math.abs(Math.sin(h.yaw)) > 0.7 ? [HOUSE.d, HOUSE.w] : [HOUSE.w, HOUSE.d];
      this.boxes.push({ minX: h.x - w / 2, maxX: h.x + w / 2, minZ: h.z - d / 2, maxZ: h.z + d / 2 });
    }
    // The wagon that brought the player, and its mules
    for (const ahead of [-1.1, 0, 1.1, 3.4, 4.6]) this.circles.push({ ...onWagon(road, { x: road.stop, z: road.z }, { x: 0, z: ahead }), r: 0.95 });
    for (const j of jobs) this.circles.push({ x: j.x, z: j.z, r: 0.85 });
    // Gatherable trees and rocks block movement; herbs do not.
    for (const n of [...zone.nodes, ...mine.nodes]) {
      if (n.type === 'tree') this.circles.push({ x: n.x, z: n.z, r: 0.6 });
      if (n.type === 'rock') this.circles.push({ x: n.x, z: n.z, r: 0.9 });
      if (n.type === 'richOre') this.circles.push({ x: n.x, z: n.z, r: 1.2 });
    }
    this.streams = [];
    for (const { way, pond } of zone.streams) this.streams.push(this.runStream(way, pond));
    this.generateTrees();
    this.lineRoad();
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

  private generateTrees() {
    const { decor, forest } = this.zone;
    const rand = mulberry32(decor.seed);
    const keepClear: Circle[] = [
      ...decor.clearings,
      ...this.zone.nodes.map((n) => ({ x: n.x, z: n.z, r: 4 })),
      ...this.zone.packs.flatMap((p) => p.wolves.map((w) => ({ x: w.x, z: w.z, r: 5 }))),
      ...this.zone.areas.filter((a) => a.clear !== false).map((a) => ({ x: a.x, z: a.z, r: 3 })),
      { x: this.zone.ridge.x, z: this.zone.ridge.z, r: 8 },
    ];
    const { hunter, camps, crypt, town } = this.zone;
    const cleared = [...crypt.clearings, ...camps.flatMap((c) => c.clearings), { x: hunter.x, z: hunter.z, r: hunter.clear }];
    const spots: Vec2[] = [];
    let attempts = 0;
    let placed = 0;
    while (placed < decor.treeCount && attempts < decor.treeCount * 20) {
      attempts++;
      const x = forest.minX + 3 + rand() * (forest.maxX - forest.minX - 6);
      const z = forest.minZ + 3 + rand() * (forest.maxZ - forest.minZ - 6);
      if (Math.abs(x) < 6 && z < 24) continue; // the track out of town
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
    // Behind the houses, but for the road and the way the stream goes
    const { level } = this.zone.road;
    for (let z = town.minZ - 6; z <= town.maxZ + 4; z += s) {
      if (z > level.minZ - 3 && z < level.maxZ + 3) continue;
      border(town.minX - 3 - rand() * 7, z);
      border(town.maxX + 3 + rand() * 7, z);
    }
    for (let x = town.minX - 6; x <= town.maxX + 6; x += s) if (x < town.hollow.minX || x > town.hollow.maxX) border(x, town.minZ - 3 - rand() * 7);
  }

  /** The woods along the road, out of town both ways. They come after all the others, which are known by their number. */
  private lineRoad() {
    const { town, road } = this.zone;
    const { trees, z } = road;
    const rand = mulberry32(trees.seed);
    const spots: Vec2[] = [];
    for (let i = 0; i < trees.count * 8 && spots.length < trees.count; i++) {
      const out = 4 + rand() * 90;
      const p = { x: rand() < 0.5 ? town.minX - out : town.maxX + out, z: z + (rand() - 0.5) * 70 };
      const scale = 0.85 + rand() * 0.75;
      if (Math.abs(p.z - z) < trees.openHalfWidth + rand() * 3.5 || spots.some((t) => dist(t, p) < 3.4) || (this.toStream(p)?.gap ?? 9) < 2.6) continue;
      spots.push(p);
      this.trees.push({ ...p, scale, border: true });
    }
  }

  /** Where feet go: on the ground, or on the bridge over it. */
  heightAt(x: number, z: number): number {
    const { bridge: b } = this.zone.town;
    const across = Math.abs(x - b.x) / b.halfLength;
    return across < 1 && Math.abs(z - b.z) < b.halfWidth ? 0.1 + 0.16 * (1 - across * across) : this.groundAt(x, z);
  }

  /** Gentle rolling terrain, flat in town, rising past the edges of what can be walked. */
  groundAt(x: number, z: number): number {
    if (this.below({ x, z })) return 0;
    // Level ground at the crypt's door, and a hillside that has slid down over the rest of it.
    const b = this.zone.crypt.building;
    const d = Math.hypot(x - b.x, z - b.z);
    const hills = this.hillsAt(x, z);
    if (d > 24) {
      const s = this.toStream({ x, z });
      return s ? Math.min(hills, s.level - BED + (hills - s.level + BED) * smoothstep(0.7, VALLEY, s.gap)) : hills;
    }
    const floor = this.hillsAt(b.x - 6, b.z);
    const slide = 8.5 * smoothstep(b.x - 4.2, b.x + 4.5, x + 0.8 * Math.sin(z * 0.9)) * (1 - smoothstep(6, 19, Math.abs(z - b.z)));
    return hills + (floor - hills) * (1 - smoothstep(6.5, 14, d)) + slide;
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

  /** Whether this is where nothing comes that means any harm: the town, and the open ground before the woods. */
  inTown(p: Vec2): boolean {
    return p.z < this.zone.forest.minZ && !this.below(p);
  }

  /** Which place under the ground this is in, if any. The crypt's rooms lie well west of anything else, the mine's well east. */
  below(p: Vec2): Below | null {
    return p.x > 200 ? 'crypt' : p.x < -200 ? 'mine' : null;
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

  /** Clamp a point onto the walkable area (town, forest, and the open ground between). */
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
      for (const list of [this.circles, this.people, extra]) {
        for (const c of list) {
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

  /** Name of the closest named area, used to word vague rumors. */
  nearestAreaName(p: Vec2): string {
    const { crypt, mine, areas } = this.zone;
    const below = this.below(p);
    if (below) return below === 'crypt' ? `the tombs under ${crypt.name}` : `the tunnels of ${mine.name}`;
    let best = areas[0];
    for (const a of [...areas, { ...crypt.door, name: crypt.name }]) if (dist(a, p) < dist(best, p)) best = a;
    if (this.inTown(p)) return this.zone.town.name;
    return best.name;
  }
}
