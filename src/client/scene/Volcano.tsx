// The far side of the mage's gate: a ledge on the rim of a crater, and a path winding down to the lake of lava at the bottom.
// How the ground lies, and what can be walked on, is in core/volcano.ts.
import { useEffect, useMemo } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { DIGS, LAKE, LAVA, onPath } from '../../core/volcano';
import { mulberry32 } from '../../core/world';
import { config, uiStore, world } from '../store';
import { modelUrl } from './assets';
import { clickGround } from './common';
import { OwnModel } from './Forest';
import { boulder, column, ground, lava, lavaMaterial, Many, plume, rockMaterial, runs, sky, sparks } from './rock';

const { town } = config.zone;
const { shift, crater } = config.zone.volcano;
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
    if (s > 0.15 && world.canWalk({ x: x + shift.x, z: z + shift.z })) continue;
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

/** The ground in squares, so that only those in view are drawn. They share the one set of points. */
function tiles(whole: THREE.BufferGeometry, material: THREE.Material) {
  const at = whole.attributes.position;
  const { array: corners } = whole.index!;
  const squares = new Map<string, number[]>();
  for (let i = 0; i < corners.length; i += 3) {
    const key = `${Math.floor(at.getX(corners[i]) / TILE)} ${Math.floor(at.getZ(corners[i]) / TILE)}`;
    let square = squares.get(key);
    if (!square) squares.set(key, (square = []));
    square.push(corners[i], corners[i + 1], corners[i + 2]);
  }
  const land = new THREE.Group();
  for (const square of squares.values()) {
    const g = new THREE.BufferGeometry();
    Object.assign(g.attributes, whole.attributes);
    g.setIndex(square);
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    for (const i of square) box.expandByPoint(point.fromBufferAttribute(at, i));
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    land.add(mesh);
  }
  return land;
}
/** How wide they are, in meters. */
const TILE = 41;

function build(stone: THREE.Texture) {
  const all = new THREE.Group();
  const flat = rockMaterial(stone, { flat: true, reach: 6, glow: 0.42 });
  const land = tiles(ground(h, 122, 1.1, { x: crater.x, z: crater.z - 17 }), rockMaterial(stone, { reach: 6, glow: 0.42 }));
  const lake = new THREE.Mesh(new THREE.CircleGeometry(38, 48).rotateX(-Math.PI / 2), lavaMaterial({ flow: new THREE.Vector2(0.12, 0.2), crust: 0.75 }));
  lake.position.set(crater.x, LAVA, crater.z);
  const falls = lavaMaterial({ flow: new THREE.Vector2(0, 0.8), crust: 0.5, falls: true });
  const smoke = plume(LAKE + 4, 72);
  smoke.position.copy(lake.position);
  // Only the ground is there to be tapped on.
  for (const o of [lake, smoke]) o.raycast = () => {};
  land.position.set(shift.x, 0, shift.z);
  all.add(smoke, lake, spill(2.5, 26, falls), spill(1.9, 27.6, falls), sky(0.8, new THREE.Color(SMOKE)), sparks(uiStore.get().touch ? 200 : 380, 0.45));

  const many = new Many(column(), flat);
  const rand = mulberry32(8);
  // They hold up the wall above the path, and stand at the edge of the clearing where the forest has old pines.
  for (let i = 0; i < 46; i++) {
    const p = onPath(0.03 + (i / 46) * 1.7, 6.6 + rand());
    if (DIGS.some((d) => Math.abs(d - (0.03 + (i / 46) * 1.7)) < 0.035)) continue;
    cluster(many, crater.x + p.x, crater.z + p.z, 1.4 + rand() * 0.9, 3 + rand() * 7, 60 + i);
  }
  town.trees.forEach((t, i) => cluster(many, t.x, t.z, 1.05, 3.4 + i, 300 + i));
  for (const [x, z, wide, tall] of [[-17.5, -4, 2.4, 6.5], [18, -7, 2, 5], [-18.5, -20, 2.2, 7], [19, -26, 2.4, 8]]) cluster(many, x, z, wide, tall, 400 + x);
  many.into(all);
  rubble(flat, all);
  lamps(all);
  all.position.set(shift.x, 0, shift.z);
  return { all, land, lake, smoke };
}

/** Lamps on posts along the drop, to find the way by. They light nothing: the rock would need a lamp for each. */
function lamps(into: THREE.Object3D) {
  const wood = new THREE.MeshLambertMaterial({ color: 0x2a1a10 });
  const iron = new THREE.MeshLambertMaterial({ color: 0x17161a });
  const post = new Many(new THREE.CylinderGeometry(0.05, 0.07, 2.1, 6).translate(0, 1.05, 0), wood);
  const cage = new Many(new THREE.CylinderGeometry(0.1, 0.075, 0.23, 6, 1, true).translate(0, 2.2, 0), iron);
  const lid = new Many(new THREE.ConeGeometry(0.17, 0.12, 6).translate(0, 2.4, 0), iron);
  const flame = new Many(new THREE.SphereGeometry(0.085, 8, 6).translate(0, 2.2, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 0.85, 0.3) }));
  const halos: number[] = [];
  for (let turn = 0.05; turn < 1.75; turn += 0.115) {
    const p = onPath(turn, -4.3);
    const [x, z] = [crater.x + p.x, crater.z + p.z];
    const y = h(x, z) - 0.05;
    for (const part of [post, cage, lid, flame]) part.add(x, y, z, [1, 1, 1], turn * 20);
    halos.push(x, y + 2.2, z);
  }
  for (const part of [post, cage, lid, flame]) part.into(into, part === post);
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(halos, 3));
  into.add(new THREE.Points(g, new THREE.PointsMaterial({ map: softDot(), color: 0xb0561c, size: 1.7, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
}

function softDot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, '#fff');
  fade.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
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
      [place.all, place.land].forEach((part) => part.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      })),
    [place],
  );
  useFrame(({ clock }) => {
    if (!shown) return;
    lava.time.value = clock.elapsedTime;
    lava.level.value = place.lake.position.y = place.smoke.position.y = world.lavaAt(Date.now()).level;
  });
  return (
    <>
      <FarSight shown={shown} />
      <primitive object={place.all} />
      <primitive object={place.land} onClick={clickGround} />
      {DIGS.map((turn) => {
        const p = onPath(turn, 6.6);
        const [x, z] = [crater.x + p.x, crater.z + p.z];
        const mouth = onPath(turn);
        return <OwnModel key={turn} path="outpost/mine.glb" position={[x + shift.x, h(crater.x + mouth.x, crater.z + mouth.z) - 0.1, z + shift.z]} rotation={[0, Math.atan2(-p.x, -p.z), 0]} />;
      })}
    </>
  );
}
