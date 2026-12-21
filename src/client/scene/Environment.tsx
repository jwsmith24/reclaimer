import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry32 } from '../../core/world';
import { controller } from '../controller';
import { config, useGame, world } from '../store';
import { clickable, COLORS } from './common';

const h = (x: number, z: number) => world.heightAt(x, z);

// --------------------------------------------------------------------------
// Decorative forest, instanced

function useInstances(ref: React.RefObject<THREE.InstancedMesh | null>, matrices: THREE.Matrix4[]) {
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    matrices.forEach((mat, i) => m.setMatrixAt(i, mat));
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [ref, matrices]);
}

const GHOST_MAX = 32;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

function Forest() {
  const trunk = useRef<THREE.InstancedMesh>(null);
  const low = useRef<THREE.InstancedMesh>(null);
  const high = useRef<THREE.InstancedMesh>(null);
  const { trunks, lows, highs, colors } = useMemo(() => {
    const trunks: THREE.Matrix4[] = [];
    const lows: THREE.Matrix4[] = [];
    const highs: THREE.Matrix4[] = [];
    const colors: THREE.Color[] = [];
    const rand = mulberry32(5);
    const q = new THREE.Quaternion();
    for (const t of world.trees) {
      const y = h(t.x, t.z);
      const s = t.scale * (t.border ? 1.25 : 1);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
      trunks.push(new THREE.Matrix4().compose(new THREE.Vector3(t.x, y + 1.6 * s, t.z), q, new THREE.Vector3(s, s, s)));
      lows.push(new THREE.Matrix4().compose(new THREE.Vector3(t.x, y + 4.6 * s, t.z), q, new THREE.Vector3(s, s, s)));
      highs.push(new THREE.Matrix4().compose(new THREE.Vector3(t.x, y + 6.5 * s, t.z), q, new THREE.Vector3(s, s, s)));
      colors.push(new THREE.Color(COLORS.pine).lerp(new THREE.Color('#24452a'), rand()));
    }
    return { trunks, lows, highs, colors };
  }, []);
  useInstances(trunk, trunks);
  useInstances(low, lows);
  useInstances(high, highs);
  useLayoutEffect(() => {
    colors.forEach((c, i) => {
      low.current?.setColorAt(i, c);
      high.current?.setColorAt(i, c);
    });
    if (low.current?.instanceColor) low.current.instanceColor.needsUpdate = true;
    if (high.current?.instanceColor) high.current.instanceColor.needsUpdate = true;
  }, [colors]);
  // Canopies between the camera and the player swap into see-through ghosts.
  const ghostLow = useRef<THREE.InstancedMesh>(null);
  const ghostHigh = useRef<THREE.InstancedMesh>(null);
  const ghostTrunk = useRef<THREE.InstancedMesh>(null);
  const hidden = useRef<number[]>([]);
  useLayoutEffect(() => {
    if (ghostLow.current) ghostLow.current.count = 0;
    if (ghostHigh.current) ghostHigh.current.count = 0;
    if (ghostTrunk.current) ghostTrunk.current.count = 0;
  }, []);
  useFrame(({ camera }) => {
    const L = low.current;
    const H = high.current;
    const gL = ghostLow.current;
    const gH = ghostHigh.current;
    const T = trunk.current;
    const gT = ghostTrunk.current;
    if (!L || !H || !gL || !gH || !T || !gT) return;
    const { x: px, z: pz } = controller.pos;
    const cx = camera.position.x;
    const cz = camera.position.z;
    const dx = px - cx;
    const dz = pz - cz;
    const len2 = dx * dx + dz * dz;
    const next: number[] = [];
    if (len2 > 0.01) {
      world.trees.forEach((t, i) => {
        if (next.length >= GHOST_MAX) return;
        const u = ((t.x - cx) * dx + (t.z - cz) * dz) / len2;
        if (u < -0.15 || u > 1.08) return;
        const d = Math.hypot(cx + dx * u - t.x, cz + dz * u - t.z);
        if (d < 1.9 * t.scale * (t.border ? 1.25 : 1) + 0.5) next.push(i);
      });
    }
    const prev = hidden.current;
    if (prev.length === next.length && prev.every((v, i) => v === next[i])) return;
    for (const i of prev) {
      L.setMatrixAt(i, lows[i]);
      H.setMatrixAt(i, highs[i]);
      T.setMatrixAt(i, trunks[i]);
    }
    next.forEach((i, k) => {
      L.setMatrixAt(i, ZERO);
      H.setMatrixAt(i, ZERO);
      T.setMatrixAt(i, ZERO);
      gL.setMatrixAt(k, lows[i]);
      gH.setMatrixAt(k, highs[i]);
      gT.setMatrixAt(k, trunks[i]);
    });
    gL.count = gH.count = gT.count = next.length;
    for (const m of [L, H, T, gL, gH, gT]) m.instanceMatrix.needsUpdate = true;
    hidden.current = next;
  });
  const n = world.trees.length;
  return (
    <group>
      <instancedMesh ref={ghostLow} args={[undefined, undefined, GHOST_MAX]} frustumCulled={false}>
        <coneGeometry args={[1.9, 3.6, 7]} />
        <meshLambertMaterial color={COLORS.pine} transparent opacity={0.22} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={ghostHigh} args={[undefined, undefined, GHOST_MAX]} frustumCulled={false}>
        <coneGeometry args={[1.3, 2.8, 7]} />
        <meshLambertMaterial color={COLORS.pine} transparent opacity={0.22} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={ghostTrunk} args={[undefined, undefined, GHOST_MAX]} frustumCulled={false}>
        <cylinderGeometry args={[0.22, 0.35, 3.2, 6]} />
        <meshLambertMaterial color={COLORS.wood} transparent opacity={0.22} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={trunk} args={[undefined, undefined, n]} castShadow>
        <cylinderGeometry args={[0.22, 0.35, 3.2, 6]} />
        <meshLambertMaterial color={COLORS.wood} />
      </instancedMesh>
      <instancedMesh ref={low} args={[undefined, undefined, n]} castShadow>
        <coneGeometry args={[1.9, 3.6, 7]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <instancedMesh ref={high} args={[undefined, undefined, n]} castShadow>
        <coneGeometry args={[1.3, 2.8, 7]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
    </group>
  );
}

// --------------------------------------------------------------------------
// Palisade: rows of sharpened logs, some broken, around the outpost

function Palisade() {
  const logs = useRef<THREE.InstancedMesh>(null);
  const tips = useRef<THREE.InstancedMesh>(null);
  const { logM, tipM } = useMemo(() => {
    const rand = mulberry32(11);
    const logM: THREE.Matrix4[] = [];
    const tipM: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    for (const b of world.palisade) {
      const alongX = b.maxX - b.minX > b.maxZ - b.minZ;
      const len = alongX ? b.maxX - b.minX : b.maxZ - b.minZ;
      const count = Math.floor(len / 0.55);
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const x = alongX ? b.minX + t * len : (b.minX + b.maxX) / 2;
        const z = alongX ? (b.minZ + b.maxZ) / 2 : b.minZ + t * len;
        const broken = rand() < 0.12;
        const height = broken ? 1.2 + rand() * 0.8 : 3 + rand() * 0.7;
        e.set((rand() - 0.5) * 0.08, 0, (rand() - 0.5) * 0.08);
        q.setFromEuler(e);
        const y = h(x, z);
        logM.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y + height / 2, z), q, new THREE.Vector3(1, height, 1)));
        if (!broken) tipM.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y + height + 0.3, z), q, new THREE.Vector3(1, 1, 1)));
      }
    }
    return { logM, tipM };
  }, []);
  useInstances(logs, logM);
  useInstances(tips, tipM);
  const g = config.zone.outpost.gateHalfWidth;
  return (
    <group>
      <instancedMesh ref={logs} args={[undefined, undefined, logM.length]} castShadow receiveShadow>
        <cylinderGeometry args={[0.28, 0.3, 1, 6]} />
        <meshLambertMaterial color={COLORS.wood} />
      </instancedMesh>
      <instancedMesh ref={tips} args={[undefined, undefined, tipM.length]} castShadow>
        <coneGeometry args={[0.28, 0.6, 6]} />
        <meshLambertMaterial color={COLORS.woodLight} />
      </instancedMesh>
      {/* Gate posts and lintel */}
      {[-g - 0.3, g + 0.3].map((x) => (
        <mesh key={x} position={[x, 2.4, 0]} castShadow>
          <cylinderGeometry args={[0.45, 0.5, 4.8, 8]} />
          <meshLambertMaterial color="#5a3d22" />
        </mesh>
      ))}
      <mesh position={[0, 4.6, 0]} castShadow>
        <boxGeometry args={[g * 2 + 1.6, 0.5, 0.6]} />
        <meshLambertMaterial color="#5a3d22" />
      </mesh>
      {/* A charter banner over the gate */}
      <mesh position={[0, 3.7, 0.35]}>
        <planeGeometry args={[1.6, 1.4]} />
        <meshLambertMaterial color="#8c2f2a" side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

// --------------------------------------------------------------------------
// Outpost structures. Each one is clickable to interact.

function Campfire({ id, x, z }: { id: string; x: number; z: number }) {
  const light = useRef<THREE.PointLight>(null);
  const flame = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const f = 1 + Math.sin(t * 13) * 0.08 + Math.sin(t * 7.3) * 0.08;
    if (light.current) light.current.intensity = 25 * f;
    if (flame.current) flame.current.scale.set(1, f, 1);
  });
  return (
    <group position={[x, h(x, z), z]} {...clickable(id, 'interact')}>
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh key={i} position={[Math.sin(i * 1.26) * 0.75, 0.15, Math.cos(i * 1.26) * 0.75]}>
          <dodecahedronGeometry args={[0.28]} />
          <meshLambertMaterial color={COLORS.stone} />
        </mesh>
      ))}
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[0, 0.2, 0]} rotation={[Math.PI / 2.4, i * 2.1, 0]}>
          <cylinderGeometry args={[0.1, 0.1, 1.2, 5]} />
          <meshLambertMaterial color="#4a3020" />
        </mesh>
      ))}
      <mesh ref={flame} position={[0, 0.7, 0]}>
        <coneGeometry args={[0.38, 1.1, 7]} />
        <meshBasicMaterial color="#ffb347" transparent opacity={0.9} />
      </mesh>
      <pointLight ref={light} position={[0, 1.5, 0]} color="#ff9a40" distance={16} decay={1.6} />
    </group>
  );
}

