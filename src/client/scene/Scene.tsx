import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Below, StructureEntity } from '../../core/types';
import { sinceCork, UNPACK } from './Bottle';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { beatTime, OPENING } from '../opening';
import { uiStore, useGame, useUi, world } from '../store';
import { Sharpness } from '../sharpness';
import { CryptGrounds, CryptInterior } from './Crypt';
import { card } from './creatures';
import { Entities } from './Entities';
import { Environment } from './Environment';
import { SMOKE, Volcano, VOLCANO_END } from './Volcano';
import { FINEST, holdStill, MIST_END, view } from './common';
import { contacts, layContacts } from './contacts';
import { Drizzle, standing } from './Forest';
import { MineDoor, MineInterior } from './Mine';
import { Work } from './Work';
import { Shop, ShopReady, Tunnel } from './Shop';
import { Terrain } from './Terrain';
import { Town } from './Town';
import { loadProgress, SceneReady } from './assets';
import { Fishing } from './Fishing';

/**
 * What each kind of place looks like. `exposure` is how much light the camera lets in; mist is mixed in after that,
 * so it stays the same whatever it is. `sun` is the light from above, where there is a sky.
 */
interface Mood {
  mist: string;
  /** Where it begins, and where there is nothing to be seen for it (meters). */
  thick: [number, number];
  sky: [color: string, ground: string, strength: number];
  exposure: number;
  sun?: [color: string, strength: number];
}
/** A break in the overcast: a warm sun over cooler, weaker sky light, so that shapes turn from light to shade, and mist that eats the treeline. */
const FOREST: Mood = { mist: '#87919a', thick: [12, MIST_END], sky: ['#a9c0da', '#4a463a', 2], exposure: 1.6, sun: ['#ffe8c8', 3.6] };
/** Only firelight, and light from no lamp in particular. */
const dark = (strength: number): Mood => ({ mist: '#07080a', thick: [14, 38], sky: ['#b9c6d2', '#4a463a', strength], exposure: 1 });
const MOODS: Record<Inside, Mood> = {
  mine: dark(1.25),
  crypt: dark(0.55),
  shop: dark(1.3),
  // A smoky night. What light there is from above is cold, against the fire below.
  volcano: { mist: SMOKE, thick: [30, VOLCANO_END], sky: ['#9a8f94', '#6a3322', 1.9], exposure: 1.15, sun: ['#e6c8b4', 1.7] },
};
/** Below ground the camera stays this close, or the far walls would be lost in the dark. */
const BELOW_CAM_DIST = 13;

/** Anywhere but the forest: a place under the ground, the volcano, or the shop a new game begins in. */
type Inside = Below | 'shop' | 'volcano';

/** Which of them the player is in, if any. The shop only counts once it has loaded, and until the way through the gate hides it. */
function useInside() {
  const look = (): Inside | null => {
    const { opening, shopReady } = uiStore.get();
    if (opening && shopReady && !(opening === 'through' && beatTime() > OPENING.gone)) return 'shop';
    return world.below(controller.pos) ?? (world.zoneAt(controller.pos) === 'volcano' ? 'volcano' : null);
  };
  const [inside, setInside] = useState(look);
  useFrame(() => {
    const now = look();
    if (now !== inside) setInside(now);
  });
  return inside;
}

/** Runs input and prediction first, then places the orbit camera. */
function CameraRig() {
  const { camera } = useThree();
  const target = useRef(new THREE.Vector3());
  const place = useRef(new THREE.Vector3());
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    controller.update(dt);
    const { x, z } = controller.pos;
    const ground = world.heightAt(x, z);
    target.current.set(x, ground + 1.8, z);
    const cp = Math.cos(controller.camPitch);
    const sp = Math.sin(controller.camPitch);
    const fx = Math.sin(controller.camYaw);
    const fz = Math.cos(controller.camYaw);
    let dist = world.below(controller.pos) ? Math.min(BELOW_CAM_DIST, controller.camDist) : controller.camDist;
    const cam = place.current;
    // Lava can stand higher than the ground under it.
    const lava = world.zoneAt(controller.pos) === 'volcano' ? world.lavaAt(Date.now()).level + 0.4 : -Infinity;
    const floor = () => Math.max(lava, world.heightAt(cam.x, cam.z)) + 0.6;
    // Pull the camera in if terrain would block it.
    for (let i = 0; i < 6; i++) {
      cam.set(x - fx * dist * cp, target.current.y + dist * sp, z - fz * dist * cp);
      if (cam.y > floor()) break;
      dist *= 0.8;
    }
    cam.y = Math.max(cam.y, floor());
    camera.position.copy(cam);
    camera.lookAt(target.current);
    view.update(camera);
  });
  return null;
}

