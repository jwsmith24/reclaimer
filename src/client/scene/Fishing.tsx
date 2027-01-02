// The line, the float and everything the water does: where it ripples, where a float lands, and when something bites.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Vec2 } from '../../core/types';
import { controller } from '../controller';
import { CAST } from './cast';
import { OwnModel } from './Forest';
import { config, gameStore, localPlayer, onGameEvent, world } from '../store';

/** Where the end of the rod is, while one is in the hero's hands. Entities.tsx keeps it up to date. */
export const rodTip = new THREE.Vector3();
/** How long a catch takes from the water to your hand, in milliseconds. */
const LANDED_MS = 650;

export const waterAt = (p: Vec2) => world.zoneAt(p) === 'foundry' ? config.zone.foundry.basin.level : world.toStream(p)?.level ?? world.heightAt(p.x, p.z);

const RINGS = 3;
/** Rings that spread and fade, over and over. */
export function Rings({ seconds, color = '#dff4f2' }: { seconds: number; color?: string }) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    group.current?.children.forEach((ring, i) => {
      const t = (clock.elapsedTime / seconds + i / RINGS) % 1;
      ring.scale.setScalar(0.15 + t * 0.95);
      ((ring as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - t) * Math.min(1, t * 6);
    });
  });
  return (
    <group ref={group} rotation={[-Math.PI / 2, 0, 0]}>
      {Array.from({ length: RINGS }, (_, i) => (
        <mesh key={i} raycast={() => {}}>
          <ringGeometry args={[0.9, 1, 28]} />
          <meshBasicMaterial color={color} transparent depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Marks the places where the fish are thickest. */
function Ripples() {
  const spots = useRef<(THREE.Group | null)[]>([]);
  const { count } = config.fishing.ripples;
  useFrame(({ clock }) => {
    const now = world.ripplesAt(gameStore.get()!.now, config.fishing.ripples);
    spots.current.forEach((g, i) => {
      const at = now[i];
      if (!g) return;
      g.visible = !!at;
      if (!at) return;
      g.position.set(at.x, waterAt(at) + 0.03, at.z);
      // A fish shows itself now and then.
      const fish = g.children[g.children.length - 1];
      const t = (clock.elapsedTime * 0.28 + i * 0.37) % 1;
      const jump = t * 6;
      fish.visible = jump < 1;
      fish.position.set((jump - 0.5) * 0.9, Math.sin(jump * Math.PI) * 0.5 - 0.1, 0.2);
      fish.rotation.z = (0.5 - jump) * 2.2;
    });
  });
  return Array.from({ length: count }, (_, i) => (
    <group key={i} ref={(g) => void (spots.current[i] = g)}>
      {[[0, 0, 2.6], [0.8, 0.5, 2.1], [-0.6, 0.7, 2.9]].map(([x, z, seconds]) => (
        <group key={x} position={[x, 0, z]}>
          <Rings seconds={seconds} />
        </group>
      ))}
      <Fish />
    </group>
  ));
}

const FISH = { mudwhisker: '#6b4a34', trout: '#8d8a5c', moonfin: '#9fe8ff', cinderback: '#e8541a' };
/** Lies along x, nose first. */
export function Fish({ color = FISH.trout }: { color?: string }) {
  return (
    <group>
      <mesh scale={[0.2, 0.075, 0.045]} raycast={() => {}}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshLambertMaterial color={color} />
      </mesh>
      <mesh position={[-0.23, 0, 0]} rotation={[0, 0, -Math.PI / 2]} scale={[1, 1, 0.25]} raycast={() => {}}>
        <coneGeometry args={[0.07, 0.12, 4]} />
        <meshLambertMaterial color={color} />
      </mesh>
    </group>
  );
}

/** All head, with a wide sulky mouth and whiskers. */
function Mudwhisker({ color }: { color: string }) {
  return (
    <group>
      <mesh position={[0.09, 0, 0]} scale={[0.11, 0.075, 0.11]} raycast={() => {}}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshLambertMaterial color={color} />
      </mesh>
      <mesh position={[-0.07, 0, 0]} rotation={[0, 0, Math.PI / 2]} scale={[1, 1, 0.8]} raycast={() => {}}>
        <coneGeometry args={[0.07, 0.3, 8]} />
        <meshLambertMaterial color={color} />
      </mesh>
      <mesh position={[0.17, -0.025, 0]} scale={[0.04, 0.018, 0.085]} raycast={() => {}}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshLambertMaterial color="#c49a78" />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[0.15, 0.055, s * 0.06]} raycast={() => {}}>
            <sphereGeometry args={[0.018, 6, 5]} />
            <meshLambertMaterial color="#e8d9a0" />
          </mesh>
          {[0.5, 1.1].map((a) => (
            <mesh key={a} position={[0.19, -0.03, s * 0.12]} rotation={[0.5 * s, 0, a]} raycast={() => {}}>
              <cylinderGeometry args={[0.004, 0.008, 0.18, 4]} />
              <meshLambertMaterial color="#3d2a1e" />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

const DROPS = 14;
const LINE = 18;

export function Fishing() {
  const float = useRef<THREE.Group>(null);
  const rings = useRef<THREE.Group>(null);
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(LINE * 3), 3));
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#e8e4d4', transparent: true, opacity: 0.55 }));
    l.frustumCulled = false;
    l.raycast = () => {};
    return l;
  }, []);
  const drops = useRef<THREE.Group>(null);
  const catches = useRef<Record<string, THREE.Group | null>>({});
  const splash = useRef({ at: -1e9, x: 0, y: 0, z: 0, size: 1 });
  const landed = useRef<{ at: number; from: THREE.Vector3; what: string }>({ at: -1e9, from: new THREE.Vector3(), what: '' });
  const splashed = useRef(0);
  const drop = useMemo(() => new THREE.MeshBasicMaterial({ color: '#dff4f2' }), []);
  useEffect(() => () => drop.dispose(), [drop]);
  useEffect(() => () => {
    line.geometry.dispose();
    line.material.dispose();
  }, [line]);
  useEffect(
    () =>
      onGameEvent((e) => {
        if (e.type !== 'fishBit' && e.type !== 'reeledIn') return;
        splash.current = { at: performance.now(), x: e.at.x, y: waterAt(e.at), z: e.at.z, size: e.type === 'fishBit' ? 1 : 1.3 };
        if (e.type === 'reeledIn') landed.current = { at: performance.now(), from: new THREE.Vector3(e.at.x, waterAt(e.at), e.at.z), what: e.item };
      }),
    [],
  );
  useFrame(({ clock }) => {
    const now = performance.now();
    const cast = localPlayer(gameStore.get()!)?.cast;
    const f = cast?.fishing;
    const t = cast ? (Date.now() - cast.startedAt) / 1000 : 0;
    const out = !!f && t > CAST.lets;
    line.visible = out;
    if (float.current) float.current.visible = out;
    if (rings.current) rings.current.visible = !!f && t > CAST.lands;
    if (f && out && float.current) {
      const level = waterAt(f.at);
      const flown = Math.min(1, (t - CAST.lets) / (CAST.lands - CAST.lets));
      const p = float.current.position.set(f.at.x, level, f.at.z);
      if (flown < 1) {
        p.lerpVectors(rodTip, p, flown);
        p.y += Math.sin(flown * Math.PI) * 1.1;
      } else {
        if (splashed.current !== cast!.startedAt) {
          splashed.current = cast!.startedAt;
          splash.current = { at: now, x: f.at.x, y: level, z: f.at.z, size: 0.5 };
        }
        // It rides the water, until something has hold of it.
        p.y += f.bitten ? -0.13 + Math.sin(now / 45) * 0.05 : Math.sin(clock.elapsedTime * 2.2) * 0.018;
        if (f.bitten) p.x += Math.sin(now / 70) * 0.07;
      }
      float.current.rotation.set(f.bitten ? Math.sin(now / 50) * 0.5 : Math.sin(clock.elapsedTime * 1.4) * 0.12, 0, f.bitten ? 0.3 : 0.06);
      rings.current?.position.set(f.at.x, level + 0.025, f.at.z);
      const at = line.geometry.getAttribute('position') as THREE.BufferAttribute;
      const sag = f.bitten ? 0.02 : 0.35 * flown;
      for (let i = 0; i < LINE; i++) {
        const k = i / (LINE - 1);
        at.setXYZ(i, rodTip.x + (p.x - rodTip.x) * k, rodTip.y + (p.y + 0.3 - rodTip.y) * k - Math.sin(k * Math.PI) * sag, rodTip.z + (p.z - rodTip.z) * k);
      }
      at.needsUpdate = true;
    }
    const s = splash.current;
    const since = (now - s.at) / 1000;
    if (drops.current) {
      drops.current.visible = since < 0.7;
      drop.color.set(world.zoneAt(s) === 'foundry' ? '#ff7a24' : '#dff4f2');
      if (drops.current.visible)
        drops.current.children.forEach((d, i) => {
          const a = i * 2.4;
          const speed = (0.5 + (i % 4) * 0.25) * s.size;
          d.position.set(s.x + Math.cos(a) * speed * since, s.y + Math.max(-0.1, (1.6 + (i % 3) * 0.5) * Math.sqrt(s.size) * since - 4.9 * since * since), s.z + Math.sin(a) * speed * since);
          d.scale.setScalar(0.035 * s.size * (1 - since / 0.7));
        });
    }
    // Up out of the water and over to you
    const l = landed.current;
    const k = (now - l.at) / LANDED_MS;
    for (const [what, g] of Object.entries(catches.current)) {
      if (!g) continue;
      g.visible = k < 1 && (what in FISH || what === 'chest' ? l.what === what : !(l.what in FISH) && l.what !== 'chest');
      if (!g.visible) continue;
      const to = controller.pos;
      g.position.set(l.from.x + (to.x - l.from.x) * k, l.from.y + (world.heightAt(to.x, to.z) + 1 - l.from.y) * k + Math.sin(k * Math.PI) * 1.5, l.from.z + (to.z - l.from.z) * k);
      g.rotation.set(0, controller.yaw + Math.PI / 2, Math.sin(now / 40) * 0.6);
      g.scale.setScalar(1.3 * (1 - Math.max(0, k - 0.8) * 4));
    }
  });
  return (
    <>
      <Ripples />
      <primitive object={line} />
      <group ref={float} visible={false} scale={1.6}>
        <mesh position={[0, 0.05, 0]} raycast={() => {}}>
          <sphereGeometry args={[0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshLambertMaterial color="#c8452e" emissive="#4a130a" />
        </mesh>
        <mesh position={[0, 0.05, 0]} raycast={() => {}}>
          <sphereGeometry args={[0.075, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
          <meshLambertMaterial color="#ded6c0" />
        </mesh>
        <mesh position={[0, 0.16, 0]} raycast={() => {}}>
          <cylinderGeometry args={[0.012, 0.012, 0.12, 5]} />
          <meshLambertMaterial color="#5a4630" />
        </mesh>
      </group>
      <group ref={rings} visible={false} scale={0.4}>
        <Rings seconds={2.4} />
      </group>
      <group ref={drops} visible={false}>
        {Array.from({ length: DROPS }, (_, i) => (
          <mesh key={i} raycast={() => {}}>
            <sphereGeometry args={[1, 6, 5]} />
            <primitive object={drop} attach="material" />
          </mesh>
        ))}
      </group>
      {Object.entries(FISH).map(([what, color]) => (
        <group key={what} visible={false} ref={(g) => void (catches.current[what] = g)}>
          {what === 'mudwhisker' ? <Mudwhisker color={color} /> : <Fish color={color} />}
        </group>
      ))}
      <group visible={false} ref={(g) => void (catches.current.chest = g)}>
        <group scale={0.22}>
          <OwnModel path="outpost/chest.glb" raycast={() => {}} />
        </group>
      </group>
      <group visible={false} ref={(g) => void (catches.current.other = g)}>
        <mesh rotation={[0, 0, 1.2]} raycast={() => {}}>
          <cylinderGeometry args={[0.04, 0.05, 0.4, 6]} />
          <meshLambertMaterial color="#5b4632" />
        </mesh>
      </group>
    </>
  );
}
