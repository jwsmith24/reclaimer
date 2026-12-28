// The wagon the player comes into town on, and its two mules. It stands by the road ever after. Where it is meanwhile is
// worked out in core/road.ts. The models are in art/outpost.py and art/creatures.py.
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { onWagon, wagonAt } from '../../core/road';
import { config, gameStore, world } from '../store';
import { smoothing, view } from './common';
import { useRig, type Rig } from './creatures';
import { contactShadow } from './Entities';
import { OwnModel } from './Forest';

const { road } = config.zone;
const WHEEL = 0.69;
/** How far ahead of the middle of the wagon the mules stand, and the length of one of their strides. */
const TEAM = 3.35;
const STRIDE = 1.75;

/** Walks, or stands and flicks its ears. */
function poseMule(r: Rig, time: number, stride: number, go: number) {
  // Each hind foot a quarter of the way round before the front one on its side
  for (const [leg, side, at] of [['h', 'l', 0], ['f', 'l', 0.25], ['h', 'r', 0.5], ['f', 'r', 0.75]] as const) {
    const a = (stride + at) * Math.PI * 2;
    const lifts = Math.max(0, Math.sin(a - 0.5));
    r.turn(`${leg}u_${side}`, (0.02 - Math.cos(a) * 0.36 - lifts * 0.12) * go);
    r.turn(`${leg}l_${side}`, lifts * (leg === 'f' ? 0.95 : 0.75) * go);
  }
  const nod = Math.sin(stride * Math.PI * 4) * 0.045 * go;
  r.turn('neck', nod + 0.02 * Math.sin(time * 0.9), 0.12 * Math.sin(time * 0.37) * (1 - go));
  r.turn('head', -nod * 0.6, 0, 0.05 * Math.sin(time * 0.7));
  r.turn('tail1', 0.12 + 0.05 * Math.sin(time * 1.7), 0, 0.22 * Math.sin(time * 2.1) * (0.3 + 0.7 * Math.max(0, Math.sin(time * 0.6))));
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    const flick = Math.max(0, Math.sin(time * 1.3 + s)) ** 12;
    r.turn(`ear_${side}`, 0.35 * flick, 0, -s * 0.25 * flick);
  }
}

function Mule({ side, seed }: { side: number; seed: number }) {
  const rig = useRig('creatures/mule.glb');
  const group = useRef<THREE.Group>(null);
  const shadow = useRef(contactShadow());
  const walk = useRef({ go: 0, x: NaN, stride: seed });
  useFrame(({ clock }, dt) => {
    const s = gameStore.get()!.road;
    if (!group.current) return;
    const { x, z } = onWagon(road, wagonAt(road, s, Date.now()), { x: side, z: TEAM });
    const m = walk.current;
    if (x < m.x) m.stride += Math.min(1, m.x - x) / STRIDE;
    m.x = x;
    m.go += (+!!s - m.go) * smoothing(dt, 5);
    const y = world.heightAt(x, z);
    const seen = view.sees(x, y + 0.9, z, 1.8);
    rig.show(seen, seen || view.seesShadow(x, y + 0.9, z, 1.8));
    rig.detail(view.distance(x, y + 0.9, z));
    if (!seen) return;
    group.current.position.set(x, y + 0.02 * Math.abs(Math.sin(m.stride * Math.PI * 2)) * m.go, z);
    poseMule(rig, clock.elapsedTime + seed * 7, m.stride, m.go);
    rig.settle(smoothing(dt, 18));
  });
  return (
    <group ref={group} rotation={[0, road.yaw, 0]}>
      <primitive object={rig.root} />
      <primitive object={shadow.current} position={[0, 0.03, 0]} scale={[1.2, 1, 2.6]} />
    </group>
  );
}

export function Road() {
  const wagon = useRef<THREE.Group>(null);
  const wheels = useRef<THREE.Group>(null);
  useFrame(() => {
    const s = gameStore.get()!.road;
    const { x, z } = wagonAt(road, s, Date.now());
    wagon.current!.position.set(x, world.heightAt(x, z), z);
    // It creaks from side to side over whatever is in the road.
    wagon.current!.rotation.z = s ? 0.012 * Math.sin(x * 2.3) + 0.008 * Math.sin(x * 5.1) : 0;
    for (const w of wheels.current!.children) w.rotation.x = -x / WHEEL;
  });
  return (
    <>
      <group ref={wagon} rotation={[0, road.yaw, 0, 'YXZ']}>
        <OwnModel path="outpost/road_wagon.glb" />
        <group ref={wheels}>
          {[-1.15, 1.15].flatMap((z) => [-0.98, 0.98].map((x) => (
            <group key={`${x} ${z}`} position={[x, WHEEL, z]}>
              <OwnModel path="outpost/road_wheel.glb" />
            </group>
          )))}
        </group>
      </group>
      <Mule side={-0.52} seed={0.1} />
      <Mule side={0.52} seed={0.62} />
    </>
  );
}
