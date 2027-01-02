// Arrows: the one on the string, and those in the air. The core says when one is loosed and how
// long it flies; it does its damage there when it lands here.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { config, gameStore, onGameEvent, world } from '../store';
import { useGltf } from './assets';
import { forestMaterial, geometryOf } from './Forest';

export function useArrow(): THREE.Mesh {
  const gltf = useGltf('mine/arrow.glb');
  return useMemo(() => {
    const m = new THREE.Mesh(geometryOf(gltf), forestMaterial());
    m.visible = false;
    m.raycast = () => {};
    return m;
  }, [gltf]);
}

/** The pale streak behind an arrow in the air, which is all you see of it from behind the bow. */
const STREAK = 2.2;
const streak = new THREE.CylinderGeometry(0.022, 0.002, STREAK, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, -STREAK / 2);
const streakLook = new THREE.MeshBasicMaterial({ color: '#dfe6ea', transparent: true, opacity: 0.4, depthWrite: false });

interface Flight {
  targetId: string;
  /** Thrown by a shaman, and no arrow at all. */
  hex?: boolean;
  /** Where it comes down, if it was aimed at a spot and not at somebody. */
  spot?: THREE.Vector3;
  from: THREE.Vector3;
  at: number;
  ms: number;
}

/** How far off the ground each creature is hit. */
const HEART = { wolf: 0.85, ogre: 2.3, goblin: 0.8, goblinArcher: 0.8, goblinFisher: 0.8, brute: 1.2, goblinChief: 1.4, shaman: 1, spider: 0.75, woodSpider: 0.75, flamingSkeleton: 1.35, magmaGolem: 2.5 };
/** The bow hand of someone aiming ahead: left of the middle, up, and ahead. */
const BOW = { side: -0.2, up: 1.44, ahead: 0.85 };
/** How long a spent arrow is still seen. */
const SPENT_MS = 90;
const MOST = 6;
/** Where a goblin holds its bow, once drawn. */
const LOW_BOW = { up: 0.95, ahead: 0.5 };

const isShaman = (id: string) => {
  const e = gameStore.get()?.entities[id];
  return e?.type === 'enemy' && e.enemyType === 'shaman';
};
let flights: Flight[] = [];
onGameEvent((e) => {
  if (e.type !== 'shot') return;
  const y = overlay.positions.get(e.sourceId)?.y ?? 0;
  const flight = { targetId: e.targetId, at: performance.now(), ms: Math.max(60, e.flightMs) };
  if (e.at) {
    const who = overlay.positions.get(e.sourceId);
    if (!who) return;
    const spot = new THREE.Vector3(e.at.x, world.heightAt(e.at.x, e.at.z) + 1.05, e.at.z);
    const from = new THREE.Vector3(who.x, y + LOW_BOW.up, who.z);
    from.addScaledVector(new THREE.Vector3(spot.x - who.x, 0, spot.z - who.z).normalize(), LOW_BOW.ahead);
    flights = [...flights.slice(1 - MOST), { ...flight, spot, from, hex: isShaman(e.sourceId) }];
    return;
  }
  const { pos, yaw } = controller;
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  const from = new THREE.Vector3(pos.x + s * BOW.ahead + c * BOW.side, y + BOW.up, pos.z + c * BOW.ahead - s * BOW.side);
  flights = [...flights.slice(1 - MOST), { ...flight, from }];
});

const to = new THREE.Vector3();
const ahead = new THREE.Vector3();

/** Where an arrow's tail is, `t` of the way there, on a shallow arc. */
function along(f: Flight, t: number, out: THREE.Vector3) {
  const rise = Math.min(1.1, f.from.distanceTo(to) * 0.03);
  return out.lerpVectors(f.from, to, t).setY(THREE.MathUtils.lerp(f.from.y, to.y, t) + rise * 4 * t * (1 - t));
}

const HEX = '#b45cff';

export function Arrows() {
  const hexes = useRef<(THREE.Mesh | null)[]>([]);
  const pool = [useArrow(), useArrow(), useArrow(), useArrow(), useArrow(), useArrow()];
  useFrame(() => {
    const now = performance.now();
    flights = flights.filter((f) => now - f.at < f.ms + SPENT_MS);
    pool.forEach((m, i) => {
      const f = flights[i];
      m.visible = false;
      const hex = hexes.current[i];
      if (hex) hex.visible = false;
      const target = f && gameStore.get()?.entities[f.targetId];
      const at = f && overlay.positions.get(f.targetId);
      if (!f) return;
      if (f.spot) to.copy(f.spot);
      else {
        if (!at || target?.type !== 'enemy') return;
        to.set(at.x, at.y + HEART[target.enemyType], at.z);
        // Stops at the skin, not in the middle.
        to.addScaledVector(ahead.subVectors(f.from, to).normalize(), config.enemies.types[target.enemyType].radius * 0.6 + 0.5);
      }
      const t = Math.min(1, (now - f.at) / f.ms);
      along(f, t, m.position);
      m.lookAt(along(f, t + 0.02, ahead));
      if (f.hex && hex) {
        hex.visible = true;
        hex.position.copy(m.position);
        hex.scale.setScalar(1 + 0.2 * Math.sin(now / 40));
        return;
      }
      m.visible = true;
      // Never longer than the way it has come.
      m.children[0]?.scale.setZ(Math.min(1, m.position.distanceTo(f.from) / STREAK));
    });
  });
  return (
    <group>
      {pool.map((m, i) => (
        <primitive key={i} object={m}>
          <mesh geometry={streak} material={streakLook} raycast={() => null} />
        </primitive>
      ))}
      {pool.map((_, i) => (
        <mesh key={`hex-${i}`} ref={(x) => void (hexes.current[i] = x)} visible={false} raycast={() => null}>
          <icosahedronGeometry args={[0.2, 1]} />
          <meshBasicMaterial color={HEX} toneMapped={false} fog={false} />
        </mesh>
      ))}
    </group>
  );
}
