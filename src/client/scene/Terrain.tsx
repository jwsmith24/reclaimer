import { use, useMemo } from 'react';
import * as THREE from 'three';
import { useLoader } from '@react-three/fiber';
import { modelUrl } from './assets';
import { world } from '../store';
import { clickGround } from './common';
import { contacts, MAP } from './contacts';
import { trod } from './ground';
import { SLANTED } from './surfaces';
import { mulberry32 } from '../../core/world';

const c = (hex: string) => new THREE.Color(hex);
/** What the ground is made of, each in two shades that it wavers between. Read once: there are a lot of points to color. */
const CAMP = [c('#675f52'), c('#55534a')] as const;
const OUTSIDE = [c('#3a412e'), c('#454a36')] as const;
/** Kept short round the camp */
const GRAZED = [c('#5a5a3b'), c('#4d4a34')] as const;
const WOODS = [c('#56603d'), c('#4a4a34')] as const;
const TROD = [c('#6b5c47'), c('#524838')] as const;
const YARD = c('#5d5240');
const FIRESIDE = c('#5f5140');
const SOOT = c('#1b1815');
const BANK = c('#463f2e');
const GRAVEL = c('#4b4a40');
const STONY = c('#66645f');
const tmp = new THREE.Color();
const oreNodes = world.zone.nodes.filter((n) => n.type === 'rock' || n.type === 'richOre');
const STONY_RADIUS = 4.5;
const { width: WIDTH, depth: DEPTH, middle: MIDDLE } = MAP;
/** How many squares that is each way, 1.5 m across. */
const COLS = 160;
const ROWS = 210;
/** The ground is drawn in tiles of this many squares by this many, so that what is behind the camera can be left out. */
const TILE = 32;

/** How much of the ground at a point is mud and how much is stone, from 0 to 1. The rest is turf. */
interface Makeup {
  mud: number;
  stone: number;
}

/** Lays more of something over what is there: `share` of it, of which so much is mud and so much stone. */
function lay(on: Makeup, share: number, mud: number, stone: number) {
  on.mud += (mud - on.mud) * share;
  on.stone += (stone - on.stone) * share;
}

/** What the ground is like at a point: its color, and what it is made of. */
function groundAt(x: number, z: number, n: number, out: THREE.Color, made: Makeup) {
  const zone = world.zone;
  const inTown = world.inTown({ x, z });
  const { camp: miners, spiderRocks } = zone;
  const camp = Math.hypot(x - miners.x, z - miners.z) < miners.radius || Math.hypot(x - spiderRocks.x, z - spiderRocks.z) < spiderRocks.r - 1 + Math.sin(x * 0.9) + Math.sin(z * 1.1);
  const f = zone.forest;
  const outside = x < f.minX || x > f.maxX || z > f.maxZ || (z < f.minZ && !inTown);
  const [light, dark] = camp ? CAMP : outside ? OUTSIDE : z < f.minZ ? GRAZED : WOODS;
  out.copy(light).lerp(dark, n);
  // Bare earth shows through in patches under the trees.
  const patch = Math.sin(x * 0.31 + 1.7 * Math.sin(z * 0.13)) * Math.sin(z * 0.27 + 1.3 * Math.sin(x * 0.17));
  made.mud = 0.1 + 0.5 * Math.max(0, patch);
  made.stone = 0;
  if (camp) lay(made, 1, 0.38, 0.6);
  if (z < 32) {
    const bare = trod(x, z);
    if (bare > 0) {
      const share = bare * (z > 0 ? 0.9 - z / 50 : 0.92);
      out.lerp(tmp.copy(TROD[0]).lerp(TROD[1], n), share);
      lay(made, share, 0.92, 0.08);
    }
  }
  // Trampled bare by goblins, in front of the crypt.
  const { door } = zone.crypt;
  const yard = Math.hypot(x - door.x + 4, z - door.z);
  if (yard < 9) {
    const share = 0.8 * Math.min(1, (9 - yard) / 4);
    out.lerp(YARD, share);
    lay(made, share, 0.75, 0.25);
  }
  // And round their fires.
  for (const { fire, crater } of zone.camps) {
    const gone = crater ? Math.hypot(x - crater.x, z - crater.z) / crater.r : 9;
    if (gone < 1.5) {
      const share = 0.9 * Math.min(1, (1.5 - gone) * 1.6);
      out.lerp(SOOT, share);
      lay(made, share, 0.8, 0.2);
      continue;
    }
    const near = Math.hypot(x - fire.x, z - fire.z);
    if (near < 9) {
      const share = 0.85 * Math.min(1, (9 - near) / 5);
      out.lerp(FIRESIDE, share);
      lay(made, share, 0.95, 0.05);
    }
  }
  const water = world.toStream({ x, z });
  // Wet banks, and gravel under the water
  if (water) {
    const share = 0.85 * Math.min(1, (3.6 - water.gap) / 1.4);
    out.lerp(water.gap < 1.5 ? GRAVEL : BANK, share);
    if (water.gap < 1.5) lay(made, share, 0.05, 0.95);
    else lay(made, share, 0.55, 0.45);
  }
  // Thin, stony soil around ore, so a cluster reads as one outcrop.
  let ore = Infinity;
  for (const o of oreNodes) ore = Math.min(ore, Math.hypot(x - o.x, z - o.z));
  if (ore < STONY_RADIUS) {
    const share = 0.85 * Math.min(1, (STONY_RADIUS - ore) / 2);
    out.lerp(STONY, share);
    lay(made, share, 0.1, 0.9);
  }
}

