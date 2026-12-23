import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Below } from '../../core/types';
import { controller } from '../controller';
import { useHigh } from '../graphics';
import { overlay } from '../overlay';
import { world } from '../store';
import { CryptGrounds, CryptInterior } from './Crypt';
import { Entities } from './Entities';
import { Environment } from './Environment';
import { MIST_END, view } from './common';
import { canvas, Post } from './Post';
import { makeSky, preloadSurfaces, Surfaces } from './surfaces';
import { Drizzle } from './Forest';
import { golden, SUN_WAY } from './golden';
import { Folk } from './Folk';
import { Road } from './Road';
import { SmithsCart } from './SmithsCart';
import { MineDoor, MineInterior, OldHunter } from './Mine';
import { Terrain } from './Terrain';
import { loadProgress, preloadModels, SceneReady } from './assets';

preloadModels();
preloadSurfaces();

const MIST = '#87919a';
const DARKNESS = '#07080a';
/** With high graphics the tones are mapped after the mist is drawn, so its color is worked back to come out the same. */
const BEFORE_TONES = new Map([MIST, DARKNESS].map((c) => [c, beforeTones(new THREE.Color(c))]));
/** How much of the sky things mirror. The hemisphere light already has most of what it sheds. */
const MIRRORED = 0.22;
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
  const { camera } = useThree();
  const target = useRef(new THREE.Vector3());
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
    if (golden) l.position.copy(SUN_WAY).multiplyScalar(75).add(l.target.position.set(x, 0, z));
    else l.position.set(x + 30, 60, z - 20);
    l.target.position.set(x, 0, z);
  });
  return (
    <directionalLight
      ref={light}
      name="sun"
      visible={visible}
      intensity={golden ? 8 : 2.1}
      color={golden ? '#ffbd78' : '#e9e4d8'}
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

/** The color that ACES tone mapping, as three.js does it, turns into `wanted`. */
function beforeTones(wanted: THREE.Color): THREE.Color {
  const into = new THREE.Matrix3(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
  const back = new THREE.Matrix3(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();
  // Solves y = (x(x + a) - b) / (x(cx + d) + e) for x
  const undo = (y: number) => {
    const [a, b, c, d, e] = [0.0245786, 0.000090537, 0.983729, 0.432951, 0.238081];
    const [p, q, r] = [1 - y * c, a - y * d, -b - y * e];
    return (-q + Math.sqrt(q * q - 4 * p * r)) / (2 * p);
  };
  const v = new THREE.Vector3(wanted.r, wanted.g, wanted.b).applyMatrix3(back);
  v.set(undo(v.x), undo(v.y), undo(v.z)).applyMatrix3(into).multiplyScalar(0.6);
  return new THREE.Color(v.x, v.y, v.z);
}

/** Something for wet ground and metal to mirror. There is none of it underground. */
function Sky({ dark }: { dark: boolean }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    const sky = makeSky(gl);
    scene.environment = sky;
    return () => {
      scene.environment = null;
      sky.dispose();
    };
  }, [gl, scene]);
  useEffect(() => void (scene.environmentIntensity = dark ? 0 : MIRRORED), [scene, dark]);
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
    gl.setRenderTarget(canvas.target);
    for (const o of [named(place), named('entities')]) {
      // Its lights are counted with the rest of the scene's; compile() would count them twice.
      gl.compile(Object.create(o, { traverseVisible: { value: () => {} } }), camera, scene);
    }
    gl.setRenderTarget(null);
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

/** Materials are made for one kind of graphics or the other, so switching starts the whole view over. */
export function Scene() {
  const high = useHigh();
  return <View key={String(high)} high={high} />;
}

function View({ high }: { high: boolean }) {
  const below = useBelow();
  const air = below ? DARKNESS : MIST;
  const shown = high ? BEFORE_TONES.get(air)! : air;
  return (
    <>
      {/* Cold overcast: weak pale sun, gray sky light, and mist that eats the treeline. Below, only firelight. */}
      <color attach="background" args={[shown]} />
      <fog attach="fog" args={below ? [shown, 14, 38] : golden && high ? [shown, 900, 1000] : [shown, 12, MIST_END]} />
      <hemisphereLight args={golden && !below ? ['#7fa2f0', '#4c4a58', 2.6] : ['#b9c6d2', '#4a463a', 2.4]} intensity={below === 'mine' ? 1.25 : below ? 0.55 : golden ? 2.6 : 2.4} />
      <Sun visible={!below} />
      <Lens />
      <CameraRig />
      <GoalRing />
      <Suspense fallback={null}>
        <Surfaces />
        <group name="above" visible={!below}>
          <Terrain />
          <Environment />
          <CryptGrounds />
          <OldHunter />
          <SmithsCart />
          <Road />
          <MineDoor />
        </group>
        {/* One of them can be taken underground. */}
        <Folk />
        <Underground below={below} />
        <group name="entities">
          <Entities />
        </group>
        {/* In here, so that they wait for the models: nothing shows until then. */}
        {high && <Sky dark={!!below} />}
        {high && <Post dark={!!below} />}
        <SceneReady />
      </Suspense>
      <group name="rain" visible={!below}>
        {!golden && <Drizzle />}
      </group>
      <OverlaySync />
    </>
  );
}
