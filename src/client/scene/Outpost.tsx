// The outpost and the old ore camp: our own Blender-built models (see art/outpost.py),
// placed where the zone config puts them.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { hasWorker, isWorking, livesHere } from '../../core/interact';
import { mulberry32 } from '../../core/world';
import type { BuildingId, GameState } from '../../core/types';
import { isExplored } from '../chart';
import { config, gameStore, uiStore, useGame, world } from '../store';
import { useGltf } from './assets';
import { controller } from '../controller';
import { clickable, smoothing } from './common';
import { Flames } from './Fire';
import { Jobs } from './Jobs';
import { forestMaterial, ForestModel, geometryOf, HeroInView, isDressed, OwnModel, Windowed } from './Forest';

const h = (x: number, z: number) => world.heightAt(x, z);
const model = (name: string) => `outpost/${name}.glb`;

/** An outpost model at a spot relative to its parent. */
const Prop = ({ name, ...props }: { name: string; scale?: number } & Omit<ThreeElements['mesh'], 'scale'>) => (
  <OwnModel path={model(name)} {...props} />
);

/** An outpost model standing on the ground at world x, z. */
const Placed = ({ x, z, yaw = 0, sink = 0, ...props }: { name: string; x: number; z: number; yaw?: number; sink?: number; scale?: number }) => (
  <Prop position={[x, h(x, z) - sink, z]} rotation={[0, yaw, 0]} {...props} />
);

/**
 * Its models open up around the hero where they block the view, and let clicks through meanwhile. The size is the box
 * to test for clicks: width and depth around the middle, and height from the ground.
 */
export function SeeThrough({ size: [w, height, d], children, ...props }: { size: [number, number, number] } & ThreeElements['group']) {
  const group = useRef<THREE.Group>(null);
  const wasBlocked = useRef(false);
  const tmp = useMemo(() => ({ ray: new THREE.Ray(), to: new THREE.Vector3(), hit: new THREE.Vector3() }), []);
  const box = useMemo(() => new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, height, d / 2)), [w, height, d]);
  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    const { ray, to, hit } = tmp;
    const { x, z } = controller.pos;
    g.worldToLocal(to.set(x, h(x, z) + 1, z));
    g.worldToLocal(ray.origin.copy(camera.position));
    const far = ray.origin.distanceTo(to);
    ray.direction.copy(to).sub(ray.origin).normalize();
    const blocked = box.containsPoint(ray.origin) || (!!ray.intersectBox(box, hit) && hit.distanceTo(ray.origin) < far);
    if (blocked === wasBlocked.current) return;
    wasBlocked.current = blocked;
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.raycast = blocked ? () => {} : THREE.Mesh.prototype.raycast;
    });
  });
  return (
    <group ref={group} {...props}>
      <Windowed.Provider value={true}>{children}</Windowed.Provider>
    </group>
  );
}

/** A tent, which can be seen through when it's in the way. */
const Tent = ({ name, x, z, yaw }: { name: 'tent' | 'tent_torn'; x: number; z: number; yaw: number }) => (
  <SeeThrough size={[3.4, 2.4, 4.6]} position={[x, h(x, z), z]} rotation={[0, yaw, 0]}>
    <Prop name={name} />
  </SeeThrough>
);

// --------------------------------------------------------------------------
// Palisade: an uneven ring of sharpened logs, leaning, gapped, and down altogether in places

const STAKES = ['stake_a', 'stake_b', 'stake_c', 'stake_broken', 'stake_rail', 'ivy'];
const BROKEN = 3;
const RAIL = 4;
const IVY = 5;
/** Length of one cross rail, in meters. */
const RAIL_LENGTH = 4;