function Stash({ id, x, z }: { id: string; x: number; z: number }) {
  return (
    <group position={[x, h(x, z), z]} rotation={[0, 0.3, 0]} {...clickable(id, 'interact')}>
      <mesh position={[0, 0.45, 0]} castShadow>
        <boxGeometry args={[1.5, 0.9, 1]} />
        <meshLambertMaterial color="#6e4a26" />
      </mesh>
      <mesh position={[0, 0.98, 0]} castShadow>
        <boxGeometry args={[1.55, 0.2, 1.05]} />
        <meshLambertMaterial color="#5a3b1e" />
      </mesh>
      {[-0.5, 0.5].map((dx) => (
        <mesh key={dx} position={[dx, 0.55, 0]}>
          <boxGeometry args={[0.1, 1.0, 1.08]} />
          <meshLambertMaterial color="#9a9a9a" />
        </mesh>
      ))}
      <mesh position={[0, 0.7, 0.53]}>
        <boxGeometry args={[0.22, 0.25, 0.05]} />
        <meshLambertMaterial color="#c9a43c" />
      </mesh>
    </group>
  );
}

function RumorBoard({ id, x, z }: { id: string; x: number; z: number }) {
  const count = useGame((s) => s.rumors.length);
  return (
    <group position={[x, h(x, z), z]} rotation={[0, Math.PI + 0.4, 0]} {...clickable(id, 'interact')}>
      {[-0.9, 0.9].map((dx) => (
        <mesh key={dx} position={[dx, 1.1, 0]} castShadow>
          <cylinderGeometry args={[0.1, 0.12, 2.2, 6]} />
          <meshLambertMaterial color="#4f3620" />
        </mesh>
      ))}
      <mesh position={[0, 1.55, 0]} castShadow>
        <boxGeometry args={[2.1, 1.2, 0.12]} />
        <meshLambertMaterial color="#8a6a42" />
      </mesh>
      {Array.from({ length: Math.min(count, 6) }, (_, i) => (
        <mesh key={i} position={[-0.65 + (i % 3) * 0.65, 1.8 - Math.floor(i / 3) * 0.5, -0.07]} rotation={[0, Math.PI, (i % 2 ? 0.08 : -0.06)]}>
          <planeGeometry args={[0.45, 0.38]} />
          <meshLambertMaterial color="#efe3c2" side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

function LumberYard() {
  const planks = useGame((s) => Math.min(10, s.stash.plank));
  const busy = useGame((s) => s.buildings.lumberYard.queue.length > 0);
  const blade = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (blade.current && busy) blade.current.rotation.z += dt * 8;
  });
  return (
    <group>
      {[[-2.2, -1.6], [2.2, -1.6], [-2.2, 1.6], [2.2, 1.6]].map(([px, pz]) => (
        <mesh key={`${px},${pz}`} position={[px, 1.4, pz]} castShadow>
          <cylinderGeometry args={[0.15, 0.17, 2.8, 6]} />
          <meshLambertMaterial color="#5a3d22" />
        </mesh>
      ))}
      <mesh position={[0, 3, 0]} rotation={[0.12, 0, 0]} castShadow>
        <boxGeometry args={[5, 0.2, 4]} />
        <meshLambertMaterial color="#7a5530" />
      </mesh>
      {/* Saw bench */}
      <mesh position={[0, 0.6, 0]} castShadow>
        <boxGeometry args={[2.4, 0.3, 0.8]} />
        <meshLambertMaterial color="#8a6238" />
      </mesh>
      <mesh ref={blade} position={[0, 0.95, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.45, 0.45, 0.04, 16]} />
        <meshLambertMaterial color="#b8b8b8" />
      </mesh>
      {/* Log pile */}
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[-3.6, 0.3 + i * 0.5, 0.4 * i - 0.5]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.25, 0.25, 2, 7]} />
          <meshLambertMaterial color={COLORS.wood} />
        </mesh>
      ))}
      {/* Planks stack up as they come off the saw */}
      {Array.from({ length: planks }, (_, i) => (
        <mesh key={i} position={[3.4, 0.08 + i * 0.12, 0]} castShadow>
          <boxGeometry args={[0.5, 0.1, 2]} />
          <meshLambertMaterial color="#c49a63" />
        </mesh>
      ))}
    </group>
  );
}

