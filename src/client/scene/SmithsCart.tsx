// The smith's cart, where the goblins gave up on it, and the way they dragged it there from the road.
import { useMemo } from 'react';
import * as THREE from 'three';
import type { ClueConfig } from '../../core/config';
import { mulberry32 } from '../../core/world';
import { config, world } from '../store';
import { clickable } from './common';
import { OwnModel } from './Forest';

const { cart } = config.zone;
const h = (x: number, z: number) => world.heightAt(x, z);
const LOOKS: Partial<Record<ClueConfig['look'], string>> = { roadCamp: 'road_camp', tongs: 'tongs', anvilBlock: 'anvil_block' };

/** Half the distance between the wheels, and how wide each sinks in. */
const AXLE = 0.78;
const RUT = 0.26;

/** Two ruts that can't keep straight, and small feet between them: dark in the middle, and nothing at the edges. */
function makeRuts() {
  const line = new THREE.CatmullRomCurve3(cart.ruts.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const length = line.getLength();
  const steps = Math.round(length / 0.35);
  const rand = mulberry32(41);
  const at: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const put = (x: number, z: number, alpha: number) => {
    at.push(x, h(x, z) + 0.035, z);
    color.push(0.024, 0.017, 0.011, alpha);
    return at.length / 3 - 1;
  };
  const spots = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const p = line.getPointAt(t);
    const d = line.getTangentAt(t);
    const side = { x: d.z, z: -d.x };
    const sway = 0.34 * Math.sin(t * length * 0.62) + 0.16 * Math.sin(t * length * 1.7 + 1);
    return { t, d, side, x: p.x + side.x * sway, z: p.z + side.z * sway };
  });
  for (const s of [-1, 1]) {
    let last: number[] | null = null;
    for (const { t, side, x, z } of spots) {
      // One side sinks in deeper towards the end, where the wheel is going.
      const deep = (0.62 + 0.25 * rand() + (s < 0 ? 0.2 * t : -0.12 * t)) * Math.min(1, t * 14, (1 - t) * 14);
      const wide = RUT * (0.85 + 0.35 * rand());
      const row = [-wide, 0, wide].map((w, k) => put(x + side.x * (s * AXLE + w), z + side.z * (s * AXLE + w), k === 1 ? deep : 0));
      if (last) for (const k of [0, 1]) index.push(last[k], row[k], last[k + 1], last[k + 1], row[k], row[k + 1]);
      last = row;
    }
  }
  for (const { t, d, side, x, z } of spots)
    for (let n = 0; n < 2; n++) {
      if (t < 0.02 || t > 0.97) continue;
      const off = (rand() - 0.5) * 1.15;
      const on = (rand() - 0.5) * 0.35;
      const turn = (rand() - 0.5) * 0.7;
      const [ax, az] = [d.x * Math.cos(turn) - d.z * Math.sin(turn), d.z * Math.cos(turn) + d.x * Math.sin(turn)];
      const [cx, cz] = [x + side.x * off + d.x * on, z + side.z * off + d.z * on];
      const mid = put(cx, cz, 0.75);
      const rim = Array.from({ length: 7 }, (_, k) => {
        const a = (k / 7) * Math.PI * 2;
        const [u, v] = [Math.cos(a) * 0.15, Math.sin(a) * 0.075];
        return put(cx + ax * u - az * v, cz + az * u + ax * v, 0);
      });
      rim.forEach((r, k) => index.push(mid, rim[(k + 1) % 7], r));
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
  g.setIndex(index);
  return g;
}

export function SmithsCart() {
  const ruts = useMemo(makeRuts, []);
  return (
    <>
      <OwnModel path="outpost/smith_cart.glb" position={[cart.x, h(cart.x, cart.z), cart.z]} rotation={[0, cart.yaw, 0]} />
      <mesh geometry={ruts}>
        <meshBasicMaterial vertexColors transparent depthWrite={false} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
      </mesh>
      {cart.clues.map(({ id, look, x, z, yaw }) => (
        <group key={id} position={[x, h(x, z), z]} rotation={[0, yaw ?? 0, 0]} {...clickable(id, 'interact')}>
          <OwnModel path={`outpost/${LOOKS[look]}.glb`} scale={look === 'tongs' ? 1.35 : 1} />
          <mesh position={[0, 0.35, 0]} visible={false}>
            <boxGeometry args={[1.3, 0.7, 1.3]} />
          </mesh>
        </group>
      ))}
    </>
  );
}