/** Sun with a shadow frustum that follows the player. */
function Sun({ light: shines }: { light: Mood['sun'] }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const { scene } = useThree();
  useEffect(() => {
    if (light.current) scene.add(light.current.target);
  }, [scene]);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    const { x, z } = controller.pos;
    l.position.set(x + 30, 60, z - 20);
    l.target.position.set(x, 0, z);
  });
  return (
    <directionalLight
      ref={light}
      name="sun"
      visible={!!shines}
      intensity={shines?.[1] ?? 0}
      color={shines?.[0]}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-camera-left={-45}
      shadow-camera-right={45}
      shadow-camera-top={45}
      shadow-camera-bottom={-45}
      shadow-camera-near={1}
      shadow-camera-far={150}
      shadow-bias={-0.0005}
      shadow-normalBias={0.05}
    />
  );
}

/** Lets bodies send their bones to the graphics card before the drawing starts. */
function Card() {
  const { gl } = useThree();
  useLayoutEffect(() => {
    card.send = (t) => gl.initTexture(t);
    return () => void (card.send = null);
  }, [gl]);
  return null;
}

/** The eye opens up under the gray sky. Below, the dark stays dark. */
function Exposure({ much }: { much: number }) {
  const { gl } = useThree();
  useLayoutEffect(() => {
    gl.toneMappingExposure = much;
  }, [gl, much]);
  return null;
}

/** A ring on the ground where a tap has sent the hero. */
function GoalRing() {
  const ring = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const g = controller.goal;
    if (!ring.current) return;
    ring.current.visible = !!g && 'at' in g;
    if (!g || !('at' in g)) return;
    ring.current.position.set(g.at.x, world.heightAt(g.at.x, g.at.z) + 0.08, g.at.z);
    ring.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 6) * 0.12);
  });
  return (
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
      <ringGeometry args={[0.32, 0.42, 32]} />
      <meshBasicMaterial color="#f0d08a" transparent opacity={0.8} depthWrite={false} />
    </mesh>
  );
}

/** Held upright a phone sees very little to the sides, so its view is opened up. */
function Lens() {
  const { camera, size } = useThree();
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    camera.fov = size.width < size.height ? 75 : 60;
    camera.updateProjectionMatrix();
  }, [camera, size]);
  return null;
}

/** Keeps the picture as sharp as this machine can manage. */
function Focus() {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  const sharpness = useMemo(() => new Sharpness(FINEST), []);
  useFrame(({ viewport, setDpr }, dt) => {
    // Loading is slow for reasons of its own, and a page in the background gets no frames at all.
    if (done && focus.adapts && dt < 1) sharpness.frame(dt * 1000);
    // The canvas goes back to where it began whenever its size changes.
    if (viewport.dpr !== sharpness.ratio) setDpr(sharpness.ratio);
  });
  return null;
}
/** Pictures of the game are taken as sharp as can be, however long that takes (tools/studio.ts). */
export const focus = { adapts: true };
if (import.meta.env.DEV) Object.assign((window as unknown as { __reclaimer: object }).__reclaimer, { focus, contacts });

function OverlaySync() {
  const { camera, size } = useThree();
  useFrame(() => overlay.update(camera, size.width, size.height));
  return null;
}

/** How long something that is built takes to come up out of the ground, and a little over (ms). */
const RISEN_MS = 900;
let laying = Promise.resolve();
/** Darkens the ground under everything that stands on it: once it is all in place, and again when more of the camp is up. */
function Contacts() {
  const { scene } = useThree();
  const up = useGame((s) => world.zone.structures.filter((x) => !(s.entities[x.id] as StructureEntity).unbuilt).map((x) => x.id).join());
  useEffect(() => {
    const lay = () => {
      const trees = world.trees.map((t) => ({ x: t.x, z: t.z, r: 0.75 * t.scale }));
      const nodes = world.zone.nodes.map((n) => ({ x: n.x, z: n.z, r: { tree: 0.3, oldTree: 0.75, heartPine: 0.75, herb: 0.2, redcap: 0.2, glowcap: 0.2, rock: 1.1, richOre: 1.5, darkIron: 1.5, ember: 1.5 }[n.type] }));
      // The volcano's ground doesn't show them.
      if (world.zoneAt(controller.pos) === 'volcano') return;
      const parts = ['above', 'camp'].map((part) => scene.getObjectByName(part)!);
      // A game can begin out of sight of them, and then nobody has put anything in its place yet.
      for (const part of parts) part.updateWorldMatrix(true, true);
      return layContacts(parts.flatMap((part) => standing(part, ['work', 'unbuilt'])), [...trees, ...nodes], (x, z) => world.heightAt(x, z));
    };
    // One at a time, so that the last to finish is the latest.
    const wait = setTimeout(() => void (laying = laying.then(lay)), contacts.version ? Math.max(RISEN_MS, (UNPACK.last + UNPACK.flies - sinceCork()) * 1000 + 100) : 0);
    return () => clearTimeout(wait);
  }, [scene, up]);
  return null;
}

