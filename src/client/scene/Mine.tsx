// The old mine under the hill, lit by what grows there
// (art/mine.py). Where everything stands is in mine.json and zone-forest.json.
import { useMemo, useRef, type Ref } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { config, gameStore, useGame, world } from '../store';
import { useGltf } from './assets';
import { clickable } from './common';
import { geometryOf, OwnModel } from './Forest';
import { Doors } from './Foundry';
import { Jobs } from './Jobs';
import { BareFloor, CarriedLight, Rooms } from './Rooms';
import { hasLantern } from './light';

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

/** Fungus that shines by itself, slowly brighter and dimmer. What is left after picking still shines a little. */
export function Glowcaps({ id, rot, full, depleted }: { id: string; rot: number; full: Ref<THREE.Group>; depleted: Ref<THREE.Group> }) {
  const whole = geometryOf(useGltf('mine/glowcap.glb'));
  const cut = geometryOf(useGltf('mine/glowcap_cut.glb'));
  const material = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), []);
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }, dt) => {
    const l = light.current;
    const n = gameStore.get()?.entities[id];
    if (!l || n?.type !== 'node') return;
    // Eyes that have had nothing else to go by can't make much of it.
    const to = (hasLantern() ? 1 : 0.16) * (n.readyAt ? 11 : 26) * (1 + 0.14 * Math.sin(clock.elapsedTime * 0.8 + rot));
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

/** Broken through by hand, and not by anybody with a level. */
const HOLE = new THREE.ShapeGeometry(new THREE.Shape([[-0.95, 0], [-1.08, 0.55], [-0.86, 1.15], [-0.93, 1.6], [-0.5, 2.05], [-0.12, 2.34], [0.3, 2.16], [0.72, 1.92], [0.84, 1.35], [1.04, 0.8], [0.9, 0.35], [1, 0]].map(([x, y]) => new THREE.Vector2(x, y))));
/** What came out of it: x, z, size and turn. */
const DUG = [[-1.15, 0.35, 0.5, 1], [1.2, 0.3, 0.6, 2.4], [-1.55, 0.8, 0.3, 4], [0.95, 0.85, 0.24, 0.4]] as const;

/** A hole in the end of the side gallery, with a goblin's idea of a welcome. */
function LairDoor() {
  const { x, z } = config.zone.lair.door;
  return (
    <group position={[x - 0.9, 0, z]} rotation={[0, Math.PI / 2, 0]} {...clickable('lair-door', 'interact')}>
      <mesh position={[0, 0, 0.12]} geometry={HOLE}>
        <meshBasicMaterial color="#020203" fog={false} />
      </mesh>
      {DUG.map(([dx, dz, size, yaw]) => (
        <group key={dx} position={[dx, -0.05, dz]} rotation={[0, yaw, 0]} scale={size}>
          <OwnModel path="crypt/rock_mossy_b.glb" />
        </group>
      ))}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 1.9, 0, 0.9]} rotation={[0, -s * 0.3, 0]} scale={0.8}>
          <OwnModel path="crypt/totem.glb" />
        </group>
      ))}
      <mesh position={[0, 1.2, 0.4]} visible={false}>
        <boxGeometry args={[2.2, 2.4, 1]} />
      </mesh>
    </group>
  );
}

/** What can be clicked at either edge: an old mooring post, with something to throw a hook at. */
function ChasmPosts() {
  const { near, far } = interior.chasm;
  return [near, far].map(({ x, z }, i) => (
    <group key={i} position={[x + 1.3, 0, z + (i ? -0.2 : 0.2)]} {...clickable(i ? 'chasm-far' : 'chasm-near', 'interact')}>
      <mesh position={[0, 0.6, 0]} rotation={[0, 0.4, 0.05]} castShadow>
        <cylinderGeometry args={[0.13, 0.17, 1.3, 7]} />
        <meshLambertMaterial color="#4a3826" />
      </mesh>
      <mesh position={[0, 1, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.19, 0.045, 6, 14]} />
        <meshLambertMaterial color="#3a3c42" />
      </mesh>
    </group>
  ));
}

/** Boulders in the mouth of the side tunnel: x, y, z, size and turn. */
const FALLEN = [
  [0, -0.3, -2.1, 1.7, 0.3], [-0.2, -0.3, 0.1, 1.9, 2], [0.1, -0.3, 2.1, 1.7, 4], [0.2, 1.1, -1.1, 1.5, 1.1], [0, 1.1, 1.2, 1.5, 3.2], [0.1, 2.2, 0, 1.3, 5],
] as const;

function Rockfall() {
  const open = useGame((s) => s.flags.tunnelOpen);
  if (open) return null;
  const { x, z } = interior.rockfall;
  return (
    <group position={[x, 0, z]} {...clickable('rockfall', 'interact')}>
      {FALLEN.map(([dx, y, dz, size, yaw], i) => (
        <group key={i} position={[dx, y, dz]} rotation={[0, yaw, 0]} scale={size}>
          <OwnModel path={`crypt/rock_mossy_${i % 2 ? 'a' : 'b'}.glb`} />
        </group>
      ))}
    </group>
  );
}

/** What the goblins leave for whatever is over there. Nobody has stayed to see it taken. */
const GIFTS = [
  ['outpost/crate_open', -304.3, 48.9, 0.3, 0.8], ['outpost/bones', -302.9, 48.3, 1.9, 0.6], ['outpost/sacks', -297.1, 48.9, 2.2, 0.8], ['outpost/bones', -297.9, 47.9, 4.4, 0.5],
  ['outpost/barrel', -305.6, 48.6, 0, 0.7], ['crypt/totem', -303.5, 49.6, 0, 0.9], ['crypt/totem', -298, 49.6, 0, 0.75],
] as const;

const Gifts = () =>
  GIFTS.map(([name, x, z, yaw, scale], i) => <OwnModel key={i} path={`${name}.glb`} position={[x, 0, z]} rotation={[0, yaw, 0]} scale={scale} />);

/** The foundry's doors, in the rock behind the ogre. They are warm, and it gets out under them. */
function WayDown() {
  const { x, solid } = interior.foundryDoor;
  return (
    <group>
      <Doors x={x} z={solid.minZ} yaw={Math.PI} id="foundry-door" glows />
      <pointLight position={[x, 0.7, solid.minZ - 1]} color="#ff5a1c" intensity={9} distance={8} decay={1.5} />
    </group>
  );
}

export function MineInterior() {
  const { entry } = interior;
  return (
    <group>
      <Rooms path="mine/interior.glb" x={entry.x} />
      <BareFloor x={-306} z={30} size={[60, 100]} />
      <Jobs />
      <WayOut />
      <LairDoor />
      <ChasmPosts />
      <Rockfall />
      <Gifts />
      <WayDown />
      <CarriedLight />
    </group>
  );
}
