import { Suspense, useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { world } from '../store';
import { CryptGrounds, CryptInterior } from './Crypt';
import { Entities } from './Entities';
import { Environment } from './Environment';
import { Drizzle, MIST_END } from './Forest';
import { MineDoor, MineInterior, OldHunter } from './Mine';
import { Terrain } from './Terrain';
import { preloadModels, SceneReady } from './assets';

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

function OverlaySync() {
  const { camera, size } = useThree();
  useFrame(() => overlay.update(camera, size.width, size.height));
  return null;
}

export function Scene() {
  const below = useBelow();
  return (
    <>
      {/* Cold overcast: weak pale sun, gray sky light, and mist that eats the treeline. Below, only firelight. */}
      <color attach="background" args={[below ? DARKNESS : MIST]} />
      <fog attach="fog" args={below ? [DARKNESS, 14, 38] : [MIST, 12, MIST_END]} />
      <hemisphereLight args={['#b9c6d2', '#4a463a', 2.4]} intensity={below === 'mine' ? 1.25 : below ? 0.55 : 2.4} />
      <Sun visible={!below} />
      <CameraRig />
      <Suspense fallback={null}>
        <group visible={!below}>
          <Terrain />
          <Environment />
          <CryptGrounds />
          <OldHunter />
          <MineDoor />
        </group>
        <group visible={below === 'crypt'}>
          <CryptInterior />
        </group>
        <group visible={below === 'mine'}>
          <MineInterior />
        </group>
        <Entities />
        <SceneReady />
      </Suspense>
      <group visible={!below}>
        <Drizzle />
      </group>
      <OverlaySync />
    </>
  );
}