function Forge() {
  const working = useGame((s) => s.buildings.forge.queue.length > 0 || s.buildings.forge.ready > 0);
  const glow = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    if (glow.current) glow.current.intensity = working ? 18 + Math.sin(clock.elapsedTime * 9) * 4 : 4;
  });
  return (
    <group>
      <mesh position={[0, 0.6, -0.8]} castShadow receiveShadow>
        <boxGeometry args={[3, 1.2, 2]} />
        <meshLambertMaterial color="#6f6a62" />
      </mesh>
      <mesh position={[-1, 2.4, -1.3]} castShadow>
        <boxGeometry args={[0.9, 3.6, 0.9]} />
        <meshLambertMaterial color="#5f5a53" />
      </mesh>
      <mesh position={[0, 1.25, -0.6]}>
        <boxGeometry args={[1.2, 0.12, 0.9]} />
        <meshBasicMaterial color={working ? '#ff7a2a' : '#3a2a22'} />
      </mesh>
      <pointLight ref={glow} position={[0, 1.8, -0.3]} color="#ff7a30" distance={10} decay={1.6} />
      {/* Anvil */}
      <mesh position={[1.6, 0.35, 1.2]} castShadow>
        <boxGeometry args={[0.5, 0.7, 0.4]} />
        <meshLambertMaterial color="#3d3d42" />
      </mesh>
      <mesh position={[1.6, 0.8, 1.2]} castShadow>
        <boxGeometry args={[1, 0.25, 0.45]} />
        <meshLambertMaterial color="#4a4a52" />
      </mesh>
    </group>
  );
}

