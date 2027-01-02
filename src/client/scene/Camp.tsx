// Your camp, in the clearing on the far side of the mage's gate: a fire, your chest, a tent, and everything you make things at.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { StructureConfig } from '../../core/config';
import { isPlant, type BagEntity, type GameState, type StructureEntity } from '../../core/types';
import { GREAT } from '../../core/story';
import { isExplored, useLostPacks } from '../chart';
import { config, gameStore, localPlayer, useGame, world } from '../store';
import { clickable, smoothing } from './common';
import { Alive, atWork, awake } from './Alive';
import { embered, stoke } from './ember';
import { Flames } from './Fire';
import { ThirstyFlask } from './Flask';
import { CampInAJar, MOUTH, outOfJar } from './Jar';
import { type Glow, MachineModel } from './Forest';
import { toolSwing } from './hero';
import { Placed, Prop, SeeThrough, Tent } from './Town';

const h = (x: number, z: number) => world.heightAt(x, z);

function Campfire({ id, x, z }: StructureConfig) {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (light.current) light.current.intensity = 25 * (1 + Math.sin(t * 13) * 0.08 + Math.sin(t * 7.3) * 0.08);
  });
  return (
    <>
      <Placed name="log_seat" x={x - 2.5} z={z + 1.9} yaw={-0.92} />
      <Placed name="log_seat" x={x + 2.4} z={z + 2} yaw={0.88} />
      <group position={[x, h(x, z), z]} {...clickable(id, 'interact')}>
        <Alive id="campfire">
          <MachineModel name="cookpot" rotation={[0, 0.5, 0]} />
        </Alive>
        {/* Unseen: fills the gaps between its legs so it is easy to click. */}
        <mesh position={[0, 0.8, 0]} visible={false}>
          <cylinderGeometry args={[0.7, 1.1, 1.6, 8]} />
        </mesh>
        {/* Wide and low, to lick the bottom of the pot. */}
        <group scale={[0.8, 0.3, 0.8]}>
          <Flames />
        </group>
        <pointLight ref={light} position={[0, 1.5, 0]} color="#ff9a40" distance={16} decay={1.6} />
      </group>
    </>
  );
}

const Stash = ({ id, x, z, yaw = 0 }: StructureConfig) => (
  <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...clickable(id, 'interact')}>
    <Prop name="chest" />
  </group>
);

const CampTent = ({ x, z, yaw = 0 }: StructureConfig) => (
  <>
    <Tent name="tent" x={x} z={z} yaw={yaw} />
    <Placed name="sacks" x={x + 2.4} z={z + 0.9} yaw={0.8} />
  </>
);

const UP = new THREE.Vector3(0, 1, 0);
const along = new THREE.Vector3();

/** Where the lump of iron is that everything gets beaten out on, in the forge's own axes. */
const ANVIL = new THREE.Vector3(0, 1.0, 0.1);
/** From the end of the haft to its middle, and on to the head, in meters. */
const HAFT = { end: 0.42, head: 0.27 };

