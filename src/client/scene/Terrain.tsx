import { useMemo } from 'react';
import * as THREE from 'three';
import { useLoader } from '@react-three/fiber';
import { modelUrl } from './assets';
import { world } from '../store';
import { clickGround } from './common';
import { mulberry32 } from '../../core/world';

const tmp = new THREE.Color();
const oreNodes = world.zone.nodes.filter((n) => n.type === 'rock' || n.type === 'richOre');
const STONY_RADIUS = 4.5;
const WIDTH = 240;
const DEPTH = 270;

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
  // Trampled bare by goblins, in front of the crypt.
  const { door } = zone.crypt;
  const yard = Math.hypot(x - door.x + 4, z - door.z);
  if (yard < 9) out.lerp(tmp.set('#5d5240'), 0.8 * Math.min(1, (9 - yard) / 4));
  // Where the smith's cart was dragged through.
  if (x < 0 && x > -54 && z > 8 && z < 32) {
    const ruts = world.toRuts({ x, z });
    if (ruts < 2.2) out.lerp(tmp.set('#4f4231'), 0.75 * Math.min(1, 2.2 - ruts));
  }
  // And round the old mill, where it is all bark and sawdust.
  const { mill } = zone;
  const mud = Math.hypot(x - mill.x, z - mill.z);
  if (mud < 11) out.lerp(tmp.set('#5f5140'), 0.85 * Math.min(1, (11 - mud) / 5));
  // Thin, stony soil around ore, so a cluster reads as one outcrop.
  const ore = Math.min(...oreNodes.map((o) => Math.hypot(x - o.x, z - o.z)));
  if (ore < STONY_RADIUS) out.lerp(tmp.set('#66645f'), 0.85 * Math.min(1, (STONY_RADIUS - ore) / 2));
}

export function Terrain() {
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(WIDTH, DEPTH, 160, 180);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, 52);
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
    return g;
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