function Plot({ id, building, x, z }: { id: string; building: 'lumberYard' | 'forge'; x: number; z: number }) {
  const built = useGame((s) => s.buildings[building].built);
  return (
    <group position={[x, h(x, z), z]} {...clickable(id, 'interact')}>
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[8, 7]} />
        <meshLambertMaterial color={built ? '#6a5a42' : '#5e4c34'} />
      </mesh>
      {!built && (
        <>
          {[[-4, -3.5], [4, -3.5], [-4, 3.5], [4, 3.5]].map(([px, pz]) => (
            <mesh key={`${px},${pz}`} position={[px, 0.5, pz]}>
              <cylinderGeometry args={[0.08, 0.08, 1, 5]} />
              <meshLambertMaterial color="#c9b48a" />
            </mesh>
          ))}
          <mesh position={[0, 0.9, 3.3]} castShadow>
            <boxGeometry args={[1.4, 0.8, 0.1]} />
            <meshLambertMaterial color="#9a7a4a" />
          </mesh>
          <mesh position={[0, 0.4, 3.3]}>
            <cylinderGeometry args={[0.06, 0.06, 0.8, 5]} />
            <meshLambertMaterial color="#5a3d22" />
          </mesh>
          {/* Old foundation stones */}
          {[-2, -0.5, 1.5, 2.6].map((px, i) => (
            <mesh key={px} position={[px, 0.2, -1.5 + i * 0.6]}>
              <boxGeometry args={[0.9, 0.4, 0.6]} />
              <meshLambertMaterial color={COLORS.stone} />
            </mesh>
          ))}
        </>
      )}
      {built && building === 'lumberYard' && <LumberYard />}
      {built && building === 'forge' && <Forge />}
    </group>
  );
}

