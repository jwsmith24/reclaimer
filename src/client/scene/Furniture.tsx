// The fire in the mage's shop, and what he gives you over the counter.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { config, onGameEvent } from '../store';
import { controller } from '../controller';
import { useGltf } from './assets';
import { GIFT } from './delivery';
import { Flames } from './Fire';
import { Flask } from './Flask';
import { hidden } from './Cutaway';
import { Prop } from './Town';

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
// What the mage gives you

type Present = 'heartwood' | 'darkIron' | 'redcap' | 'lantern';
let given: { at: number; what: Present } = { at: -1e9, what: 'heartwood' };
onGameEvent((e) => {
  const at = performance.now();
  if (e.type === 'orderFilled') given = { at, what: e.material as Present };
  if (e.type === 'questDone' && e.quest === 'lens') given = { at, what: 'lantern' };
});
const ease = (t: number) => t * t * (3 - 2 * t);

/** One of the hero's own tools (art/hero.py), out of his hands. */
export function Lent({ tool, long }: { tool: 'axe' | 'pickaxe'; long: number }) {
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

/** It comes up off the counter, hangs there to be looked at, and goes where it belongs, which is to you. */
function Presents() {
  const { mage } = config.zone.shop;
  const all = useRef<Partial<Record<Present, THREE.Group | null>>>({});
  const lantern = useGltf('gear/lantern.glb').scene;
  const own = useMemo(() => lantern.clone(), [lantern]);
  useFrame(() => {
    const t = performance.now() - given.at;
    for (const [what, g] of Object.entries(all.current)) {
      if (!g) continue;
      g.visible = what === given.what && t < GIFT.lands;
      if (!g.visible) continue;
      const hammer = what === 'heartwood';
      // To one side of him, or it would be in your face
      const from = { x: mage.x - 0.5, z: mage.z - 0.65 };
      const to = controller.pos;
      const up = ease(Math.min(1, t / GIFT.up));
      const going = Math.max(0, (t - GIFT.goes) / (GIFT.lands - GIFT.goes));
      const rise = 1.15 + up * 0.3 + Math.sin(t / 260) * 0.04 * (1 - going);
      const end = 1.1;
      g.position.set(from.x + (to.x - from.x) * going, rise + (end - rise) * going * going + Math.sin(going * Math.PI) * 0.3, from.z + (to.z - from.z) * going);
      // Round once to be looked at. The hammer can't wait, and goes end over end.
      g.rotation.y = -Math.PI / 2 + (1 - Math.min(1, t / GIFT.goes)) * -Math.PI * 2;
      g.rotation.x = hammer ? going * Math.PI * 4 : 0;
      g.scale.setScalar((0.3 + 0.4 * up) * (1 - going * 0.8));
    }
  });
  const as = (what: Present) => ({ visible: false, ref: (g: THREE.Group | null) => void (all.current[what] = g) });
  return (
    <>
      <group {...as('heartwood')}>
        <Prop name="hammer" raycast={() => {}} />
      </group>
      <group {...as('redcap')}>
        <Flask scale={2} />
      </group>
      <group {...as('darkIron')}>
        <Prop name="pack" raycast={() => {}} />
      </group>
      <group {...as('lantern')}>
        <primitive object={own} scale={2} />
      </group>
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
      <Presents />
    </>
  );
}
