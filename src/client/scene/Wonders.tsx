// What moves by itself in the mage's shop: candles that hang in the air, a broom that sweeps, books that go for a fly, and
// two things on stands. What keeps still is part of the room (art/shop.py). Points are in the room's own axes.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLASS } from './Jar';

const BRASS = new THREE.MeshStandardMaterial({ color: '#c79a4a', roughness: 0.35, metalness: 0.55 });
const WAX = new THREE.MeshLambertMaterial({ color: '#e9dcbc', emissive: '#7a5524' });
const FLAME = new THREE.MeshBasicMaterial({ color: '#ffc765' });
const WOOD = new THREE.MeshLambertMaterial({ color: '#7d5835' });
const STRAW = new THREE.MeshLambertMaterial({ color: '#b99a55' });
const none = () => {};

/** Where the two stands are, and how high their tops are (art/shop.py). */
const STANDS = { heavens: [-3.75, 1.0, -0.35], storm: [-2.9, 1.0, -3.55] } as const;

const CANDLES = Array.from({ length: 16 }, (_, i) => {
  const a = i * 2.4;
  const r = 1.5 + ((i * 7) % 5) * 0.55;
  return { x: Math.cos(a) * r * 1.15, z: -0.6 + Math.sin(a) * r * 0.85, y: 2.15 + ((i * 3) % 4) * 0.13, tall: 0.1 + ((i * 5) % 3) * 0.035 };
});
const STICK = new THREE.CylinderGeometry(0.02, 0.022, 1, 7).translate(0, -0.5, 0);
const LICK = new THREE.ConeGeometry(0.014, 0.055, 6).translate(0, 0.035, 0);
const at = new THREE.Matrix4();
function Candles() {
  const sticks = useRef<THREE.InstancedMesh>(null);
  const flames = useRef<THREE.InstancedMesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    CANDLES.forEach(({ x, y, z, tall }, i) => {
      const up = y + Math.sin(t * 0.6 + i * 1.7) * 0.07;
      sticks.current?.setMatrixAt(i, at.makeScale(1, tall, 1).setPosition(x, up, z));
      flames.current?.setMatrixAt(i, at.makeScale(1, 1 + Math.sin(t * 11 + i * 5) * 0.16, 1).setPosition(x, up, z));
    });
    for (const m of [sticks.current, flames.current]) if (m) m.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <instancedMesh ref={sticks} args={[STICK, WAX, CANDLES.length]} frustumCulled={false} raycast={none} />
      <instancedMesh ref={flames} args={[LICK, FLAME, CANDLES.length]} frustumCulled={false} raycast={none} />
    </>
  );
}

const BRISTLES = mergeGeometries([new THREE.ConeGeometry(0.11, 0.3, 9).scale(1, 1, 0.6).translate(0, 0.15, 0), new THREE.CylinderGeometry(0.035, 0.035, 0.05, 8).translate(0, 0.3, 0)]);
/** Up and down before the hearth's side of the room, a stroke at a time. It has been at it for years. */
function Broom() {
  const broom = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const b = broom.current;
    if (!b) return;
    const t = clock.elapsedTime * 0.16;
    const round = (t % 2) * Math.PI;
    const stroke = clock.elapsedTime * 3.1;
    b.position.set(0.7 + Math.cos(round) * 1.9, Math.max(0, Math.sin(stroke)) * 0.05, -3.55 + Math.sin(round) * 0.35);
    b.rotation.set(0, -Math.sin(round) * 0.5, Math.sin(stroke) * 0.24);
  });
  return (
    <group ref={broom}>
      <mesh geometry={BRISTLES} material={STRAW} castShadow raycast={none} />
      <mesh material={WOOD} position={[0, 0.88, 0]} castShadow raycast={none}>
        <cylinderGeometry args={[0.014, 0.016, 1.2, 7]} />
      </mesh>
    </group>
  );
}

const LEAF = new THREE.BoxGeometry(0.17, 0.018, 0.24).translate(0.085, 0, 0);
const BOOKS = [
  { color: '#7c2b28', x: -2.6, z: 0.3, r: 0.75, y: 2.35, pace: 0.42, late: 0 },
  { color: '#2b5a52', x: 1.9, z: -1.4, r: 1.0, y: 2.5, pace: -0.33, late: 2 },
];
function FlyingBook({ color, x, z, r, y, pace, late }: (typeof BOOKS)[number]) {
  const book = useRef<THREE.Group>(null);
  const covers = useRef<(THREE.Mesh | null)[]>([]);
  const leather = useMemo(() => new THREE.MeshLambertMaterial({ color }), [color]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + late;
    const a = t * pace;
    // A few beats, and then it glides
    const beat = Math.sin(t * 9) * THREE.MathUtils.smoothstep(Math.sin(t * 0.9), -0.3, 0.3);
    book.current?.position.set(x + Math.cos(a) * r, y + Math.sin(t * 0.9) * 0.12, z + Math.sin(a) * r);
    book.current?.rotation.set(0, -a + (pace < 0 ? Math.PI : 0), Math.sign(pace) * 0.2);
    covers.current.forEach((c, i) => c && (c.rotation.z = (i ? -1 : 1) * (0.25 + beat * 0.55) + (i ? Math.PI : 0)));
  });
  return (
    <group ref={book}>
      {[0, 1].map((i) => (
        <mesh key={i} ref={(m) => void (covers.current[i] = m)} geometry={LEAF} material={leather} castShadow raycast={none} />
      ))}
    </group>
  );
}

