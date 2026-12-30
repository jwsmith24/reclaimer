// The far side of the mage's gate: a ledge on the rim of a crater, with a lake of lava at the bottom of it.
// How the ground lies is in core/volcano.ts. Only the ledge can be walked on so far.
import { useEffect, useMemo } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { LAKE, LAVA, onPath } from '../../core/volcano';
import { mulberry32 } from '../../core/world';
import { config, uiStore, world } from '../store';
import { modelUrl } from './assets';
import { clickGround } from './common';
import { boulder, column, ground, lava, lavaMaterial, Many, plume, rockMaterial, runs, sky, sparks } from './rock';

const { town } = config.zone;
const { shift, ledge, crater } = config.zone.volcano;
/** Everything is placed as if the camp were the one in the forest, and moved here all together. */
const h = (x: number, z: number) => world.heightAt(x + shift.x, z + shift.z);
/** The color of the smoke that far things are lost in. */
export const SMOKE = '#1c0e0b';
/** How far there is to see here, in meters. The far wall of the crater is a good way off. */
export const VOLCANO_END = 230;

/** A cluster of basalt columns, tallest in the middle. */
function cluster(many: Many, x: number, z: number, wide: number, tall: number, seed: number) {
  const rand = mulberry32(seed);
  const s = 0.95;
  const reach = Math.ceil(wide / s) + 1;
  for (let i = -reach; i <= reach; i++)
    for (let j = -reach; j <= reach; j++) {
      const [a, b] = [(i + (j % 2 ? 0.5 : 0)) * s, j * s * 0.87];
      const r = Math.hypot(a, b) / wide;
      if (r > 1) continue;
      many.add(x + a, Math.max(LAVA - 1.5, h(x + a, z + b)) - 0.6, z + b, [s * 1.06, 0.6 + tall * (1 - r ** 1.6) * (0.55 + 0.6 * rand()), s * 1.06], Math.PI / 6 + (rand() - 0.5) * 0.06, 0.8 + 0.5 * rand());
    }
}

function rubble(stone: THREE.Material, into: THREE.Object3D) {
  const rand = mulberry32(9);
  const kinds = [1, 2, 3].map((k) => new Many(boulder(9 + k, 1), stone));
  for (let i = 0; i < 900; i++) {
    const [x, z] = [crater.x + (rand() - 0.5) * 156, crater.z + (rand() - 0.5) * 156];
    const y = h(x, z);
    if (y < LAVA + 0.3) continue;
    const slope = Math.abs(h(x + 1, z) - y) + Math.abs(h(x, z + 1) - y);
    if (slope > 2.2) continue;
    const s = 0.12 + 0.35 * rand() ** 3 + (slope > 1.2 ? rand() * 0.9 : 0);
    // Only what can be stepped over lies where people walk.
    if ([town, ledge].some((r) => x > r.minX - 1 && x < r.maxX + 1 && z > r.minZ - 1 && z < r.maxZ + 1) && s > 0.15) continue;
    kinds[i % 3].add(x, y - s * (0.05 + slope * 0.2), z, [s * (0.8 + rand() * 0.6), s * (0.7 + rand() * 0.5), s], rand() * 6, 0.7 + rand() * 0.7);
  }
  for (const k of kinds) k.into(into, false);
}

/** Lava down the wall of the crater, from under the edge of the path into the lake. */
function spill(turn: number, out: number, material: THREE.Material) {
  const at = (r: number, a: number) => [crater.x - Math.sin(a) * r, crater.z - Math.cos(a) * r];
  const [[ax, az], [bx, bz]] = [at(out, turn), at(LAKE - 3, turn + 0.1)];
  const line = Array.from({ length: 22 }, (_, i) => {
    const [x, z] = [ax + ((bx - ax) * i) / 21, az + ((bz - az) * i) / 21];
    return new THREE.Vector3(x, Math.max(LAVA - 0.4, h(x, z) + 0.2), z);
  });
  return new THREE.Mesh(runs(line, 3.4), material);
}

