// The town and the camps: our own Blender-built models (see art/outpost.py), placed where the zone config puts them.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import type { StructureConfig } from '../../core/config';
import { isWorking, noticesUp } from '../../core/interact';
import type { GameState } from '../../core/types';
import { isExplored } from '../chart';
import { config, gameStore, uiStore, useGame, world } from '../store';
import { controller } from '../controller';
import { clickable, smoothing } from './common';
import { Flames } from './Fire';
import { Jobs } from './Jobs';
import { ForestModel, HeroInView, OwnModel, Windowed } from './Forest';

const h = (x: number, z: number) => world.heightAt(x, z);
const model = (name: string) => `outpost/${name}.glb`;

/** One of these models at a spot relative to its parent. */
const Prop = ({ name, ...props }: { name: string; scale?: number } & Omit<ThreeElements['mesh'], 'scale'>) => (
  <OwnModel path={model(name)} {...props} />
);

/** One of these models standing on the ground at world x, z. */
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
// What can be used in town. Each one is clickable.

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

function Stash({ id, x, z, yaw }: StructureConfig) {
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw ?? 0, 0]} {...clickable(id, 'interact')}>
      <Prop name="chest" />
    </group>
  );
}

/** As many papers hang on it as there is work going, and news of what you have lost. */
function NoticeBoard({ id, x, z, yaw = 0 }: StructureConfig) {
  const count = useGame((s) => noticesUp(s, config).length + s.rumors.length);
  // The model faces the other way.
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw + Math.PI, 0]} {...clickable(id, 'interact')}>
      <Prop name="board" />
      {Array.from({ length: Math.min(count, 9) }, (_, i) => (
        <mesh key={i} position={[-0.72 + (i % 5) * 0.36, (i < 5 ? 1.82 : 1.36) - (i % 2) * 0.05, -0.07 - (i % 3) * 0.004]} rotation={[0, Math.PI, ((i * 7) % 5) * 0.05 - 0.1]}>
          <planeGeometry args={[0.31, 0.38]} />
          <meshLambertMaterial color={['#cdbf9b', '#c2b185', '#d6cbab'][i % 3]} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

/** How far up or down the saw is, for the one who holds it. */
export const sawing = { up: 0 };

function Sawmill() {
  const saw = useRef<THREE.Group>(null);
  const stroke = useRef(0);
  useFrame((_, dt) => {
    // It stops while she talks.
    if (uiStore.get().panel?.structureId !== 'edda') stroke.current += dt * 7;
    sawing.up = Math.sin(stroke.current) * 0.3;
    if (saw.current) saw.current.position.y = 1.45 + sawing.up;
  });
  return (
    <>
      <Prop name="lumber_yard" />
      <group ref={saw} position={[-0.55, 1.45, -0.4]}>
        <Prop name="saw" />
      </group>
    </>
  );
}

function Forge() {
  const light = useRef<THREE.PointLight>(null);
  const coals = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (coals.current) coals.current.opacity = 0.85 + 0.1 * Math.sin(t * 2.1) * Math.sin(t * 0.9);
    if (light.current) light.current.intensity = 18 + Math.sin(t * 9) * 4;
  });
  return (
    <>
      <Prop name="forge" />
      <Prop name="weapon_rack" position={[3.4, 0, 2.5]} rotation={[0, -0.4, 0]} />
      <Prop name="barrel" position={[-3.2, 0, 2.4]} />
      <group position={[-3.6, 0, 0.6]} rotation={[0, 0.9, 0]}>
        <Prop name="tan_frame" />
        <Prop name="hide_scraped" position={[0, 1.29, 0]} />
      </group>
      {/* Embers between the coals in the hearth */}
      <mesh position={[-1.2, 0.975, -1.58]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.35, 0.95]} />
        <meshBasicMaterial ref={coals} color="#ff5a1c" transparent />
      </mesh>
      <pointLight ref={light} position={[-1.2, 1.5, -0.7]} color="#ff7a30" distance={10} decay={1.6} />
    </>
  );
}

function Store() {
  return (
    <>
      <Prop name="store" />
      <Prop name="barrel" position={[3.6, 0, -0.5]} />
      <Prop name="sacks" position={[-3.6, 0, -0.7]} rotation={[0, 0.5, 0]} />
      <Prop name="crate" position={[-3.9, 0, -2]} rotation={[0, 0.2, 0]} />
      <Prop name="crate_open" position={[3.9, 0, -1.8]} rotation={[0, 1.4, 0]} />
    </>
  );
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
    <>
      <Prop name="study" />
      <mesh position={[-0.9, 0.902, 0.55]} rotation={[-Math.PI / 2, 0, 0.03]} receiveShadow>
        <planeGeometry args={[1.75, 1.4]} />
        <meshLambertMaterial map={texture} />
      </mesh>
    </>
  );
}

