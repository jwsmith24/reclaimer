// The outpost and the old ore camp: our own Blender-built models (see art/outpost.py),
// placed where the zone config puts them.
import { useMemo, useRef } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry32 } from '../../core/world';
import type { BuildingId } from '../../core/types';
import { config, useGame, world } from '../store';
import { useGltf } from './assets';
import { controller } from '../controller';
import { clickable, smoothing } from './common';
import { forestMaterial, ForestModel, geometryOf, OwnModel } from './Forest';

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

/** How solid something looks while it stands between the camera and the player. */
const GHOST = 0.14;

/**
 * Fades its models while they block the view of the player, and lets clicks through. The size is the box to test:
 * width and depth around the middle, and height from the ground.
 */
export function SeeThrough({ size: [w, height, d], children, ...props }: { size: [number, number, number] } & ThreeElements['group']) {
  const group = useRef<THREE.Group>(null);
  const opacity = useRef(1);
  const tmp = useMemo(() => ({ ray: new THREE.Ray(), to: new THREE.Vector3(), hit: new THREE.Vector3() }), []);
  const box = useMemo(() => new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, height, d / 2)), [w, height, d]);
  useFrame(({ camera }, dt) => {
    const g = group.current;
    if (!g) return;
    const { ray, to, hit } = tmp;
    const { x, z } = controller.pos;
    g.worldToLocal(to.set(x, h(x, z) + 1, z));
    g.worldToLocal(ray.origin.copy(camera.position));
    const far = ray.origin.distanceTo(to);
    ray.direction.copy(to).sub(ray.origin).normalize();
    const blocked = box.containsPoint(ray.origin) || (!!ray.intersectBox(box, hit) && hit.distanceTo(ray.origin) < far);
    const goal = blocked ? GHOST : 1;
    if (opacity.current === goal) return;
    opacity.current += (goal - opacity.current) * smoothing(dt, 10);
    if (Math.abs(goal - opacity.current) < 0.01) opacity.current = goal;
    const solid = opacity.current === 1;
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.raycast = blocked ? () => {} : THREE.Mesh.prototype.raycast;
      const m = (o as THREE.Mesh).material;
      if (!(m instanceof THREE.MeshLambertMaterial)) return;
      m.transparent = !solid;
      m.depthWrite = solid;
      m.opacity = opacity.current;
    });
  });
  return (
    <group ref={group} {...props}>
      {children}
    </group>
  );
}

/** A tent, which fades when it's in the way. */
const Tent = ({ name, x, z, yaw }: { name: 'tent' | 'tent_torn'; x: number; z: number; yaw: number }) => (
  <SeeThrough size={[3.4, 2.4, 4.6]} position={[x, h(x, z), z]} rotation={[0, yaw, 0]}>
    <Prop name={name} />
  </SeeThrough>
);

// --------------------------------------------------------------------------
// Palisade: rows of sharpened logs, some broken, around the outpost

const STAKES = ['stake_a', 'stake_b', 'stake_c', 'stake_broken', 'stake_rail'];
const BROKEN = 3;
const RAIL = 4;
/** Length of one cross rail, in meters. */
const RAIL_LENGTH = 4;

