// The vase on the mage's counter: full of flowers until he needs somewhere to put your tent.
import { useRef } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { localPlayer, onGameEvent, useGame } from '../store';
import { OwnModel } from './Forest';

const GLAZE = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 });
const MATT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });

/** One color all over, or by height, so that everything here is a mesh or two. */
function tint(g: THREE.BufferGeometry, color: string | ((y: number) => string)) {
  const at = g.getAttribute('position');
  const c = new THREE.Color();
  const colors = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) c.set(typeof color === 'string' ? color : color(at.getY(i))).toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const PROFILE = [[0, 0], [0.05, 0], [0.056, 0.006], [0.082, 0.05], [0.0945, 0.099], [0.0946, 0.101], [0.0945, 0.106], [0.0943, 0.108], [0.0932, 0.117], [0.093, 0.119], [0.0905, 0.135], [0.09, 0.137], [0.066, 0.178], [0.043, 0.2], [0.038, 0.218], [0.044, 0.238], [0.054, 0.246], [0.049, 0.247], [0.034, 0.22], [0.034, 0.19]];
const VASE = tint(
  new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 28),
  (y) => (y > 0.24 ? '#a3946e' : y > 0.118 && y < 0.136 ? '#a3946e' : y > 0.1 && y < 0.107 ? '#a3946e' : '#23494f'),
);
/** What the flowers end up in. */
const POT = tint(new THREE.CylinderGeometry(0.036, 0.03, 0.06, 14).translate(0, 0.03, 0), '#1b1a1e');

/** Seven stems out of one neck. `droop` lays them wider, as they would be in something too short for them. */
function bunch(droop: number) {
  const parts: THREE.BufferGeometry[] = [];
  const COLORS = ['#a8433c', '#d9cba6', '#b98432', '#8a4a66', '#d9cba6', '#a8433c', '#b98432'];
  COLORS.forEach((color, i) => {
    const turn = i * 2.4;
    const lean = (i ? 0.055 + 0.022 * (i % 3) : 0.01) * droop;
    const tall = 0.17 + 0.028 * ((i * 5) % 4) - 0.02 * droop;
    const top = new THREE.Vector3(Math.cos(turn) * lean, tall, Math.sin(turn) * lean);
    const stem = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, -0.04, 0), new THREE.Vector3(top.x * 0.25, tall * 0.6, top.z * 0.25), top);
    parts.push(tint(new THREE.TubeGeometry(stem, 6, 0.0028, 4).toNonIndexed(), '#46592f'));
    const face = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(top.x * 2.4, 0.1, top.z * 2.4).normalize());
    for (let k = 0; k < 6; k++) {
      const petal = new THREE.SphereGeometry(0.0125, 6, 4).toNonIndexed().scale(1.25, 0.35, 0.8).translate(0.0155, 0, 0).rotateZ(0.35).rotateY((k * Math.PI) / 3);
      parts.push(tint(petal.applyQuaternion(face).translate(top.x, top.y, top.z), color));
    }
    parts.push(tint(new THREE.SphereGeometry(0.0085, 6, 5).toNonIndexed().applyQuaternion(face).translate(top.x, top.y + 0.003, top.z), '#6b4a1e'));
    const leaf = new THREE.SphereGeometry(0.02, 6, 4).toNonIndexed().scale(1, 0.15, 0.4).translate(0.02, 0, 0).rotateZ(0.5).rotateY(-turn);
    parts.push(tint(leaf.translate(top.x * 0.3, tall * 0.5, top.z * 0.3), '#506a38'));
  });
  for (const g of parts) for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
  return mergeGeometries(parts);
}
const STANDING = bunch(1);
const DROOPING = bunch(1.9);

export const Vase = (props: ThreeElements['mesh']) => <mesh geometry={VASE} material={GLAZE} castShadow raycast={() => {}} {...props} />;

