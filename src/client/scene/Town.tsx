// Your camp, and the goblins' and miners': our own Blender-built models (see art/outpost.py), placed where the zone config puts them.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import type { StructureConfig } from '../../core/config';
import { isPlant, type BagEntity, type GameState, type StructureEntity } from '../../core/types';
import { isExplored, useLostPacks } from '../chart';
import { config, gameStore, localPlayer, useGame, world } from '../store';
import { controller } from '../controller';
import { clickable, smoothing } from './common';
import { Flames } from './Fire';
import { STIR, toolSwing } from './hero';
import { CampInABottle, mouth, sinceCork, UNPACK } from './Bottle';
import { Crate, Gate, hammerOnItsWay, Parcel, Plot } from './Gate';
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
// What can be used in camp. Each one is clickable.

function Campfire({ id, x, z }: { id: string; x: number; z: number }) {
  const lit = useGame((s) => s.flags.campUp);
  const big = useGame((s) => !(s.entities.cauldron as StructureEntity).unbuilt);
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    // Dark rather than gone, since every shader is built for a set number of lights.
    if (light.current) light.current.intensity = +lit * (big ? 36 : 25) * (1 + Math.sin(t * 13) * 0.08 + Math.sin(t * 7.3) * 0.08);
  });
  return (
    <>
    <Placed name="log_seat" x={x - 2.5} z={z + 1.9} yaw={-0.92} />
    <Placed name="log_seat" x={x + 2.4} z={z + 2} yaw={0.88} />
    <group position={[x, h(x, z), z]} {...clickable(id, 'interact')}>
      <group name={big ? 'unbuilt' : id} visible={!big}>
        <Prop name="campfire" castShadow={false} />
      </group>
      {/* What it becomes with a cauldron over it. It is there all along, unseen, so that nothing stops for new shaders. */}
      <group name={big ? id : 'unbuilt'} visible={big}>
        <Prop name="campfire_big" castShadow={false} />
        <Cauldron />
      </group>
      {/* Unseen: fills the gaps between the tripod legs so the fire is easy to click. */}
      <mesh position={[0, 0.8, 0]} visible={false}>
        <cylinderGeometry args={big ? [0.8, 1.35, 1.9, 8] : [0.7, 1.1, 1.6, 8]} />
      </mesh>
      {/* Wide and low, to lick the bottom of the pot. */}
      <group scale={big ? [1.65, 0.6, 1.65] : [1.15, 0.62, 1.15]} visible={lit}>
        <Flames />
      </group>
      <pointLight ref={light} position={[0, big ? 2.4 : 1.5, 0]} color="#ff9a40" distance={16} decay={1.6} />
    </group>
    </>
  );
}

function Stash({ id, x, z, yaw }: StructureConfig) {
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw ?? 0, 0]} {...clickable(id, 'interact')}>
      <Prop name="chest" />
    </group>
  );
}

/** Where the lump of iron is that everything gets beaten out on, in the forge's own axes. */
const ANVIL = new THREE.Vector3(0.7, 0.95, 0.1);
/** From the end of the haft to its middle, and on to the head, in meters. */
const HAFT = { end: 0.42, head: 0.27 };