/** Each with the box to test for clicks, and how far its middle is behind the front. */
const WORKPLACES: Record<string, { what: () => React.JSX.Element; size: [number, number, number]; back: number }> = {
  store: { what: Store, size: [8.6, 5.6, 7], back: 2.6 },
  forge: { what: Forge, size: [8, 4.2, 7], back: 0 },
  sawmill: { what: Sawmill, size: [8, 4.2, 7], back: 0 },
  study: { what: Study, size: [8, 4.2, 7], back: 0 },
};

function Workplace({ id, x, z, yaw = 0 }: StructureConfig) {
  const { what: What, size, back } = WORKPLACES[id];
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...clickable(id, 'interact')}>
      <SeeThrough size={size} position={[0, 0, -back]}>
        <group position={[0, 0, back]}>
          {/* Unseen, but it makes the whole place clickable */}
          <mesh position={[0, 0.03, -back]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
            <planeGeometry args={[size[0], size[2]]} />
          </mesh>
          <What />
        </group>
      </SeeThrough>
    </group>
  );
}

const USES: Partial<Record<StructureConfig['structure'], (s: StructureConfig) => React.JSX.Element>> = { campfire: Campfire, stash: Stash, board: NoticeBoard, shop: Workplace, study: Workplace };

/** Everything that is only there to be looked at, or walked round. */
function Surroundings() {
  const { town, structures } = config.zone;
  const { bridge, well } = town;
  const fire = structures.find((s) => s.structure === 'campfire')!;
  return (
    <group>
      {town.houses.map((o) => (
        <SeeThrough key={`${o.x} ${o.z}`} size={[7.4, 5.8, 6.4]} position={[o.x, h(o.x, o.z), o.z]} rotation={[0, o.yaw, 0]}>
          <Prop name={o.look === 'office' ? 'office' : `house_${o.look}`} />
        </SeeThrough>
      ))}
      <Placed name="well" {...well} yaw={0.5} />
      <Prop name="bridge" position={[bridge.x, 0, bridge.z]} raycast={() => null} />
      {town.trees.map((t) => (
        <ForestModel key={t.x} name="old_pine_b" position={[t.x, h(t.x, t.z) - 0.1, t.z]} rotation={[0, 2, 0]} />
      ))}
      <Placed name="log_seat" x={fire.x - 2.5} z={fire.z + 1.9} yaw={-0.92} />
      <Placed name="log_seat" x={fire.x + 2.4} z={fire.z + 2} yaw={0.88} />
      <Placed name="crate" x={-9.6} z={-24} yaw={0.3} />
      <Placed name="barrel" x={-10.1} z={-15.9} />
      <Placed name="crate" x={9.4} z={-44.6} yaw={0.6} />
      <Placed name="sacks" x={10.8} z={-45.2} yaw={0.8} />
      <Placed name="barrel" x={21} z={-28.6} />
      <Placed name="crate_open" x={5.4} z={-56.6} yaw={1.1} />
    </group>
  );
}

export function Town() {
  return (
    <group>
      <HeroInView />
      <Surroundings />
      <Mill />
      {config.zone.structures.map((s) => {
        const Use = USES[s.structure];
        return Use && <Use key={s.id} {...s} />;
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
  const open = useGame((s) => s.flags.strongboxOpened);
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

/** The roof on the bank and the saw under it. The wheel is drawn with the water that turns it. */
function Mill() {
  const { shed, roof, yaw } = config.zone.mill;
  return (
    <>
      <SeeThrough size={[8.8, 4.8, 6.4]} position={[shed.x, h(shed.x, shed.z), shed.z]} rotation={[0, yaw, 0]}>
        <Prop name="mill_saw" />
      </SeeThrough>
      <SeeThrough size={[14, 4.8, 13]} position={[roof.x, h(roof.x, roof.z), roof.z]} rotation={[0, yaw, 0]}>
        <Prop name="mill_sound" />
      </SeeThrough>
    </>
  );
}

/** Where goblins live, and what they leave lying about. */
export function GoblinCamps() {
  return config.zone.camps.map(({ id, fire, tents }) => (
    <group key={id}>
      <group position={[fire.x, h(fire.x, fire.z), fire.z]}>
        <Prop name="road_camp" castShadow={false} />
        <group scale={[1, 0.6, 1]}>
          <Flames />
        </group>
        <pointLight position={[0, 1.4, 0]} color="#ff9a40" intensity={16} distance={12} decay={1.6} />
      </group>
      {tents.map((t, i) => (
        <Tent key={i} name="tent_torn" {...t} />
      ))}
      <Placed name="bones" x={fire.x + 2.6} z={fire.z - 2.4} yaw={1} />
      <Placed name="bones" x={fire.x - 3.4} z={fire.z + 1.6} yaw={3.4} scale={0.8} />
      <Placed name="crate_open" x={fire.x + 3.6} z={fire.z + 3.4} yaw={0.4} />
    </group>
  ));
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