function Palisade() {
  const gltfs = STAKES.map((n) => useGltf(model(n)));
  const group = useMemo(() => {
    const rand = mulberry32(11);
    const placed: THREE.Matrix4[][] = STAKES.map(() => []);
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const { breaches } = config.zone.outpost;
    const put = (kind: number, x: number, y: number, z: number, s: THREE.Vector3) => placed[kind].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromEuler(e), s));
    world.palisade.forEach(({ a, b }, wall) => {
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const along = Math.atan2(-(b.z - a.z), b.x - a.x);
      // The corners run clockwise seen from above, west to the left, so this side of each wall is the inner one.
      const inward = { x: (b.z - a.z) / len, z: -(b.x - a.x) / len };
      const at = (t: number, off = 0) => ({ x: a.x + (b.x - a.x) * t + inward.x * off, z: a.z + (b.z - a.z) * t + inward.z * off });
      const down = (t: number) => breaches.some((g) => g.wall === wall && t > g.from && t < g.to);
      const count = Math.floor(len / 0.55);
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const { x, z } = at(t, (rand() - 0.5) * 0.12);
        const s = 0.95 + rand() * 0.12;
        const kind = Math.floor(rand() * BROKEN);
        if (down(t)) {
          // Here and there a stump or a stake about to go; the rest lie where they fell.
          if (rand() < 0.45) {
            e.set((rand() - 0.5) * 0.5, rand() * Math.PI * 2, (rand() - 0.5) * 0.5);
            put(BROKEN, x, h(x, z) - rand() * 0.3, z, new THREE.Vector3(s, 0.9, s));
          } else if (rand() < 0.75) {
            const f = at(t, (rand() - 0.35) * 1.6);
            e.set(Math.PI / 2 - 0.06 - rand() * 0.22, along + (rand() < 0.65 ? Math.PI : 0) + (rand() - 0.5) * 1.3, 0, 'YXZ');
            put(kind, f.x, h(f.x, f.z) + 0.2 + rand() * 0.25, f.z, new THREE.Vector3(s, 0.8, s));
          }
          e.order = 'XYZ';
          continue;
        }
        if (rand() < 0.05) continue;
        // Neighbours have settled together, so whole runs of the wall lean one way.
        const lean = 0.1 * Math.sin((x + z) * 0.5) + (rand() - 0.5) * 0.12;
        e.set(inward.z * lean, rand() * Math.PI * 2, -inward.x * lean + (rand() - 0.5) * 0.07, 'XZY');
        put(rand() < 0.14 ? BROKEN : kind, x, h(x, z) - rand() * rand() * 0.7, z, new THREE.Vector3(s, 0.93 + rand() * 0.14, s));
        e.order = 'XYZ';
      }
      // Two rows of rails on the inner face hold it together.
      const rails = Math.max(1, Math.round(len / RAIL_LENGTH));
      for (let i = 0; i < rails; i++) {
        const t = (i + 0.5) / rails;
        const { x, z } = at(t, 0.36);
        for (const y of [0.9, 2.35]) {
          const fallen = down(t);
          if (rand() < (fallen ? 0.6 : 0.15)) continue;
          e.set(0, along + (rand() < 0.5 ? Math.PI : 0), fallen ? 0.35 : (rand() - 0.5) * 0.07);
          put(RAIL, x, h(x, z) + (fallen ? 0.5 : y + rand() * 0.12), z, new THREE.Vector3(len / rails / RAIL_LENGTH, 1, 1));
        }
      }
      // Ivy, on both faces
      for (let d = 0.8 + rand() * 2; d < len - 0.8; d += 1.8 + rand() * 4.5) {
        const side = rand() < 0.65 ? 1 : -1;
        const { x, z } = at(d / len, side * 0.34);
        if (down(d / len)) continue;
        const s = 0.75 + rand() * 0.4;
        e.set(0, along + (side > 0 ? Math.PI : 0), 0);
        put(IVY, x, h(x, z), z, new THREE.Vector3(s, s, s));
      }
    });
    const material = forestMaterial(0, false, isDressed(geometryOf(gltfs[0])));
    const group = new THREE.Group();
    placed.forEach((matrices, k) => {
      const mesh = new THREE.InstancedMesh(geometryOf(gltfs[k]), material, matrices.length);
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.computeBoundingSphere();
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.raycast = () => {};
      group.add(mesh);
    });
    return group;
  }, gltfs);
  return (
    <group>
      <primitive object={group} />
      <Prop name="gate" />
    </group>
  );
}

