import { useMemo } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { world } from '../store';
import { sendIntent } from '../store';
import { wasClick } from '../controller';
import { mulberry32 } from '../../core/world';

const tmp = new THREE.Color();
const oreNodes = world.zone.nodes.filter((n) => n.type === 'rock' || n.type === 'richOre');
const STONY_RADIUS = 4.5;

function colorAt(x: number, z: number, n: number, out: THREE.Color) {
  const zone = world.zone;
  const o = zone.outpost;
  const inOutpost = x > o.minX - 1 && x < o.maxX + 1 && z > o.minZ - 1 && z < o.maxZ + 1;
  const road = Math.abs(x + Math.sin(z * 0.08) * 2) < 3.2 && z > -30 && z < 30;
  const camp = Math.hypot(x - zone.camp.x, z - zone.camp.z) < zone.camp.radius;
  const f = zone.forest;
  const outside = x < f.minX || x > f.maxX || z > f.maxZ || (z < f.minZ && !inOutpost);
  if (inOutpost) out.set('#7d6748').lerp(tmp.set('#6a5a3e'), n);
  else if (road) out.set('#8a7352').lerp(tmp.set('#6f7a45'), Math.min(1, Math.max(0, z / 30)) * 0.8);
  else if (camp) out.set('#7c705c').lerp(tmp.set('#6b6a58'), n);
  else if (outside) out.set('#3a4f26').lerp(tmp.set('#4a5a30'), n);
  else out.set('#5d7a3a').lerp(tmp.set('#4a6a2e'), n);
  // Thin, stony soil around ore, so a cluster reads as one outcrop.
  const ore = Math.min(...oreNodes.map((o) => Math.hypot(x - o.x, z - o.z)));
  if (ore < STONY_RADIUS) out.lerp(tmp.set('#77726a'), 0.85 * Math.min(1, (STONY_RADIUS - ore) / 2));
}

export function Terrain() {
  const geometry = useMemo(() => {
    const w = 240;
    const d = 270;
    const g = new THREE.PlaneGeometry(w, d, 160, 180);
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

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    // Clicking empty ground clears the target, as in most tab-target games.
    if (e.button === 0 && wasClick()) sendIntent({ type: 'target', targetId: null });
  };

  return (
    <mesh geometry={geometry} receiveShadow onClick={onClick}>
      <meshLambertMaterial vertexColors />
    </mesh>
  );
}
