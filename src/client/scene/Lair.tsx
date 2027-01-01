// The goblins' lair: old tombs off the side of the mine (the rooms in art/crypt.py).
// Where everything stands is in lair.json.
import { useMemo, useRef } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { controller } from '../controller';
import { config, gameStore } from '../store';
import { clickable, smoothing } from './common';
import { Flames } from './Fire';
import { ForestModel, OwnModel } from './Forest';
import { hasLantern } from './light';
import { BareFloor, CarriedLight, Rooms } from './Rooms';
import { SeeThrough } from './Town';

const { interior } = config.zone.lair;

const Prop = ({ name, ...props }: { name: string; scale?: number } & Omit<ThreeElements['mesh'], 'scale'>) => (
  <OwnModel path={`crypt/${name}.glb`} {...props} />
);

/** A pair of braziers, sharing one light so there are never too many. Goblins see well enough without, so they are left cold, and catch from the lantern as it comes by. */
function Braziers({ x, z, side }: { x: number; z: number; side: number }) {
  const light = useRef<THREE.PointLight>(null);
  const flames = useRef<(THREE.Group | null)[]>([]);
  const burns = useRef(0);
  useFrame(({ clock }, dt) => {
    if (!burns.current && hasLantern() && Math.hypot(controller.pos.x - x, controller.pos.z - z) < CATCHES) burns.current = 0.01;
    if (burns.current) burns.current = Math.min(1, burns.current + dt * 1.4);
    for (const f of flames.current) {
      if (!f) continue;
      f.visible = burns.current > 0;
      f.scale.setScalar(0.8 * burns.current);
    }
    const t = clock.elapsedTime + z;
    if (light.current) light.current.intensity = burns.current * 34 * (1 + Math.sin(t * 11) * 0.06 + Math.sin(t * 6.3) * 0.08);
  });
  return (
    <group position={[x, 0, z]}>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * side, 0, 0]}>
          <Prop name="brazier" />
          <group ref={(g) => void (flames.current[s < 0 ? 0 : 1] = g)} position={[0, 0.86, 0]} visible={false}>
            <Flames />
          </group>
        </group>
      ))}
      <pointLight ref={light} position={[0, 2.3, 0]} color="#ff9a48" distance={17} decay={1.5} />
    </group>
  );
}

/** How near the lantern has to come for them to catch. */
const CATCHES = 6.5;

/** An old tomb with its lid on, in front of the seam. What glows round it is the shaman's doing, and goes with him. */
function Altar() {
  const { x, z } = interior.altar;
  const light = useRef<THREE.PointLight>(null);
  const shines = useRef(1);
  useFrame(({ clock }, dt) => {
    const w = gameStore.get()?.entities[interior.shaman.id];
    shines.current += ((w?.type === 'enemy' && w.state !== 'dead' ? 1 : 0) - shines.current) * smoothing(dt, 1.5);
    if (light.current) light.current.intensity = 9 * shines.current * (1 + 0.15 * Math.sin(clock.elapsedTime * 1.7));
  });
  return (
    <group position={[x, 0, z]}>
      <Prop name="tomb" />
      <group position={[0, 0.985, 0]}>
        <Prop name="tomb_lid" />
      </group>
      <pointLight ref={light} position={[0, 1.9, 1.2]} color="#a45cf0" distance={9} decay={1.4} />
    </group>
  );
}

/** A glimmer of the mine, at the top of the stairs. */
function WayOut() {
  const { x, z } = interior.exit;
  return (
    <group position={[x, 0, z]} {...clickable('lair-exit', 'interact')}>
      <mesh position={[0, 2.62, -2.12]}>
        <planeGeometry args={[2.1, 1.8]} />
        <meshBasicMaterial color="#12201e" fog={false} />
      </mesh>
      <mesh position={[0, 1.2, -1]} visible={false}>
        <boxGeometry args={[3.6, 2.4, 2.2]} />
      </mesh>
      <pointLight position={[0, 2.8, -0.9]} color="#58e0c8" intensity={5} distance={7} decay={1.5} />
    </group>
  );
}