// --------------------------------------------------------------------------
// Outpost structures. Each one is clickable to interact.

function Campfire({ id, x, z }: { id: string; x: number; z: number }) {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (light.current) light.current.intensity = 25 * (1 + Math.sin(t * 13) * 0.08 + Math.sin(t * 7.3) * 0.08);
  });
  return (
    <group position={[x, h(x, z), z]} {...clickable(id, 'interact')}>
      <Prop name="campfire" castShadow={false} />
      {/* Unseen: fills the gaps between the tripod legs so the fire is easy to click. */}
      <mesh position={[0, 0.8, 0]} visible={false}>
        <cylinderGeometry args={[0.7, 1.1, 1.6, 8]} />
      </mesh>
      {/* Wide and low, to lick the bottom of the pot. */}
      <group scale={[1.15, 0.62, 1.15]}>
        <Flames />
      </group>
      <pointLight ref={light} position={[0, 1.5, 0]} color="#ff9a40" distance={16} decay={1.6} />
    </group>
  );
}

function Stash({ id, x, z }: { id: string; x: number; z: number }) {
  return (
    <group position={[x, h(x, z), z]} rotation={[0, 0.3, 0]} {...clickable(id, 'interact')}>
      <Prop name="chest" />
    </group>
  );
}

function RumorBoard({ id, x, z }: { id: string; x: number; z: number }) {
  const count = useGame((s) => s.rumors.length);
  // Its back to the palisade, and its face, the model's -z, to the campfire
  const fire = config.zone.structures.find((s) => s.structure === 'campfire')!;
  const yaw = Math.atan2(x - fire.x, z - fire.z);
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...clickable(id, 'interact')}>
      <Prop name="board" />
      {Array.from({ length: Math.min(count, 6) }, (_, i) => (
        <mesh key={i} position={[-0.65 + (i % 3) * 0.65, 1.8 - Math.floor(i / 3) * 0.5, -0.07]} rotation={[0, Math.PI, i % 2 ? 0.08 : -0.06]}>
          <planeGeometry args={[0.45, 0.38]} />
          <meshLambertMaterial color="#cdbf9b" side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

/** How far up or down the saw is, for the one who holds it. */
export const sawing = { up: 0 };

function LumberYard() {
  const planks = useGame((s) => Math.min(10, s.stash.plank));
  const busy = useGame((s) => s.buildings.lumberYard.queue.length > 0);
  const saw = useRef<THREE.Group>(null);
  const stroke = useRef(0);
  useFrame((_, dt) => {
    // It stops while she talks.
    const { panel } = uiStore.get();
    if (busy && !(panel?.kind === 'person' && panel.structureId === 'edda')) stroke.current += dt * 7;
    sawing.up = Math.sin(stroke.current) * 0.3;
    if (saw.current) saw.current.position.y = 1.45 + sawing.up;
  });
  return (
    <group>
      <Prop name="lumber_yard" />
      <group ref={saw} position={[-0.55, 1.45, -0.4]}>
        <Prop name="saw" />
      </group>
      {/* Planks stack up as they come off the saw */}
      {Array.from({ length: planks }, (_, i) => (
        <Prop key={i} name="plank" position={[3.2 + (i % 2) * 0.54, 0.05 + Math.floor(i / 2) * 0.1, 1.2]} rotation={[0, ((i * 7) % 5) * 0.012 - 0.024, 0]} />
      ))}
    </group>
  );
}

function Forge() {
  const working = useGame((s) => s.buildings.forge.queue.length > 0 || s.buildings.forge.ready.length > 0);
  const leather = useGame((s) => s.flags.leatherwork);
  const coals = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.1) * Math.sin(t * 0.9);
    if (coals.current) coals.current.opacity = working ? 0.75 + pulse * 0.2 : 0.22 + pulse * 0.08;
  });
  return (
    <group>
      <Prop name="forge" />
      <Prop name="weapon_rack" position={[3.4, 0, 2.5]} rotation={[0, -0.4, 0]} />
      <Prop name="barrel" position={[-3.2, 0, 2.4]} />
      {leather && (
        <group position={[-3.6, 0, 0.6]} rotation={[0, 0.9, 0]}>
          <Prop name="tan_frame" />
          <Prop name={working ? 'hide_scraped' : 'hide_wolf'} position={[0, 1.29, 0]} />
        </group>
      )}
      {/* Embers between the coals in the hearth */}
      <mesh position={[-1.2, 0.975, -1.58]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.35, 0.95]} />
        <meshBasicMaterial ref={coals} color="#ff5a1c" transparent />
      </mesh>
    </group>
  );
}