/** The scene's groups, by name, for `Prepare`. */
const PARTS = ['sun', 'above', 'camp', 'rain', 'crypt', 'mine', 'volcano', 'shop', 'entities'];

/**
 * Compiles what a place indoors needs, lit as it will be there. Shaders depend on how many
 * lights there are, so without this the first step inside would stall while they are built.
 */
function Prepare({ place }: { place: Inside }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    const named = (n: string) => scene.getObjectByName(n)!;
    const parts = PARTS.map(named);
    const was = parts.map((o) => o.visible);
    const shows = place === 'shop' ? ['shop'] : place === 'volcano' ? ['sun', 'camp', 'volcano', 'entities'] : [place, 'entities'];
    for (const o of parts) o.visible = shows.includes(o.name);
    for (const o of shows.map(named)) {
      // Its lights are counted with the rest of the scene's; compile() would count them twice.
      gl.compile(Object.create(o, { traverseVisible: { value: () => {} } }), camera, scene);
    }
    parts.forEach((o, i) => (o.visible = was[i]));
  }, [gl, scene, camera, place]);
  return null;
}

/** A part of the world. While it is out of sight nobody works out where the things in it are. */
function Place({ name, visible, children }: { name: string; visible: boolean; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    const g = group.current!;
    holdStill(g, () => !g.visible);
  }, []);
  return (
    <group ref={group} name={name} visible={visible}>
      {children}
    </group>
  );
}

/** Places away from the forest load once everything else has, since getting to them takes a while. */
function Elsewhere({ below }: { below: Inside | null }) {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  // Nobody can get to the volcano before the gate goes there.
  const gate = useGame((s) => s.flags.volcanoOpen);
  return PLACES.map(([place, Rooms]) => (
    <Place key={place} name={place} visible={below === place}>
      {done && (gate || place !== 'volcano') && (
        <Suspense fallback={null}>
          <Rooms shown={below === place} />
          <Prepare place={place} />
        </Suspense>
      )}
    </Place>
  ));
}
const PLACES = [
  ['crypt', CryptInterior],
  ['mine', MineInterior],
  ['volcano', Volcano],
] as const;

/** Only there for as long as a new game is beginning. */
function Beginning({ shown }: { shown: boolean }) {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  const opening = useUi((u) => u.opening !== null);
  return (
    <>
      <group name="shop" visible={shown}>
        {done && opening && (
          <Suspense fallback={null}>
            <Shop shown={shown} />
            <Prepare place="shop" />
            <ShopReady />
          </Suspense>
        )}
      </group>
      {opening && <Tunnel />}
    </>
  );
}

export function Scene() {
  const below = useInside();
  const { mist, thick, sky, exposure, sun } = below ? MOODS[below] : FOREST;
  return (
    <>
      <color attach="background" args={[mist]} />
      <fog attach="fog" args={[mist, ...thick]} />
      <hemisphereLight color={sky[0]} groundColor={sky[1]} intensity={sky[2]} />
      <Exposure much={exposure} />
      <Sun light={sun} />
      <Card />
      <Lens />
      <CameraRig />
      <Focus />
      <GoalRing />
      <Suspense fallback={null}>
        <Place name="above" visible={!below}>
          <Terrain />
          <Environment />
          <CryptGrounds />
          <MineDoor />
          <group name="work">
            <Work />
          </group>
        </Place>
        {/* The camp comes along to wherever the gate leads. */}
        <group name="camp" visible={!below || below === 'volcano'}>
          <Town />
        </group>
        {/* There is water in the forest, and lava in the volcano. */}
        <group name="fishing" visible={!below || below === 'volcano'}>
          <Fishing />
        </group>
        <Contacts />
        <Elsewhere below={below} />
        <group name="entities" visible={below !== 'shop'}>
          <Entities />
        </group>
        <SceneReady />
      </Suspense>
      <Beginning shown={below === 'shop'} />
      <group name="rain" visible={!below}>
        <Drizzle />
      </group>
      <OverlaySync />
    </>
  );
}