function OutpostDressing() {
  // Ruins: broken walls, an old tent, crates.
  return (
    <group>
      {[
        [-20, -8, 4, 0.3],
        [-21, -14, 0.6, 6],
        [19, -40, 5, 0.4],
        [21, -10, 0.5, 4],
      ].map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, h(x, z) + 0.6, z]} castShadow receiveShadow>
          <boxGeometry args={[w + 0.4, 1.2 + (i % 2) * 0.6, d + 0.4]} />
          <meshLambertMaterial color={COLORS.stone} />
        </mesh>
      ))}
      <group position={[16, 0, -16]} rotation={[0, -0.6, 0]}>
        <mesh position={[0, 1.2, 0]} castShadow>
          <coneGeometry args={[2.2, 2.4, 4]} />
          <meshLambertMaterial color="#b8a67e" />
        </mesh>
      </group>
      {[
        [-5, -31],
        [-4.2, -32.2],
        [5.5, -26],
      ].map(([x, z], i) => (
        <mesh key={i} position={[x, h(x, z) + 0.4, z]} rotation={[0, i, 0]} castShadow>
          <boxGeometry args={[0.8, 0.8, 0.8]} />
          <meshLambertMaterial color="#8a6a40" />
        </mesh>
      ))}
    </group>
  );
}

function Outpost() {
  return (
    <group>
      <Palisade />
      <OutpostDressing />
      {config.zone.structures.map((s) => {
        if (s.structure === 'campfire') return <Campfire key={s.id} id={s.id} x={s.x} z={s.z} />;
        if (s.structure === 'stash') return <Stash key={s.id} id={s.id} x={s.x} z={s.z} />;
        if (s.structure === 'board') return <RumorBoard key={s.id} id={s.id} x={s.x} z={s.z} />;
        if (s.structure === 'plot' && s.plot) return <Plot key={s.id} id={s.id} building={s.plot} x={s.x} z={s.z} />;
        return null;
      })}
    </group>
  );
}

// --------------------------------------------------------------------------
// The abandoned mine camp and the ridge beyond it

