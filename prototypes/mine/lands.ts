// The three lands. Each says how high the ground is, where things stand, and what the lava does.
import * as THREE from 'three';
import { BASALT, block, boulder, clouds, column, DRESSED, ground, lavaMaterial, Many, noise, random, rockMaterial, runs, tint, apart } from './rock';

const { lerp: mix, smoothstep: smooth, clamp } = THREE.MathUtils;

export type Ore = 'iron' | 'darkIron' | 'ember';
export interface Vein {
  x: number;
  z: number;
  ore: Ore;
}
export interface Place {
  x: number;
  z: number;
  /** Which way it faces: 0 is toward +z. */
  yaw: number;
}

/** A way into another land, or out of it again. It faces the way one comes out. */
export interface Door extends Place {
  to: () => Land;
  /** Which of that land's doors it comes out of. */
  as: number;
  verb: string;
  /** Won't open from this side until someone has come out of it. */
  barred?: boolean;
}

export interface Kit {
  scene: THREE.Scene;
  stone: THREE.Texture;
  /** A copy of one of the game's models. */
  model(path: string): THREE.Object3D;
}

export interface Land {
  name: string;
  about: string;
  /** The mage's gate, and the middle of the clearing the camp goes in, the fire. Its open side faces `yaw`. A dungeon has neither. */
  home: { gate: Place; camp: Place } | null;
  doors: Door[];
  /** Something worth coming for, on a stone. */
  prize?: Place;
  veins: Vein[];
  /** Round things in the way. */
  solid: { x: number; z: number; r: number; /** How high it stands, if the camera can't see through it. */ tall?: number }[];
  /** The haze: its color, and how thick. */
  haze: [color: number, density: number];
  /** Light from above and from the fires below. */
  light: { above: number; below: number; belowColor: number };
  /** How much fire the smoke overhead shows. */
  fire: number;
  /** How high the ground is, or far down where there is none. */
  height(x: number, z: number): number;
  /** How high the lava stands. */
  level(t: number): number;
  /** How fast heat builds up here, in parts of all one can take per second. Below 0 it goes again. */
  heat(x: number, y: number, z: number, t: number): number;
  /** Whether fire comes down on this spot right now. */
  burns?(x: number, z: number, t: number): boolean;
  /** What there is to say about what the lava is up to. */
  news?(t: number, y: number): string | null;
  build(kit: Kit): void;
  frame?(t: number): void;
}

const NOTHING = -20;

/** Distance to a line of points. */
function toPath(x: number, z: number, path: [number, number][]) {
  let near = 1e9;
  for (let i = 0; i + 1 < path.length; i++) {
    const [[ax, az], [bx, bz]] = [path[i], path[i + 1]];
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1);
    near = Math.min(near, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)));
  }
  return near;
}

function pool(kit: Kit, half: number, material: THREE.Material, level = lavaY) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2, 1, 1).rotateX(-Math.PI / 2), material);
  kit.scene.add(m);
  level.push(m);
  return m;
}
/** Everything that rises and falls with the lava. Emptied when a land is left. */
export const lavaY: THREE.Object3D[] = [];

/** Lava down a slope of the land, along a line from one place to another, wherever the ground is. */
function spill(kit: Kit, land: Land, [ax, az]: [number, number], [bx, bz]: [number, number], wide: number, material: THREE.Material) {
  const line = Array.from({ length: 22 }, (_, i) => {
    const t = i / 21;
    const [x, z] = [mix(ax, bx, t), mix(az, bz, t)];
    return new THREE.Vector3(x, Math.max(-0.3, land.height(x, z) + 0.2), z);
  });
  kit.scene.add(new THREE.Mesh(runs(line, wide), material));
}

/** Clusters of basalt columns, tallest in the middle. */
function columns(many: Many, land: Land, x: number, z: number, wide: number, tall: number, seed: number, solid = true) {
  const rand = random(seed);
  const s = 0.95;
  for (let i = -8; i <= 8; i++)
    for (let j = -8; j <= 8; j++) {
      const [a, b] = [(i + (j % 2 ? 0.5 : 0)) * s, j * s * 0.87];
      const r = Math.hypot(a, b) / wide;
      if (r > 1) continue;
      const [px, pz] = [x + a, z + b];
      const base = Math.max(-1.5, land.height(px, pz)) - 0.6;
      many.add(px, base, pz, [s * 1.06, 0.6 + tall * (1 - r ** 1.6) * (0.55 + 0.6 * rand()), s * 1.06], Math.PI / 6 + (rand() - 0.5) * 0.06, 0.8 + 0.5 * rand());
    }
  if (solid) land.solid.push({ x, z, r: wide * 0.92, tall: tall * 0.7 });
}

function rubble(kit: Kit, land: Land, half: number, count: number, seed: number, stone: THREE.Material) {
  const rand = random(seed);
  const kinds = [1, 2, 3].map((k) => new Many(boulder(seed + k, 1), stone));
  for (let i = 0; i < count; i++) {
    const [x, z] = [(rand() - 0.5) * 2 * half, (rand() - 0.5) * 2 * half];
    const y = land.height(x, z);
    if (y < 0.3) continue;
    const slope = Math.abs(land.height(x + 1, z) - y) + Math.abs(land.height(x, z + 1) - y);
    if (slope > 2.2 || land.doors.some((d) => Math.hypot(d.x - x, d.z - z) < 6)) continue;
    const s = 0.12 + 0.35 * rand() ** 3 + (slope > 1.2 ? rand() * 0.9 : 0);
    if (land.home && Math.hypot(x - land.home.camp.x, z - land.home.camp.z) < 13 && s > 0.2) continue;
    kinds[i % 3].add(x, y - s * (0.05 + slope * 0.2), z, [s * (0.8 + rand() * 0.6), s * (0.7 + rand() * 0.5), s], rand() * 6, 0.7 + rand() * 0.7);
  }
  kinds.forEach((k) => k.into(kit.scene, false));
}

// ---------------------------------------------------------------------------
// The lava field