/**
 * The light of its hearth. It is there, dark, before the forge is repaired: every shader depends on how many
 * lights there are, so adding one mid-game would stall while they are all rebuilt.
 */
function ForgeGlow() {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const { built, queue, ready } = gameStore.get()!.buildings.forge;
    const working = queue.length > 0 || ready.length > 0;
    if (light.current) light.current.intensity = !built ? 0 : working ? 18 + Math.sin(clock.elapsedTime * 9) * 4 : 3;
  });
  return <pointLight ref={light} position={[-1.2, 1.5, -0.7]} color="#ff7a30" intensity={0} distance={10} decay={1.6} />;
}

/** What Anna has inked in so far, drawn as it lies on her table: north to the back. */
function chartTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, texture };
}

function drawChart(canvas: HTMLCanvasElement, map: GameState['map']) {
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
  for (const n of nodes) if (n.type !== 'tree' && n.type !== 'herb' && known(n)) g.fillRect(at(n.x, n.z)[0] - 1.5, at(n.x, n.z)[1] - 1.5, 3, 3);
  g.strokeStyle = '#8d2b1f';
  g.lineWidth = 2.5;
  for (const a of areas.filter(known)) {
    const [x, y] = at(a.x, a.z);
    g.beginPath();
    g.arc(x, y, 4, 0, Math.PI * 2);
    g.stroke();
  }
}

/** Books, instruments, and the map of the Reach, which grows as you walk it. */
function Study() {
  const known = useGame((s) => s.map.explored.reduce((n, v) => n + v, 0));
  const { canvas, texture } = useMemo(chartTexture, []);
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => {
    drawChart(canvas, gameStore.get()!.map);
    texture.needsUpdate = true;
    // A new `map` comes with every tick, but only this changes it.
  }, [canvas, texture, known]);
  return (
    <group>
      <Prop name="study" />
      <mesh position={[-0.9, 0.902, 0.55]} rotation={[-Math.PI / 2, 0, 0.03]} receiveShadow>
        <planeGeometry args={[1.75, 1.4]} />
        <meshLambertMaterial map={texture} />
      </mesh>
    </group>
  );
}

const smooth = (t: number) => THREE.MathUtils.smoothstep(t, 0, 1);

/** Bright enough to read as gold under a gray sky. */
const goldMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#b8791c', emissiveIntensity: 0.42 });

