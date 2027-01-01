// The ancient foundry, under the mine: a ledge inside its doors, and a ramp winding down round the casting pit to the pool at the
// bottom, which has never gone cold. In the code the metal is still lava.
// How the ground lies, and what can be walked on, is in core/foundry.ts.
import { useEffect, useMemo } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { DIGS, LAKE, LAVA, onPath } from '../../core/foundry';
import { mulberry32 } from '../../core/world';
import { config, uiStore, world } from '../store';
import { modelUrl } from './assets';
import { clickable, clickGround } from './common';
import { Flames } from './Fire';
import { OwnModel } from './Forest';
import { Machines } from './Machines';
import { beam, boulder, column, gear, ground, ladle, lava, lavaMaterial, link, Many, pier, plume, rockMaterial, runs, sparks, vault } from './rock';
import { SeeThrough } from './Town';

const { town } = config.zone;
const { shift, crater, door } = config.zone.foundry;
/** Everything is placed as if the camp were the one in the forest, and moved here all together. */
const h = (x: number, z: number) => world.heightAt(x + shift.x, z + shift.z);
/** The color of the smoke that far things are lost in. */
export const SMOKE = '#1c0e0b';
/** How far there is to see here, in meters. The far wall of the pit is a good way off. */
export const FOUNDRY_END = 230;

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
  all.add(smoke, lake, spill(2.5, 26, falls), spill(1.9, 27.6, falls), vault(new THREE.Color(SMOKE)), sparks(uiStore.get().touch ? 200 : 380, 0.45));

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
  const wheels = works(all, flat, falls);
  all.position.set(shift.x, 0, shift.z);
  return { all, land, lake, smoke, wheels };
}

/** How high the ladles hang, over the pool, and how far each has tipped: x, y, z, across, tip. */
const LADLES = [[-5, -13, -4, 7.5, 0], [7.5, -8, 5, 9, 0], [-7, -17, 9, 6, 0.55]] as const;
/** Where the beams cross the pit, above the ramp. */
const BEAMS = 11;

/** What makes it a foundry: piers up into the dark, beams across the pit with ladles on chains, and wheels that still turn. */
function works(into: THREE.Object3D, stone: THREE.Material, falls: THREE.Material) {
  const piers = new Many(pier(), stone);
  const beams = new Many(beam(), stone);
  const links = new Many(link(), stone);
  const pots = new Many(ladle(), stone);
  const hot = new Many(new THREE.CircleGeometry(0.45, 18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 0.62, 0.09) }));
  const round = 14;
  for (let i = 0; i < round; i++) {
    const a = ((i + 0.5) / round) * Math.PI * 2;
    const [x, z] = [crater.x - Math.sin(a) * 65.5, crater.z - Math.cos(a) * 65.5];
    // Not in front of the doors
    if (z < 24 && Math.abs(x) < 24) continue;
    piers.add(x, h(x, z) - 2, z, [5.2, 46, 5.2], a, 0.9 + 0.2 * Math.sin(i * 7));
  }
  for (const z of [-4, 5, 9]) beams.add(crater.x, BEAMS, crater.z + z, [138, 1.6, 1.3]);
  for (const x of [-34, 0, 34]) beams.add(crater.x + x, BEAMS - 1.3, crater.z + 2.500, [1.1, 1, 112]);
  for (const [dx, y, dz, wide, tip] of LADLES) {
    const [x, z] = [crater.x + dx, crater.z + dz];
    pots.add(x, y, z, [wide, wide * 0.9, wide], 0, 1, tip);
    hot.add(x, y - wide * (tip ? 0.1 : 0.06), z, [wide * 0.98, 1, wide * (tip ? 0.8 : 0.98)], 0, 1, tip * 0.4);
    for (const side of [-1, 1]) for (let up = y + 0.3, i = 0; up < BEAMS; up += 0.62, i++) links.add(x + side * wide * 0.52, up, z, [1, 1, 1], i % 2 ? Math.PI / 2 : 0);
    if (!tip) continue;
    // It has been pouring for as long as anybody has been gone.
    const lip = z + wide * 0.46;
    into.add(new THREE.Mesh(runs(Array.from({ length: 10 }, (_, i) => new THREE.Vector3(x, mix(y - 1.2, LAVA, i / 9), lip + 1.6 * Math.sqrt(i / 9))), 1.5), falls));
  }
  for (const many of [piers, beams, links, pots, hot]) many.into(into, false);
  const teeth = gear(22);
  return ([[-58, 1, 62, 15], [-57, 13, 76.5, 11], [58, -2, 88, 17]] as const).map(([x, y, z, wide], i) => {
    const wheel = new THREE.Mesh(teeth, stone);
    wheel.scale.set(wide, wide, wide * 1.3);
    wheel.position.set(x, y, z);
    wheel.rotation.set(0, Math.atan2(crater.x - x, crater.z - z), 0, 'YXZ');
    wheel.userData.turns = (i % 2 ? -1 : 1) * (1.6 / wide);
    into.add(wheel);
    return wheel;
  });
}
const mix = THREE.MathUtils.lerp;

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
    p.far = FOUNDRY_END;
    p.updateProjectionMatrix();
    return () => {
      p.far = was;
      p.updateProjectionMatrix();
    };
  }, [camera, shown]);
  return null;
}