const RIVERS: [number, number][][] = [
  [[-80, -20], [-52, -10], [-36, -16], [-18, -8], [-4, -14], [12, -10], [28, -18], [46, -10], [80, -16]],
  [[-80, 34], [-56, 26], [-40, 32], [-22, 24], [-6, 32], [14, 28], [30, 36], [50, 28], [80, 34]],
];
const POOLS = [
  { x: 33, z: 7, r: 13 },
  { x: -36, z: 8, r: 12 },
];
/** Ways across: natural arches of cooled rock. */
const ARCHES: { a: [number, number]; b: [number, number]; wide: number; y: number }[] = [
  { a: [-9, -22], b: [-14, 2], wide: 2.6, y: 2.3 },
  { a: [4, 18], b: [8, 42], wide: 2.6, y: 2.3 },
  // Only while the lava is low
  { a: [14, 6], b: [33, 7], wide: 1.9, y: 0.75 },
  { a: [-19, 9], b: [-36, 8], wide: 1.9, y: 0.75 },
];
/** How long it stays down, comes up, stays up and goes down again, in seconds. */
const TIDE = { low: 26, up: 5, high: 11, down: 5 };
const TIDES = TIDE.low + TIDE.up + TIDE.high + TIDE.down;

const field: Land = {
  name: 'Lava field',
  about: 'Open ground under a burning sky. The lava rises and falls: cross to the islands while it’s low.',
  home: { gate: { x: -8, z: -56, yaw: 0.25 }, camp: { x: 4, z: -40, yaw: 0 } },
  doors: [],
  veins: [
    { x: -24, z: -30, ore: 'iron' }, { x: 26, z: -34, ore: 'iron' }, { x: -40, z: -34, ore: 'iron' }, { x: 6, z: 4, ore: 'iron' }, { x: -10, z: 14, ore: 'iron' },
    { x: 18, z: 17, ore: 'darkIron' }, { x: -24, z: 44, ore: 'darkIron' }, { x: 26, z: 48, ore: 'darkIron' },
    { x: 35, z: 9.4, ore: 'ember' }, { x: 35.5, z: 4.6, ore: 'ember' }, { x: -38.4, z: 9.6, ore: 'ember' }, { x: -36.5, z: 5, ore: 'ember' }, { x: 2, z: 52, ore: 'ember' },
  ],
  solid: [],
  haze: [0x1f100c, 0.0105],
  light: { above: 1.7, below: 1.5, belowColor: 0x38231d },
  fire: 1.25,
  height(x, z) {
    let y = 2.2 + 2.6 * (clouds(x * 0.045 + 5, z * 0.045) - 0.45) + 0.35 * clouds(x * 0.4, z * 0.4);
    // Level ground for the camp
    y = mix(2.5, y, smooth(Math.hypot(x - 2, z + 43), 13, 20));
    for (const r of RIVERS) y = mix(-2.6, y, smooth(toPath(x, z, r) + 1.2 * clouds(x * 0.3, z * 0.3), 3.4, 8.5));
    for (const p of POOLS) {
      const d = Math.hypot(x - p.x, z - p.z) + 1.5 * noise(x * 0.3, z * 0.3);
      y = mix(-2.6, y, smooth(d, p.r - 3, p.r + 2.5));
      y = mix(0.72 + 0.12 * noise(x, z), y, smooth(d, 4.6, 7));
    }
    for (const { a, b, wide, y: top } of ARCHES) {
      const d = toPath(x, z, [a, b]) + 0.7 * noise(x * 0.6, z * 0.6);
      const lift = top > 1 ? top : top + 0.1 * noise(x * 1.3, z * 1.3);
      y = Math.max(y, mix(lift, -2.6, smooth(d, wide * 0.75, wide * 1.5)));
    }
    // Cliffs all round
    const edge = Math.max(Math.abs(x), Math.abs(z)) + 5 * clouds(x * 0.09, z * 0.09);
    return y + 17 * smooth(edge, 62, 74) * (0.6 + 0.6 * clouds(x * 0.14, z * 0.14));
  },
  level(t) {
    const s = t % TIDES;
    const { low, up, high, down } = TIDE;
    const k = s < low ? 0 : s < low + up ? smooth(s, low, low + up) : s < low + up + high ? 1 : 1 - smooth(s, low + up + high, low + up + high + down);
    return 1.45 * k + 0.05 * Math.sin(t * 0.7);
  },
  heat: () => -0.2,
  news(t) {
    const s = t % TIDES;
    const { low, up, high } = TIDE;
    if (s > low - 7 && s < low) return 'The ground shakes. The lava is about to rise.';
    if (s >= low && s < low + up + high) return `The lava is up. It falls in ${Math.ceil(low + up + high - s)}.`;
    return null;
  },
  build(kit) {
    const smoothRock = rockMaterial(kit.stone);
    const flat = rockMaterial(kit.stone, { flat: true, reach: 1.5 });
    const g = new THREE.Mesh(ground(field.height, 84, 0.9), smoothRock);
    g.receiveShadow = true;
    kit.scene.add(g);
    pool(kit, 84, lavaMaterial({ flow: new THREE.Vector2(0.32, 0.05) }));
    const many = new Many(column(), flat);
    const spots: [number, number, number, number][] = [
      [-22, -40, 3.2, 7], [24, -46, 4.4, 9], [-46, -26, 4.6, 12], [44, -30, 5, 10], [-4, 8, 2.4, 4], [-54, 46, 5.4, 13], [14, 10.5, 2, 3.4], [-26, 18, 3, 6], [46, 22, 4, 11],
      [-14, 48, 3.4, 8], [34, 50, 4.4, 10], [50, -2, 4, 13], [-54, -2, 4, 12], [16, 50, 2.4, 5],
    ];
    spots.forEach(([x, z, w, h], i) => columns(many, field, x, z, w, h, 40 + i));
    many.into(kit.scene);
    rubble(kit, field, 62, 900, 3, flat);

    // A river comes down off the far cliff, and the mountain it all comes from
    const falls = lavaMaterial({ flow: new THREE.Vector2(0, 0.9), crust: 0.55, falls: true });
    spill(kit, field, [-10, 79], [-8, 57], 7, falls);
    spill(kit, field, [-79, 34], [-58, 27], 6, falls);
    spill(kit, field, [79, -17], [58, -12], 6, falls);
    const [haze] = field.haze;
    const low = new THREE.Color(haze);
    const mountain = new THREE.Group();
    const cone = new THREE.CylinderGeometry(16, 120, 105, 48, 18, true);
    const at = cone.attributes.position;
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      const a = Math.atan2(z, x);
      const k = 1 + 0.32 * (clouds(Math.cos(a) * 5 + 9, Math.sin(a) * 5 + y * 0.03) - 0.5) - 0.12 * Math.sin(((y + 52) / 105) * Math.PI);
      at.setXYZ(i, x * k, y + 6 * noise(a * 6 + 20, y * 0.1), z * k);
    }
    const dark = apart(cone);
    dark.computeVertexNormals();
    // Its foot is lost in the haze.
    const [spots3, out3] = [dark.attributes.position, dark.attributes.normal];
    const tones = new Float32Array(spots3.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < spots3.count; i++) c.setRGB(0.014, 0.009, 0.009).multiplyScalar(0.7 + 0.9 * Math.max(0, out3.getX(i) * 0.6 + out3.getY(i))).lerp(low, 1 - smooth(spots3.getY(i), -30, 22)).toArray(tones, i * 3);
    dark.setAttribute('color', new THREE.BufferAttribute(tones, 3));
    mountain.add(new THREE.Mesh(dark, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })));
    for (let k = 0; k < 7; k++) {
      // Streams running down it, a little off the surface
      const a = -Math.PI / 2 + (k - 3) * 0.34 + (k % 2) * 0.1;
      const from = 0.02 * (k % 3);
      const pts = Array.from({ length: 14 }, (_, i) => {
        const v = from + (i / 13) * (0.2 + 0.07 * ((k * 5) % 4));
        const b = a + 0.12 * Math.sin(i * 0.9 + k * 2);
        const r = mix(16, 120, v) * 1.06;
        return new THREE.Vector3(Math.cos(b) * r, 56 - v * 105, Math.sin(b) * r);
      });
      mountain.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.55 + (k % 3) * 0.3, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.13, 0.015), fog: false })));
    }
    const mouth = new THREE.Mesh(new THREE.SphereGeometry(17, 24, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 0.25, 0.03), fog: false }));
    mouth.position.y = 48;
    mouth.scale.y = 0.5;
    mountain.add(mouth);
    mountain.position.set(30, 38, 235);
    kit.scene.add(mountain);
  },
};