function MineCamp() {
  const c = config.zone.camp;
  const tents: [number, number, number][] = [
    [c.x - 10, c.z - 4, 0.4],
    [c.x - 6, c.z + 8, -0.3],
    [c.x + 9, c.z - 8, 1.1],
  ];
  const ogreDefeated = useGame((s) => s.flags.ogreDefeated);
  const r = config.zone.ridge;
  return (
    <group>
      {tents.map(([x, z, rot], i) => (
        <group key={i} position={[x, h(x, z), z]} rotation={[0, rot, 0.15 * (i - 1)]}>
          <mesh position={[0, 1, 0]} castShadow>
            <coneGeometry args={[1.8, 2, 4, 1, true]} />
            <meshLambertMaterial color="#8f8268" side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
      {/* Mine entrance cut into a cliff on the north edge */}
      <group position={[c.x - 4, h(c.x - 4, 150), 151]}>
        {[-5, -2.5, 0, 2.5, 5].map((dx, i) => (
          <mesh key={dx} position={[dx, 2 + (i % 2), 1]} castShadow>
            <dodecahedronGeometry args={[2.6 + (i % 3) * 0.5]} />
            <meshLambertMaterial color="#6d675e" />
          </mesh>
        ))}
        <mesh position={[0, 1.4, -1.2]}>
          <boxGeometry args={[2.4, 2.8, 0.5]} />
          <meshBasicMaterial color="#120e0b" />
        </mesh>
        {[-1.3, 1.3].map((dx) => (
          <mesh key={dx} position={[dx, 1.5, -1.5]}>
            <boxGeometry args={[0.25, 3, 0.25]} />
            <meshLambertMaterial color="#5a3d22" />
          </mesh>
        ))}
        <mesh position={[0, 3.05, -1.5]}>
          <boxGeometry args={[3, 0.25, 0.3]} />
          <meshLambertMaterial color="#5a3d22" />
        </mesh>
      </group>
      {/* Overturned cart and scattered crates */}
      <mesh position={[c.x + 2, h(c.x + 2, c.z - 10) + 0.5, c.z - 10]} rotation={[0.3, 0.8, 1.2]} castShadow>
        <boxGeometry args={[1.6, 0.9, 1.1]} />
        <meshLambertMaterial color="#5c4228" />
      </mesh>
      {[
        [c.x - 2, c.z + 4],
        [c.x + 12, c.z + 2],
        [c.x - 12, c.z + 2],
      ].map(([x, z], i) => (
        <mesh key={i} position={[x, h(x, z) + 0.35, z]} rotation={[0, i * 0.7, 0]} castShadow>
          <boxGeometry args={[0.7, 0.7, 0.7]} />
          <meshLambertMaterial color="#7a5a34" />
        </mesh>
      ))}
      {/* Rockfall at the ridge pass */}
      {[[-3, 2], [0, 4], [3, 1], [5, 5], [-1, 7], [2, 8]].map(([dx, dz], i) => (
        <mesh key={i} position={[r.x + dx, h(r.x + dx, r.z + dz) + 1, r.z + dz]} castShadow>
          <dodecahedronGeometry args={[1.6 + (i % 3) * 0.6]} />
          <meshLambertMaterial color="#77716a" />
        </mesh>
      ))}
      {ogreDefeated && (
        <group position={[r.x - 4, h(r.x - 4, r.z - 3), r.z - 3]} rotation={[0, -0.7, 0]}>
          <mesh position={[0, 1, 0]}>
            <cylinderGeometry args={[0.08, 0.08, 2, 5]} />
            <meshLambertMaterial color="#5a3d22" />
          </mesh>
          <mesh position={[0, 1.8, 0]}>
            <boxGeometry args={[1.4, 0.35, 0.08]} />
            <meshLambertMaterial color="#b08a52" />
          </mesh>
          <pointLight position={[0, 2.2, 0.4]} color="#ffd27a" intensity={8} distance={8} />
        </group>
      )}
    </group>
  );
}

export function Environment() {
  return (
    <group>
      <Forest />
      <Outpost />
      <MineCamp />
    </group>
  );
}