/** The sky with too many worlds in it, each on its own ring. */
const WORLDS = [
  { r: 0.2, size: 0.022, color: '#d98a4a', pace: 1.1, lean: 0.25 },
  { r: 0.31, size: 0.034, color: '#5aa7b8', pace: 0.7, lean: -0.35 },
  { r: 0.43, size: 0.027, color: '#b07ad0', pace: -0.45, lean: 0.5 },
];
function Heavens() {
  const rings = useRef<(THREE.Group | null)[]>([]);
  const sun = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    WORLDS.forEach(({ pace, lean }, i) => rings.current[i]?.rotation.set(lean + Math.sin(t * 0.3 + i) * 0.12, t * pace, lean * 0.6));
    sun.current?.scale.setScalar(1 + Math.sin(t * 2.1) * 0.05);
  });
  const [x, y, z] = STANDS.heavens;
  return (
    <group position={[x, y + 0.58, z]}>
      <mesh ref={sun} raycast={none}>
        <sphereGeometry args={[0.075, 18, 12]} />
        <meshBasicMaterial color="#ffd27a" />
      </mesh>
      {WORLDS.map(({ r, size, color }, i) => (
        <group key={r} ref={(g) => void (rings.current[i] = g)}>
          <mesh material={BRASS} rotation={[Math.PI / 2, 0, 0]} raycast={none}>
            <torusGeometry args={[r, 0.006, 6, 56]} />
          </mesh>
          <mesh position={[r, 0, 0]} raycast={none}>
            <sphereGeometry args={[size, 14, 10]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.45} roughness={0.5} />
          </mesh>
        </group>
      ))}
      <pointLight color="#ffc878" intensity={2.2} distance={3.2} decay={1.6} />
    </group>
  );
}

const CLOUD = mergeGeometries([[0, 0, 0, 0.1], [0.09, 0.01, 0.02, 0.075], [-0.09, 0, -0.01, 0.08], [0.03, 0.05, -0.04, 0.07], [-0.03, 0.035, 0.05, 0.065]].map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, 2).scale(1, 0.72, 1).translate(x, y, z)));
const BOLT = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.03, -0.08, 0, 0.012, -0.08, 0, 0.012, -0.08, 0, 0.03, -0.08, 0, 0, -0.19, 0], 3));
const BELL = new THREE.LatheGeometry(([[0.2, 0], [0.2, 0.32], [0.185, 0.42], [0.14, 0.49], [0.07, 0.53], [0, 0.54]] as const).map(([r, y]) => new THREE.Vector2(r, y)), 32);
/** A small storm under a glass bell. He caught it himself, and it has not forgiven him. */
function Storm() {
  const cloud = useRef<THREE.Mesh>(null);
  const bolt = useRef<THREE.Mesh>(null);
  const grey = useMemo(() => new THREE.MeshLambertMaterial({ color: '#5d6a86', emissive: '#8fb4ff', emissiveIntensity: 0 }), []);
  const turn = useRef(0);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const since = t % 4.3;
    const lit = since < 0.09 || (since > 0.16 && since < 0.24);
    grey.emissiveIntensity = lit ? 1.1 : 0.06;
    if (cloud.current) cloud.current.rotation.y = t * 0.5;
    if (!bolt.current) return;
    if (lit && !bolt.current.visible) bolt.current.rotation.y = turn.current += 2.1;
    bolt.current.visible = lit;
  });
  const [x, y, z] = STANDS.storm;
  return (
    <group position={[x, y, z]}>
      <mesh ref={cloud} geometry={CLOUD} material={grey} position={[0, 0.31, 0]} raycast={none} />
      <mesh ref={bolt} geometry={BOLT} position={[0, 0.25, 0]} visible={false} raycast={none}>
        <meshBasicMaterial color="#dff0ff" side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={BELL} material={GLASS} renderOrder={2} raycast={none} />
    </group>
  );
}

export function Wonders() {
  return (
    <group name="wonders">
      <Candles />
      <Broom />
      {BOOKS.map((b) => (
        <FlyingBook key={b.color} {...b} />
      ))}
      <Heavens />
      <Storm />
    </group>
  );
}