// ---------------------------------------------------------------------------
// The crater

/** The path goes round this many times, from the rim to the floor, and comes this much further in each time. */
const TURNS = 1.75;
const PITCH = 17;
const RIM = 60;
const DEEP = 32;
/** How much of each turn is path. The rest is the wall down to the next. */
const SHELF = 0.56;
const FLOOR = 1.7;
const LAKE = 17;

/** How high the path is after so many turns. */
const pathY = (turn: number) => FLOOR + DEEP * (1 - clamp(turn / TURNS, 0, 1));
/** The middle of the path after so many turns. It sets out toward +z and goes round by +x. */
export function onPath(turn: number, aside = 0): [number, number] {
  const a = turn * Math.PI * 2;
  const r = RIM - (turn + SHELF * 0.5) * PITCH + aside;
  return [Math.sin(a) * r, Math.cos(a) * r];
}
/** Against the wall, where the digging was. */
const face = (turn: number, ore: Ore): Vein => {
  const [x, z] = onPath(turn, 3.2);
  return { x, z, ore };
};

/** Set into the wall beside the path, facing across it. */
function inWall(turn: number): Place {
  const [x, z] = onPath(turn, 4.9);
  return { x, z, yaw: Math.atan2(-x, -z) };
}
/** How long the lake stays down, comes up over the floor, stays up and goes down again, in seconds. */
const SWELL = { low: 36, up: 7, high: 10, down: 6 };
const SWELLS = SWELL.low + SWELL.up + SWELL.high + SWELL.down;
/** How much of the heat still gets through once one carries the prize. */
export const WARDED = 0.2;
/** A rock on the floor that stays dry. */
const REFUGE = { x: 4, z: 24, r: 2.4, y: 4.3 };