function build(stone: THREE.Texture) {
  const all = new THREE.Group();
  const flat = rockMaterial(stone, { flat: true, reach: 8, glow: 0.75 });
  const land = new THREE.Mesh(ground(h, 122, 1.1, { x: crater.x, z: crater.z - 17 }), rockMaterial(stone, { reach: 8, glow: 0.75 }));
  land.receiveShadow = true;
  const lake = new THREE.Mesh(new THREE.CircleGeometry(LAKE + 7, 48).rotateX(-Math.PI / 2), lavaMaterial({ flow: new THREE.Vector2(0.12, 0.2), crust: 0.75 }));
  lake.position.set(crater.x, LAVA, crater.z);
  const falls = lavaMaterial({ flow: new THREE.Vector2(0, 0.8), crust: 0.5, falls: true });
  const smoke = plume(LAKE + 4, 72);
  smoke.position.copy(lake.position);
  all.add(land, smoke, lake, spill(2.5, 26, falls), spill(1.9, 27.6, falls), sky(0.8, new THREE.Color(SMOKE)), sparks(uiStore.get().touch ? 200 : 380, 0.45));

  const many = new Many(column(), flat);
  const rand = mulberry32(8);
  // They hold up the wall above the path, and stand at the edge of the clearing where the forest has old pines.
  for (let i = 0; i < 46; i++) {
    const p = onPath(0.03 + (i / 46) * 1.7, 5.4 + rand());
    cluster(many, crater.x + p.x, crater.z + p.z, 1.4 + rand() * 0.9, 3 + rand() * 7, 60 + i);
  }
  town.trees.forEach((t, i) => cluster(many, t.x, t.z, 1.05, 3.4 + i, 300 + i));
  for (const [x, z, wide, tall] of [[-17.5, -4, 2.4, 6.5], [18, -7, 2, 5], [-18.5, -20, 2.2, 7], [19, -26, 2.4, 8]]) cluster(many, x, z, wide, tall, 400 + x);
  many.into(all);
  rubble(flat, all);
  all.position.set(shift.x, 0, shift.z);
  return all;
}

/** The camera sees no farther than the mist in the forest, and a great deal farther here. */
function FarSight({ shown }: { shown: boolean }) {
  const { camera } = useThree();
  useEffect(() => {
    if (!shown) return;
    const p = camera as THREE.PerspectiveCamera;
    const was = p.far;
    p.far = VOLCANO_END;
    p.updateProjectionMatrix();
    return () => {
      p.far = was;
      p.updateProjectionMatrix();
    };
  }, [camera, shown]);
  return null;
}

export function Volcano({ shown }: { shown: boolean }) {
  const picture = useLoader(THREE.TextureLoader, modelUrl('forest/stone.webp'));
  const place = useMemo(() => {
    const stone = picture.clone();
    stone.wrapS = stone.wrapT = THREE.RepeatWrapping;
    stone.colorSpace = THREE.SRGBColorSpace;
    stone.needsUpdate = true;
    return build(stone);
  }, [picture]);
  useEffect(
    () => () =>
      place.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      }),
    [place],
  );
  useFrame(({ clock }) => {
    if (shown) lava.time.value = clock.elapsedTime;
  });
  return (
    <>
      <FarSight shown={shown} />
      <primitive object={place} />
      {/* Unseen: what a tap on the ground lands on, since there is far more of the rest than it is worth looking through. */}
      <group position={[shift.x, 0, shift.z]} onClick={clickGround}>
        {[town, ledge].map((r) => (
          <mesh key={r.minZ} position={[(r.minX + r.maxX) / 2, 0, (r.minZ + r.maxZ) / 2]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
            <planeGeometry args={[r.maxX - r.minX, r.maxZ - r.minZ]} />
          </mesh>
        ))}
      </group>
    </>
  );
}