/** Where the roof has gone altogether: rain-grey daylight on the slide below, and what it lets grow. */
function Breach() {
  const light = useRef<THREE.PointLight>(null);
  // It hardly reaches the floor, without a light to get your eyes used to it.
  useFrame(() => {
    if (light.current) light.current.intensity = hasLantern() ? 26 : 5;
  });
  const { x, z } = interior.rubble[0];
  const beam = useMemo(() => {
    const geometry = new THREE.CylinderGeometry(0.9, 1.8, 9, 28, 1, true);
    // Soft at its edges and at both ends, so it has no outline.
    const material = new THREE.ShaderMaterial({
      vertexShader: `varying vec3 vN; varying vec3 vP; varying vec2 vUv2;
        void main() { vUv2 = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vP = p.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying vec3 vN; varying vec3 vP; varying vec2 vUv2;
        void main() {
          float edge = pow(abs(dot(normalize(vN), normalize(vP))), 2.5);
          float ends = smoothstep(0.0, 0.35, vUv2.y) * (1.0 - smoothstep(0.4, 1.0, vUv2.y));
          gl_FragColor = vec4(vec3(0.62, 0.74, 0.84) * edge * ends * 0.11, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      // Or Three.js draws it twice, and looks for its shaders again each time.
      forceSinglePass: true,
      depthWrite: false,
    });
    return { geometry, material };
  }, []);
  return (
    <group position={[x - 1.1, 0, z]}>
      <mesh {...beam} position={[0.4, 4.3, 0]} rotation={[0.08, 0, -0.14]} />
      <pointLight ref={light} position={[0, 4, 0]} color="#a9c4dc" intensity={5} distance={10} decay={1.4} />
      {[[-0.9, -0.7, 0.8, 0], [-1.3, 0.5, 0.95, 2], [-0.5, 1.5, 0.75, 4], [0.1, -1.7, 0.7, 1]].map(([dx, dz, scale, yaw], i) => (
        <ForestModel key={i} name="fern" scale={scale} position={[dx, 0, dz]} rotation={[0, yaw, 0]} />
      ))}
    </group>
  );
}

/** Ferns rooted where the hill has come in: x, z, scale. */
const FERNS = [
  [305.2, 15.4, 0.8], [306.6, 19.6, 0.9], [303.9, 19.8, 0.55], [304.3, 23.6, 0.75], [306.9, 23.2, 0.6], [295.6, 10.2, 0.7], [293.4, 11, 0.55],
  [289.4, 18, 0.65], [304.6, 36, 0.8], [307.4, 36.6, 0.65], [293.2, 36.2, 0.75], [292, 37.6, 0.55], [307, 51.4, 0.8], [305.8, 52.2, 0.55],
];

const Ferns = () =>
  FERNS.map(([x, z, scale], i) => <ForestModel key={i} name="fern" scale={scale} position={[x, 0, z]} rotation={[0, i * 2.4, 0]} />);

/** Rain that has found its way down: x, z, size. */
const PUDDLES = [[303.6, 18.4, 1.3], [298.4, 15.2, 0.8], [300.3, 29.6, 0.8], [296.6, 44.6, 1.2], [303.8, 39.4, 0.9], [290.4, 15.6, 0.7]];

function Puddles() {
  const { shapes, water } = useMemo(() => {
    const shapes = PUDDLES.map(([x, , size]) => {
      const edge = Array.from({ length: 28 }, (_, i) => {
        const a = (i / 28) * Math.PI * 2;
        const r = size * (0.75 + 0.2 * Math.sin(a * 2 + x) + 0.12 * Math.sin(a * 5 + x * 3));
        return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r * 0.75);
      });
      return new THREE.ShapeGeometry(new THREE.Shape(edge));
    });
    const water = new THREE.MeshStandardMaterial({ color: '#0a0d0f', roughness: 0.28, metalness: 0.3, transparent: true, opacity: 0.55 });
    return { shapes, water };
  }, []);
  return PUDDLES.map(([x, z], i) => <mesh key={i} geometry={shapes[i]} material={water} position={[x, 0.022, z]} rotation={[-Math.PI / 2, 0, 0]} />);
}

export function LairInterior() {
  const { rooms, pillars, braziers, entry } = interior;
  return (
    <group>
      <Rooms path="crypt/interior.glb" x={entry.x} />
      <BareFloor x={entry.x} z={28} size={[40, 60]} />
      {/* It was against the door, until somebody had to go out. */}
      {interior.barricade.map(({ look, x, z, yaw }) => (
        <OwnModel key={x} path={`outpost/${look}.glb`} position={[x, 0, z]} rotation={[0, yaw, 0]} />
      ))}
      {[
        { name: 'arch_wide', z: rooms[1].minZ },
        { name: 'arch', z: rooms[1].maxZ },
        { name: 'arch', z: rooms[4].minZ },
      ].map(({ name, z }, i) => (
        <SeeThrough key={z} size={[4.6, 3.5, 0.8]} position={[entry.x, 0, z]}>
          <Prop name={name} rotation={[0, i === 2 ? Math.PI : 0, 0]} />
        </SeeThrough>
      ))}
      {pillars.map((p, i) => (
        <SeeThrough key={i} size={[1, p.broken ? 1.6 : 3.6, 1]} position={[p.x, 0, p.z]}>
          <Prop name={p.broken ? 'pillar_broken' : 'pillar'} rotation={[0.02 * Math.sin(i * 5), i * 1.6, 0.025 * Math.cos(i * 3)]} />
        </SeeThrough>
      ))}
      {braziers.map((b) => (
        <Braziers key={b.z} {...b} />
      ))}
      <Breach />
      <Puddles />
      <Ferns />
      <Altar />
      <WayOut />
      <CarriedLight />
    </group>
  );
}