/** The restless hammer hangs about beside the anvil until you forge something, and then comes down between your own blows. */
function RestlessHammer({ yaw = 0, work }: StructureConfig) {
  const hammer = useRef<THREE.Group>(null);
  const { idle, turn, up, away, spin } = useMemo(() => {
    // Across the anvil from whoever is standing at it
    const [dx, dz] = [work!.face.x - work!.stand.x, work!.face.z - work!.stand.z];
    const away = new THREE.Vector3(dx * Math.cos(yaw) - dz * Math.sin(yaw), 0, dx * Math.sin(yaw) + dz * Math.cos(yaw)).normalize();
    return { idle: away.clone().multiplyScalar(0.55).add(ANVIL).add(new THREE.Vector3(0, 0.55, 0)), turn: UP.clone().cross(away), up: new THREE.Vector3(), away, spin: new THREE.Quaternion() };
  }, [yaw, work]);
  const [at, facing, basis] = useMemo(() => [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Matrix4()], []);
  useFrame(({ clock }, dt) => {
    const h = hammer.current;
    if (!h) return;
    const t = clock.elapsedTime;
    const cast = localPlayer(gameStore.get()!)!.cast;
    const forging = cast?.blows?.kind === 'forge';
    const sleeps = !awake('forge');
    if (forging) {
      // Laid flat it is on the iron, and it swings up on the end of its haft.
      const raised = (1 - toolSwing((Date.now() - cast.startedAt) / 1000 / config.player.swingSeconds)) * 1.25;
      along.copy(away).negate().applyAxisAngle(turn, raised);
      up.copy(UP).applyAxisAngle(turn, raised);
      at.copy(away).multiplyScalar(HAFT.end + HAFT.head).add(ANVIL).addScaledVector(UP, 0.2).addScaledVector(along, HAFT.end);
      facing.setFromRotationMatrix(basis.makeBasis(up, along, new THREE.Vector3().crossVectors(up, along)));
    } else if (sleeps) {
      // Flat out on the anvil
      at.copy(ANVIL).addScaledVector(UP, 0.14);
      facing.setFromAxisAngle(turn, Math.PI / 2);
    } else {
      at.copy(idle).addScaledVector(UP, Math.sin(t * 1.6) * 0.06);
      facing.setFromAxisAngle(UP, t * 0.5).multiply(spin.setFromAxisAngle(turn, Math.sin(t * 1.1) * 0.12));
    }
    const soon = smoothing(dt, forging ? 26 : 4);
    h.position.lerp(at, soon);
    h.quaternion.slerp(facing, soon);
  });
  return (
    <group ref={hammer} position={idle}>
      <Prop name="hammer" />
    </group>
  );
}

const forgeGlow: Glow = { value: 1 };
const smelterGlow: Glow = { value: 1 };

/** The gap in the middle of the forge, which its fire has made do for. */
const GAP = new THREE.Vector3(0, 0.49, 0.14);
const isGreat = () => gameStore.get()!.forgeTier >= GREAT;

/** The foundry's heart, where the artificer left room for one. */
function Heart() {
  const heart = useRef<THREE.Mesh>(null);
  const [shape, hot] = useMemo(() => {
    const g = new THREE.IcosahedronGeometry(0.145, 5);
    const at = g.getAttribute('position');
    const v = new THREE.Vector3();
    // Knocked about, and a little longer than it is wide
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i);
      v.multiplyScalar(1 + 0.09 * Math.sin(v.x * 41 + 1) * Math.sin(v.y * 37) + 0.06 * Math.sin(v.z * 53 + 2));
      at.setXYZ(i, v.x * 0.95, v.y * 1.08, v.z * 0.95);
    }
    g.computeVertexNormals();
    return [g, embered(new THREE.MeshLambertMaterial({ color: '#140b09' }), 'heart')];
  }, []);
  useEffect(() => () => void (shape.dispose(), hot.dispose()), [shape, hot]);
  useFrame(({ clock }) => {
    stoke(performance.now() / 1000);
    if (heart.current) heart.current.rotation.y = clock.elapsedTime * 0.25;
  });
  return <mesh ref={heart} geometry={shape} material={hot} position={GAP} />;
}

/** An anvil with a fire in it, on a stump, and the hammer that goes with it. */
function Forge() {
  const light = useRef<THREE.PointLight>(null);
  const great = useGame((s) => s.forgeTier >= GREAT);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    // Dark rather than gone until it is awake, since every shader is made for a set number of lights.
    const lit = +awake('forge');
    forgeGlow.value = lit * (1.5 + 0.35 * Math.sin(t * 2.1) * Math.sin(t * 5.3) + +atWork('forge') * (0.8 + 0.5 * Math.sin(t * 17)));
    if (light.current) light.current.intensity = lit * (isGreat() ? 9 + 4 * Math.max(0, Math.sin((performance.now() / 1000) * 2.6)) ** 6 : 4.5 + Math.sin(t * 9) * 1);
  });
  return (
    <>
      <Alive id="forge">
        <MachineModel name="autoforge" glow={forgeGlow} />
        {great && <Heart />}
      </Alive>
      <RestlessHammer {...config.zone.structures.find((s) => s.id === 'forge')!} />
      <pointLight ref={light} position={[0, 0.75, 1.1]} color="#ff7a30" distance={8} decay={1.6} />
    </>
  );
}