/** Each square of the ground is cut into this many by this many near the stream, whose banks are steeper than the rest can show. */
const CUTS = 5;

/** The most time to spend on the ground without a break, in milliseconds. */
const SPELL = 10;

/** The ground, in tiles that share their points. It is a lot of work, so it's done in short spells while the models download. */
async function makeGround(): Promise<THREE.BufferGeometry[]> {
  let since = performance.now();
  const tired = () => performance.now() - since > SPELL;
  const rest = async () => {
    await new Promise((done) => setTimeout(done));
    since = performance.now();
  };

  const plane = new THREE.PlaneGeometry(WIDTH, DEPTH, COLS, ROWS);
  plane.rotateX(-Math.PI / 2);
  plane.translate(0, 0, MIDDLE);
  const pos = plane.attributes.position as THREE.BufferAttribute;
  const across = COLS + 1;
  const rand = mulberry32(99);
  const tint = new THREE.Color();
  const color: number[] = [];
  const made: Makeup = { mud: 0, stone: 0 };
  const makeup: number[] = [];
  const wet = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    if (i % 32 === 0 && tired()) await rest();
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, world.heightAt(x, z));
    groundAt(x, z, rand() * 0.6, tint, made);
    color.push(tint.r, tint.g, tint.b);
    makeup.push(made.mud, made.stone);
    if (world.toStream({ x, z })) wet[i] = 1;
  }
  plane.computeVertexNormals();
  const at = Array.from(pos.array);
  const normal = Array.from(plane.attributes.normal.array);

  // The points of the small squares, by where they are on a grid that fine. Neighbors share them, and the heights around them.
  const wide = COLS * CUTS + 3;
  const step = [WIDTH / COLS / CUTS, DEPTH / ROWS / CUTS];
  const xAt = (i: number) => i * step[0] - WIDTH / 2;
  const zAt = (j: number) => j * step[1] - DEPTH / 2 + MIDDLE;
  const heights = new Map<number, number>();
  const height = (i: number, j: number) => {
    const key = (j + 1) * wide + i + 1;
    let y = heights.get(key);
    if (y === undefined) heights.set(key, (y = world.heightAt(xAt(i), zAt(j))));
    return y;
  };
  const points = new Map<number, number>();
  const n = new THREE.Vector3();
  const speckle = mulberry32(98);
  const point = (i: number, j: number) => {
    const key = (j + 1) * wide + i + 1;
    let k = points.get(key);
    if (k !== undefined) return k;
    points.set(key, (k = at.length / 3));
    const [x, z] = [xAt(i), zAt(j)];
    at.push(x, height(i, j), z);
    n.set((height(i - 1, j) - height(i + 1, j)) / step[0], 2, (height(i, j - 1) - height(i, j + 1)) / step[1]).normalize();
    normal.push(n.x, n.y, n.z);
    groundAt(x, z, speckle() * 0.6, tint, made);
    color.push(tint.r, tint.g, tint.b);
    makeup.push(made.mud, made.stone);
    return k;
  };

  const shared = new THREE.BufferGeometry();
  const tiles: THREE.BufferGeometry[] = [];
  const v = new THREE.Vector3();
  for (let row = 0; row < ROWS; row += TILE) {
    for (let col = 0; col < COLS; col += TILE) {
      const index: number[] = [];
      for (let j = row; j < Math.min(ROWS, row + TILE); j++) {
        if (tired()) await rest();
        for (let i = col; i < Math.min(COLS, col + TILE); i++) {
          const a = j * across + i;
          const [b, c, d] = [a + across, a + across + 1, a + 1];
          if (wet[a] || wet[b] || wet[c] || wet[d] || world.toStream({ x: xAt((i + 0.5) * CUTS), z: zAt((j + 0.5) * CUTS) })) {
            for (let r = j * CUTS; r < (j + 1) * CUTS; r++) {
              for (let s = i * CUTS; s < (i + 1) * CUTS; s++) {
                const [e, f, g, h] = [point(s, r), point(s, r + 1), point(s + 1, r + 1), point(s + 1, r)];
                index.push(e, f, h, f, g, h);
              }
            }
          } else index.push(a, b, d, b, c, d);
        }
      }
      const tile = new THREE.BufferGeometry();
      tile.setIndex(index);
      const box = new THREE.Box3();
      for (const k of index) box.expandByPoint(v.fromArray(at, k * 3));
      tile.boundingBox = box;
      tile.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      tiles.push(tile);
    }
  }
  for (const [name, list, size] of [['position', at, 3], ['normal', normal, 3], ['color', color, 3], ['makeup', makeup, 2]] as const) shared.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  for (const t of tiles) t.attributes = shared.attributes;
  return tiles;
}

