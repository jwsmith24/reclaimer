import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Below } from '../../core/types';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { world } from '../store';
import { CryptGrounds, CryptInterior } from './Crypt';
import { Entities } from './Entities';
import { Environment } from './Environment';
import { MIST_END, view } from './common';
import { Drizzle } from './Forest';
import { MineDoor, MineInterior, OldHunter } from './Mine';
import { Terrain } from './Terrain';
import { loadProgress, preloadModels, SceneReady } from './assets';

preloadModels();

const MIST = '#87919a';
const DARKNESS = '#07080a';
/** Below ground the camera stays this close, or the far walls would be lost in the dark. */
const BELOW_CAM_DIST = 13;

/** Which place under the ground the player is in, if any. */
function useBelow() {
  const [below, setBelow] = useState(() => world.below(controller.pos));
  useFrame(() => {
    const now = world.below(controller.pos);
    if (now !== below) setBelow(now);
  });
  return below;
}

/** Runs input and prediction first, then places the orbit camera. */
function CameraRig() {
  const { camera, size } = useThree();
  const target = useRef(new THREE.Vector3());
  const feet = useRef(new THREE.Vector3());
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
    const cam = new THREE.Vector3();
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
    feet.current.set(x, ground, z).project(camera);
    controller.feet.x = ((feet.current.x + 1) / 2) * size.width;
    controller.feet.y = ((1 - feet.current.y) / 2) * size.height;
  });
  return null;
}

/** Sun with a shadow frustum that follows the player. */
function Sun({ visible }: { visible: boolean }) {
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
      visible={visible}
      intensity={2.1}
      color="#e9e4d8"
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

function OverlaySync() {
  const { camera, size } = useThree();
  useFrame(() => overlay.update(camera, size.width, size.height));
  return null;
}

/** The scene's groups, by name, for `Prepare`. */
const ABOVE = ['sun', 'above', 'rain'];

/**
 * Compiles what a place under the ground needs, lit as it will be there. Shaders depend on how many
 * lights there are, so without this the first step inside would stall while they are built.
 */
function Prepare({ place }: { place: Below }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    const named = (n: string) => scene.getObjectByName(n)!;
    const parts = [...ABOVE, 'crypt', 'mine'].map(named);
    const was = parts.map((o) => o.visible);
    for (const o of parts) o.visible = o.name === place;
    for (const o of [named(place), named('entities')]) {
      // Its lights are counted with the rest of the scene's; compile() would count them twice.
      gl.compile(Object.create(o, { traverseVisible: { value: () => {} } }), camera, scene);
    }
    parts.forEach((o, i) => (o.visible = was[i]));
  }, [gl, scene, camera, place]);
  return null;
}

/** The rooms under the ground load once everything else has, since getting to them takes a while. */
function Underground({ below }: { below: Below | null }) {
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

export function Scene() {
  const below = useBelow();
  return (
    <>
      {/* Cold overcast: weak pale sun, gray sky light, and mist that eats the treeline. Below, only firelight. */}
      <color attach="background" args={[below ? DARKNESS : MIST]} />
      <fog attach="fog" args={below ? [DARKNESS, 14, 38] : [MIST, 12, MIST_END]} />
      <hemisphereLight args={['#b9c6d2', '#4a463a', 2.4]} intensity={below === 'mine' ? 1.25 : below ? 0.55 : 2.4} />
      <Sun visible={!below} />
      <Lens />
      <CameraRig />
      <GoalRing />
      <Suspense fallback={null}>
        <group name="above" visible={!below}>
          <Terrain />
          <Environment />
          <CryptGrounds />
          <OldHunter />
          <MineDoor />
        </group>
        <Underground below={below} />
        <group name="entities">
          <Entities />
        </group>
        <SceneReady />
      </Suspense>
      <group name="rain" visible={!below}>
        <Drizzle />
      </group>
      <OverlaySync />
    </>
  );
}
