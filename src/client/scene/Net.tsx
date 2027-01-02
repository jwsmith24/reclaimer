// A goblin's net on a pole. He sweeps it through the stream, heaves it out, and has a look at what is in it, which is
// mostly nothing. Once there is somebody to fight he lets it fall, and when that is over he picks it up again.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { gameStore, world } from '../store';
import { sinceFrame, smoothing, view } from './common';
import { poseGoblin, type Motion, type Rig } from './creatures';
import { Fish, Rings, waterAt } from './Fishing';

/** Seconds from one dip to the next. Every third is worth the trouble. */
const ROUND = 8;
const EVERY = 3;
/** From his hand to the hoop, and how wide that is (meters). */
const REACH = 1.55;
const HOOP = 0.24;
const BUTT = 0.45;

const between = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);

/** What he is at: how far the net has swung to his left, how far it is out of the water, and whether anything is in it. */
export function netting(time: number) {
  const t = THREE.MathUtils.euclideanModulo(time / ROUND, 1);
  const up = between(t, 0.5, 0.6) * (1 - between(t, 0.9, 1));
  return { t, up, swing: Math.cos((t / 0.5) * Math.PI * 2) * 0.55 * (1 - up), caught: Math.floor(time / ROUND) % EVERY === 0 && t > 0.3 };
}

/** The goblin's own ways, but for what the net has him do while nobody bothers him. */
export function poseFisher(r: Rig, m: Motion, body: THREE.Object3D) {
  poseGoblin(r, m, body);
  if (m.sinceDeath !== null) return;
  const k = r.ease('fish', m.fighting || m.fleeing || m.speed > 0.3 ? 0 : 1, 6, m.dt);
  if (k < 0.01) return;
  const { up, swing, caught, t } = netting(m.time);
  for (const bone of ['ua_l', 'fa_l', 'hand_l', 'head']) r.fade(bone, k);
  const pull = between(t, 0.5, 0.56) * (1 - between(t, 0.58, 0.68));
  r.turn('spine', (0.22 - 0.2 * up - 0.25 * pull) * k, swing * 0.35 * k);
  r.turn('chest', 0.1 * k, swing * 0.45 * k);
  r.turn('ua_l', (-0.75 - 0.5 * up - 0.3 * pull) * k, 0, 0.12 * k);
  r.turn('fa_l', (-0.65 - 0.35 * up) * k);
  // Down at the water, and then into the net. He can't believe it either way.
  const shake = up * (caught ? Math.sin(m.time * 9) * 0.06 : Math.sin(m.time * 5) * 0.22 * between(t, 0.72, 0.78));
  r.turn('head', (0.22 - 0.2 * up) * k, (swing * 0.2 + shake) * k);
  r.turn('jaw', 0.3 * up * +caught * k);
}

/** Cord, knotted into a bag that hangs from the hoop. */
function bagTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineWidth = 9;
  for (const d of [-64, 0, 64]) {
    g.beginPath();
    g.moveTo(d, 0);
    g.lineTo(d + 64, 64);
    g.moveTo(d + 64, 0);
    g.lineTo(d, 64);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(9, 4);
  return t;
}

const DROPS = 7;
const UP = new THREE.Vector3(0, 1, 0);

