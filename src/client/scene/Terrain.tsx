import { useMemo } from 'react';
import * as THREE from 'three';
import { useLoader } from '@react-three/fiber';
import { isHigh } from '../graphics';
import { modelUrl } from './assets';
import { dressGround } from './surfaces';
import { world } from '../store';
import { clickGround } from './common';
import { mulberry32 } from '../../core/world';

const tmp = new THREE.Color();
const oreNodes = world.zone.nodes.filter((n) => n.type === 'rock' || n.type === 'richOre');
const STONY_RADIUS = 4.5;
const WIDTH = 240;
const DEPTH = 315;
/** Of the whole map, which reaches further north than south. */
const MIDDLE = 29.5;

function colorAt(x: number, z: number, n: number, out: THREE.Color) {
  const zone = world.zone;
  const inOutpost = world.inOutpost({ x, z });
  const road = Math.abs(x + Math.sin(z * 0.08) * 2) < 3.2 && z > -15 && z < 30;
  const camp = Math.hypot(x - zone.camp.x, z - zone.camp.z) < zone.camp.radius;
  const f = zone.forest;
  const outside = x < f.minX || x > f.maxX || z > f.maxZ || (z < f.minZ && !inOutpost);
  if (inOutpost) {
    out.set('#6b5c47').lerp(tmp.set('#524838'), n);
    // The forest is taking it back, from the walls in, though not where people walk.
    const patch = 0.5 + 0.5 * Math.sin(x * 0.55 + 1) * Math.cos(z * 0.48);
    const green = Math.min(1, Math.max(0, 1.25 - world.toPalisade({ x, z }) / (3 + 4 * patch)));
    if (!road) out.lerp(tmp.set('#4d5535'), green * 0.85);
  }
  else if (road) out.set('#6e6150').lerp(tmp.set('#575a40'), Math.min(1, Math.max(0, z / 30)) * 0.8);
  else if (camp) out.set('#675f52').lerp(tmp.set('#55534a'), n);
  else if (outside) out.set('#3a412e').lerp(tmp.set('#454a36'), n);
  else out.set('#56603d').lerp(tmp.set('#4a4a34'), n);
  // The road from the south, with two ruts in it.
  if (z < -36) {
    const off = Math.abs(x + Math.sin(z * 0.13) * 0.5);
    if (off < 5) out.lerp(tmp.set('#6b5d49').lerp(new THREE.Color('#544a3a'), n), 0.9 * Math.min(1, (5 - off) / 2.4));
    const rut = Math.abs(Math.abs(x) - 0.98);
    if (rut < 0.8) out.lerp(tmp.set('#3f3528'), 0.55 * (1 - rut / 0.8));
  }
  // Trampled bare by goblins, in front of the crypt.
  const { door } = zone.crypt;
  const yard = Math.hypot(x - door.x + 4, z - door.z);
  if (yard < 9) out.lerp(tmp.set('#5d5240'), 0.8 * Math.min(1, (9 - yard) / 4));
  // Where the smith's cart was dragged through.
  if (x > 20 && x < 60 && z > 43 && z < 96) {
    const ruts = world.toRuts({ x, z });
    if (ruts < 2.2) out.lerp(tmp.set('#4f4231'), 0.75 * Math.min(1, 2.2 - ruts));
  }
  // And round the old mill, where it is all bark and sawdust.
  const { mill } = zone;
  const water = world.toStream({ x, z });
  const mud = Math.hypot(x - mill.x, z - mill.z);
  if (mud < 11) out.lerp(tmp.set('#5f5140'), 0.85 * Math.min(1, (11 - mud) / 5));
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
        at.push(px, world.heightAt(px, pz), pz);
        n.set(world.heightAt(px - 0.2, pz) - world.heightAt(px + 0.2, pz), 0.4, world.heightAt(px, pz - 0.2) - world.heightAt(px, pz + 0.2)).normalize();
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
      pos.setY(i, world.heightAt(x, z));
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
    t.anisotropy = 1; // Only its wide blotches show
    t.needsUpdate = true;
    return t;
  }, [loaded]);

  const material = useMemo(() => {
    const shiny = isHigh();
    const m = new (shiny ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial)({ vertexColors: true, map: soil });
    m.onBeforeCompile = (s) => dressGround(s, shiny);
    m.customProgramCacheKey = () => 'ground';
    return m;
  }, [soil]);

  return <mesh geometry={geometry} material={material} receiveShadow onClick={clickGround} />;
}