/** Its mouth glows brighter while there is something in it. */
function Smelter() {
  useFrame(({ clock }) => {
    // It breathes fire with the rest of it.
    smelterGlow.value = !awake('smelter') ? 0 : atWork('smelter') ? 2 + 0.7 * Math.sin(clock.elapsedTime * 2.6) + 0.3 * Math.sin(clock.elapsedTime * 11) : 0.45;
  });
  return (
    <Alive id="smelter">
      <MachineModel name="smelter" glow={smelterGlow} />
    </Alive>
  );
}

const Stitcher = () => (
  <Alive id="stitcher">
    <MachineModel name="stitcher" />
  </Alive>
);
const Lathe = () => (
  <Alive id="lathe">
    <MachineModel name="lathe" />
  </Alive>
);

/** Bright enough to read as gold by lamplight. */
const GOLD = new THREE.MeshLambertMaterial({ color: '#f0b440', emissive: '#c07a14', emissiveIntensity: 0.6 });

/** A golden drop over a machine that is still cold, and wants feeding, so that it shows from across the clearing. */
function Hungry({ x, z }: { x: number; z: number }) {
  const mark = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!mark.current) return;
    mark.current.position.y = h(x, z) + 2.75 + Math.abs(Math.sin(clock.elapsedTime * 2.2)) * 0.16;
    mark.current.rotation.y = clock.elapsedTime * 1.4;
  });
  return (
    <mesh ref={mark} material={GOLD} position={[x, 2.75, z]} scale={[1, 1.6, 1]} raycast={() => {}}>
      <octahedronGeometry args={[0.14]} />
    </mesh>
  );
}

/** What you have walked so far, drawn as it lies on the table: north to the back. */
function chartTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, texture };
}

function drawChart(canvas: HTMLCanvasElement, map: GameState['map'], packs: BagEntity[]) {
  const g = canvas.getContext('2d')!;
  const { forest: f, areas, nodes } = config.zone;
  const pad = 14;
  const size = canvas.width - 2 * pad;
  const at = (x: number, z: number) => [pad + (1 - (x - f.minX) / (f.maxX - f.minX)) * size, pad + (1 - (z - f.minZ) / (f.maxZ - f.minZ)) * size] as const;
  const known = (p: { x: number; z: number }) => isExplored(map, p.x, p.z);
  g.fillStyle = '#cdb988';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = '#8b7448';
  g.lineWidth = 2;
  g.strokeRect(pad - 5, pad - 5, size + 10, size + 10);
  const [w, d] = [size / map.cols, size / map.rows];
  map.explored.forEach((v, i) => {
    if (!v) return;
    const c = map.cols - 1 - (i % map.cols);
    const r = map.rows - 1 - Math.floor(i / map.cols);
    g.fillStyle = (c + r) % 2 ? '#8f9a5e' : '#96a165';
    g.fillRect(pad + c * w, pad + r * d, w + 0.5, d + 0.5);
  });
  g.fillStyle = '#3d4a22';
  for (const t of world.trees) if (!t.border && known(t)) g.fillRect(at(t.x, t.z)[0] - 1, at(t.x, t.z)[1] - 1, 2, 2);
  g.fillStyle = '#5b5148';
  for (const n of nodes) if (n.type !== 'tree' && !isPlant(n.type) && known(n)) g.fillRect(at(n.x, n.z)[0] - 1.5, at(n.x, n.z)[1] - 1.5, 3, 3);
  g.strokeStyle = '#8d2b1f';
  g.lineWidth = 2.5;
  for (const a of areas.filter(known)) {
    const [x, y] = at(a.x, a.z);
    g.beginPath();
    g.arc(x, y, 4, 0, Math.PI * 2);
    g.stroke();
  }
  // A cross where you fell. Under the ground, that is at its door.
  g.strokeStyle = '#c8321c';
  g.lineWidth = 5;
  for (const { pos } of packs) {
    if (world.zoneAt(pos) !== 'thornwood') continue;
    const below = world.below(pos);
    const on = below ? config.zone[below].door : pos;
    const [x, y] = at(on.x, Math.max(on.z, f.minZ));
    g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(x - 7, y - 7 * s);
      g.lineTo(x + 7, y + 7 * s);
    }
    g.stroke();
  }
}

