// The fire in the mage's shop, and what he lends you.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { controller } from '../controller';
import { config, useGame } from '../store';
import { clickable } from './common';
import { useGltf } from './assets';
import { Flames } from './Fire';
import { hidden } from './Cutaway';

/** In the fireplace, which is part of the room (art/shop.py). */
const FIRE = { x: 4.95, z: 596.7, yaw: -Math.PI / 2 };
function Hearth() {
  const { x, z, yaw } = FIRE;
  const light = useRef<THREE.PointLight>(null);
  const fire = useRef<THREE.Group>(null);
  useFrame(({ clock, camera }) => {
    const t = clock.elapsedTime;
    if (light.current) light.current.intensity = 9 * (1 + Math.sin(t * 13) * 0.07 + Math.sin(t * 7.3) * 0.08);
    if (fire.current) fire.current.visible = !hidden(camera.position, x);
  });
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
      <group ref={fire} position={[0, 0.12, -0.2]} scale={[0.68, 0.5, 0.62]}>
        <Flames />
      </group>
      <pointLight ref={light} position={[0, 0.95, 0.75]} color="#ff9440" distance={9} decay={1.5} />
    </group>
  );
}

// --------------------------------------------------------------------------
// What the mage lends you, on its rack by the fire until you take it

/** One of the hero's own tools (art/hero.py), out of his hands. */
function Lent({ tool, long }: { tool: 'axe' | 'pickaxe'; long: number }) {
  const hero = useGltf('hero.glb').scene;
  const made = useMemo(() => {
    const from = hero.getObjectByName(tool) as THREE.Mesh;
    const g = from.geometry;
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new THREE.Vector3());
    return { g, material: from.material, middle: g.boundingBox!.getCenter(new THREE.Vector3()).negate(), scale: long / Math.max(size.x, size.y, size.z) };
  }, [hero, tool, long]);
  return (
    <group scale={made.scale}>
      <mesh geometry={made.g} material={made.material} position={made.middle} raycast={() => {}} />
    </group>
  );
}

function Rack() {
  const taken = useGame((s) => s.flags.tools);
  const { x, z } = config.zone.shop.rack;
  const tools = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (tools.current) tools.current.visible = !taken && !hidden(camera.position, x);
  });
  return (
    <>
      <group ref={tools}>
        {(['axe', 'pickaxe'] as const).map((tool, i) => (
          <group key={tool} position={[5.4, 1.34, z + (i ? 0.26 : -0.38)]} rotation={[-Math.PI / 2, 0, 0]}>
            <Lent tool={tool} long={0.85} />
          </group>
        ))}
      </group>
      {!taken && (
        // Unseen, to click on
        <mesh position={[5.35, 1.2, z]} visible={false} {...clickable('rack', 'interact')}>
          <boxGeometry args={[0.5, 1.5, 1.7]} />
        </mesh>
      )}
    </>
  );
}

/** The dark under the hero, which no lamp here throws. */
const DARK = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  vertexShader: `
    varying vec2 vAt;
    void main() {
      vAt = uv * 2.0 - 1.0;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying vec2 vAt;
    void main() {
      vec2 edge = smoothstep(1.0, 0.35, abs(vAt));
      gl_FragColor = vec4(0.0, 0.0, 0.0, 0.55 * edge.x * edge.y * smoothstep(1.3, 0.6, length(vAt)));
    }`,
});
function Under() {
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(() => void mesh.current?.position.set(controller.pos.x, 0.014, controller.pos.z));
  return (
    <mesh ref={mesh} material={DARK} rotation={[-Math.PI / 2, 0, 0]} raycast={() => {}}>
      <planeGeometry args={[0.95, 0.95]} />
    </mesh>
  );
}

export function Furniture() {
  return (
    <>
      <Under />
      <Hearth />
      <Rack />
    </>
  );
}
