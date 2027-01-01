// The miners' blasting powder: what the raiders have stacked up, charges with their fuses burning, and what comes of it.
import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { config, gameStore, onGameEvent, useGame, world } from '../store';
import { clickable } from './common';
import { Flames } from './Fire';
import { Prop } from './Town';

const { powder } = config.zone;
/** As many as can burn at once: all of yours, and the raiders' one. */
const SLOTS = powder.count + 1;
const SPARE = Array.from({ length: SLOTS }, (_, i) => i);
/** How long the fire of it lasts, and the mark on the ground (ms). */
const FIRE_MS = 700;
const SCORCH_MS = 20_000;

const high = (x: number, z: number) => world.heightAt(x, z);

/** Sacks of it, by the raiders' tents, until you take them. */
export function PowderStack() {
  const taken = useGame((s) => s.flags.powderTaken);
  const { x, z } = powder;
  if (taken) return null;
  return (
    <group position={[x, high(x, z), z]} {...clickable('powder', 'interact')}>
      <Prop name="sacks" />
      {/* Some of it has got out */}
      {[[-0.5, -0.5, 0.34], [-0.15, -0.72, 0.2], [-0.85, -0.3, 0.14]].map(([dx, dz, r]) => (
        <mesh key={dx} position={[dx, 0.02, dz]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[r, 9]} />
          <meshLambertMaterial color="#131316" />
        </mesh>
      ))}
    </group>
  );
}

/** A turned case with a cord round each end, lying as it was put down. */
function Case() {
  return (
    <group position={[0, 0.17, 0]} rotation={[0, 0.5, Math.PI / 2]}>
      <mesh castShadow>
        <cylinderGeometry args={[0.15, 0.15, 0.52, 9]} />
        <meshLambertMaterial color="#7b5229" />
      </mesh>
      {[-0.16, 0.16].map((y) => (
        <mesh key={y} position={[0, y, 0]}>
          <cylinderGeometry args={[0.168, 0.168, 0.06, 9]} />
          <meshLambertMaterial color="#b9a47c" />
        </mesh>
      ))}
    </group>
  );
}

/** The ring shows how far it will reach, and fills as the fuse burns down. The one light is always there, since every shader is built for a set number of them. */
export function LitCharges() {
  const charges = useRef<(THREE.Group | null)[]>([]);
  const cases = useRef<(THREE.Group | null)[]>([]);
  const sacks = useRef<(THREE.Group | null)[]>([]);
  const fills = useRef<(THREE.Mesh | null)[]>([]);
  const light = useRef<THREE.PointLight>(null);
  const fire = useRef<THREE.Mesh>(null);
  const scorch = useRef<THREE.Mesh>(null);
  const last = useRef({ at: -Infinity, x: 0, z: 0 });
  useEffect(() => onGameEvent((e) => void (e.type === 'blast' && (last.current = { at: performance.now(), x: e.at.x, z: e.at.z }))), []);
  useFrame(({ clock }) => {
    const lit = gameStore.get()?.lit ?? [];
    const now = Date.now();
    SPARE.forEach((i) => {
      const [g, k] = [charges.current[i], lit[i]];
      if (!g) return;
      g.visible = !!k;
      if (!k) return;
      if (cases.current[i]) cases.current[i].visible = !k.weak;
      if (sacks.current[i]) sacks.current[i].visible = !!k.weak;
      g.position.set(k.pos.x, high(k.pos.x, k.pos.z), k.pos.z);
      fills.current[i]?.scale.setScalar(Math.min(1, Math.max(0.01, (now - k.litAt) / (k.at - k.litAt))));
    });
    const { at, x, z } = last.current;
    const since = performance.now() - at;
    const t = since / FIRE_MS;
    if (fire.current) {
      fire.current.visible = t < 1;
      fire.current.position.set(x, high(x, z) + 0.6, z);
      fire.current.scale.setScalar(0.6 + powder.radius * 0.75 * Math.sqrt(Math.min(1, t)));
      (fire.current.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 * (1 - t));
    }
    if (scorch.current) {
      scorch.current.visible = since < SCORCH_MS;
      scorch.current.position.set(x, high(x, z) + 0.05, z);
      (scorch.current.material as THREE.MeshBasicMaterial).opacity = 0.6 * Math.max(0, 1 - since / SCORCH_MS);
    }
    if (!light.current) return;
    const k = lit[0];
    light.current.intensity = t < 1 ? 160 * (1 - t) : k ? 9 + 4 * Math.sin(clock.elapsedTime * 31) : 0;
    if (t < 1) light.current.position.set(x, high(x, z) + 1.6, z);
    else if (k) light.current.position.set(k.pos.x, high(k.pos.x, k.pos.z) + 1.1, k.pos.z);
  });
  return (
    <>
      {SPARE.map((i) => (
        <group key={i} visible={false} ref={(g) => void (charges.current[i] = g)}>
          <group ref={(g) => void (cases.current[i] = g)}>
            <Case />
          </group>
          {/* The raiders just light the sack. */}
          <group ref={(g) => void (sacks.current[i] = g)} scale={0.6}>
            <Prop name="sacks" />
          </group>
          <group position={[0.1, 0.34, 0.2]} scale={0.2}>
            <Flames />
          </group>
          {[0.18, 0.3].map((opacity, k) => (
            <mesh key={k} ref={k ? (m) => void (fills.current[i] = m) : undefined} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.12 + k * 0.02, 0]} raycast={() => {}} renderOrder={2}>
              <circleGeometry args={[powder.radius, 40]} />
              <meshBasicMaterial color="#ff3a20" transparent opacity={opacity} depthWrite={false} toneMapped={false} />
            </mesh>
          ))}
        </group>
      ))}
      <mesh ref={fire} visible={false} raycast={() => {}}>
        <sphereGeometry args={[1, 20, 14]} />
        <meshBasicMaterial color="#ffb050" transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <mesh ref={scorch} visible={false} rotation={[-Math.PI / 2, 0, 0]} raycast={() => {}}>
        <circleGeometry args={[powder.radius * 0.55, 24]} />
        <meshBasicMaterial color="#0b0907" transparent depthWrite={false} />
      </mesh>
      <pointLight ref={light} color="#ff9a40" intensity={0} distance={18} decay={1.5} />
    </>
  );
}