/** Marks a building that can be repaired: a golden hammer bobbing over the middle, always broadside to the camera. It strikes while the work goes on. */
function BuildMarker({ x, z, working }: { x: number; z: number; working: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  const gltf = useGltf(model('hammer'));
  const geometry = useMemo(() => geometryOf(gltf), [gltf]);
  useFrame(({ clock, camera }) => {
    const m = ref.current;
    if (!m) return;
    m.position.y = 2.5 + (working ? 0 : Math.abs(Math.sin(clock.elapsedTime * 2.2)) * 0.22);
    // Raised slowly, down fast
    const t = (clock.elapsedTime * 1.1) % 1;
    m.rotation.z = -0.45 - (working ? (t < 0.7 ? -0.55 * smooth(t / 0.7) : 0.75 * Math.sin(((t - 0.7) / 0.3) * Math.PI) - 0.55 * (1 - smooth((t - 0.7) / 0.15))) : 0);
    m.rotation.y = Math.atan2(camera.position.x - x, camera.position.z - z);
  });
  return <mesh ref={ref} geometry={geometry} material={goldMaterial} rotation={[0, 0, -0.45, 'YXZ']} castShadow />;
}

const RUIN: Record<BuildingId, { model?: string; growth: [name: string, x: number, z: number, scale: number, yaw: number][] }> = {
  lumberYard: { model: 'lumber_yard_ruin', growth: [['bramble', 2.6, -2.4, 1.1, 0.4], ['fern', 0.9, 1.6, 1, 1], ['fern', -3.7, -0.7, 1.1, 2]] },
  forge: { model: 'forge_ruin', growth: [['bramble', 1.7, -2.3, 1, 1.4], ['fern', -2.6, -0.4, 1.1, 0.3], ['fern', 2.3, 0.2, 0.9, 2.2]] },
  // Only what grows there, until Anna wants the ground.
  study: { growth: [['bramble', 3.4, -0.4, 1, 0.8], ['fern', 1.6, -0.8, 1.1, 2], ['fern', -0.4, -1.9, 1, 0.5]] },
};

/** A building, or the ground for it, as it was found. */
function Ruin({ building, x, z }: { building: BuildingId; x: number; z: number }) {
  const { model, growth } = RUIN[building];
  return (
    <>
      {model && <Prop name={model} />}
      {growth.map(([name, dx, dz, scale, yaw], i) => (
        <ForestModel key={i} name={name} scale={scale} position={[dx, h(x + dx, z + dz) - h(x, z) - 0.05, dz]} rotation={[0, yaw, 0]} />
      ))}
    </>
  );
}

function Plot({ id, building, x, z }: { id: string; building: BuildingId; x: number; z: number }) {
  const built = useGame((s) => s.buildings[building].built);
  const working = useGame((s) => !!s.buildings[building].construction);
  // Somebody to mend it, and somebody to use it
  const wanted = useGame((s) => livesHere(config.buildings.builder, s) && hasWorker(config.buildings.buildings[building], s));
  const empty = !built && !working && !wanted && !config.buildings.buildings[building].ruin;
  return (
    <group position={[x, h(x, z), z]} {...(empty ? {} : clickable(id, 'interact'))}>
      {/* Unseen, but it makes the whole place clickable */}
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <planeGeometry args={[8, 7]} />
      </mesh>
      {building === 'forge' && <ForgeGlow />}
      {!built && (wanted || working) && <BuildMarker x={x} z={z} working={working} />}
      <SeeThrough key={String(built)} size={[8, 4.2, 7]}>
        {!built && <Ruin building={building} x={x} z={z} />}
        {built && building === 'lumberYard' && <LumberYard />}
        {built && building === 'forge' && <Forge />}
        {built && building === 'study' && <Study />}
      </SeeThrough>
    </group>
  );
}

/** Where a workshop lays out what is finished. */
function GoodsStand({ building, x, z, yaw }: { building: BuildingId; x: number; z: number; yaw: number }) {
  const built = useGame((s) => s.buildings[building].built);
  if (!built) return null;
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...clickable(`goods-${building}`, 'interact')}>
      <Prop name="goods_table" />
    </group>
  );
}