const crater: Land = {
  name: 'Volcano',
  about: 'Follow the path down. The dwarves’ foundry is halfway, and the best ore is at the very bottom.',
  home: { gate: { x: 11, z: 78, yaw: -2.7 }, camp: { x: -10, z: 73, yaw: Math.PI } },
  doors: [
    { ...inWall(0.89), to: () => foundry, as: 0, verb: 'Enter the foundry' },
    { ...inWall(1.46), to: () => foundry, as: 1, verb: 'Go into the last hall', barred: true },
  ],
  veins: [
    face(0.12, 'iron'), face(0.25, 'iron'), face(0.4, 'iron'), face(0.6, 'iron'), face(0.8, 'darkIron'), face(0.98, 'darkIron'), face(1.12, 'darkIron'), face(1.3, 'darkIron'), face(1.58, 'ember'), face(1.67, 'ember'),
    { x: -23, z: 6, ore: 'ember' }, { x: -15, z: 18, ore: 'ember' }, { x: 22, z: 10, ore: 'ember' },
  ],
  solid: [],
  haze: [0x1c0e0b, 0.0085],
  light: { above: 1.7, below: 1.6, belowColor: 0x38231d },
  fire: 0.8,
  height(x, z) {
    const r = Math.hypot(x, z);
    const a = (Math.atan2(x, z) / (Math.PI * 2) + 1) % 1;
    const rough = 0.35 * clouds(x * 0.4, z * 0.4);
    // How many turns down the path one would be, this far in
    const s = (RIM - r + 1.4 * (noise(x * 0.16, z * 0.16) - 0.5)) / PITCH - a;
    const k = Math.floor(s);
    const f = s - k;
    const here = pathY(a + k);
    const next = pathY(a + k + 1);
    let y = f < SHELF ? here : mix(here, next, smooth(f, SHELF, 0.97));
    // The wall is broken into steps.
    if (f > SHELF && here - next > 1) y += 0.9 * Math.sin(f * 40 + 3 * noise(x * 0.2, z * 0.2)) * Math.sin(((f - SHELF) / (1 - SHELF)) * Math.PI);
    y += rough;
    y = mix(-3, y, smooth(r + 2 * noise(x * 0.25, z * 0.25), LAKE - 3, LAKE + 1.5));
    y = Math.max(y, mix(REFUGE.y, -3, smooth(Math.hypot(x - REFUGE.x, z - REFUGE.z), REFUGE.r, REFUGE.r + 9.5)));
    // Broken towers of rock beyond the rim, and open ground for the camp
    const open = smooth(Math.hypot(x, z - 74), 15, 24);
    return y + open * 19 * smooth(r + 6 * clouds(x * 0.1, z * 0.1), 71, 82) * (0.5 + 0.8 * clouds(x * 0.13, z * 0.13)) + (1 - open) * 15 * smooth(r, 90, 95);
  },
  level(t) {
    const s = t % SWELLS;
    const { low, up, high, down } = SWELL;
    const k = s < low ? 0 : s < low + up ? smooth(s, low, low + up) : s < low + up + high ? 1 : 1 - smooth(s, low + up + high, low + up + high + down);
    return 0.1 + 0.08 * Math.sin(t * 0.5) + 2.75 * k;
  },
  news(t, y) {
    if (y > 9) return null;
    const s = t % SWELLS;
    const { low, up, high } = SWELL;
    if (s > low - 8 && s < low) return 'The lake is swelling. Get up the path, or onto the high rock.';
    if (s >= low && s < low + up + high) return `The floor is under lava. It drains in ${Math.ceil(low + up + high - s)}.`;
    return null;
  },
  // Nothing for the first third, and about 40 seconds of it at the bottom
  // On the path it is something to watch. On the floor, without the prize, there's time for an ore or two.
  heat: (_x, y) => (y > 23 ? -0.12 : mix(0.004, 0.015, smooth(23 - y, 0, 17)) + 0.04 * smooth(6 - y, 0, 2.5)),
  build(kit) {
    const smoothRock = rockMaterial(kit.stone, { reach: 8, glow: 0.75 });
    const flat = rockMaterial(kit.stone, { flat: true, reach: 8, glow: 0.75 });
    const g = new THREE.Mesh(ground(crater.height, 98, 0.95), smoothRock);
    g.receiveShadow = true;
    kit.scene.add(g);
    pool(kit, 38, lavaMaterial({ flow: new THREE.Vector2(0.12, 0.2), crust: 0.75 }));
    const many = new Many(column(), flat);
    const rand = random(8);
    // Columns hold up the wall above the path, and stand about the floor
    for (let i = 0; i < 46; i++) {
      const turn = 0.03 + (i / 46) * (TURNS - 0.05);
      const [x, z] = onPath(turn, 5.4 + rand());
      if (crater.veins.some((v) => Math.hypot(v.x - x, v.z - z) < 4) || crater.doors.some((d) => Math.hypot(d.x - x, d.z - z) < 7)) continue;
      columns(many, crater, x, z, 1.4 + rand() * 0.9, 3 + rand() * 7, 60 + i, false);
      crater.solid.push({ x, z, r: 1.5 });
    }
    for (const [x, z, w, h] of [[26, -6, 2.4, 5], [-12, -18.5, 1.6, 4]]) columns(many, crater, x, z, w, h, 200 + x);
    many.into(kit.scene);
    rubble(kit, crater, 76, 1100, 9, flat);

    // Lava breaking out of the walls and running down into the lake
    const falls = lavaMaterial({ flow: new THREE.Vector2(0, 0.8), crust: 0.5, falls: true });
    // From under the edge of the path, so that none of it is in the way
    for (const [a, r] of [[2.5, 26], [1.9, 27.6]]) spill(kit, crater, [Math.sin(a) * r, Math.cos(a) * r], [Math.sin(a + 0.1) * 14, Math.cos(a + 0.1) * 14], 3.4, falls);
    const cut = rockMaterial(kit.stone, { flat: true, reach: 3.4, glow: 0.35 });
    for (const d of crater.doors) portal(kit, crater, d, cut);

    // Old diggings into the wall, and lamps to find the way by
    for (const turn of [0.33, 0.7, 1.2]) {
      const [x, z] = onPath(turn, 6.6);
      const m = kit.model('outpost/mine.glb');
      m.position.set(x, pathY(turn) - 0.1, z);
      m.rotation.y = Math.atan2(-x, -z);
      kit.scene.add(m);
      crater.solid.push({ x, z, r: 4.4, tall: 4 });
    }
    for (let turn = 0.04; turn < TURNS; turn += 0.115) {
      const [x, z] = onPath(turn, -3.6);
      lamp(kit, x, crater.height(x, z), z);
    }
  },
};

