import { useMemo } from 'react';
import * as THREE from 'three';
import { useLoader } from '@react-three/fiber';
import { modelUrl } from './assets';
import { world } from '../store';
import { clickGround } from './common';
import { trod } from './ground';
import { mulberry32 } from '../../core/world';

const tmp = new THREE.Color();
const mud = new THREE.Color();
const oreNodes = world.zone.nodes.filter((n) => n.type === 'rock' || n.type === 'richOre');
const STONY_RADIUS = 4.5;
const WIDTH = 240;
const DEPTH = 315;
/** Of the whole map, which reaches further north than south. */
const MIDDLE = 29.5;

function colorAt(x: number, z: number, n: number, out: THREE.Color) {
  const zone = world.zone;
  const inTown = world.inTown({ x, z });
  const camp = Math.hypot(x - zone.camp.x, z - zone.camp.z) < zone.camp.radius;
  const f = zone.forest;
  const outside = x < f.minX || x > f.maxX || z > f.maxZ || (z < f.minZ && !inTown);
  if (camp) out.set('#675f52').lerp(tmp.set('#55534a'), n);
  else if (outside) out.set('#3a412e').lerp(tmp.set('#454a36'), n);
  // Grazed short round the houses
  else if (z < f.minZ) out.set('#5a5a3b').lerp(tmp.set('#4d4a34'), n);
  else out.set('#56603d').lerp(tmp.set('#4a4a34'), n);
  if (z < 32) {
    const bare = trod(x, z);
    if (bare > 0) out.lerp(tmp.set('#6b5c47').lerp(mud.set('#524838'), n), bare * (z > 0 ? 0.9 - z / 50 : 0.92));
    // The road has two ruts in it.
    const rut = Math.abs(Math.abs(z - zone.road.z) - 0.98);
    if (rut < 0.8) out.lerp(tmp.set('#3f3528'), 0.55 * (1 - rut / 0.8));
  }
  // Trampled bare by goblins, in front of the crypt.
  const { door } = zone.crypt;
  const yard = Math.hypot(x - door.x + 4, z - door.z);
  if (yard < 9) out.lerp(tmp.set('#5d5240'), 0.8 * Math.min(1, (9 - yard) / 4));
  // And round their fires.
  for (const c of zone.camps) {
    const near = Math.hypot(x - c.fire.x, z - c.fire.z);
    if (near < 9) out.lerp(tmp.set('#5f5140'), 0.85 * Math.min(1, (9 - near) / 5));
  }
  const water = world.toStream({ x, z });
  // Wet banks, and gravel under the water
  if (water) out.lerp(tmp.set(water.gap < 1.5 ? '#4b4a40' : '#463f2e'), 0.85 * Math.min(1, (3.6 - water.gap) / 1.4));
  // Thin, stony soil around ore, so a cluster reads as one outcrop.
  const ore = Math.min(...oreNodes.map((o) => Math.hypot(x - o.x, z - o.z)));
  if (ore < STONY_RADIUS) out.lerp(tmp.set('#66645f'), 0.85 * Math.min(1, (STONY_RADIUS - ore) / 2));
}

/** Each square of the ground is cut into this many by this many near the stream, whose banks are steeper than the rest can show. */
const CUTS = 5;

/** The same ground, with small squares in place of large ones along the stream. */
function finer(g: THREE.BufferGeometry) {
  const pos = g.attributes.position;
  const uvs = g.attributes.uv;
  const old = g.index!.array;
  const index: number[] = [];
  const at = Array.from(pos.array);
  const color = Array.from(g.attributes.color.array);
  const normal = Array.from(g.attributes.normal.array);
  const uv = Array.from(uvs.array);
  const c = new THREE.Color();
  const n = new THREE.Vector3();
  const rand = mulberry32(98);
  // Two triangles to a square: a, b, d and b, c, d, with a and c across from each other
  for (let i = 0; i < old.length; i += 6) {
    const [a, b] = [old[i], old[i + 1]];
    const over = old[i + 4];
    const x = pos.getX(a);
    const z = pos.getZ(a);
    const dx = pos.getX(over) - x;
    const dz = pos.getZ(over) - z;
    if (!world.toStream({ x: x + dx / 2, z: z + dz / 2 }) && !world.toStream({ x, z }) && !world.toStream({ x: x + dx, z: z + dz }) && !world.toStream({ x: pos.getX(b), z: pos.getZ(b) }) && !world.toStream({ x: x + dx, z })) {
      for (let k = 0; k < 6; k++) index.push(old[i + k]);
      continue;
    }
    const first = at.length / 3;
    for (let r = 0; r <= CUTS; r++) {
      for (let s = 0; s <= CUTS; s++) {
        const px = x + (dx * s) / CUTS;
        const pz = z + (dz * r) / CUTS;
        at.push(px, world.groundAt(px, pz), pz);
        n.set(world.groundAt(px - 0.2, pz) - world.groundAt(px + 0.2, pz), 0.4, world.groundAt(px, pz - 0.2) - world.groundAt(px, pz + 0.2)).normalize();
        normal.push(n.x, n.y, n.z);
        colorAt(px, pz, rand() * 0.6, c);
        color.push(c.r, c.g, c.b);
        uv.push(uvs.getX(a) + ((uvs.getX(over) - uvs.getX(a)) * s) / CUTS, uvs.getY(a) + ((uvs.getY(over) - uvs.getY(a)) * r) / CUTS);
        if (!r || !s) continue;
        const e = first + r * (CUTS + 1) + s;
        index.push(e - CUTS - 2, e - 1, e - CUTS - 1, e - 1, e, e - CUTS - 1);
      }
    }
  }
  const out = new THREE.BufferGeometry();
  for (const [name, list, size] of [['position', at, 3], ['normal', normal, 3], ['color', color, 3], ['uv', uv, 2]] as const) out.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  out.setIndex(index);
  return out;
}

export function Terrain() {
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(WIDTH, DEPTH, 160, 210);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, MIDDLE);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const rand = mulberry32(99);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, world.groundAt(x, z));
      colorAt(x, z, rand() * 0.6, c);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return finer(g);
  }, []);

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

  return (
    <mesh geometry={geometry} receiveShadow onClick={clickGround}>
      <meshLambertMaterial vertexColors map={soil} />
    </mesh>
  );
}
