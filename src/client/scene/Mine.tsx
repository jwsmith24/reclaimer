// The old mine under the hill, lit by what grows there
// (art/mine.py). Where everything stands is in mine.json and zone-forest.json.
import { useMemo, useRef, type Ref } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { config, gameStore, world } from '../store';
import { useGltf } from './assets';
import { clickable } from './common';
import { geometryOf } from './Forest';
import { Jobs } from './Jobs';
import { BareFloor, Lantern, Rooms } from './Rooms';

const { interior, door } = config.zone.mine;

/** What there is to click at the mouth of the mine. The mouth itself is part of the camp. */
export function MineDoor() {
  return (
    <mesh position={[door.x, world.heightAt(door.x, door.z) + 1.4, door.z + 0.6]} visible={false} {...clickable('mine-door', 'interact')}>
      <boxGeometry args={[3, 2.8, 2]} />
    </mesh>
  );
}

const GLOW = '#58e0c8';

/** Fungus that shines by itself, slowly brighter and dimmer. What is left after picking still gives enough to see by. */
export function Glowcaps({ id, rot, full, depleted }: { id: string; rot: number; full: Ref<THREE.Group>; depleted: Ref<THREE.Group> }) {
  const whole = geometryOf(useGltf('mine/glowcap.glb'));
  const cut = geometryOf(useGltf('mine/glowcap_cut.glb'));
  const material = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), []);
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }, dt) => {
    const l = light.current;
    const n = gameStore.get()?.entities[id];
    if (!l || n?.type !== 'node') return;
    const to = (n.readyAt ? 11 : 26) * (1 + 0.14 * Math.sin(clock.elapsedTime * 0.8 + rot));
    l.intensity += (to - l.intensity) * Math.min(1, dt * 3);
  });
  return (
    <>
      <group ref={full} rotation={[0, rot, 0]}>
        <mesh geometry={whole} material={material} />
      </group>
      <group ref={depleted} rotation={[0, rot, 0]}>
        <mesh geometry={cut} material={material} />
      </group>
      <pointLight ref={light} position={[0, 1.7, 0]} color={GLOW} intensity={26} distance={20} decay={1.35} />
    </>
  );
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
      <Jobs place="mine" />
      <WayOut />
      <Lantern bright={11} reach={15} />
    </group>
  );
}
