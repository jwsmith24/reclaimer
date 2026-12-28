// The old mine under the hill, lit by what grows there, and the ranger who lies in the woods
// (art/mine.py). Where everything stands is in mine.json and zone-forest.json.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { config, useGame, world } from '../store';
import { useGltf } from './assets';
import { clickable } from './common';
import { geometryOf, OwnModel } from './Forest';
import { Halo } from './Halo';
import { Jobs } from './Jobs';
import { BareFloor, Lantern, Rooms } from './Rooms';

const { hunter, mine } = config.zone;
const { interior, door } = mine;

/** The dead ranger against a log. The bow is gone once you have it. */
export function OldHunter() {
  const taken = useGame((s) => s.flags.hunterFound);
  return (
    <group position={[hunter.x, world.heightAt(hunter.x, hunter.z), hunter.z]} rotation={[0, hunter.yaw, 0]} {...clickable('hunter', 'interact')}>
      <OwnModel path="mine/hunter.glb" />
      {!taken && <OwnModel path="mine/weathered_bow.glb" />}
      <mesh position={[0, 0.5, 0.2]} visible={false}>
        <boxGeometry args={[2, 1.1, 2]} />
      </mesh>
    </group>
  );
}

/** What there is to click at the mouth of the mine. The mouth itself is part of the camp. */
export function MineDoor() {
  return (
    <mesh position={[door.x, world.heightAt(door.x, door.z) + 1.4, door.z + 0.6]} visible={false} {...clickable('mine-door', 'interact')}>
      <boxGeometry args={[3, 2.8, 2]} />
    </mesh>
  );
}

const GLOW = '#58e0c8';

/** Fungus that shines by itself, slowly brighter and dimmer. */
function Glowcaps() {
  const geometry = geometryOf(useGltf('mine/glowcap.glb'));
  const material = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), []);
  const lights = useRef<(THREE.PointLight | null)[]>([]);
  useFrame(({ clock }) => {
    lights.current.forEach((l, i) => l && (l.intensity = 26 * (1 + 0.14 * Math.sin(clock.elapsedTime * 0.8 + i * 1.9))));
  });
  return interior.glows.map(({ x, z }, i) => (
    <group key={i} position={[x, 0, z]}>
      <mesh geometry={geometry} material={material} rotation={[0, i * 2.1, 0]} raycast={() => null} />
      <Halo kind="fungus" size={2.6} y={0.3} />
      <pointLight ref={(l) => void (lights.current[i] = l)} position={[0, 1.7, 0]} color={GLOW} distance={20} decay={1.35} />
    </group>
  ));
}

/** Daylight down the last of the tunnel. */
function WayOut() {
  const { x, z } = interior.exit;
  return (
    <group position={[x, 0, z]} {...clickable('mine-exit', 'interact')}>
      <mesh position={[0, 1.5, -4.2]}>
        <planeGeometry args={[4.6, 3.4]} />
        <meshBasicMaterial color="#aebbc6" fog={false} />
      </mesh>
      <mesh position={[0, 1.2, -1]} visible={false}>
        <boxGeometry args={[3.8, 2.4, 2.4]} />
      </mesh>
      <pointLight position={[0, 2, -2.4]} color="#a9c0d6" intensity={18} distance={12} decay={1.5} />
    </group>
  );
}

export function MineInterior() {
  const { entry } = interior;
  return (
    <group>
      <Rooms path="mine/interior.glb" x={entry.x} />
      <BareFloor x={-306} z={30} size={[40, 70]} />
      <Glowcaps />
      <Jobs place="mine" />
      <WayOut />
      <Lantern bright={11} reach={15} />
    </group>
  );
}
