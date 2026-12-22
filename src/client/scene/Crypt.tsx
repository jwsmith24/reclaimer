// The Morvane crypt: the house in the woods with its goblins' litter, the trail of the three who
// went before, and the rooms below (art/crypt.py). Where everything stands is in crypt.json.
import { useMemo, useRef } from 'react';
import { useFrame, type ThreeElements, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { ClueConfig } from '../../core/config';
import { config, gameStore, sendIntent, useGame, world } from '../store';
import { controller, wasClick } from '../controller';
import { useGltf } from './assets';
import { clickable, smoothing } from './common';
import { forestMaterial, ForestModel, geometryOf, OwnModel } from './Forest';
import { Flames } from './Fire';
import { SeeThrough } from './Outpost';

const h = (x: number, z: number) => world.heightAt(x, z);
const { crypt } = config.zone;
const { interior } = crypt;

const Prop = ({ name, ...props }: { name: string; scale?: number } & Omit<ThreeElements['mesh'], 'scale'>) => (
  <OwnModel path={`crypt/${name}.glb`} {...props} />
);

const Placed = ({ x, z, yaw = 0, sink = 0, ...props }: { name: string; x: number; z: number; yaw?: number; scale?: number; sink?: number }) => (
  <Prop position={[x, h(x, z) - sink, z]} rotation={[0, yaw, 0]} {...props} />
);

/** Which way each scene faces. */
const CLUE_YAW: Record<ClueConfig['look'], number> = { camp: 2.6, corin: Math.PI + 0.35, spoils: 2.5, hesk: Math.PI / 2, maud: Math.PI };

function Clue({ clue: { id, look, x, z } }: { clue: ClueConfig }) {
  return (
    <group position={[x, h(x, z), z]} rotation={[0, CLUE_YAW[look], 0]} {...clickable(id, 'interact')}>
      <Prop name={look} />
      <mesh position={[0, 0.4, 0]} visible={false}>
        <boxGeometry args={[1.3, 0.8, 1.3]} />
      </mesh>
    </group>
  );
}

const clues = (below: boolean) => crypt.clues.filter((c) => world.inCrypt(c) === below).map((c) => <Clue key={c.id} clue={c} />);

const ROCKS = [
  [71.4, 61, 1.3, 0.4], [70.6, 58.8, 0.9, 2.1], [73.4, 60.4, 1.7, 3.3], [71.2, 71.2, 1.1, 1.2],
  [73, 72.4, 1.8, 4.1], [70.8, 73.6, 0.8, 5.2],
] as const;
/** Pines that have rooted on top of it. */
const TREES = [
  ['old_pine_b', 76.6, 66.4, 0.8, -0.05], ['dead_pine', 73.6, 61.6, 0.7, 0.16], ['old_pine_a', 74.8, 70.6, 0.85, 0.07],
  ['old_pine_c', 78, 61.4, 1, -0.04], ['young_pine', 73.8, 63.2, 0.8, 0.1], ['old_pine_c', 80, 70, 1.1, 0.03],
  ['young_pine', 74.6, 68.4, 0.65, -0.12], ['old_pine_a', 74, 57, 1, -0.06], ['old_pine_b', 73.6, 75.4, 0.95, 0.05],
] as const;

/** What shows of the old path to the door. */
const PAVING = [
  ['paving_a', 69.2, 66.4, 1.6], ['paving_b', 69, 65.5, 1.4], ['paving_c', 68.2, 66.9, 0.2], ['paving_b', 68.1, 65.9, 1.8],
  ['paving_a', 67.2, 66.5, 3.1], ['paving_c', 67.1, 65.4, 1], ['paving_b', 66.1, 66.1, 4.6], ['paving_a', 65.1, 65.4, 4.9],
  ['paving_c', 65, 66.5, 2.4], ['paving_c', 63.9, 65.7, 5.6], ['paving_b', 62.7, 65.1, 0.5], ['paving_c', 61.3, 65.4, 3.7],
] as const;

/** Everything above ground. */
export function CryptGrounds() {
  const { building: b, door } = crypt;
  return (
    <group>
      {/* Sunk a little and leaning, as the hill has left it. */}
      <SeeThrough size={[8, 5.4, 10]} position={[b.x, h(door.x - 2, door.z) - 0.12, b.z]} rotation={[0.025, -Math.PI / 2, 0.03, 'YXZ']}>
        <group {...clickable('crypt-door', 'interact')}>
          <Prop name="crypt" />
        </group>
      </SeeThrough>
      {/* What came down with the hillside */}
      {ROCKS.map(([x, z, scale, yaw], i) => (
        <Placed key={i} name={i % 2 ? 'rock_mossy_a' : 'rock_mossy_b'} x={x} z={z} yaw={yaw} scale={scale} sink={0.32 * scale} />
      ))}
      {TREES.map(([name, x, z, scale, lean], i) => (
        <ForestModel key={i} name={name} scale={scale} position={[x, h(x, z) - 0.3, z]} rotation={[lean, i * 2, lean * 0.6]} sway={0.0006} />
      ))}
      {PAVING.map(([name, x, z, yaw], i) => (
        <Placed key={i} name={name} x={x} z={z} yaw={yaw} />
      ))}
      <Placed name="headstone_a" x={66} z={75} yaw={-1.2} />
      <Placed name="headstone_b" x={69} z={74} yaw={-1.8} />
      <Placed name="headstone_c" x={62.6} z={73.6} yaw={-1.5} />
      <Placed name="headstone_b" x={63} z={56.5} yaw={-2} />
      <Placed name="headstone_a" x={70} z={56.6} yaw={-1.4} />
      <Placed name="headstone_c" x={66.4} z={57.4} yaw={-1.1} />
      <Placed name="totem" x={66.4} z={63.4} yaw={-1.7} />
      <Placed name="totem" x={60.6} z={69.5} yaw={-1.2} scale={0.85} />
      {clues(false)}
    </group>
  );
}

// --------------------------------------------------------------------------
// Below

/** A pair of braziers, sharing one light so there are never too many. */
function Braziers({ x, z, side }: { x: number; z: number; side: number }) {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + z;
    if (light.current) light.current.intensity = 34 * (1 + Math.sin(t * 11) * 0.06 + Math.sin(t * 6.3) * 0.08);
  });
  return (
    <group position={[x, 0, z]}>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * side, 0, 0]}>
          <Prop name="brazier" />
          <group position={[0, 0.86, 0]} scale={0.8}>
            <Flames />
          </group>
        </group>
      ))}
      <pointLight ref={light} position={[0, 2.3, 0]} color="#ff9a48" distance={17} decay={1.5} />
    </group>
  );
}

