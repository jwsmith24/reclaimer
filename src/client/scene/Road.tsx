// The way up to the outpost, while the party is still on it: the wagon and its mules, and the smith's cart
// tied on behind until somebody takes it. Where they are is worked out in core/road.ts. The models are in
// art/outpost.py and art/creatures.py.
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { cartAt, wagonAt } from '../../core/road';
import { config, gameStore, useGame, world } from '../store';
import { clickable, smoothing } from './common';
import { useRig, type Rig } from './creatures';
import { contactShadow } from './Entities';
import { OwnModel } from './Forest';

const { road } = config.zone;
const WHEEL = 0.69;
const CART_WHEEL = 0.98;
/** How far ahead of the middle of the wagon the mules stand, and the length of one of their strides. */
const TEAM = 3.35;
const STRIDE = 1.75;

/** Walks, or stands and flicks its ears. */
function poseMule(r: Rig, time: number, stride: number, go: number, afraid: number) {
  // Each hind foot a quarter of the way round before the front one on its side
  for (const [leg, side, at] of [['h', 'l', 0], ['f', 'l', 0.25], ['h', 'r', 0.5], ['f', 'r', 0.75]] as const) {
    const a = (stride + at) * Math.PI * 2;
    const lifts = Math.max(0, Math.sin(a - 0.5));
    r.turn(`${leg}u_${side}`, (0.02 - Math.cos(a) * 0.36 - lifts * 0.12) * go);
    r.turn(`${leg}l_${side}`, lifts * (leg === 'f' ? 0.95 : 0.75) * go);
  }
  const nod = Math.sin(stride * Math.PI * 4) * 0.045 * go;
  const start = afraid * (0.5 + 0.5 * Math.sin(time * 5));
  r.turn('neck', nod + 0.02 * Math.sin(time * 0.9) - 0.25 * start, 0.12 * Math.sin(time * 0.37) * (1 - go));
  r.turn('head', -nod * 0.6 + 0.12 * start, 0, 0.05 * Math.sin(time * 0.7));
  r.turn('tail1', 0.12 + 0.05 * Math.sin(time * 1.7), 0, 0.22 * Math.sin(time * 2.1) * (0.3 + 0.7 * Math.max(0, Math.sin(time * 0.6))));
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    const flick = Math.max(0, Math.sin(time * 1.3 + s)) ** 12;
    r.turn(`ear_${side}`, -0.5 * afraid + 0.35 * flick, 0, -s * 0.25 * flick);
  }
}

function Mule({ x, seed }: { x: number; seed: number }) {
  const rig = useRig('creatures/mule.glb');
  const group = useRef<THREE.Group>(null);
  const shadow = useRef(contactShadow());
  const mood = useRef({ go: 0, afraid: 0, z: NaN, stride: seed });
  useFrame(({ clock }, dt) => {
    const s = gameStore.get()!.road;
    if (!s || !group.current) return;
    const z = wagonAt(road, s, Date.now()).z + TEAM;
    const m = mood.current;
    if (z > m.z) m.stride += Math.min(1, z - m.z) / STRIDE;
    m.z = z;
    m.go += (+(s.phase === 'riding') - m.go) * smoothing(dt, 5);
    m.afraid += (+(s.phase === 'fight') - m.afraid) * smoothing(dt, 3);
    group.current.position.set(x, world.heightAt(x, z), z);
    group.current.position.y += 0.02 * Math.abs(Math.sin(m.stride * Math.PI * 2)) * m.go;
    poseMule(rig, clock.elapsedTime + seed * 7, m.stride, m.go, m.afraid);
    rig.settle(smoothing(dt, 18));
  });
  return (
    <group ref={group}>
      <primitive object={rig.root} />
      <primitive object={shadow.current} position={[0, 0.03, 0]} scale={[1.2, 1, 2.6]} />
    </group>
  );
}

/** Sits something with wheels on the ground, tipped the way the ground is between them. */
function rest(o: THREE.Object3D, x: number, z: number, yaw: number, half: number) {
  const [s, c] = [Math.sin(yaw) * half, Math.cos(yaw) * half];
  const [ahead, behind] = [world.heightAt(x + s, z + c), world.heightAt(x - s, z - c)];
  o.position.set(x, (ahead + behind) / 2, z);
  o.rotation.set(-Math.atan2(ahead - behind, half * 2), yaw, 0, 'YXZ');
}

function Traffic() {
  const wagon = useRef<THREE.Group>(null);
  const cart = useRef<THREE.Group>(null);
  const wheels = useRef<THREE.Group>(null);
  useFrame(() => {
    const s = gameStore.get()!.road;
    if (!s || !wagon.current || !cart.current || !wheels.current) return;
    const now = Date.now();
    const at = wagonAt(road, s, now);
    const moving = s.phase === 'riding';
    rest(wagon.current, at.x, at.z, 0, 1.2);
    // It creaks from side to side over whatever is in the road.
    wagon.current.rotation.z = moving ? 0.012 * Math.sin(at.z * 2.3) + 0.008 * Math.sin(at.z * 5.1) : 0;
    for (const w of wheels.current.children) w.rotation.x = at.z / WHEEL;
    const c = cartAt(road, s, now);
    cart.current.visible = !!c;
    if (!c) return;
    // Tied on by the shafts, with the front of it under the wagon's tail
    rest(cart.current, c.pos.x, c.pos.z, c.yaw, 0.8);
    cart.current.rotation.z = c.hauled ? 0.05 * Math.sin(c.hauled * 2.6) : 0;
    const rolled = c.hauled || at.z;
    for (const w of cart.current.children) if (w.name === 'wheel') w.rotation.x = rolled / (WHEEL * CART_WHEEL);
  });
  return (
    <>
      <group ref={wagon} {...clickable('wagon', 'interact')}>
        <OwnModel path="outpost/road_wagon.glb" />
        <group ref={wheels}>
          {[-1.15, 1.15].flatMap((z) => [-0.98, 0.98].map((x) => (
            <group key={`${x} ${z}`} position={[x, WHEEL, z]}>
              <OwnModel path="outpost/road_wheel.glb" />
            </group>
          )))}
        </group>
      </group>
      <group ref={cart}>
        <OwnModel path="outpost/sound_cart.glb" />
        {[-1, 1].map((x) => (
          <group key={x} name="wheel" position={[x * 1.0, WHEEL * CART_WHEEL, -0.1]} scale={CART_WHEEL}>
            <OwnModel path="outpost/road_wheel.glb" />
          </group>
        ))}
      </group>
      <Mule x={-0.52} seed={0.1} />
      <Mule x={0.52} seed={0.62} />
    </>
  );
}

export function Road() {
  const on = useGame((s) => !!s.road);
  return on ? <Traffic /> : null;
}
