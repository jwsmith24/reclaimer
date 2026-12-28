// The way in from home, the crate that goes back through it, and the pegged-out ground where the camp will stand.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { StructureConfig } from '../../core/config';
import { config, onGameEvent, useGame, world } from '../store';
import { clickable } from './common';
import { ForestModel, OwnModel } from './Forest';

const h = (x: number, z: number) => world.heightAt(x, z);

/** When something last went through. */
let sentAt = -1e9;
onGameEvent((e) => {
  if (e.type === 'sent' || e.type === 'orderFilled') sentAt = performance.now();
});

const VEIL = {
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    varying vec2 vUv;
    uniform float uTime;
    uniform float uFlare;
    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      float a = atan(p.y, p.x);
      float swirl = sin(a * 3.0 + r * 9.0 - uTime * 1.3) * 0.5 + 0.5;
      swirl = mix(swirl, sin(a * 5.0 - r * 14.0 + uTime * 0.9) * 0.5 + 0.5, 0.4);
      float edge = smoothstep(1.0, 0.8, r);
      float rim = smoothstep(0.6, 0.95, r) * edge;
      vec3 color = mix(vec3(0.05, 0.16, 0.24), vec3(0.35, 0.85, 0.9), swirl * 0.55 + rim * 0.6);
      gl_FragColor = vec4(color * (1.0 + uFlare * 2.0), edge * (0.42 + 0.3 * rim + 0.25 * swirl + uFlare * 0.4));
    }`,
};

/** Two standing stones and one across them, with somewhere else in between. */
export function Gate() {
  const { x, z, yaw } = config.zone.gate;
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uFlare: { value: 0 } }), []);
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    uniforms.uTime.value = clock.elapsedTime;
    uniforms.uFlare.value = Math.exp(-(performance.now() - sentAt) / 900);
    if (light.current) light.current.intensity = 9 + Math.sin(clock.elapsedTime * 1.7) * 1.5 + uniforms.uFlare.value * 60;
  });
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]}>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 1.75, -0.25, 0]} rotation={[0, side < 0 ? 2.6 : 1, 0]} scale={[0.55, 2.5, 0.5]}>
          <ForestModel name="rock_a" />
        </group>
      ))}
      <group position={[-0.1, 3.05, 0]} rotation={[0, 0.1, 0.04]} scale={[2.25, 0.45, 0.6]}>
        <ForestModel name="rock_a" />
      </group>
      <mesh position={[0, 1.55, 0]} scale={[1.35, 1.6, 1]} renderOrder={2} raycast={() => {}}>
        <circleGeometry args={[1, 40]} />
        <shaderMaterial args={[VEIL]} uniforms={uniforms} transparent depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <pointLight ref={light} position={[0, 1.6, 0.9]} color="#6fd8e6" distance={10} decay={1.6} />
    </group>
  );
}

/** Fills up as the order does. */
export function Crate({ id, x, z, yaw = 0 }: StructureConfig) {
  const full = useGame((s) => Math.ceil((s.sent / config.zone.order.count) * 6));
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...clickable(id, 'interact')}>
      <OwnModel path="outpost/crate_open.glb" />
      {Array.from({ length: full }, (_, i) => (
        <mesh key={i} position={[-0.3 + (i % 3) * 0.3, 0.72 + Math.floor(i / 3) * 0.22, 0]} rotation={[Math.PI / 2, 0, 0.06 * ((i % 3) - 1)]} castShadow>
          <cylinderGeometry args={[0.12, 0.13, 1.25, 7]} />
          <meshLambertMaterial color={i % 2 ? '#8a4a22' : '#9c5a2a'} emissive="#3a1604" />
        </mesh>
      ))}
    </group>
  );
}

/** How much ground each part of the camp takes up: width and depth. */
const PLOTS: Record<string, [number, number]> = { forge: [6.4, 5.4], workbench: [3.4, 2.2], tent: [3, 4], stash: [1.8, 1.3] };

/** Pegs and string where something is to go up. */
export function Plot({ id, x, z, yaw = 0 }: StructureConfig) {
  const [w, d] = PLOTS[id];
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...clickable(id, 'interact')}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <planeGeometry args={[w, d]} />
        <meshBasicMaterial color="#d8c08a" transparent opacity={0.07} depthWrite={false} />
      </mesh>
      {[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], i) => (
        <mesh key={i} position={[(a * w) / 2, 0.2, (b * d) / 2]} rotation={[b * 0.12, 0, -a * 0.12]} castShadow>
          <cylinderGeometry args={[0.035, 0.025, 0.55, 5]} />
          <meshLambertMaterial color="#7a5c3a" />
        </mesh>
      ))}
      {[[0, -1, w, 0], [0, 1, w, 0], [-1, 0, d, 1], [1, 0, d, 1]].map(([a, b, long, turned], i) => (
        <mesh key={i} position={[(a * w) / 2, 0.36, (b * d) / 2]} rotation={[0, turned ? Math.PI / 2 : 0, 0]}>
          <boxGeometry args={[long, 0.018, 0.018]} />
          <meshLambertMaterial color="#cdbb92" />
        </mesh>
      ))}
    </group>
  );
}