const ground = makeGround();

/** What the ground is made of, from art/ground.py, and how many meters of it one picture shows. */
const TEXTURES = [
  { name: 'turf', across: 2.7 },
  { name: 'mud', across: 2.3 },
  { name: 'stone', across: 2.5 },
];
const urls = TEXTURES.map((t) => modelUrl(`forest/${t.name}.webp`));
/** The middle tone all of them have (linear), from art/ground.py. */
const MIDDLE_TONE = 0.4;

export function Terrain() {
  const tiles = use(ground);

  const loaded = useLoader(THREE.TextureLoader, urls);
  const material = useMemo(() => {
    const maps = loaded.map((l) => {
      const t = l.clone();
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = SLANTED;
      t.needsUpdate = true;
      return t;
    });
    // Darker than it is painted, so that whoever stands on it stands out.
    const m = new THREE.MeshLambertMaterial({ color: '#a4a4a4', vertexColors: true });
    m.onBeforeCompile = (s) => {
      TEXTURES.forEach((t, i) => (s.uniforms[`u_${t.name}`] = { value: maps[i] }));
      s.uniforms.uContacts = { value: contacts };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 makeup;\nvarying vec2 vMakeup;\nvarying vec2 vGround;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMakeup = makeup;\nvGround = vec2(position.x, -position.z);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vMakeup;
          varying vec2 vGround;
          ${TEXTURES.map((t) => `uniform sampler2D u_${t.name};`).join('\n')}
          uniform sampler2D uContacts;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          // The turf again, turned, far larger and out of focus. It lies over all of it, so that no two repeats look the same.
          float broad = dot(texture2D(u_turf, mat2(0.8, 0.6, -0.6, 0.8) * vGround / 23.0, 4.0).rgb, vec3(${(1 / 3 / MIDDLE_TONE).toFixed(4)}));
          ${TEXTURES.map((t) => `vec3 ${t.name} = texture2D(u_${t.name}, vGround / ${t.across.toFixed(2)}).rgb;`).join('\n')}
          // One gives way to the other where its own high spots end, not in an even fade.
          vec3 share = vec3(max(0.0, 1.0 - vMakeup.x - vMakeup.y), vMakeup);
          share.x *= 0.4 + 0.6 * broad;
          share *= 0.3 + vec3(turf.g, mud.g, stone.g);
          share *= share * share;
          share /= share.x + share.y + share.z;
          diffuseColor.rgb *= (turf * share.x + mud * share.y + stone * share.z) * ${(1 / MIDDLE_TONE).toFixed(4)} * mix(1.0, broad, 1.5);
          // And darker still where something stands on it.
          diffuseColor.rgb *= 1.0 - texture2D(uContacts, (vGround + vec2(${(WIDTH / 2).toFixed(2)}, ${(DEPTH / 2 + MIDDLE).toFixed(2)})) / vec2(${WIDTH.toFixed(2)}, ${DEPTH.toFixed(2)})).r;`);
    };
    m.customProgramCacheKey = () => 'ground';
    return m;
  }, [loaded]);

  return (
    <group onClick={clickGround}>
      {tiles.map((geometry, i) => (
        <mesh key={i} geometry={geometry} material={material} receiveShadow />
      ))}
    </group>
  );
}