/** What the last people here left behind, what has moved in since, and what you have all brought with you. */
function OutpostDressing() {
  const growth = (name: string, x: number, z: number, scale: number, yaw = 0, sink = 0.05) => (
    <ForestModel key={`${name}${x}`} name={name} scale={scale} position={[x, h(x, z) - sink, z]} rotation={[0, yaw, 0]} />
  );
  return (
    <group>
      <Tent name="tent_torn" x={10.6} z={-10.4} yaw={-0.7} />
      <Tent name="tent" x={-12.6} z={-6.2} yaw={2.2} />
      <Tent name="tent" x={12.6} z={-14.2} yaw={-1.3} />
      <Placed name="sacks" x={-8.9} z={-7.9} yaw={2.1} />
      <Placed name="crate" x={-7.9} z={-8.3} yaw={0.9} scale={0.8} />
      <Placed name="wagon" x={9} z={-4.6} yaw={0.45} />
      <Placed name="log_seat" x={-2.6} z={-16.6} yaw={0.95} />
      <Placed name="log_seat" x={2.7} z={-16.4} yaw={-0.85} />
      <Placed name="crate" x={-4} z={-18.4} yaw={0.3} />
      <Placed name="crate_open" x={-2.8} z={-19.8} yaw={1.1} />
      <Placed name="barrel" x={6.9} z={-14.2} />
      <Placed name="sacks" x={5.4} z={-15.2} yaw={0.8} />
      <Placed name="crate" x={13.2} z={-15.8} yaw={0.7} scale={0.9} />
      {/* In the gaps, where the forest has come through */}
      {growth('rock_b', 17.1, -11.9, 1.3, 0.6, 0.3)}
      {growth('bramble', 16.4, -10.4, 1.4, 1)}
      {growth('bramble', 16.8, -13, 1.2, 2.4)}
      {growth('rock_a', -7.3, -29.4, 1.5, 2, 0.35)}
      {growth('deadwood', -6.4, -27.6, 1.3, 0.4)}
      {growth('bramble', -8.5, -28.8, 1.3, 0.2)}
      {growth('bramble', -5.6, -28.4, 1.1, 2)}
      {growth('young_pine', -5.4, -27.4, 0.45, 1)}
      {growth('rock_c', -16.4, -8.2, 1.2, 1, 0.25)}
      {growth('bramble', -16, -9.4, 1.3, 0.8)}
      {growth('bramble', -15.6, -7, 1, 2.2)}
      {growth('young_pine', 14.2, -26.4, 0.55, 2)}
      {growth('young_pine', 12.8, -4.9, 0.35, 0.5)}
    </group>
  );
}

export function Outpost() {
  return (
    <group>
      <HeroInView />
      <Palisade />
      <OutpostDressing />
      {config.zone.structures.map((s) => s.plot && s.goods && <GoodsStand key={s.id} building={s.plot} {...s.goods} />)}
      {config.zone.structures.map((s) => {
        if (s.structure === 'campfire') return <Campfire key={s.id} id={s.id} x={s.x} z={s.z} />;
        if (s.structure === 'stash') return <Stash key={s.id} id={s.id} x={s.x} z={s.z} />;
        if (s.structure === 'board') return <RumorBoard key={s.id} id={s.id} x={s.x} z={s.z} />;
        if (s.structure === 'plot' && s.plot) return <Plot key={s.id} id={s.id} building={s.plot} x={s.x} z={s.z} />;
        return null;
      })}
    </group>
  );
}

// --------------------------------------------------------------------------
// The abandoned mine camp and the ridge beyond it

/** The miners' strongbox. The lid stands open once the ogre's key has turned in it. */
function Strongbox() {
  const { x, z, yaw } = config.zone.strongbox;
  const lid = useRef<THREE.Group>(null);
  const open = useGame((s) => s.flags.recipesFound);
  const swing = useRef(open ? 1 : 0);
  useFrame((_, dt) => {
    swing.current += ((open ? 1 : 0) - swing.current) * smoothing(dt, 4);
    lid.current?.rotation.set(-1.85 * swing.current, 0, 0);
  });
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...clickable('strongbox', 'interact')}>
      <Prop name="strongbox" />
      <group ref={lid} position={[0, 0.72, -0.46]}>
        <Prop name="strongbox_lid" />
      </group>
    </group>
  );
}

function CampFire({ x, z }: { x: number; z: number }) {
  return (
    <group>
      <group position={[x, h(x, z), z]}>
        <Prop name="campfire" castShadow={false} />
        <group scale={[1.1, 0.6, 1.1]}>
          <Flames />
        </group>
        <pointLight position={[0, 1.4, 0]} color="#ff9a40" intensity={20} distance={13} decay={1.6} />
      </group>
      <Placed name="log_seat" x={x + 1.9} z={z - 1.2} yaw={-0.9} />
      <Placed name="log_seat" x={x - 1.6} z={z - 1.6} yaw={0.8} />
      <Placed name="barrel" x={x + 3.4} z={z + 1.6} />
      <Placed name="sacks" x={x + 3.9} z={z + 0.4} yaw={0.4} />
    </group>
  );
}