export function Foundry({ shown }: { shown: boolean }) {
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
    for (const wheel of place.wheels) wheel.rotation.z = clock.elapsedTime * wheel.userData.turns;
    lava.level.value = place.lake.position.y = place.smoke.position.y = world.lavaAt(Date.now()).level;
  });
  return (
    <>
      <FarSight shown={shown} />
      <Machines shown={shown} />
      <primitive object={place.all} />
      <primitive object={place.land} onClick={clickGround} />
      {[...DIGS, 2.075].map((turn) => {
        const p = onPath(turn, turn > 1.75 ? 7 : 5.6);
        const mouth = onPath(turn);
        return (
          <group key={turn} position={[crater.x + p.x + shift.x, h(crater.x + mouth.x, crater.z + mouth.z) - 0.1, crater.z + p.z + shift.z]} rotation={[0, Math.atan2(-p.x, -p.z), 0]}>
            <Furnace />
          </group>
        );
      })}
      <Doors x={door.x + shift.x} z={door.z + shift.z - 0.6} yaw={0} id="foundry-exit" />
    </>
  );
}

const EMBERS = new THREE.Color(1.5, 0.36, 0.05);

/** The mouth of one of the old furnaces, in the wall beside the ramp. */
const Furnace = () => (
  <>
    <OwnModel path="crypt/arch_wide.glb" scale={1.15} />
    <mesh position={[0, 1.5, -0.25]}>
      <planeGeometry args={[3.9, 3]} />
      <meshBasicMaterial color="#090504" fog={false} />
    </mesh>
    <mesh position={[0, 0.45, -0.2]}>
      <planeGeometry args={[3.2, 0.5]} />
      <meshBasicMaterial color={EMBERS} fog={false} />
    </mesh>
    {[-1.2, -0.6, 0, 0.6, 1.2].map((x) => (
      <mesh key={x} position={[x, 0.9, -0.05]}>
        <cylinderGeometry args={[0.05, 0.05, 1.8, 6]} />
        <meshLambertMaterial color="#1b1a1d" />
      </mesh>
    ))}
  </>
);

/** How far behind its front the middle of the building is. */
const FRONT = 4.5;

/** The stone front with the heavy doors in it, the same from either side. `z` is where the front stands, and it looks along `yaw`. */
export const Doors = ({ x, z, yaw, id }: { x: number; z: number; yaw: number; id: string }) => (
  <group {...clickable(id, 'interact')}>
    <SeeThrough size={[8, 5.4, 10]} position={[x - Math.sin(yaw) * FRONT, -0.12, z - Math.cos(yaw) * FRONT]} rotation={[0, yaw, 0]}>
      <OwnModel path="crypt/crypt.glb" />
    </SeeThrough>
    {[-2.9, 2.9].map((side) => (
      <group key={side} position={[x + Math.cos(yaw) * side + Math.sin(yaw) * 3, -0.05, z - Math.sin(yaw) * side + Math.cos(yaw) * 3]}>
        <OwnModel path="crypt/brazier.glb" />
        <group position={[0, 0.95, 0]} scale={0.5}>
          <Flames />
        </group>
      </group>
    ))}
  </group>
);