/** The mage's hammer hangs about beside the anvil until you forge something, and then comes down between your own blows. */
function RestlessHammer({ yaw = 0, work }: StructureConfig) {
  const hammer = useRef<THREE.Group>(null);
  const { idle, turn, up, away, spin } = useMemo(() => {
    // Across the anvil from whoever is working at it
    const [dx, dz] = [work!.face.x - work!.stand.x, work!.face.z - work!.stand.z];
    const away = new THREE.Vector3(dx * Math.cos(yaw) - dz * Math.sin(yaw), 0, dx * Math.sin(yaw) + dz * Math.cos(yaw)).normalize();
    return { idle: away.clone().multiplyScalar(0.55).add(ANVIL).add(new THREE.Vector3(0, 0.55, 0)), turn: UP.clone().cross(away), up: new THREE.Vector3(), away, spin: new THREE.Quaternion() };
  }, [yaw, work]);
  const [at, facing, basis] = useMemo(() => [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Matrix4()], []);
  useFrame(({ clock }, dt) => {
    const h = hammer.current;
    if (!h) return;
    h.visible = !hammerOnItsWay();
    const t = clock.elapsedTime;
    const cast = localPlayer(gameStore.get()!)!.cast;
    const forging = cast?.blows?.kind === 'forge';
    if (forging) {
      // Half a beat after you. Laid flat it is on the iron, and it swings up on the end of its haft.
      const raised = (1 - toolSwing((Date.now() - cast.startedAt) / 1000 / config.player.swingSeconds + 0.5)) * 1.25;
      along.copy(away).negate().applyAxisAngle(turn, raised);
      up.copy(UP).applyAxisAngle(turn, raised);
      at.copy(away).multiplyScalar(HAFT.end + HAFT.head).add(ANVIL).addScaledVector(UP, 0.2).addScaledVector(along, HAFT.end);
      facing.setFromRotationMatrix(basis.makeBasis(up, along, new THREE.Vector3().crossVectors(up, along)));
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

function Forge() {
  const lit = useGame((s) => s.flags.campUp);
  const helped = useGame((s) => s.flags.orderFilled);
  const light = useRef<THREE.PointLight>(null);
  const coals = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (coals.current) coals.current.opacity = 0.85 + 0.1 * Math.sin(t * 2.1) * Math.sin(t * 0.9);
    if (light.current) light.current.intensity = +lit * (10 + Math.sin(t * 9) * 2.5);
  });
  return (
    <>
      <Prop name="forge" />
      <Prop name="lump_anvil" />
      {helped && <RestlessHammer {...config.zone.structures.find((s) => s.id === 'forge')!} />}
      {/* Embers between the coals in the hearth */}
      <mesh position={[-1.2, 0.525, -1.15]} rotation={[-Math.PI / 2, 0, 0]} visible={lit}>
        <circleGeometry args={[0.55, 14]} />
        <meshBasicMaterial ref={coals} color="#ff5a1c" transparent />
      </mesh>
      <pointLight ref={light} position={[-1.2, 1.2, -0.8]} color="#ff7a30" distance={10} decay={1.6} />
    </>
  );
}

/** Hides on one side of it, and the bench itself. */
function Workbench() {
  return (
    <>
      <Prop name="workbench" />
      <group position={[-2.6, 0, 0.5]} rotation={[0, 0.5, 0]}>
        <Prop name="tan_frame" />
        <Prop name="hide_scraped" position={[0, 1.29, 0]} />
      </group>
    </>
  );
}

/** Where the paddle stands in the pot, and how far out it leans. */
/** The end of the paddle goes round in the pot while you brew. The other end stays where the hands are, on the side toward the gate. In between it `leans` on the rim. */
const PADDLE = { deep: 0.88, round: 0.17, hands: new THREE.Vector3(0, 1.4, -1.2), leans: new THREE.Vector3(0.6, 2.1, 0.45) };
const UP = new THREE.Vector3(0, 1, 0);
const along = new THREE.Vector3();

/** Hangs over the bigger fire. */
function Cauldron() {
  const lit = useGame((s) => s.flags.campUp);
  const dark = useGame((s) => localPlayer(s)!.upgrades.includes('darkIronCauldron'));
  const paddle = useRef<THREE.Group>(null);
  const turned = useRef(0);
  const brew = useRef<THREE.MeshBasicMaterial>(null);
  const bubbles = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const cast = localPlayer(gameStore.get()!)!.cast;
    const stirring = cast?.blows?.kind === 'brew';
    if (paddle.current) {
      if (stirring) turned.current = ((Date.now() - cast.startedAt) / 1000 / config.player.swingSeconds) * STIR;
      const a = turned.current;
      paddle.current.position.set(Math.sin(a) * PADDLE.round, PADDLE.deep, -Math.cos(a) * PADDLE.round);
      paddle.current.quaternion.setFromUnitVectors(UP, along.copy(stirring ? PADDLE.hands : PADDLE.leans).sub(paddle.current.position).normalize());
    }
    if (brew.current) brew.current.color.setStyle('#1f6340').multiplyScalar(lit ? 0.9 + 0.12 * Math.sin(t * 1.7) + (stirring ? 0.5 : 0) : 0.35);
    bubbles.current?.children.forEach((b, i) => {
      // Each swells, breaks, and comes up somewhere else.
      const at = t * (stirring ? 1.5 : 0.7) + i * 0.37;
      const [turn, k] = [Math.floor(at), at % 1];
      const a = (turn * 2.4 + i * 1.9) % (Math.PI * 2);
      const r = 0.1 + ((turn * 0.37 + i * 0.21) % 1) * 0.24;
      b.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      b.scale.setScalar(k < 0.85 ? 0.02 + k * 0.045 : 0.001);
    });
  });
  return (
    <>
      <group visible={!dark}>
        <Prop name="cauldron" />
      </group>
      <group visible={dark}>
        <Prop name="cauldron_dark" />
      </group>
      <group position={[0, 1, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.44, 18]} />
          <meshBasicMaterial ref={brew} />
        </mesh>
        <group ref={bubbles} visible={lit}>
          {Array.from({ length: 6 }, (_, i) => (
            <mesh key={i}>
              <sphereGeometry args={[1, 8, 6]} />
              <meshBasicMaterial color="#4aa873" />
            </mesh>
          ))}
        </group>
      </group>
      <group ref={paddle}>
        <Prop name="paddle" />
      </group>
    </>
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

/** Each with the box to test for clicks, and how far its middle is behind the front. */
const WORKPLACES: Record<string, { what: () => React.JSX.Element; size: [number, number, number]; back: number }> = {
  forge: { what: Forge, size: [6.6, 2.9, 5.4], back: 0 },
  workbench: { what: Workbench, size: [3.6, 1.2, 2], back: 0 },
  map: { what: MapTable, size: [2.6, 1.6, 2.2], back: 0 },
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

const CampTent = ({ id, x, z, yaw = 0 }: StructureConfig) => (
  <group {...clickable(id, 'interact')}>
    <Tent name="tent" x={x} z={z} yaw={yaw} />
    <Placed name="sacks" x={x + 2.4} z={z + 0.9} yaw={0.8} />
  </group>
);

const USES: Partial<Record<StructureConfig['structure'], (s: StructureConfig) => React.JSX.Element>> = { campfire: Campfire, stash: Stash, shop: Workplace, map: Workplace, tent: CampTent, crate: Crate };

/** Comes up out of the ground when it is built, or out of the bottle with the rest of the camp, and is simply there from then on. */
function Raised({ s }: { s: StructureConfig }) {
  const unbuilt = useGame((g) => !!(g.entities[s.id] as StructureEntity).unbuilt);
  const camped = useGame((g) => g.flags.campUp);
  const group = useRef<THREE.Group>(null);
  const up = useRef(unbuilt ? 0 : 1);
  const y = h(s.x, s.z);
  // One after the other, the fire first
  const wait = (config.zone.structures.filter((x) => x.camp).indexOf(s) / 4) * UNPACK.last;
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    if (unbuilt) up.current = 0;
    else if (s.camp && sinceCork() < UNPACK.last + UNPACK.flies) up.current = Math.max(0, Math.min(1, (sinceCork() - wait) / UNPACK.flies));
    else up.current = Math.min(1, up.current + dt * 1.6);
    const t = up.current;
    const swell = t === 1 ? 1 : Math.max(0.001, 1 + 0.12 * Math.sin(t * Math.PI) - (1 - t) ** 3);
    g.scale.set(s.camp ? swell : 1, swell, s.camp ? swell : 1);
    g.position.set(s.x, y, s.z);
    if (s.camp && t < 1) {
      // Up out of the neck and over, turning, to where it belongs
      const there = 1 - (1 - t) ** 2;
      g.position.lerpVectors(mouth, g.position, there);
      g.position.y += Math.sin(there * Math.PI) * 2.6;
    }
    g.rotation.y = s.camp ? (1 - t) ** 2 * 4 : 0;
  });
  const Use = USES[s.structure]!;
  // It is there all along, unseen, so that nothing stops for new shaders when it goes up. The fire's light has to be counted even then, so that is only very small.
  return (
    <>
      {unbuilt && camped && !s.camp && <Plot {...s} />}
      <group ref={group} name={unbuilt ? 'unbuilt' : s.id} visible={!unbuilt || s.structure === 'campfire'} position={[s.x, y, s.z]}>
        <group position={[-s.x, -y, -s.z]}>
          <Use {...s} />
        </group>
      </group>
    </>
  );
}

/** Everything that is only there to be looked at, or walked round. */
function Surroundings() {
  const { town } = config.zone;
  return (
    <group>
      {town.trees.map((t) => (
        <ForestModel key={t.x} name="old_pine_b" position={[t.x, h(t.x, t.z) - 0.1, t.z]} rotation={[0, 2, 0]} />
      ))}
    </group>
  );
}

export function Town() {
  return (
    <group>
      <HeroInView />
      <Surroundings />
      <Gate />
      <Parcel />
      <CampInABottle />
      {config.zone.structures.map((s) => {
        const Use = USES[s.structure];
        if (!Use || s.on) return null;
        return <Raised key={s.id} s={s} />;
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

/** Where goblins live, and what they leave lying about. */
export function GoblinCamps() {
  return config.zone.camps.map(({ id, fire, tents, totem }) => (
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
      {totem && <Placed name="totem" {...totem} />}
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
  return (
    <group>
      {/* The old mine, dug into the north edge */}
      <Placed name="mine" x={c.x - 4} z={149} yaw={Math.PI} sink={0.15} />
      <Placed name="mine_boards" x={c.x - 4} z={149} yaw={Math.PI} sink={0.15} />
      <Tent name="tent_torn" x={c.x - 10} z={c.z - 4} yaw={0.9} />
      <Tent name="tent" x={c.x - 7} z={c.z + 8} yaw={2.6} />
      <Tent name="tent_torn" x={c.x + 9} z={c.z - 8} yaw={-0.8} />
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
      <group position={[r.x - 4, h(r.x - 4, r.z - 3), r.z - 3]} rotation={[0, -0.7, 0]}>
        {ogreDefeated && <Prop name="signpost" />}
      </group>
    </group>
  );
}