/** The tomb, whose lid slides aside once it is opened. The glow leaves with the amulet. */
function Tomb() {
  const { x, z } = interior.tomb;
  const lid = useRef<THREE.Group>(null);
  const light = useRef<THREE.PointLight>(null);
  const slid = useRef(gameStore.get()?.flags.amuletFound ? 1 : 0);
  const opening = useGame((s) => {
    const p = s.entities[s.playerId];
    return p.type === 'player' && p.cast?.targetId === 'crypt-tomb';
  });
  const open = useGame((s) => s.flags.amuletFound);
  useFrame(({ clock }, dt) => {
    slid.current += ((open ? 1 : opening ? 0.4 : 0) - slid.current) * smoothing(dt, open ? 4 : 0.8);
    const t = slid.current;
    // It starts a hand's width ajar: that is as far as Maud got it.
    lid.current?.position.set(-0.1 - 0.75 * t, 0.985, 0.04 * t);
    lid.current?.rotation.set(0, 0.04 + 0.2 * t, 0);
    if (light.current) light.current.intensity = (open ? 0 : 5 + 7 * t) * (1 + 0.15 * Math.sin(clock.elapsedTime * 1.7));
  });
  return (
    <group position={[x, 0, z]} {...clickable('crypt-tomb', 'interact')}>
      <Prop name="tomb" />
      <group ref={lid}>
        <Prop name="tomb_lid" />
      </group>
      <pointLight ref={light} position={[0.5, 1.25, 0]} color="#5fffc0" distance={7} decay={1.4} />
    </group>
  );
}