function Palisade() {
  const gltfs = STAKES.map((n) => useGltf(model(n)));
  const group = useMemo(() => {
    const rand = mulberry32(11);
    const placed: THREE.Matrix4[][] = STAKES.map(() => []);
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const o = config.zone.outpost;
    const mid = { x: (o.minX + o.maxX) / 2, z: (o.minZ + o.maxZ) / 2 };
    for (const b of world.palisade) {
      const alongX = b.maxX - b.minX > b.maxZ - b.minZ;
      const len = alongX ? b.maxX - b.minX : b.maxZ - b.minZ;
      const at = (t: number) => ({
        x: alongX ? b.minX + t * len : (b.minX + b.maxX) / 2,
        z: alongX ? (b.minZ + b.maxZ) / 2 : b.minZ + t * len,
      });
      const count = Math.floor(len / 0.55);
      for (let i = 0; i <= count; i++) {
        const { x, z } = at(i / count);
        const kind = rand() < 0.1 ? BROKEN : Math.floor(rand() * BROKEN);
        e.set((rand() - 0.5) * 0.09, rand() * Math.PI * 2, (rand() - 0.5) * 0.09);
        const s = 0.95 + rand() * 0.12;
        placed[kind].push(
          new THREE.Matrix4().compose(new THREE.Vector3(x, h(x, z), z), q.setFromEuler(e), new THREE.Vector3(s, 0.93 + rand() * 0.14, s)),
        );
      }
      // Two rows of rails on the inner face hold it together.
      const rails = Math.max(1, Math.round(len / RAIL_LENGTH));
      for (let i = 0; i < rails; i++) {
        const { x, z } = at((i + 0.5) / rails);
        const inX = alongX ? x : x + Math.sign(mid.x - x) * 0.36;
        const inZ = alongX ? z + Math.sign(mid.z - z) * 0.36 : z;
        for (const y of [0.9, 2.35]) {
          if (rand() < 0.12) continue;
          e.set(0, (alongX ? 0 : Math.PI / 2) + (rand() < 0.5 ? Math.PI : 0), (rand() - 0.5) * 0.04);
          placed[RAIL].push(
            new THREE.Matrix4().compose(
              new THREE.Vector3(inX, h(x, z) + y + rand() * 0.12, inZ),
              q.setFromEuler(e),
              new THREE.Vector3(len / rails / RAIL_LENGTH, 1, 1),
            ),
          );
        }
      }
    }
    const material = forestMaterial();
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

const TONGUES = [
  { color: '#d8471a', r: 0.36, h: 1.0, x: 0, z: 0, speed: 9 },
  { color: '#c23a12', r: 0.2, h: 0.62, x: 0.24, z: 0.1, speed: 12 },
  { color: '#c23a12', r: 0.2, h: 0.55, x: -0.2, z: 0.16, speed: 14 },
  { color: '#f08a2c', r: 0.24, h: 0.72, x: 0.02, z: 0.02, speed: 11 },
  { color: '#ffd27a', r: 0.13, h: 0.42, x: 0, z: 0.02, speed: 16 },
];

/** Overlapping tongues of flame that stretch and lean on their own rhythms. */
export function Flames() {
  const group = useRef<THREE.Group>(null);
  const geometry = useMemo(() => {
    const profile = [0, 0.08, 0.25, 0.45, 0.7, 0.88, 1].map((t) => new THREE.Vector2(Math.sin(Math.PI * Math.pow(t, 0.55)) * (1 - t * 0.35) + 0.001, t));
    return new THREE.LatheGeometry(profile, 7);
  }, []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    group.current?.children.forEach((m, i) => {
      const f = TONGUES[i];
      const k = 1 + Math.sin(t * f.speed + i) * 0.16 + Math.sin(t * f.speed * 0.43 + i * 2) * 0.14;
      m.scale.set(f.r / Math.sqrt(k), f.h * k, f.r / Math.sqrt(k));
      m.rotation.set(Math.sin(t * f.speed * 0.5 + i) * 0.13, t * 0.8 + i, Math.cos(t * f.speed * 0.37 + i) * 0.13);
    });
  });
  return (
    <group ref={group} position={[0, 0.12, 0]}>
      {TONGUES.map((f, i) => (
        <mesh key={i} geometry={geometry} position={[f.x, 0, f.z]}>
          <meshBasicMaterial color={f.color} transparent opacity={0.62} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      ))}
    </group>
  );
}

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
      <Flames />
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
  return (
    <group position={[x, h(x, z), z]} rotation={[0, Math.PI + 0.4, 0]} {...clickable(id, 'interact')}>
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

function LumberYard() {
  const planks = useGame((s) => Math.min(10, s.stash.plank));
  const busy = useGame((s) => s.buildings.lumberYard.queue.length > 0);
  const saw = useRef<THREE.Group>(null);
  const stroke = useRef(0);
  useFrame((_, dt) => {
    if (busy) stroke.current += dt * 7;
    if (saw.current) saw.current.position.y = 1.45 + Math.sin(stroke.current) * 0.3;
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
  const glow = useRef<THREE.PointLight>(null);
  const coals = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.1) * Math.sin(t * 0.9);
    if (glow.current) glow.current.intensity = working ? 18 + Math.sin(t * 9) * 4 : 3;
    if (coals.current) coals.current.opacity = working ? 0.75 + pulse * 0.2 : 0.22 + pulse * 0.08;
  });
  return (
    <group>
      <Prop name="forge" />
      <Prop name="weapon_rack" position={[3.4, 0, 2.5]} rotation={[0, -0.4, 0]} />
      <Prop name="barrel" position={[-3.2, 0, 2.4]} />
      {/* Embers between the coals in the hearth */}
      <mesh position={[-1.2, 0.975, -1.58]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.35, 0.95]} />
        <meshBasicMaterial ref={coals} color="#ff5a1c" transparent />
      </mesh>
      <pointLight ref={glow} position={[-1.2, 1.5, -0.7]} color="#ff7a30" distance={10} decay={1.6} />
    </group>
  );
}

/** Drying frames with stretched pelts, a soaking tub, and a work bench. */
function Tannery() {
  const working = useGame((s) => s.buildings.tannery.queue.length > 0 || s.buildings.tannery.ready.length > 0);
  const pelts = useGame((s) => Math.min(4, s.stash.pelt));
  return (
    <group>
      <Prop name="tannery" />
      <group position={[-2.2, 0, -1.2]} rotation={[0, 0.15, 0]}>
        <Prop name="tan_frame" />
        <Prop name="hide_wolf" position={[0, 1.29, 0]} />
      </group>
      {/* The second frame fills only while work is under way */}
      <group position={[1.7, 0, -1.4]} rotation={[0, -0.2, 0]}>
        <Prop name="tan_frame" />
        {working && <Prop name="hide_scraped" position={[0, 1.29, 0]} />}
      </group>
      {/* Folded pelts from the stash, on the bench */}
      {Array.from({ length: pelts }, (_, i) => (
        <Prop key={i} name="pelt" position={[-1.7 + (i % 2) * 0.95, 0.66 + Math.floor(i / 2) * 0.13, 1.84]} rotation={[0, i * 0.35, 0]} />
      ))}
      <Prop name="barrel" position={[3.5, 0, 0.3]} />
    </group>
  );
}

/** Bright enough to read as gold under a gray sky. */
const goldMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#b8791c', emissiveIntensity: 0.42 });

/** Marks a plot that can be built on: a golden hammer bobbing over the middle, always broadside to the camera. */
function BuildMarker({ x, z }: { x: number; z: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const gltf = useGltf(model('hammer'));
  const geometry = useMemo(() => geometryOf(gltf), [gltf]);
  useFrame(({ clock, camera }) => {
    const m = ref.current;
    if (!m) return;
    m.position.y = 2.5 + Math.abs(Math.sin(clock.elapsedTime * 2.2)) * 0.22;
    m.rotation.y = Math.atan2(camera.position.x - x, camera.position.z - z);
  });
  return <mesh ref={ref} geometry={geometry} material={goldMaterial} rotation={[0, 0, -0.45, 'YXZ']} castShadow />;
}

function Plot({ id, building, x, z }: { id: string; building: BuildingId; x: number; z: number }) {
  const built = useGame((s) => s.buildings[building].built);
  return (
    <group position={[x, h(x, z), z]} {...clickable(id, 'interact')}>
      {/* Unseen, but it makes the whole plot clickable */}
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <planeGeometry args={[8, 7]} />
      </mesh>
      {!built && <Prop name="foundation" />}
      {!built && <BuildMarker x={x} z={z} />}
      {built && (
        <SeeThrough key={building} size={[8, 4.2, 7]}>
          {building === 'lumberYard' && <LumberYard />}
          {building === 'forge' && <Forge />}
          {building === 'tannery' && <Tannery />}
        </SeeThrough>
      )}
    </group>
  );
}

/** What the last people here left behind. */
function OutpostDressing() {
  return (
    <group>
      <Placed name="ruin_a" x={-20} z={-8} />
      <Placed name="ruin_b" x={-21} z={-14} yaw={Math.PI / 2} />
      <Placed name="ruin_a" x={2} z={-41} yaw={0.1} />
      <Placed name="ruin_b" x={21.5} z={-8} yaw={Math.PI / 2} />
      <Tent name="tent" x={16} z={-16} yaw={-0.9} />
      <Placed name="wagon" x={13} z={-5} yaw={0.35} />
      <Placed name="log_seat" x={-2.6} z={-29.6} yaw={0.95} />
      <Placed name="log_seat" x={2.7} z={-29.4} yaw={-0.85} />
      <Placed name="crate" x={-5} z={-31} yaw={0.3} />
      <Placed name="crate_open" x={-4} z={-32.8} yaw={1.1} />
      <Placed name="barrel" x={5.5} z={-26.5} />
      <Placed name="sacks" x={6.2} z={-27.6} yaw={0.8} />
      <Placed name="crate" x={18.6} z={-19.4} yaw={0.7} scale={0.9} />
    </group>
  );
}

export function Outpost() {
  return (
    <group>
      <Palisade />
      <OutpostDressing />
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

export function MineCamp() {
  const c = config.zone.camp;
  const r = config.zone.ridge;
  const ogreDefeated = useGame((s) => s.flags.ogreDefeated);
  return (
    <group>
      {/* The old mine, dug into the north edge */}
      <Placed name="mine" x={c.x - 4} z={149} yaw={Math.PI} sink={0.15} />
      <Tent name="tent_torn" x={c.x - 10} z={c.z - 4} yaw={0.9} />
      <Tent name="tent" x={c.x - 7} z={c.z + 8} yaw={2.6} />
      <Tent name="tent_torn" x={c.x + 9} z={c.z - 8} yaw={-0.8} />
      <Placed name="mine_cart" x={c.x - 6.8} z={c.z + 14.5} yaw={0.5} />
      <Placed name="spoil" x={c.x + 5} z={c.z + 17} yaw={0.5} sink={0.1} />
      <Placed name="bones" x={c.x - 6.5} z={c.z - 1.5} yaw={0.6} />
      <Placed name="bones" x={c.x + 1.5} z={c.z + 2} yaw={2.4} scale={0.85} />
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
      {ogreDefeated && (
        <group position={[r.x - 4, h(r.x - 4, r.z - 3), r.z - 3]} rotation={[0, -0.7, 0]}>
          <Prop name="signpost" />
          <pointLight position={[0, 2.2, 0.4]} color="#ffd27a" intensity={8} distance={8} />
        </group>
      )}
    </group>
  );
}