export function FisherNet({ id, rig, offset }: { id: string; rig: Rig; offset: number }) {
  const all = useRef<THREE.Group>(null);
  const pole = useRef<THREE.Mesh>(null);
  const head = useRef<THREE.Group>(null);
  const bag = useRef<THREE.Mesh>(null);
  const fish = useRef<THREE.Group>(null);
  const rings = useRef<THREE.Group>(null);
  const drops = useRef<THREE.Group>(null);
  const [wood, cord, water, shape] = useMemo(() => {
    const map = bagTexture();
    return [
      new THREE.MeshLambertMaterial({ color: '#6b4a2c' }),
      new THREE.MeshLambertMaterial({ color: '#b9a478', alphaMap: map, alphaTest: 0.4, side: THREE.DoubleSide }),
      new THREE.MeshBasicMaterial({ color: '#dff4f2' }),
      new THREE.LatheGeometry([[0.02, -0.36], [0.09, -0.34], [0.16, -0.26], [0.21, -0.13], [HOOP, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 18),
    ];
  }, []);
  useEffect(
    () => () => {
      cord.alphaMap!.dispose();
      for (const d of [wood, cord, water, shape]) d.dispose();
    },
    [wood, cord, water, shape],
  );
  const now = useRef({ held: 1, hand: new THREE.Vector3(), hoop: new THREE.Vector3(), goal: new THREE.Vector3(), fallen: new THREE.Vector3(), along: new THREE.Vector3(), grip: new THREE.Vector3() });
  useFrame((_, dt) => {
    const g = all.current;
    const e = gameStore.get()!.entities[id];
    if (!g || e?.type !== 'enemy') return;
    const { x, z } = e.spawn;
    const ground = world.heightAt(x, z);
    g.visible = view.sees(x, ground + 0.6, z, 2.6);
    if (!g.visible) return;
    const k = now.current;
    const fishing = e.state === 'idle' && Math.hypot(e.pos.x - x, e.pos.z - z) < 0.4;
    k.held += (+fishing - k.held) * smoothing(dt, fishing ? 5 : 9);
    const time = (performance.now() - sinceFrame()) / 1000 + offset;
    const { t, up, swing, caught } = netting(time);
    const yaw = e.spawnYaw + swing;
    const [dx, dz] = [Math.sin(yaw), Math.cos(yaw)];
    const level = waterAt({ x: x + Math.sin(e.spawnYaw) * REACH, z: z + Math.cos(e.spawnYaw) * REACH });
    if (k.held > 0.02) rig.joint('hand_l').bone.getWorldPosition(k.grip);
    // Where it lies once he lets go of it: along the bank
    const [sx, sz] = [Math.cos(e.spawnYaw), -Math.sin(e.spawnYaw)];
    const lies = (out: THREE.Vector3, far: number) => out.set(x + sx * far, world.heightAt(x + sx * far, z + sz * far) + 0.05, z + sz * far);
    k.hand.copy(lies(k.fallen, 0.3)).lerp(k.grip, k.held);
    k.goal.set(x + dx * REACH, level + 0.03 + up * (ground - level + 0.72), z + dz * REACH);
    k.hoop.copy(lies(k.fallen, 0.3 + REACH)).lerp(k.goal, k.held);
    k.along.subVectors(k.hoop, k.hand);
    const long = k.along.length();
    k.along.normalize();
    pole.current!.quaternion.setFromUnitVectors(UP, k.along);
    pole.current!.position.copy(k.hand).addScaledVector(k.along, (long - BUTT) / 2 - HOOP / 2);
    pole.current!.scale.y = long + BUTT - HOOP;
    head.current!.position.copy(k.hoop);
    // In the water the bag trails behind it, and out of it swings a little. On the ground there is no room under it.
    const wet = (1 - up) * k.held;
    bag.current!.scale.y = 0.15 + 0.85 * k.held;
    bag.current!.rotation.set(0, 0, 0);
    const drag = Math.sin((t / 0.5) * Math.PI * 2) * 0.5 * wet;
    bag.current!.rotation.x = drag * -dz * 0.6 + Math.sin(time * 4) * 0.08 * up;
    bag.current!.rotation.z = drag * dx * 0.6;
    const f = fish.current!;
    f.visible = caught && up > 0.3 && k.held > 0.9;
    f.position.set(0, -0.22 + Math.abs(Math.sin(time * 13)) * 0.06, 0);
    f.rotation.set(0, 0.6, Math.sin(time * 21) * 0.7);
    rings.current!.visible = wet > 0.8;
    rings.current!.position.set(k.hoop.x, level + 0.03, k.hoop.z);
    drops.current!.visible = up > 0.4 && t < 0.86 && k.held > 0.9;
    drops.current!.children.forEach((d, i) => {
      const fall = (time * 1.3 + i / DROPS) % 1;
      const a = i * 2.4;
      d.position.set(k.hoop.x + Math.cos(a) * 0.14, k.hoop.y - 0.25 - fall * fall * (k.hoop.y - 0.25 - level), k.hoop.z + Math.sin(a) * 0.14);
      d.scale.setScalar(0.014 * (1 - between(t, 0.66, 0.86)));
    });
  });
  return (
    <group ref={all}>
      <mesh ref={pole} material={wood} castShadow raycast={() => {}}>
        <cylinderGeometry args={[0.016, 0.021, 1, 7]} />
      </mesh>
      <group ref={head}>
        <mesh material={wood} rotation={[-Math.PI / 2, 0, 0]} castShadow raycast={() => {}}>
          <torusGeometry args={[HOOP, 0.014, 6, 24]} />
        </mesh>
        <mesh ref={bag} geometry={shape} material={cord} raycast={() => {}} />
        <group ref={fish} visible={false}>
          <Fish />
        </group>
      </group>
      <group ref={rings} scale={0.5}>
        <Rings seconds={1.8} />
      </group>
      <group ref={drops}>
        {Array.from({ length: DROPS }, (_, i) => (
          <mesh key={i} material={water} raycast={() => {}}>
            <sphereGeometry args={[1, 6, 5]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}