/** The map of the Reach, which grows as you walk it. */
function MapTable() {
  const known = useGame((s) => s.map.explored.reduce((n, v) => n + v, 0));
  const packs = useLostPacks();
  const { canvas, texture } = useMemo(chartTexture, []);
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => {
    drawChart(canvas, gameStore.get()!.map, packs);
    texture.needsUpdate = true;
    // A new `map` comes with every tick, but only these change it.
  }, [canvas, texture, known, packs]);
  return (
    <>
      <Prop name="map_table" />
      <mesh position={[0, 0.902, 0]} rotation={[-Math.PI / 2, 0, 0.03]} receiveShadow>
        <planeGeometry args={[1.75, 1.4]} />
        <meshLambertMaterial map={texture} />
      </mesh>
    </>
  );
}

/** Each with the box to test for clicks. */
const WORKPLACES: Record<string, { what: () => React.JSX.Element; size: [number, number, number] }> = {
  smelter: { what: Smelter, size: [2.1, 2.2, 1.8] },
  forge: { what: Forge, size: [1.6, 1.6, 1.5] },
  stitcher: { what: Stitcher, size: [1.6, 1.6, 1.2] },
  lathe: { what: Lathe, size: [2.3, 1.6, 1] },
  flask: { what: ThirstyFlask, size: [1.3, 1.9, 1.3] },
  map: { what: MapTable, size: [2.6, 1.6, 2.2] },
};

function Workplace({ id, x, z, yaw = 0 }: StructureConfig) {
  const { what: What, size } = WORKPLACES[id];
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...clickable(id, 'interact')}>
      <SeeThrough size={size}>
        {/* Unseen, but it makes the whole place clickable */}
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
          <planeGeometry args={[size[0], size[2]]} />
        </mesh>
        <What />
      </SeeThrough>
    </group>
  );
}

const USES: Partial<Record<StructureConfig['structure'], (s: StructureConfig) => React.JSX.Element>> = { campfire: Campfire, stash: Stash, shop: Workplace, map: Workplace, tent: CampTent };

/** Comes out of the jar with the rest of the camp, and is simply there from then on. */
function Raised({ s, order }: { s: StructureConfig; order: number }) {
  const packed = useGame((g) => !!(g.entities[s.id] as StructureEntity).packed);
  const cold = useGame((g) => !!(g.entities[s.id] as StructureEntity).unbuilt);
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const out = packed ? 0 : outOfJar(order);
    // From nothing at the mouth of the jar, over the clearing, to its own place
    g.scale.setScalar(Math.max(0.001, out));
    g.position.copy(MOUTH).multiplyScalar(1 - out);
    if (out < 1) g.position.y += packed ? -2 : Math.sin(out * Math.PI) * 1.6;
  });
  const Use = USES[s.structure]!;
  // It is there all along, tiny and under the ground, so that nothing stops for new shaders when it comes out.
  return (
    <>
      <group ref={group} scale={packed ? 0.001 : 1}>
        <Use {...s} />
      </group>
      {cold && !packed && <Hungry {...s} />}
    </>
  );
}

export const Camp = () => (
  <>
    {config.zone.structures.map((s, i, all) => (
      <Raised key={s.id} s={s} order={i / (all.length - 1)} />
    ))}
    <CampInAJar />
  </>
);
