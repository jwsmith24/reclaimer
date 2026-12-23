// Thornwood itself: our own Blender-built trees, rocks and undergrowth (see art/forest.py),
// drawn instanced, plus the weather over it.
import { createContext, useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeElements, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry32 } from '../../core/world';
import { controller, wasClick } from '../controller';
import { config, gameStore, sendIntent, setUi, uiStore, world } from '../store';
import { entityClickAt, MIST_END, view } from './common';
import { isHigh } from '../graphics';
import { bakedParts, useGltf } from './assets';
import { dress } from './surfaces';

const h = (x: number, z: number) => world.heightAt(x, z);
const model = (name: string) => `forest/${name}.glb`;

/** Shared clock for the wind, in seconds. */
const wind = { value: 0 };

/** Where the hero is, as the camera sees it, and how high the ground is there. */
const hero = { at: { value: new THREE.Vector3(0, 0, -1) }, ground: { value: 0 } };

/** Keeps track of the hero for everything with a window in it. */
export function HeroInView() {
  useFrame(({ camera }) => {
    const { x, z } = controller.pos;
    hero.ground.value = world.heightAt(x, z);
    hero.at.value.set(x, hero.ground.value + 1, z).applyMatrix4(camera.matrixWorldInverse);
  });
  return null;
}

/** Models in here stay solid, and open up around the hero wherever they come between them and the camera. */
export const Windowed = createContext(false);

/**
 * What a shader needs to open such a window: `grain` softens its edge. Things below the knee stay, as they hide nothing.
 */
const WINDOW = `
  vec3 seenAt = -vViewPosition;
  float along = dot(seenAt, uHero) / dot(uHero, uHero);
  float gap = distance(seenAt, uHero * along);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float above = cameraPosition.y + dot(seenAt, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) - uGround;
  if (along < 0.93 && above > 0.7 && gap < 0.9 + 0.7 * grain) discard;
  // Whatever the camera is right up against
  if (length(seenAt) < 0.5 + 0.7 * grain) discard;`;

/**
 * Vertex-colored material for the forest models. Needles are single triangles with normals
 * that point out of the crown; the usual flip for back faces would turn half of them black.
 * `sway` bends the model in the wind, more the higher up a vertex is. `dressed` is for models that say what they are
 * made of: see `isDressed`.
 */
