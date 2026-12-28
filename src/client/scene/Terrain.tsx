import { use, useMemo } from 'react';
import * as THREE from 'three';
import { useLoader } from '@react-three/fiber';
import { modelUrl } from './assets';
import { world } from '../store';
import { clickGround } from './common';
import { contacts, MAP } from './contacts';
import { trod } from './ground';
import { mulberry32 } from '../../core/world';

const c = (hex: string) => new THREE.Color(hex);
/** What the ground is made of, each in two shades that it wavers between. Read once: there are a lot of points to color. */
const CAMP = [c('#675f52'), c('#55534a')] as const;
const OUTSIDE = [c('#3a412e'), c('#454a36')] as const;
/** Grazed short round the houses */
const GRAZED = [c('#5a5a3b'), c('#4d4a34')] as const;
const WOODS = [c('#56603d'), c('#4a4a34')] as const;
const TROD = [c('#6b5c47'), c('#524838')] as const;
const RUT = c('#3f3528');
const YARD = c('#5d5240');
const FIRESIDE = c('#5f5140');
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

function colorAt(x: number, z: number, n: number, out: THREE.Color) {
  const zone = world.zone;
  const inTown = world.inTown({ x, z });
  const camp = Math.hypot(x - zone.camp.x, z - zone.camp.z) < zone.camp.radius;
  const f = zone.forest;
  const outside = x < f.minX || x > f.maxX || z > f.maxZ || (z < f.minZ && !inTown);
  const [light, dark] = camp ? CAMP : outside ? OUTSIDE : z < f.minZ ? GRAZED : WOODS;
  out.copy(light).lerp(dark, n);
  if (z < 32) {
    const bare = trod(x, z);
    if (bare > 0) out.lerp(tmp.copy(TROD[0]).lerp(TROD[1], n), bare * (z > 0 ? 0.9 - z / 50 : 0.92));
    // The road has two ruts in it.
    const rut = Math.abs(Math.abs(z - zone.road.z) - 0.98);
    if (rut < 0.8) out.lerp(RUT, 0.55 * (1 - rut / 0.8));
  }
  // Trampled bare by goblins, in front of the crypt.
  const { door } = zone.crypt;
  const yard = Math.hypot(x - door.x + 4, z - door.z);
  if (yard < 9) out.lerp(YARD, 0.8 * Math.min(1, (9 - yard) / 4));
  // And round their fires.
  for (const { fire } of zone.camps) {
    const near = Math.hypot(x - fire.x, z - fire.z);
    if (near < 9) out.lerp(FIRESIDE, 0.85 * Math.min(1, (9 - near) / 5));
  }
  const water = world.toStream({ x, z });
  // Wet banks, and gravel under the water
  if (water) out.lerp(water.gap < 1.5 ? GRAVEL : BANK, 0.85 * Math.min(1, (3.6 - water.gap) / 1.4));
  // Thin, stony soil around ore, so a cluster reads as one outcrop.
  let ore = Infinity;
  for (const o of oreNodes) ore = Math.min(ore, Math.hypot(x - o.x, z - o.z));
  if (ore < STONY_RADIUS) out.lerp(STONY, 0.85 * Math.min(1, (STONY_RADIUS - ore) / 2));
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
  const wet = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    if (i % 32 === 0 && tired()) await rest();
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, world.groundAt(x, z));
    colorAt(x, z, rand() * 0.6, tint);
    color.push(tint.r, tint.g, tint.b);
    if (world.toStream({ x, z })) wet[i] = 1;
  }
  plane.computeVertexNormals();
  const at = Array.from(pos.array);
  const normal = Array.from(plane.attributes.normal.array);
  const uv = Array.from(plane.attributes.uv.array);

  // The points of the small squares, by where they are on a grid that fine. Neighbors share them, and the heights around them.
  const wide = COLS * CUTS + 3;
  const step = [WIDTH / COLS / CUTS, DEPTH / ROWS / CUTS];
  const xAt = (i: number) => i * step[0] - WIDTH / 2;
  const zAt = (j: number) => j * step[1] - DEPTH / 2 + MIDDLE;
  const heights = new Map<number, number>();
  const height = (i: number, j: number) => {
    const key = (j + 1) * wide + i + 1;
    let y = heights.get(key);
    if (y === undefined) heights.set(key, (y = world.groundAt(xAt(i), zAt(j))));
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
    colorAt(x, z, speckle() * 0.6, tint);
    color.push(tint.r, tint.g, tint.b);
    uv.push(i / COLS / CUTS, 1 - j / ROWS / CUTS);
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
  for (const [name, list, size] of [['position', at, 3], ['normal', normal, 3], ['color', color, 3], ['uv', uv, 2]] as const) shared.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  for (const t of tiles) t.attributes = shared.attributes;
  return tiles;
}

const ground = makeGround();

export function Terrain() {
  const tiles = use(ground);

  const loaded = useLoader(THREE.TextureLoader, modelUrl('forest/ground.png'));
  const soil = useMemo(() => {
    const t = loaded.clone();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    // One tile every 7 m; the plane's UVs run 0 to 1 across the whole map.
    t.repeat.set(WIDTH / 7, DEPTH / 7);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  }, [loaded]);

  // A little darker than it is painted, so that whoever stands on it stands out.
  const material = useMemo(() => {
    const m = new THREE.MeshLambertMaterial({ color: '#dcdcdc', vertexColors: true, map: soil });
    // And darker still where something stands on it.
    m.onBeforeCompile = (s) => {
      s.uniforms.uContacts = { value: contacts };
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uContacts;').replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb *= 1.0 - texture2D(uContacts, vMapUv / vec2(${(WIDTH / 7).toFixed(5)}, ${(DEPTH / 7).toFixed(5)})).r;`,
      );
    };
    m.customProgramCacheKey = () => 'ground';
    return m;
  }, [soil]);

  return (
    <group onClick={clickGround}>
      {tiles.map((geometry, i) => (
        <mesh key={i} geometry={geometry} material={material} receiveShadow />
      ))}
    </group>
  );
}
