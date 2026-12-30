import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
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
import { Entities } from './Entities';
import { Environment } from './Environment';
import { FINEST, MIST_END, view } from './common';
import { contacts, layContacts } from './contacts';
import { Drizzle, standing } from './Forest';
import { MineDoor, MineInterior } from './Mine';
import { Work } from './Work';
import { Shop, ShopReady, Tunnel } from './Shop';
import { Terrain } from './Terrain';
import { loadProgress, SceneReady } from './assets';

const MIST = '#87919a';
const DARKNESS = '#07080a';
/** How much light the camera lets in. Mist is mixed in after this, so it stays the same gray whatever this is. */
const EXPOSURE = { above: 1.6, below: 1 };
/** Below ground the camera stays this close, or the far walls would be lost in the dark. */
const BELOW_CAM_DIST = 13;

/** Indoors: a place under the ground, or the shop a new game begins in. */
type Inside = Below | 'shop';

/** Which of them the player is in, if any. The shop only counts once it has loaded, and until the way through the gate hides it. */
function useInside() {
  const look = (): Inside | null => {
    const { opening, shopReady } = uiStore.get();
    if (opening && shopReady && !(opening === 'through' && beatTime() > OPENING.gone)) return 'shop';
    return world.below(controller.pos);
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
    // Pull the camera in if terrain would block it.
    for (let i = 0; i < 6; i++) {
      cam.set(x - fx * dist * cp, target.current.y + dist * sp, z - fz * dist * cp);
      if (cam.y > world.heightAt(cam.x, cam.z) + 0.6) break;
      dist *= 0.8;
    }
    cam.y = Math.max(cam.y, world.heightAt(cam.x, cam.z) + 0.6);
    camera.position.copy(cam);
    camera.lookAt(target.current);
    view.update(camera);
  });
  return null;
}

/** Sun with a shadow frustum that follows the player. */
function Sun({ visible }: { visible: boolean }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const { gl, scene } = useThree();
  const frame = useRef(0);
  useEffect(() => {
    if (light.current) scene.add(light.current.target);
  }, [scene]);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    const { x, z } = controller.pos;
    l.position.set(x + 30, 60, z - 20);
    l.target.position.set(x, 0, z);
    // A phone draws the shadows afresh only every other frame. In between they stay on the ground where they were.
    gl.shadowMap.autoUpdate = !uiStore.get().touch;
    if (frame.current++ % 2 === 0) gl.shadowMap.needsUpdate = true;
  });
  return (
    <directionalLight
      ref={light}
      name="sun"
      visible={visible}
      intensity={3.6}
      color="#ffe8c8"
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

/** The eye opens up under the gray sky. Below, the dark stays dark. */
function Exposure({ below }: { below: boolean }) {
  const { gl } = useThree();
  useLayoutEffect(() => {
    gl.toneMappingExposure = below ? EXPOSURE.below : EXPOSURE.above;
  }, [gl, below]);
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
      const nodes = world.zone.nodes.map((n) => ({ x: n.x, z: n.z, r: { tree: 0.3, oldTree: 0.75, heartPine: 0.75, herb: 0.2, redcap: 0.2, glowcap: 0.2, rock: 1.1, richOre: 1.5, darkIron: 1.5 }[n.type] }));
      return layContacts(standing(scene.getObjectByName('above')!, ['work', 'unbuilt']), [...trees, ...nodes], (x, z) => world.heightAt(x, z));
    };
    // One at a time, so that the last to finish is the latest.
    const wait = setTimeout(() => void (laying = laying.then(lay)), contacts.version ? Math.max(RISEN_MS, (UNPACK.last + UNPACK.flies - sinceCork()) * 1000 + 100) : 0);
    return () => clearTimeout(wait);
  }, [scene, up]);
  return null;
}

/** The scene's groups, by name, for `Prepare`. */
const PARTS = ['sun', 'above', 'rain', 'crypt', 'mine', 'shop', 'entities'];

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
    const shows = place === 'shop' ? ['shop'] : [place, 'entities'];
    for (const o of parts) o.visible = shows.includes(o.name);
    for (const o of shows.map(named)) {
      // Its lights are counted with the rest of the scene's; compile() would count them twice.
      gl.compile(Object.create(o, { traverseVisible: { value: () => {} } }), camera, scene);
    }
    parts.forEach((o, i) => (o.visible = was[i]));
  }, [gl, scene, camera, place]);
  return null;
}

/** The rooms under the ground load once everything else has, since getting to them takes a while. */
function Underground({ below }: { below: Inside | null }) {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  return PLACES.map(([place, Rooms]) => (
    <group key={place} name={place} visible={below === place}>
      {done && (
        <Suspense fallback={null}>
          <Rooms />
          <Prepare place={place} />
        </Suspense>
      )}
    </group>
  ));
}
const PLACES = [
  ['crypt', CryptInterior],
  ['mine', MineInterior],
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

/** Light from no lamp in particular. */
const DIM: Record<Inside, number> = { mine: 1.25, crypt: 0.55, shop: 1.3 };

export function Scene() {
  const below = useInside();
  return (
    <>
      {/* A break in the overcast: a warm sun over cooler, weaker sky light, so that shapes turn from light to shade, and mist that eats the treeline. Below, only firelight. */}
      <color attach="background" args={[below ? DARKNESS : MIST]} />
      <fog attach="fog" args={below ? [DARKNESS, 14, 38] : [MIST, 12, MIST_END]} />
      <hemisphereLight
        color={below ? '#b9c6d2' : '#a9c0da'}
        groundColor="#4a463a"
        intensity={below ? DIM[below] : 2}
      />
      <Exposure below={!!below} />
      <Sun visible={!below} />
      <Lens />
      <CameraRig />
      <Focus />
      <GoalRing />
      <Suspense fallback={null}>
        <group name="above" visible={!below}>
          <Terrain />
          <Environment />
          <CryptGrounds />
          <MineDoor />
          <group name="work">
            <Work />
          </group>
        </group>
        <Contacts />
        <Underground below={below} />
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