/** Daylight at the top of the stairs. */
function WayOut() {
  const { x, z } = interior.exit;
  return (
    <group position={[x, 0, z]} {...clickable('crypt-exit', 'interact')}>
      <mesh position={[0, 2.62, -2.12]}>
        <planeGeometry args={[2.1, 1.8]} />
        <meshBasicMaterial color="#aebbc6" fog={false} />
      </mesh>
      <mesh position={[0, 1.2, -1]} visible={false}>
        <boxGeometry args={[3.6, 2.4, 2.2]} />
      </mesh>
      <pointLight position={[0, 2.8, -0.9]} color="#a9c0d6" intensity={14} distance={9} decay={1.5} />
    </group>
  );
}

/** A little light that goes with you, so a fight is never lost in the dark. */
function Lantern() {
  const light = useRef<THREE.PointLight>(null);
  useFrame(() => {
    light.current?.position.set(controller.pos.x - Math.sin(controller.yaw) * 0.6, 3, controller.pos.z - Math.cos(controller.yaw) * 0.6);
  });
  return <pointLight ref={light} color="#ffd2a0" intensity={6} distance={10} decay={1} />;
}

/** Where the roof has gone altogether: rain-grey daylight on the slide below, and what it lets grow. */
function Breach() {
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
      depthWrite: false,
    });
    return { geometry, material };
  }, []);
  return (
    <group position={[x - 1.1, 0, z]}>
      <mesh {...beam} position={[0.4, 4.3, 0]} rotation={[0.08, 0, -0.14]} />
      <pointLight position={[0, 4, 0]} color="#a9c4dc" intensity={26} distance={10} decay={1.4} />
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

function Rooms() {
  const gltf = useGltf('crypt/interior.glb');
  /** Where the hero is, as the camera sees it. */
  const hero = useMemo(() => ({ value: new THREE.Vector3(0, 0, -1) }), []);
  const { geometry, material } = useMemo(() => {
    const material = forestMaterial();
    // Walls show only from inside, so the camera can stand behind them and look in.
    material.side = THREE.FrontSide;
    // Any wall that still comes between the camera and the hero opens up around them.
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = (s, gl) => {
      compile(s, gl);
      s.uniforms.uHero = hero;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uHero;').replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        vec3 at = -vViewPosition;
        vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
        float upright = 1.0 - abs(dot(normalize(vNormal), up));
        // Stones seen from behind the wall they belong to
        if (upright > 0.3 && dot(vNormal, vViewPosition) < 0.0) discard;
        if (upright > 0.3 || cameraPosition.y + dot(at, up) > 0.5) {
          float along = dot(at, uHero) / dot(uHero, uHero);
          float gap = distance(at, uHero * along);
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (along < 0.93 && gap < 1.1 + 0.9 * grain) discard;
        }`,
      );
    };
    material.customProgramCacheKey = () => 'crypt-rooms';
    return { geometry: geometryOf(gltf), material };
  }, [gltf, hero]);
  useFrame(({ camera }) => {
    hero.value.set(controller.pos.x, 1, controller.pos.z).applyMatrix4(camera.matrixWorldInverse);
  });
  return <mesh geometry={geometry} material={material} position={[interior.entry.x, 0, 0]} />;
}

export function CryptInterior() {
  const { rooms, pillars, braziers, entry } = interior;
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.button === 0 && wasClick()) sendIntent({ type: 'target', targetId: null });
  };
  return (
    <group>
      <Rooms />
      {/* Unseen: clicking bare floor clears the target, as it does outside. */}
      <mesh position={[entry.x, 0, 28]} rotation={[-Math.PI / 2, 0, 0]} visible={false} onClick={onClick}>
        <planeGeometry args={[40, 60]} />
      </mesh>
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
      <Tomb />
      <WayOut />
      <Lantern />
      {clues(true)}
    </group>
  );
}