/** The old mill. The goblins leave their mess, and those who come after them a camp of their own. */
export function Mill() {
  const { shed, yaw, trees } = config.zone.mill;
  const worked = useGame((s) => isWorking('garrick', s));
  // From the middle of the shed: to its right as you face out of it, and out in front
  const at = (right: number, out: number) => ({ x: shed.x + Math.cos(yaw) * right + Math.sin(yaw) * out, z: shed.z - Math.sin(yaw) * right + Math.cos(yaw) * out });
  return (
    <group>
      {trees.map(({ x, z }, i) => (
        <ForestModel key={i} name={i ? 'old_pine_b' : 'old_pine_a'} position={[x, h(x, z) - 0.1, z]} rotation={[0, i * 2, 0]} />
      ))}
      <Placed name="crate_open" {...at(-5.6, 0.6)} yaw={yaw + 0.4} />
      {worked ? (
        <>
          <CampFire {...at(-0.6, 8.4)} />
          <Tent name="tent" {...at(-6.8, 9)} yaw={yaw + 1.1} />
        </>
      ) : (
        <>
          <Placed name="bones" {...at(-1, 6)} yaw={1} />
          <Placed name="bones" {...at(2.4, 9.4)} yaw={3.4} scale={0.8} />
        </>
      )}
    </group>
  );
}

export function MineCamp() {
  const c = config.zone.camp;
  const r = config.zone.ridge;
  const ogreDefeated = useGame((s) => s.flags.ogreDefeated);
  // The miners tidy up when they come back.
  const worked = useGame((s) => isWorking('tam', s));
  return (
    <group>
      {/* The old mine, dug into the north edge */}
      <Placed name="mine" x={c.x - 4} z={149} yaw={Math.PI} sink={0.15} />
      {!worked && <Placed name="mine_boards" x={c.x - 4} z={149} yaw={Math.PI} sink={0.15} />}
      <Tent name={worked ? 'tent' : 'tent_torn'} x={c.x - 10} z={c.z - 4} yaw={0.9} />
      <Tent name="tent" x={c.x - 7} z={c.z + 8} yaw={2.6} />
      <Tent name={worked ? 'tent' : 'tent_torn'} x={c.x + 9} z={c.z - 8} yaw={-0.8} />
      <Jobs place="forest" />
      <Placed name="spoil" x={c.x + 5} z={c.z + 17} yaw={0.5} sink={0.1} />
      {worked ? (
        <CampFire x={c.x + 1.5} z={c.z + 2} />
      ) : (
        <>
          <Placed name="bones" x={c.x - 6.5} z={c.z - 1.5} yaw={0.6} />
          <Placed name="bones" x={c.x + 1.5} z={c.z + 2} yaw={2.4} scale={0.85} />
        </>
      )}
      <Placed name="crate" x={c.x - 2.5} z={c.z + 5} />
      <Placed name="crate_open" x={c.x + 12} z={c.z + 2} yaw={0.7} />
      <Placed name="crate_open" x={c.x - 12} z={c.z + 2} yaw={1.4} />
      <Placed name="barrel" x={c.x + 11} z={c.z + 3.2} />
      <Strongbox />
      {/* Rockfall at the ridge pass */}
      {[[-3, 2], [0, 4], [3, 1], [5, 5], [-1, 7], [2, 8]].map(([dx, dz], i) => (
        <ForestModel
          key={i}
          name={i % 2 ? 'rock_a' : 'rock_b'}
          scale={1.6 + (i % 3) * 0.5}
          position={[r.x + dx, h(r.x + dx, r.z + dz) - 0.2, r.z + dz]}
          rotation={[0, i * 1.3, 0]}
        />
      ))}
      <group position={[r.x - 4, h(r.x - 4, r.z - 3), r.z - 3]} rotation={[0, -0.7, 0]}>
        {ogreDefeated && <Prop name="signpost" />}
      </group>
    </group>
  );
}