/** Seconds into it: the vase is picked up, the flowers are out, the tent is in, and it is on its way to you. */
export const TIPS = { up: 0.5, out: 1.5, in: 2.9, goes: 3.6, lands: 4.5 };
let tippedAt = -1e9;
onGameEvent((e) => {
  if (e.type === 'questDone' && e.quest === 'bench') tippedAt = performance.now();
});
const ease = (from: number, to: number, t: number) => THREE.MathUtils.smoothstep(t, from, to);

/** On the counter at `at`. The tent goes in at the neck, and never mind how. */
export function CounterVase({ at: [x, y, z], toYou }: { at: [number, number, number]; toYou: () => { x: number; z: number } }) {
  const given = useGame((s) => !!localPlayer(s)?.upgrades.includes('vase'));
  const vase = useRef<THREE.Mesh>(null);
  const loose = useRef<THREE.Mesh>(null);
  const pot = useRef<THREE.Group>(null);
  const tent = useRef<THREE.Group>(null);
  useFrame(() => {
    const t = (performance.now() - tippedAt) / 1000;
    const going = t < TIPS.lands;
    const [v, f, p, c] = [vase.current!, loose.current!, pot.current!, tent.current!];
    v.visible = going || !given;
    p.visible = given;
    f.visible = going ? t < TIPS.in : !given;
    c.visible = going && t > TIPS.out;
    v.position.set(x, y, z);
    v.rotation.set(0, 0, 0);
    v.scale.setScalar(1);
    f.position.set(x, y + 0.2, z);
    f.rotation.set(0, 0, 0);
    if (!going) return void p.position.set(x - 0.02, y, z + 0.1);
    // Up, over, and two shakes
    const lift = ease(0, TIPS.up, t) * 0.2;
    const over = ease(TIPS.up * 0.8, TIPS.up + 0.35, t) * (1 - ease(TIPS.out, TIPS.out + 0.35, t));
    const shake = t > TIPS.up + 0.3 && t < TIPS.out ? Math.sin((t - TIPS.up) * 24) * 0.022 : 0;
    const away = ease(TIPS.goes, TIPS.lands, t);
    const to = toYou();
    v.position.set(x + (to.x - x) * away, y + lift + shake + over * 0.14 + Math.sin(away * Math.PI) * 0.15, z + (to.z - z) * away);
    v.rotation.z = over * 2.5;
    v.scale.setScalar(1 - away * 0.6);
    // The flowers drop out in a heap, and are in the ink pot by the time anybody looks.
    const drop = ease(TIPS.up + 0.35, TIPS.up + 0.75, t);
    f.position.set(x - drop * 0.1, y + 0.2 + lift * (1 - drop) - drop * 0.185, z - drop * 0.05);
    f.rotation.set(0, 0, over * 2.5 * (1 - drop) + drop * 1.5);
    p.visible = t > TIPS.in - 0.2;
    p.position.set(x - 0.02, y, z + 0.1);
    // And the tent comes down on the neck, and keeps going.
    const inn = ease(TIPS.out + 0.5, TIPS.in, t);
    c.position.set(x, y + lift + 0.58 - inn * 0.36, z);
    c.rotation.y = t * 2.2;
    c.scale.setScalar(ease(TIPS.out, TIPS.out + 0.3, t) * (1 - ease(0.45, 1, inn) * 0.95));
  });
  return (
    <>
      <mesh ref={vase} geometry={VASE} material={GLAZE} raycast={() => {}} />
      <mesh ref={loose} geometry={STANDING} material={MATT} raycast={() => {}} />
      <group ref={pot} visible={false}>
        <mesh geometry={POT} material={GLAZE} raycast={() => {}} />
        <mesh geometry={DROOPING} material={MATT} position={[0, 0.05, 0]} scale={0.8} raycast={() => {}} />
      </group>
      <group ref={tent} visible={false}>
        <OwnModel path="outpost/tent.glb" scale={0.1} position={[0, -0.1, 0]} raycast={() => {}} />
      </group>
    </>
  );
}