/** What the dwarves put round a way in: two posts and a lintel with their runes on it, and the glow of what is behind. */
function portal(kit: Kit, land: Land, d: Door, cut: THREE.Material) {
  const g = new THREE.Group();
  const stones = new Many(block(), cut);
  for (const s of [-1, 1]) {
    for (let c = 0; c < 4; c++) stones.add(s * 2.5, c * 1.3 - 0.4, -0.4, [1.7 - 0.08 * (c % 2), 1.3, 2.6 - 0.08 * (c % 2)], 0, 0.9 + 0.12 * ((c * 7) % 3));
    stones.add(s * 2.5, -0.45, 0.2, [2.3, 0.9, 3.2], 0, 1.1);
    land.solid.push({ x: d.x + Math.cos(d.yaw) * s * 2.5, z: d.z - Math.sin(d.yaw) * s * 2.5, r: 1.25 });
  }
  stones.add(0, 4.75, -0.4, [7.2, 1.15, 2.9], 0, 1.15);
  stones.add(0, 5.9, -0.5, [5, 0.9, 2.5], 0, 1);
  stones.add(0, -0.42, 0.4, [3.4, 0.5, 3.4], 0, 1);
  stones.into(g);
  const band = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.42), new THREE.MeshBasicMaterial({ map: runes(), color: new THREE.Color(1.8, 0.62, 0.16) }));
  band.position.set(0, 5.32, 1.07);
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 5), new THREE.MeshBasicMaterial({ color: 0x050202, fog: false }));
  dark.position.set(0, 2.4, -0.7);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 6.5), new THREE.MeshBasicMaterial({ ...added, color: 0x7a2c0c, fog: false }));
  glow.position.set(0, 1.4, -0.6);
  g.add(band, dark, glow);
  g.position.set(d.x, land.height(d.x + Math.sin(d.yaw) * 3, d.z + Math.cos(d.yaw) * 3), d.z);
  g.rotation.y = d.yaw;
  kit.scene.add(g);
  land.solid.push({ x: d.x - Math.sin(d.yaw) * 0.6, z: d.z - Math.cos(d.yaw) * 0.6, r: 1.6, tall: 6 });
}

const post = new THREE.CylinderGeometry(0.05, 0.07, 2.1, 6).translate(0, 1.05, 0);
const wood = new THREE.MeshLambertMaterial({ color: 0x2a1a10 });
const iron = new THREE.MeshLambertMaterial({ color: 0x17161a });
const flame = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 0.85, 0.3) });
const soft = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const added = { map: soft, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const glare = new THREE.SpriteMaterial({ ...added, color: 0xb0561c });
const shine = new THREE.MeshBasicMaterial({ ...added, color: 0x3a1c0a });
const pool2 = new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2);
/** A lamp on a post. It shines on nothing: the rock would need a light for each. */
function lamp({ scene }: Kit, x: number, y: number, z: number) {
  const g = new THREE.Group();
  const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.3, 6, 1, true), iron);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), flame);
  const lid = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.12, 6), iron);
  cage.scale.setScalar(0.75);
  cage.position.y = light.position.y = 2.2;
  lid.position.y = 2.4;
  g.add(new THREE.Mesh(post, wood), cage, light, lid);
  const halo = new THREE.Sprite(glare);
  halo.position.y = 2.2;
  halo.scale.setScalar(1.5);
  const spot = new THREE.Mesh(pool2, shine);
  spot.position.y = 0.3;
  g.add(halo, spot);
  g.position.set(x, y - 0.05, z);
  g.traverse((o) => (o.castShadow = o.type === 'Mesh' && o !== light && o !== spot));
  scene.add(g);
}

// ---------------------------------------------------------------------------
// The foundry

interface Floor {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** How high it is at its low-z end and at the other, or along x for a ramp that way. */
  y: number;
  to?: number;
  alongX?: boolean;
}
const UP = 6;
const FLOORS: Floor[] = [
  { x0: -17, x1: 17, z0: -62, z1: -34, y: UP }, // where one comes in
  { x0: -2.6, x1: 2.6, z0: -34, z1: -16, y: UP }, // a bridge
  { x0: -18, x1: 18, z0: -16, z1: 20, y: UP }, // the great hall
  { x0: 18, x1: 30, z0: -2.4, z1: 2.4, y: UP, to: 9, alongX: true }, // up to the east forge
  { x0: 30, x1: 48, z0: -10, z1: 10, y: 9 },
  { x0: -30, x1: -18, z0: 3.6, z1: 8.4, y: 3.4, to: UP, alongX: true }, // down to the sunken west one
  { x0: -50, x1: -30, z0: -4, z1: 16, y: 3.4 },
  { x0: -3, x1: 3, z0: 20, z1: 42, y: UP }, // the bridge the crucible pours on
  { x0: -16, x1: 16, z0: 42, z1: 66, y: UP },
];
const POUR = { x: 0, z: 31, r: 4.4 };
const POURS = { rests: 9, warns: 3, runs: 6 };
const ROUND = POURS.rests + POURS.warns + POURS.runs;
const pouring = (t: number) => t % ROUND > POURS.rests + POURS.warns;

const floorAt = (f: Floor, x: number, z: number) => (f.to === undefined ? f.y : mix(f.y, f.to, f.alongX ? (x - f.x0) / (f.x1 - f.x0) : (z - f.z0) / (f.z1 - f.z0)));

let stream: THREE.Mesh | null = null;
let bowl: THREE.Object3D | null = null;