export function forestMaterial(sway = 0, windowed = false, dressed = false): THREE.MeshLambertMaterial | THREE.MeshStandardMaterial {
  const shiny = dressed && isHigh();
  const m = new (shiny ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial)({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    if (dressed) dress(s, shiny);
    s.uniforms.uWind = wind;
    s.fragmentShader = s.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'),
    );
    if (windowed) {
      s.uniforms.uHero = hero.at;
      s.uniforms.uGround = hero.ground;
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uHero;\nuniform float uGround;')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>${WINDOW}`);
    }
    if (!sway) return;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float phase = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.23;
      #else
        float phase = modelMatrix[3].x * 0.31 + modelMatrix[3].z * 0.23;
      #endif
      float bend = ${sway.toFixed(5)} * position.y * position.y;
      transformed.x += bend * (sin(uWind * 0.9 + phase) + 0.35 * sin(uWind * 2.3 + phase * 3.0 + position.y));
      transformed.z += bend * 0.6 * sin(uWind * 0.7 + phase * 1.7);`,
    );
  };
  m.customProgramCacheKey = () => `forest-${sway}-${windowed}-${dressed}`;
  return m;
}

/** Whether a model has textures to wear, which those from art/outpost.py do. */
export const isDressed = (g: THREE.BufferGeometry) => 'uv1' in g.attributes;

const baked = new WeakMap<THREE.Object3D, THREE.BufferGeometry>();

/** A model's shape. Everything that shows the model shares the one copy, so never change it. */
export function geometryOf({ scene }: { scene: THREE.Object3D }): THREE.BufferGeometry {
  let geometry = baked.get(scene);
  if (!geometry) baked.set(scene, (geometry = bakedParts(scene)[0].geometry));
  return geometry;
}

type OwnModelProps = { name: string; scale?: number; sway?: number } & Omit<ThreeElements['mesh'], 'scale'>;

/** One of our own models placed in the world, with its own material so hover glow stays per entity. */
export function OwnModel({ path, scale = 1, sway = 0, ...props }: Omit<OwnModelProps, 'name'> & { path: string }) {
  const gltf = useGltf(path);
  const windowed = useContext(Windowed);
  const { geometry, material } = useMemo(() => {
    const geometry = geometryOf(gltf);
    return { geometry, material: forestMaterial(sway, windowed, isDressed(geometry)) };
  }, [gltf, sway, windowed]);
  return <mesh geometry={geometry} material={material} scale={scale} castShadow receiveShadow {...props} />;
}

export const ForestModel = ({ name, ...props }: OwnModelProps) => <OwnModel path={model(name)} {...props} />;

// --------------------------------------------------------------------------
// The old pines

const PINES = ['old_pine_a', 'old_pine_b', 'old_pine_c', 'dead_pine'];
/** Which pine each tree is: mostly living, about one in seven a dead snag. */
const PINE_MIX = [0, 1, 2, 0, 1, 2, 3];
/** Full detail this close to the player; a few hundred triangles beyond. */
const NEAR = 36;
const GHOST_MAX = 32;
const PINE_SWAY = 0.0006;
/** How far the camera can turn (radians) or move (meters) before the trees in view are picked again. */
const TURNED = 0.07;
const MOVED = 2;

/**
 * Every tree is one instance of its pine's near, far, or see-through ghost mesh. The
 * ghosts are trees standing between the camera and the player. Felled trees show a stump
 * until they regrow. Only trees in view are listed, or near enough to cast a shadow into it.
 * The lists are rebuilt whenever any of that changes.
 */
export function Forest() {
  // One hook per model keeps each on its preloaded entry; the list never changes.
  const near = PINES.map((n) => useGltf(model(n)));
  const far = PINES.map((n) => useGltf(model(`${n}_far`)));
  const cut = useGltf(model('old_stump'));
  const built = useMemo(() => {
    const rand = mulberry32(5);
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const variant: number[] = [];
    const matrices = world.trees.map((t) => {
      const s = t.scale * (t.border ? 1.2 : 1);
      variant.push(PINE_MIX[Math.floor(rand() * PINE_MIX.length)]);
      e.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
      return new THREE.Matrix4().compose(
        new THREE.Vector3(t.x, h(t.x, t.z) - 0.05, t.z),
        q.setFromEuler(e),
        new THREE.Vector3(s, s * (0.85 + rand() * 0.35), s),
      );
    });
    const solid = forestMaterial(PINE_SWAY);
    const ghostly = forestMaterial(PINE_SWAY);
    Object.assign(ghostly, { transparent: true, opacity: 0.16, depthWrite: false });
    const instanced = (g: THREE.BufferGeometry, m: THREE.Material, max: number, shadow: boolean) => {
      const mesh = new THREE.InstancedMesh(g, m, max);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      mesh.raycast = () => {};
      return mesh;
    };
    const n = world.trees.length;
    const pines = PINES.map((_, v) => ({
      near: instanced(geometryOf(near[v]), solid, n, true),
      far: instanced(geometryOf(far[v]), solid, n, false),
      ghost: instanced(geometryOf(near[v]), ghostly, GHOST_MAX, false),
    }));
    const stumps = instanced(geometryOf(cut), forestMaterial(), config.zone.decor.treeCount, true);
    // Clicks and hovers test a plain column around each trunk, so you can click past the branches.
    const hit = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.75, 9, 6).translate(0, 4.5, 0), solid, n);
    matrices.forEach((m, i) => hit.setMatrixAt(i, m));
    hit.computeBoundingSphere();
    hit.visible = false;
    const group = new THREE.Group();
    group.add(hit, stumps, ...pines.flatMap((p) => [p.near, p.far, p.ghost]));
    // The ball around each tree
    const balls = matrices.map((m, i) => {
      const g = pines[variant[i]].near.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      return g.boundingSphere!.clone().applyMatrix4(m);
    });
    return { group, pines, stumps, matrices, variant, balls };
  }, [...near, ...far, cut]);

  // Old pines are a tier above the young ones: hovering names them, clicking chops or says why not.
  const treeAt = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const i = e.instanceId;
    return i !== undefined && !world.trees[i].border && !gameStore.get()?.felledTrees[i] ? i : null;
  };
  const handlers = {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      const i = treeAt(e);
      if (i === null || e.button !== 0 || !wasClick()) return;
      // Something nearer the camera (or behind the tree) may also take this click; let it win.
      const at = performance.now();
      setTimeout(() => {
        if (entityClickAt >= at - 1) return;
        if (uiStore.get().touch) controller.goTo({ tree: i });
        else sendIntent({ type: 'interact', treeIndex: i });
      }, 0);
    },
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      const i = treeAt(e);
      if (uiStore.get().hoverTree !== i) setUi({ hoverTree: i });
    },
    onPointerOut: () => setUi({ hoverTree: null }),
  };

  const shown = useRef({ x: 1e9, z: 1e9, key: '', eye: new THREE.Vector3(), facing: new THREE.Quaternion() });
  useFrame(({ camera }, dt) => {
    wind.value += dt;
    const { x: px, z: pz } = controller.pos;
    const cx = camera.position.x;
    const cz = camera.position.z;
    const dx = px - cx;
    const dz = pz - cz;
    const len2 = dx * dx + dz * dz;
    const felled = gameStore.get()?.felledTrees ?? {};
    const ghosts = new Set<number>();
    if (len2 > 0.01) {
      world.trees.forEach((t, i) => {
        if (ghosts.size >= GHOST_MAX || felled[i]) return;
        const u = ((t.x - cx) * dx + (t.z - cz) * dz) / len2;
        if (u < -0.15 || u > 0.97) return;
        const d = Math.hypot(cx + dx * u - t.x, cz + dz * u - t.z);
        if (d < 2 * t.scale + 0.3) ghosts.add(i);
      });
    }
    const last = shown.current;
    const key = `${[...ghosts].join()}|${Object.keys(felled).join()}|${camera.projectionMatrix.elements[0]}`;
    const moved = Math.hypot(px - last.x, pz - last.z) >= MOVED || last.eye.distanceTo(camera.position) >= MOVED;
    if (key === last.key && !moved && last.facing.angleTo(camera.quaternion) < TURNED) return;
    Object.assign(last, { x: px, z: pz, key });
    last.eye.copy(camera.position);
    last.facing.copy(camera.quaternion);

    const { pines, stumps, matrices, variant, balls } = built;
    const all = [stumps, ...pines.flatMap((p) => [p.near, p.far, p.ghost])];
    for (const m of all) m.count = 0;
    world.trees.forEach((t, i) => {
      const d = Math.hypot(t.x - px, t.z - pz);
      // The camera trails up to 30 m behind the player and can see past it by that much.
      if (d > MIST_END + 32) return;
      const { center: c, radius: r } = balls[i];
      const slack = MOVED + (d + 32) * TURNED;
      if (!view.sees(c.x, c.y, c.z, r + slack) && !(d < NEAR && view.seesShadow(c.x, c.y, c.z, r + slack))) return;
      const p = pines[variant[i]];
      const m = felled[i] ? stumps : ghosts.has(i) ? p.ghost : d < NEAR ? p.near : p.far;
      m.setMatrixAt(m.count++, matrices[i]);
    });
    for (const m of all) {
      if (!m.count) continue;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, m.count * 16);
      m.instanceMatrix.needsUpdate = true;
    }
  });
  return <primitive object={built.group} {...handlers} />;
}

// --------------------------------------------------------------------------
// Undergrowth: nothing here blocks movement or takes clicks

const UNDERGROWTH = [
  { name: 'grass', count: 9000, min: 0.7, max: 1.5, clear: 0.9, sway: 0.09 },
  { name: 'fern', count: 900, min: 0.7, max: 1.3, clear: 1.6, sway: 0.03 },
  { name: 'bramble', count: 260, min: 0.7, max: 1.2, clear: 2, sway: 0 },
  { name: 'deadwood', count: 130, min: 0.7, max: 1.2, clear: 2.2, sway: 0 },
];

/** True where the ground should stay bare: the road, the ore camp, around ore and around what is worth finding. */
function trodden(x: number, z: number) {
  const { camp, cart, nodes, crypt, hunter, mill } = config.zone;
  if ((world.toStream({ x, z })?.gap ?? 9) < 2) return true;
  if (mill.clearings.some((c, i) => Math.hypot(x - c.x, z - c.z) < (i ? 2 : 9))) return true;
  // Brush grows over the back of the crypt, but not up through its floor.
  if ((Math.hypot(x - crypt.building.x, z - crypt.building.z) < 5 && x < crypt.building.x + 1.5) || Math.hypot(x - crypt.door.x + 5, z - crypt.door.z) < 4.5) return true;
  if (Math.hypot(x - cart.x, z - cart.z) < 2.2 || world.toRuts({ x, z }) < 1.1) return true;
  if (cart.clues.some((c) => Math.hypot(x - c.x, z - c.z) < 1.5)) return true;
  if (Math.hypot(x - hunter.x, z - hunter.z) < 2) return true;
  if (Math.abs(x + Math.sin(z * 0.08) * 2) < 3.4 && z < 30) return true;
  if (Math.hypot(x - camp.x, z - camp.z) < camp.radius - 1) return true;
  return nodes.some((n) => (n.type === 'rock' || n.type === 'richOre') && Math.hypot(n.x - x, n.z - z) < 3.4);
}

/** How thickly plants grow in and around the outpost, against 1 out in the forest: rank along the palisade, bare where people walk and work. */
function neglected(x: number, z: number) {
  const { structures } = config.zone;
  if (Math.abs(x + Math.sin(z * 0.08) * 2) < 2.6 && z > -15) return 0;
  for (const s of structures) {
    const [w, d] = s.structure === 'plot' ? [4.2, 3.7] : [2.6, 2.6];
    if (Math.abs(x - s.x) < w && Math.abs(z - s.z) < d) return 0;
  }
  const wall = world.toPalisade({ x, z });
  if (wall < 0.45) return 0;
  return world.inOutpost({ x, z }) ? Math.max(0.17, 1.5 - wall * 0.42) : z < 1 && wall < 4 ? 0.7 : 0;
}

/** Plants are drawn in square patches this wide, and only the patches near the player. */
const PATCH = 25;
const UNDERGROWTH_RANGE = 60;

function Scatter({ name, count, min, max, clear, sway, seed }: (typeof UNDERGROWTH)[number] & { seed: number }) {
  const gltf = useGltf(model(name));
  const patches = useMemo(() => {
    const rand = mulberry32(seed);
    const { forest, nodes } = config.zone;
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const cells = new Map<string, { x: number; z: number; plants: THREE.Matrix4[] }>();
    const plant = (x: number, z: number, s: number, turn: number) => {
      const cx = Math.floor(x / PATCH);
      const cz = Math.floor(z / PATCH);
      let cell = cells.get(`${cx},${cz}`);
      if (!cell) cells.set(`${cx},${cz}`, (cell = { x: (cx + 0.5) * PATCH, z: (cz + 0.5) * PATCH, plants: [] }));
      q.setFromAxisAngle(up, turn);
      cell.plants.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h(x, z), z), q, new THREE.Vector3(s, s, s)));
    };
    let n = 0;
    for (let tries = 0; n < count && tries < count * 4; tries++) {
      const x = forest.minX - 6 + rand() * (forest.maxX - forest.minX + 12);
      const z = 2 + rand() * (forest.maxZ + 6);
      const s = min + rand() * (max - min);
      // Growth comes in clumps, with thin ground between them.
      const clump = Math.sin(x * 0.21 + seed) * Math.cos(z * 0.17 - seed) + Math.sin((x - z) * 0.09);
      if (rand() > 0.55 + clump * 0.4 || trodden(x, z)) continue;
      if (nodes.some((o) => Math.hypot(o.x - x, o.z - z) < clear)) continue;
      plant(x, z, s, rand() * Math.PI * 2);
      n++;
    }
    // The same again around the outpost, as thick on the ground as in the forest where nothing keeps it down.
    const o = config.zone.outpost;
    const EDGE = 7;
    const wide = o.maxX - o.minX + EDGE * 2;
    const deep = o.maxZ - o.minZ + EDGE;
    const share = (wide * deep) / ((forest.maxX - forest.minX + 12) * (forest.maxZ + 6));
    for (let i = 0; i < count * share * 2; i++) {
      const x = o.minX - EDGE + rand() * wide;
      const z = o.minZ - EDGE + rand() * deep;
      const s = min + rand() * (max - min);
      const turn = rand() * Math.PI * 2;
      if (rand() < neglected(x, z) * 0.7) plant(x, z, s, turn);
    }
    const geometry = geometryOf(gltf);
    const material = forestMaterial(sway);
    return [...cells.values()].map((c) => {
      const mesh = new THREE.InstancedMesh(geometry, material, c.plants.length);
      c.plants.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.computeBoundingSphere();
      mesh.receiveShadow = true;
      mesh.raycast = () => {};
      return { mesh, x: c.x, z: c.z };
    });
  }, [gltf, count, min, max, clear, sway, seed]);
  useFrame(() => {
    const { x, z } = controller.pos;
    for (const p of patches) p.mesh.visible = Math.hypot(p.x - x, p.z - z) < UNDERGROWTH_RANGE;
  });
  return patches.map((p, i) => <primitive key={i} object={p.mesh} />);
}

export function Undergrowth() {
  return (
    <>
      {UNDERGROWTH.map((u, i) => (
        <Scatter key={u.name} {...u} seed={60 + i} />
      ))}
    </>
  );
}

// --------------------------------------------------------------------------
// Drizzle: thin streaks in a box that follows the camera

const DROPS = 700;
const RAIN_BOX = 26;

export function Drizzle() {
  const lines = useRef<THREE.LineSegments>(null);
  const { geometry, drops } = useMemo(() => {
    const rand = mulberry32(8);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROPS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    return { geometry, drops: Array.from({ length: DROPS }, () => ({ x: rand(), y: rand(), z: rand(), v: 11 + rand() * 5 })) };
  }, []);
  useLayoutEffect(() => {
    if (lines.current) lines.current.raycast = () => {};
  }, []);
  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const pos = geometry.attributes.position as THREE.BufferAttribute;
    const c = camera.position;
    // Drops live in world space and wrap around the camera, so walking moves through the rain.
    const wrap = (v: number, center: number) => center + ((((v - center) / RAIN_BOX + 0.5) % 1) + 1) % 1 * RAIN_BOX - RAIN_BOX / 2;
    drops.forEach((d, i) => {
      d.y -= (d.v * dt) / RAIN_BOX;
      const x = wrap(d.x * RAIN_BOX, c.x);
      const y = wrap(d.y * RAIN_BOX, c.y);
      const z = wrap(d.z * RAIN_BOX, c.z);
      pos.setXYZ(i * 2, x, y, z);
      pos.setXYZ(i * 2 + 1, x + 0.03, y + 0.42, z);
    });
    pos.needsUpdate = true;
  });
  return (
    <lineSegments ref={lines} geometry={geometry} frustumCulled={false}>
      <lineBasicMaterial color="#c3cdd6" transparent opacity={0.2} depthWrite={false} />
    </lineSegments>
  );
}
