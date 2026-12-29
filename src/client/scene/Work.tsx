// What work looks like: chips and sparks flying, trees coming down, and the sap on a pine that has heartwood in it.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { GameEvent } from '../../core/types';
import { controller } from '../controller';
import { game, gameStore, onGameEvent, world } from '../store';
import { useGltf } from './assets';
import { fallMs } from './fall';
import { forestMaterial, geometryOf, oldPines } from './Forest';

const h = (x: number, z: number) => world.heightAt(x, z);

// --------------------------------------------------------------------------
// Chips

const MOST = 160;
const COLORS = {
  chop: ['#c9a26a', '#a87f4c', '#6b5138'],
  mine: ['#8c8a86', '#6d6c6a', '#b0643a'],
  forge: ['#ffd27a', '#ff9a3a', '#fff0c0'],
  build: ['#c9a26a', '#8a6a45', '#a87f4c'],
  brew: ['#7fe0a0', '#4fae78', '#c8f5d4'],
};
interface Chip {
  at: THREE.Vector3;
  going: THREE.Vector3;
  spin: THREE.Vector3;
  size: number;
  born: number;
  life: number;
  floor: number;
}

function Chips() {
  const pool = useMemo(() => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.5, 0.7), new THREE.MeshBasicMaterial(), MOST);
    const chips: (Chip | null)[] = Array.from({ length: MOST }, () => null);
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MOST; i++) {
      mesh.setMatrixAt(i, none);
      mesh.setColorAt(i, new THREE.Color('#fff'));
    }
    return { mesh, chips, none, next: 0, busy: false, o: new THREE.Object3D(), color: new THREE.Color() };
  }, []);
  useEffect(
    () =>
      onGameEvent((e: GameEvent) => {
        if (e.type !== 'blow' && !(e.type === 'felled' && !e.wood)) return;
        const kind = e.type === 'blow' ? e.kind : 'mine';
        const p = controller.pos;
        const dx = p.x - e.at.x;
        const dz = p.z - e.at.z;
        const far = Math.hypot(dx, dz) || 1;
        // From the side the tool comes in on. At the forge and on a building it is right in front of the hero.
        const hand = kind === 'forge' || kind === 'build' || kind === 'brew';
        const at = hand ? { x: p.x + Math.sin(controller.yaw) * 0.85, z: p.z + Math.cos(controller.yaw) * 0.85 } : { x: e.at.x + (dx / far) * 0.55, z: e.at.z + (dz / far) * 0.55 };
        const y = h(at.x, at.z) + (kind === 'mine' ? 0.7 : 0.95);
        const many = e.type === 'felled' ? 26 : kind === 'forge' ? 16 : 9;
        for (let i = 0; i < many; i++) {
          const k = pool.next++ % MOST;
          const out = (Math.random() - 0.5) * 2.4;
          const speed = 1.2 + Math.random() * 2.2;
          const [ux, uz] = hand ? [Math.cos(out * 2.6), Math.sin(out * 2.6)] : [(dx / far) * Math.cos(out) - (dz / far) * Math.sin(out), (dx / far) * Math.sin(out) + (dz / far) * Math.cos(out)];
          pool.chips[k] = {
            at: new THREE.Vector3(at.x, y, at.z),
            going: new THREE.Vector3(ux * speed, 1.6 + Math.random() * 2.4, uz * speed),
            spin: new THREE.Vector3(Math.random() * 14, Math.random() * 14, Math.random() * 14),
            size: kind === 'forge' || kind === 'brew' ? 0.02 + Math.random() * 0.025 : (e.type === 'felled' ? 0.09 : 0.05) + Math.random() * 0.07,
            born: performance.now(),
            life: kind === 'forge' || kind === 'brew' ? 450 : 1100 + Math.random() * 600,
            floor: h(at.x, at.z) + 0.03,
          };
          pool.mesh.setColorAt(k, pool.color.set(COLORS[kind][i % 3]).multiplyScalar(kind === 'forge' || kind === 'brew' ? 1 : 0.55));
        }
        pool.mesh.instanceColor!.needsUpdate = true;
        pool.busy = true;
      }),
    [pool],
  );
  useFrame((_, dt) => {
    if (!pool.busy) return;
    const { mesh, chips, none, o } = pool;
    const now = performance.now();
    pool.busy = false;
    chips.forEach((c, i) => {
      if (!c) return;
      const t = (now - c.born) / c.life;
      if (t >= 1) {
        chips[i] = null;
        mesh.setMatrixAt(i, none);
        pool.busy = true;
        return;
      }
      pool.busy = true;
      c.going.y -= 9.8 * dt;
      c.at.addScaledVector(c.going, dt);
      if (c.at.y < c.floor) {
        c.at.y = c.floor;
        c.going.set(c.going.x * 0.5, -c.going.y * 0.25, c.going.z * 0.5);
        c.spin.multiplyScalar(0.4);
      }
      o.position.copy(c.at);
      o.rotation.set((c.spin.x * (now - c.born)) / 1000, (c.spin.y * (now - c.born)) / 1000, 0);
      o.scale.setScalar(c.size * Math.min(1, (1 - t) * 4));
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={pool.mesh} />;
}

// --------------------------------------------------------------------------
// Falling trees

/** How long a tree lies there once it is down, in milliseconds. */
const LIES_MS = 1500;

interface Falling {
  mesh: THREE.Mesh;
  old: boolean;
  from: THREE.Quaternion;
  axis: THREE.Vector3;
  at: number;
}

function FallingTrees() {
  const group = useRef<THREE.Group>(null);
  const young = useGltf('forest/young_pine.glb');
  const falling = useRef<Falling[]>([]);
  const looks = useMemo(() => forestMaterial(), []);
  useEffect(
    () =>
      onGameEvent((e) => {
        if (e.type !== 'felled' || !e.wood || !group.current) return;
        const old = e.treeIndex !== undefined;
        const mesh = new THREE.Mesh(old ? oldPines.geometry(e.treeIndex!) : geometryOf(young), looks);
        if (old) oldPines.matrix(e.treeIndex!).decompose(mesh.position, mesh.quaternion, mesh.scale);
        else {
          mesh.position.set(e.at.x, h(e.at.x, e.at.z), e.at.z);
          mesh.rotation.y = nodeTurn(e.at.x, e.at.z);
        }
        mesh.castShadow = true;
        mesh.raycast = () => {};
        const away = Math.atan2(e.at.x - e.from.x, e.at.z - e.from.z) + (Math.random() - 0.5) * 0.5;
        // Tips over the way it was pushed
        const axis = new THREE.Vector3(Math.cos(away), 0, -Math.sin(away));
        group.current.add(mesh);
        falling.current.push({ mesh, old, from: mesh.quaternion.clone(), axis, at: performance.now() });
      }),
    [young, looks],
  );
  const q = useMemo(() => new THREE.Quaternion(), []);
  useFrame((_, dt) => {
    falling.current = falling.current.filter((f) => {
      const t = (performance.now() - f.at) / fallMs(f.old);
      // Slow to go, then all at once, with a bounce at the end
      const down = t < 1 ? t ** 3 : 1 - 0.035 * Math.abs(Math.sin((t - 1) * 9)) * Math.exp(-(t - 1) * 5);
      f.mesh.quaternion.copy(f.from).premultiply(q.setFromAxisAngle(f.axis, down * 1.52));
      const lain = performance.now() - f.at - fallMs(f.old) - LIES_MS;
      if (lain > 0) f.mesh.position.y -= dt * 0.9;
      if (lain < 1400) return true;
      group.current?.remove(f.mesh);
      return false;
    });
  });
  return <group ref={group} />;
}

/** Which way each young tree and rock is turned, so that no two look the same. */
export const nodeTurn = (x: number, z: number) => ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * Math.PI * 2;

// --------------------------------------------------------------------------
// Heartwood

/** Sap comes down each tree in this many runs, of this many drops. */
const RUNS = 7;
const DROPS = 6;

/** A soft round light. */
function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,150,40,0.55)');
  fade.addColorStop(0.4, 'rgba(255,130,30,0.2)');
  fade.addColorStop(1, 'rgba(255,120,20,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Where sap lies on the bark of one kind of pine, found by feeling for the trunk from outside, in the tree's own space. */
function onBark(geometry: THREE.BufferGeometry): THREE.Matrix4[] {
  const trunk = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const o = new THREE.Object3D();
  const out: THREE.Matrix4[] = [];
  for (let run = 0; run < RUNS; run++) {
    const turn = (run / RUNS) * Math.PI * 2;
    const side = new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn));
    for (let d = 0; d < DROPS; d++) {
      const y = 0.9 + (run % 3) * 0.45 + d * 0.21;
      // From nearby, below the branches
      ray.set(side.clone().multiplyScalar(1.6).setY(y), side.clone().negate());
      const hit = ray.intersectObject(trunk)[0];
      if (!hit) continue;
      o.position.copy(hit.point);
      o.rotation.set(0, turn, 0);
      const thin = 0.45 + (d / DROPS) * 0.55;
      o.scale.set(0.055 * thin, 0.15, 0.05 * thin);
      o.updateMatrix();
      out.push(o.matrix.clone());
    }
  }
  return out;
}

/** Amber runs down the bark of the pines worth felling, and shines a little. */
function Sap() {
  const drops = useMemo(() => {
    const trees = game.world.trees.flatMap((t, i) => (t.heart ? [i] : []));
    const EACH = RUNS * DROPS;
    const look = new THREE.MeshBasicMaterial();
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 5), look, trees.length * EACH);
    const known = new Map<THREE.BufferGeometry, THREE.Matrix4[]>();
    const halos = new THREE.Group();
    const halo = new THREE.SpriteMaterial({ map: haloTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const m = new THREE.Matrix4();
    (mesh.instanceMatrix.array as Float32Array).fill(0);
    trees.forEach((i, k) => {
      const geometry = oldPines.geometry(i);
      if (!known.has(geometry)) known.set(geometry, onBark(geometry));
      const at = known.get(geometry)!;
      at.forEach((drop, d) => mesh.setMatrixAt(k * EACH + d, m.multiplyMatrices(oldPines.matrix(i), drop)));
      const glow = new THREE.Sprite(halo);
      glow.position.set(0, 1.8, 0).applyMatrix4(oldPines.matrix(i));
      glow.scale.set(4.5, 5.5, 1);
      glow.raycast = () => {};
      halos.add(glow);
    });
    mesh.computeBoundingSphere();
    mesh.raycast = () => {};
    return { mesh, look, halos, halo, trees, EACH, home: (mesh.instanceMatrix.array as Float32Array).slice(), key: '' };
  }, []);
  useFrame(({ clock }) => {
    const breath = Math.sin(clock.elapsedTime * 1.4);
    drops.look.color.setRGB(0.95, 0.28, 0.02).multiplyScalar(0.85 + 0.15 * breath);
    drops.halo.opacity = 0.75 + 0.2 * breath;
    const felled = gameStore.get()?.felledTrees ?? {};
    const key = drops.trees.filter((i) => felled[i]).join();
    if (key === drops.key) return;
    drops.key = key;
    const array = drops.mesh.instanceMatrix.array as Float32Array;
    drops.trees.forEach((i, k) => {
      drops.halos.children[k].visible = !felled[i];
      const from = k * drops.EACH * 16;
      const to = from + drops.EACH * 16;
      if (felled[i]) array.fill(0, from, to);
      else array.set(drops.home.subarray(from, to), from);
    });
    drops.mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <primitive object={drops.mesh} />
      <primitive object={drops.halos} />
    </>
  );
}

export const Work = () => (
  <>
    <Chips />
    <FallingTrees />
    <Sap />
  </>
);