const foundry: Land = {
  name: 'Foundry',
  about: 'It’s cooler in here. The dwarves’ crucible still pours over the last bridge: time your run across.',
  home: null,
  doors: [
    { x: 0, z: -60.4, yaw: 0, to: () => crater, as: 0, verb: 'Go back out' },
    { x: 0, z: 64.4, yaw: Math.PI, to: () => crater, as: 1, verb: 'Unbar the back door' },
  ],
  prize: { x: 0, z: 55, yaw: Math.PI },
  veins: [
    { x: -14.6, z: -13, ore: 'iron' }, { x: 14.6, z: -13, ore: 'iron' }, { x: 14.6, z: 16.5, ore: 'iron' }, { x: -14.6, z: 16.5, ore: 'iron' },
    { x: 45, z: -7, ore: 'darkIron' }, { x: 45, z: 7, ore: 'darkIron' }, { x: 34, z: 8, ore: 'darkIron' }, { x: -47, z: 13, ore: 'darkIron' }, { x: -47, z: -1, ore: 'darkIron' },
    { x: -12.5, z: 61, ore: 'ember' }, { x: 12.5, z: 61, ore: 'ember' },
  ],
  solid: [],
  haze: [0x1c0d08, 0.0115],
  light: { above: 1.3, below: 1.7, belowColor: 0x44291f },
  fire: 0.35,
  height(x, z) {
    let y = NOTHING;
    for (const f of FLOORS) if (x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) y = Math.max(y, floorAt(f, x, z));
    return y;
  },
  level: (t) => 0.12 * Math.sin(t * 0.5),
  heat: () => -0.2,
  burns: (x, z, t) => pouring(t) && Math.hypot(x - POUR.x, z - POUR.z) < POUR.r,
  news(t) {
    const s = t % ROUND;
    if (s > POURS.rests && s <= POURS.rests + POURS.warns) return 'Chains rattle. The crucible is tipping.';
    return null;
  },
  frame(t) {
    const s = t % ROUND;
    const tip = smooth(s, POURS.rests, POURS.rests + POURS.warns) * (1 - smooth(s, ROUND - 0.6, ROUND));
    if (bowl) bowl.rotation.x = -0.62 * tip + 0.012 * Math.sin(t * 9) * (tip > 0 && tip < 1 ? 1 : 0);
    if (stream) {
      const k = smooth(s, POURS.rests + POURS.warns - 0.25, POURS.rests + POURS.warns + 0.2);
      stream.visible = k > 0;
      stream.scale.set(1, Math.max(0.01, k), 1);
    }
  },
  build(kit) {
    const flat = rockMaterial(kit.stone, { flat: true, reach: 3.4 });
    const rand = random(21);
    pool(kit, 110, lavaMaterial({ flow: new THREE.Vector2(0.1, 0.35) }));
    const stones = new Many(block(), rockMaterial(kit.stone, { flat: true, reach: 3.4, glow: 0.35 }));
    const dark = new Many(block([0.075, 0.066, 0.064]), flat);

    for (const f of FLOORS) {
      const bridge = Math.min(f.x1 - f.x0, f.z1 - f.z0) < 8;
      // Paving
      const [nx, nz] = [Math.round((f.x1 - f.x0) / 2.1), Math.round((f.z1 - f.z0) / 2.1)];
      const [w, d] = [(f.x1 - f.x0) / nx, (f.z1 - f.z0) / nz];
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          const [x, z] = [f.x0 + (i + 0.5) * w, f.z0 + (j + 0.5) * d];
          stones.add(x, floorAt(f, x, z) - 0.62 - rand() * 0.045, z, [w * 0.99, 0.62, d * 0.99], 0, 0.7 + rand() * 0.55, f.to === undefined ? (rand() - 0.5) * 0.012 : 0);
        }
      if (f.to === undefined) dark.add((f.x0 + f.x1) / 2, f.y - 0.95, (f.z0 + f.z1) / 2, [f.x1 - f.x0 - 0.5, 0.6, f.z1 - f.z0 - 0.5]);
      // What holds it up: courses of big stones, and piers under the bridges
      const low = Math.min(f.y, f.to ?? f.y);
      if (!bridge) {
        for (let y = low - 0.6; y > -1.4; y -= 1.5) {
          const [cx, cz] = [Math.round((f.x1 - f.x0) / 3), Math.round((f.z1 - f.z0) / 3)];
          for (let i = 0; i < cx; i++) for (const z of [f.z0 + 0.7, f.z1 - 0.7]) dark.add(f.x0 + (i + 0.5) * ((f.x1 - f.x0) / cx), y - 1.5, z, [(f.x1 - f.x0) / cx * 0.985, 1.48, 1.5 + rand() * 0.25], 0, 0.7 + rand() * 0.6);
          for (let j = 0; j < cz; j++) for (const x of [f.x0 + 0.7, f.x1 - 0.7]) dark.add(x, y - 1.5, f.z0 + (j + 0.5) * ((f.z1 - f.z0) / cz), [1.5 + rand() * 0.25, 1.48, (f.z1 - f.z0) / cz * 0.985], 0, 0.7 + rand() * 0.6);
        }
      } else {
        const along = f.alongX ? f.x1 - f.x0 : f.z1 - f.z0;
        const wide = f.alongX ? f.z1 - f.z0 : f.x1 - f.x0;
        for (let k = 0; k < 2; k++) {
          const t = (k + 0.5) / 2;
          const [x, z] = f.alongX ? [f.x0 + along * t, (f.z0 + f.z1) / 2] : [(f.x0 + f.x1) / 2, f.z0 + along * t];
          const top = floorAt(f, x, z) - 0.6;
          dark.add(x, -2, z, f.alongX ? [2.2, top + 2, wide * 0.8] : [wide * 0.8, top + 2, 2.2], 0, 0.9);
          dark.add(x, top - 1.1, z, f.alongX ? [4.6, 1.1, wide * 0.92] : [wide * 0.92, 1.1, 4.6], 0, 0.8);
        }
        // Curbs, with gaps where they have gone over the side
        const n = Math.round(along / 1.6);
        for (let i = 0; i < n; i++)
          for (const s of [-1, 1]) {
            if (rand() < 0.22) continue;
            const t = (i + 0.5) / n;
            const [x, z] = f.alongX ? [f.x0 + along * t, (f.z0 + f.z1) / 2 + s * (wide / 2 - 0.2)] : [(f.x0 + f.x1) / 2 + s * (wide / 2 - 0.2), f.z0 + along * t];
            stones.add(x, floorAt(f, x, z) - 0.1, z, f.alongX ? [1.5, 0.45 + rand() * 0.2, 0.4] : [0.4, 0.45 + rand() * 0.2, 1.5], 0, 0.8 + rand() * 0.5);
          }
      }
    }

    // Walls round the halls, broken down in places, with ways through to the bridges
    const wall = (f: Floor, tall: number, seed: number) => {
      const ends: [number, number, number, number][] = [[f.x0, f.z0, f.x1, f.z0], [f.x0, f.z1, f.x1, f.z1], [f.x0, f.z0, f.x0, f.z1], [f.x1, f.z0, f.x1, f.z1]];
      ends.forEach(([ax, az, bx, bz], side) => {
        const long = Math.hypot(bx - ax, bz - az);
        const n = Math.round(long / 2.2);
        const inward = [[0, 1], [0, -1], [1, 0], [-1, 0]][side];
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n;
          const [x, z] = [mix(ax, bx, t) + inward[0] * 0.55, mix(az, bz, t) + inward[1] * 0.55];
          const way = FLOORS.some((o) => o !== f && x > o.x0 - 1.9 && x < o.x1 + 1.9 && z > o.z0 - 1.9 && z < o.z1 + 1.9);
          const high = way ? 0 : tall * smooth(noise(i * 0.45 + seed + side * 7, seed), 0.18, 0.75);
          for (let c = 0; c * 1.15 < high; c++) {
            const shift = c % 2 ? 0.25 : -0.25;
            const [w, d] = side < 2 ? [long / n, 1.15] : [1.15, long / n];
            dark.add(x + (side < 2 ? shift : 0), f.y + c * 1.15 - 0.03, z + (side < 2 ? 0 : shift), [w * 0.99, 1.15, d * 0.99], 0, 0.8 + rand() * 0.7);
          }
          if (high > 0.4) foundry.solid.push({ x, z, r: 0.95, tall: high });
        }
      });
    };
    wall(FLOORS[0], 5, 3);
    wall(FLOORS[2], 10, 11);
    wall(FLOORS[4], 6.5, 17);
    wall(FLOORS[6], 7, 23);
    wall(FLOORS[8], 9, 29);

    // Doorways
    const arch = (x: number, y: number, z: number, wide: number, across: boolean) => {
      for (const s of [-1, 1]) {
        const [px, pz] = across ? [x, z + s * wide] : [x + s * wide, z];
        for (let c = 0; c < 4; c++) stones.add(px, y + c * 1.3 - 0.03, pz, [1.5 - 0.06 * (c % 2), 1.3, 1.5 - 0.06 * (c % 2)], 0, 0.9 + rand() * 0.4);
        foundry.solid.push({ x: px, z: pz, r: 1, tall: 6 });
        const [ix, iz] = across ? [x, z + s * wide * 0.62] : [x + s * wide * 0.62, z];
        stones.add(ix, y + 5.1, iz, across ? [1.6, 1.1, wide * 1.0] : [wide * 1.0, 1.1, 1.6], 0, 1);
      }
      stones.add(x, y + 6.1, z, across ? [1.8, 0.9, wide * 2.9] : [wide * 2.9, 0.9, 1.8], 0, 1.15);
    };
    arch(0, UP, -15.4, 3.5, false);
    arch(0, UP, 19.4, 3.8, false);
    arch(0, UP, 42.8, 3.8, false);
    arch(17.4, UP, 0, 3.3, true);
    arch(-17.4, UP, 6, 3.3, true);

    // Pillars, with a band of runes that still burn
    const shaft = tint(apart(new THREE.CylinderGeometry(0.92, 1.05, 1, 8, 1).translate(0, 0.5, 0)), DRESSED);
    shaft.computeVertexNormals();
    const pillars = new Many(shaft, flat);
    const bands = new Many(tint(new THREE.CylinderGeometry(1.03, 1.03, 0.34, 8, 1, true).toNonIndexed(), [1, 1, 1]), new THREE.MeshBasicMaterial({ map: runes(), color: new THREE.Color(1.8, 0.62, 0.16) }));
    const pillar = (x: number, z: number, y: number, tall: number) => {
      pillars.add(x, y, z, [1, tall, 1], Math.PI / 8);
      stones.add(x, y - 0.03, z, [2.8, 0.7, 2.8]);
      if (tall > 9) stones.add(x, y + tall, z, [3, 1, 3]);
      bands.add(x, y + 2.7, z, [1.02, 1, 1.02], Math.PI / 8);
      foundry.solid.push({ x, z, r: 1.6, tall });
    };
    for (const z of [-9, 1, 11.5]) for (const x of [-8.5, 8.5]) pillar(x, z, UP, z === 1 && x > 0 ? 5 : 13);
    for (const x of [-9.5, 9.5]) for (const z of [49, 58]) pillar(x, z, UP, x < 0 && z > 50 ? 6 : 12);
    for (const x of [-9, 9]) for (const z of [-54, -42]) pillar(x, z, UP, x > 0 && z > -50 ? 4 : 11);
    pillars.into(kit.scene);
    for (const d of foundry.doors) portal(kit, foundry, d, flat);
    // The stone the prize lies on
    stones.add(0, UP - 0.05, 55, [3.4, 0.35, 3.4], 0, 1.1);
    stones.add(0, UP + 0.25, 55, [1.5, 0.95, 1.5], Math.PI / 4, 1.3);
    foundry.solid.push({ x: 0, z: 55, r: 1.4 });
    bands.into(kit.scene, false);

    // Forges in the side rooms: a hearth of coals, and an anvil too big for a man
    const coals = lavaMaterial({ flow: new THREE.Vector2(0.02, 0.03), crust: 0.35 });
    for (const [x, y, z] of [[40.5, 9, 0], [-42, 3.4, 6]] as const) {
      const s = Math.sign(x);
      for (const [dx, dz, w, d] of [[0, -1.9, 4.4, 0.8], [0, 1.9, 4.4, 0.8], [-1.9, 0, 0.8, 3], [1.9, 0, 0.8, 3]]) stones.add(x + dx, y - 0.03, z + dz, [w, 1.15, d], 0, 1);
      const bed = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2), coals);
      bed.position.set(x, y + 0.85, z);
      kit.scene.add(bed);
      foundry.solid.push({ x, z, r: 2.7 });
      const [ax, az] = [x - s * 5, z - 4];
      dark.add(ax, y - 0.03, az, [1.5, 0.75, 1.1], 0.3, 1.5);
      dark.add(ax, y + 0.7, az, [1.0, 0.5, 0.75], 0.3, 1.5);
      dark.add(ax, y + 1.18, az, [2.5, 0.55, 1.0], 0.3, 1.9);
      foundry.solid.push({ x: ax, z: az, r: 1.3 });
    }
    stones.into(kit.scene);
    dark.into(kit.scene);

    // The crucible, on chains out of the dark
    const metal = new THREE.MeshLambertMaterial({ color: 0x2b2624 });
    const cup = new THREE.Group();
    const profile = [[0, -3.4], [1.6, -3.3], [2.7, -2.4], [3.3, -0.9], [3.5, 0.8], [3.8, 0.9], [3.8, 1.3], [3.3, 1.3], [3.05, 0.4], [2.6, -1.6]].map(([r, y]) => new THREE.Vector2(r, y));
    const shell = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), metal);
    metal.side = THREE.DoubleSide;
    shell.castShadow = true;
    const melt = new THREE.Mesh(new THREE.CircleGeometry(3.15, 28).rotateX(-Math.PI / 2), lavaMaterial({ flow: new THREE.Vector2(0.05, 0.02), crust: 0.1 }));
    melt.position.y = 0.75;
    cup.add(shell, melt);
    for (const s of [-1, 1]) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.4, 10).rotateZ(Math.PI / 2), metal);
      pin.position.x = s * 4;
      cup.add(pin);
    }
    cup.position.set(POUR.x, UP + 13, POUR.z + 5.2);
    kit.scene.add(cup);
    bowl = cup;
    const links = new Many(tint(new THREE.TorusGeometry(0.34, 0.1, 5, 10).scale(0.75, 1.15, 1).toNonIndexed(), [0.12, 0.11, 0.11]), new THREE.MeshLambertMaterial({ vertexColors: true }));
    for (const s of [-1, 1]) for (let k = 0; k < 44; k++) links.add(POUR.x + s * 4.4, UP + 13.3 + k * 0.6, POUR.z + 5.2, [1, 1, 1], k % 2 ? Math.PI / 2 : 0);
    for (const [x, z, from, n] of [[-6, -4, 17, 30], [7, 6, 15, 34], [-12, 8, 19, 26]]) for (let k = 0; k < n; k++) links.add(x, from + k * 0.6, z, [1, 1, 1], k % 2 ? Math.PI / 2 : 0);
    links.into(kit.scene, false);
    // From its lip to the bridge
    const drop = 12.6;
    const pour = new THREE.CylinderGeometry(0.75, 1.5, drop, 14, 10, true);
    const uv = pour.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 5, (1 - uv.getY(i)) * drop);
    pour.translate(0, -drop / 2, 0);
    stream = new THREE.Mesh(pour, lavaMaterial({ flow: new THREE.Vector2(0, 2.4), crust: 0.05, falls: true }));
    stream.position.set(POUR.x, UP + drop, POUR.z + 1.4);
    const splash = new THREE.Mesh(new THREE.CircleGeometry(POUR.r, 24).rotateX(-Math.PI / 2), lavaMaterial({ flow: new THREE.Vector2(0.4, 0.5), crust: 0.25 }));
    splash.position.y = -drop + 0.12;
    stream.add(splash);
    kit.scene.add(stream);

    // The cave it all stands in
    const narrow = (a: number, y: number) => 1 - 0.3 * clouds(Math.cos(a) * 6 + 8, Math.sin(a) * 6 + y * 0.09) - 0.25 * smooth(y, 5, 35);
    const cave = new THREE.CylinderGeometry(92, 84, 70, 72, 16, true);
    const at = cave.attributes.position;
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      const a = Math.atan2(z, x);
      const k = narrow(a, y);
      at.setXYZ(i, x * k, y, z * k);
    }
    const inside = cave.deleteAttribute('uv');
    inside.computeVertexNormals();
    const rock = rockMaterial(kit.stone, { reach: 7, glow: 0.9 });
    rock.side = THREE.BackSide;
    const m = new THREE.Mesh(tint(inside, BASALT), rock);
    m.position.y = 30;
    kit.scene.add(m);
    const falls = lavaMaterial({ flow: new THREE.Vector2(0, 0.9), crust: 0.45, falls: true });
    for (const [a, y, wide] of [[0.5, 26, 7], [2.3, 34, 9], [-1.2, 22, 6], [-2.4, 30, 8]]) {
      const line = Array.from({ length: 14 }, (_, i) => {
        const h = mix(y, -1, i / 13);
        const r = mix(84, 92, (h + 5) / 70) * narrow(a, h - 30) - 3;
        return new THREE.Vector3(Math.cos(a) * r, h, Math.sin(a) * r);
      });
      kit.scene.add(new THREE.Mesh(runs(line, wide), falls));
    }
    const many = new Many(column(), flat);
    for (let i = 0; i < 26; i++) {
      const a = rand() * 6.28;
      const [x, z] = [Math.sin(a) * (50 + rand() * 14), Math.cos(a) * (52 + rand() * 14)];
      if (foundry.height(x, z) > 0 || FLOORS.some((f) => x > f.x0 - 5 && x < f.x1 + 5 && z > f.z0 - 5 && z < f.z1 + 5)) continue;
      columns(many, foundry, x, z, 2 + rand() * 2.4, 3 + rand() * 9, 300 + i, false);
    }
    many.into(kit.scene);
  },
};

/** Strokes for the bands on the pillars. */
function runes() {
  const c = document.createElement('canvas');
  [c.width, c.height] = [512, 32];
  const g = c.getContext('2d')!;
  g.fillStyle = '#1a0a05';
  g.fillRect(0, 0, 512, 32);
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  const rand = random(77);
  for (let i = 0; i < 24; i++) {
    const x = 10 + i * 21;
    g.beginPath();
    g.moveTo(x, 5);
    g.lineTo(x, 27);
    for (let k = 0; k < 2; k++) {
      const y = 6 + rand() * 14;
      g.moveTo(x, y);
      g.lineTo(x + (rand() < 0.5 ? 8 : -6), y + (rand() - 0.5) * 14);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const LANDS: Land[] = [crater, foundry, field];
