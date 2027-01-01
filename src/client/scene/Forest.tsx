// Thornwood itself: our own Blender-built trees, rocks and undergrowth (see art/forest.py),
// drawn instanced, plus the weather over it.
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeElements, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry32 } from '../../core/world';
import { controller, wasClick } from '../controller';
import { config, gameStore, sendIntent, setUi, uiStore, world } from '../store';
import { entityClickAt, MIST_END, view } from './common';
import { trod } from './ground';
import { bakedParts, useGltf } from './assets';
import { weathered } from './surfaces';

const h = (x: number, z: number) => world.heightAt(x, z);
const model = (name: string) => `forest/${name}.glb`;

/** Shared clock for the wind, in seconds. */
const wind = { value: 0 };

/** Where the hero is, as the camera sees it, and how high the ground is there. */
const hero = { at: { value: new THREE.Vector3(0, 0, -1) }, ground: { value: 0 } };

/** And on the map */
const walker = { value: new THREE.Vector2() };

/** Keeps track of the hero for everything with a window in it, and for what only grows near them. */
export function HeroInView() {
  useFrame(({ camera }) => {
    const { x, z } = controller.pos;
    walker.value.set(x, z);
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
  if (length(seenAt) < 1.1 + 0.7 * grain) discard;`;

/**
 * Vertex-colored material for the forest models. Needles are single triangles with normals
 * that point out of the crown; the usual flip for back faces would turn half of them black.
 * `sway` bends the model in the wind, more the higher up a vertex is. `rim` is how brightly the
 * edges catch the sky, for bodies that have to stand out from the ground. Instances further than `range`
 * from the hero are left out, and sink away as they get there. With `worn` it also shows what the model is made of.
 */
export function forestMaterial(sway = 0, windowed = false, rim = 0, range = 0, worn = false): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uWind = wind;
    if (worn) weathered(s);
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
    if (rim) {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        #if NUM_HEMI_LIGHTS > 0
          float edge = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
          float up = saturate(0.6 + 0.6 * dot(normal, hemisphereLights[0].direction));
          reflectedLight.indirectDiffuse += ${rim.toFixed(3)} * edge * up * hemisphereLights[0].skyColor * (0.05 + 1.5 * diffuseColor.rgb);
        #endif`,
      );
    }
    if (range) {
      s.uniforms.uWalker = walker;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uWalker;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed *= 1.0 - smoothstep(${(range * 0.65).toFixed(2)}, ${range.toFixed(2)}, distance(instanceMatrix[3].xz, uWalker));`,
      );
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
  m.customProgramCacheKey = () => `forest-${sway}-${windowed}-${rim}-${range}-${worn}`;
  return m;
}

/** For the shadows of what is drawn many at once: with one for everything, its shader too would be worked out anew at every change. */
const MANY_DEPTH = new THREE.MeshDepthMaterial();

const alike = new Map<string, THREE.Material>();

/** The one material that everything drawn this way shares, but for models drawn `many` at once, or the renderer would work out its shader anew at every change between them. Its twin has the glow of something under the pointer. */
function sharedMaterial(sway: number, windowed: boolean, lit = false, many = false): THREE.Material {
  const key = `${sway} ${windowed} ${lit} ${many}`;
  let m = alike.get(key);
  if (!m) {
    const made = forestMaterial(sway, windowed, 0, 0, true);
    if (lit) made.emissive.set('#ffe9a0').multiplyScalar(0.1);
    made.userData = { lit, twin: () => sharedMaterial(sway, windowed, !lit, many) };
    alike.set(key, (m = made));
  }
  return m;
}

/** How brightly what is hot in a machine glows. */
export type Glow = { value: number };
const ALWAYS: Glow = { value: 1 };

/** For a sculpted model, which brings its own pictures: colors, relief, and what glows by itself. */
function sculptedMaterial(own: THREE.MeshStandardMaterial, windowed: boolean, glow: Glow, lit = false): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: own.map, normalMap: own.normalMap, emissiveMap: own.emissiveMap, emissive: own.emissiveMap ? '#ffffff' : '#000000' });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGlow = glow;
    s.uniforms.uHero = hero.at;
    s.uniforms.uGround = hero.ground;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uHero;\nuniform float uGround;\nuniform float uGlow;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>${windowed ? WINDOW : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance *= uGlow;${lit ? '\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(0.55, 0.5, 0.35);' : ''}`);
  };
  m.customProgramCacheKey = () => `sculpted-${windowed}-${lit}`;
  return m;
}

/** One of the artificer's machines. They were sculpted, so they bring their own pictures. */
export function MachineModel({ name, glow = ALWAYS, ...props }: { name: string; glow?: Glow } & ThreeElements['mesh']) {
  const gltf = useGltf(`machines/${name}.glb`);
  const windowed = useContext(Windowed);
  const [geometry, material] = useMemo(() => {
    let mesh!: THREE.Mesh;
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => void ((o as THREE.Mesh).isMesh && (mesh = o as THREE.Mesh)));
    const pair = [false, true].map((lit) => sculptedMaterial(mesh.material as THREE.MeshStandardMaterial, windowed, glow, lit));
    pair.forEach((m, i) => (m.userData = { lit: !!i, twin: () => pair[1 - i] }));
    return [mesh.geometry.clone().applyMatrix4(mesh.matrixWorld), pair[0]];
  }, [gltf, windowed, glow]);
  return <mesh geometry={geometry} material={material} castShadow receiveShadow {...props} />;
}

/** Every one of our own models in a group, but for what is in groups by these names: those move. */
export function standing(group: THREE.Object3D, moving: string[]): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const look = (o: THREE.Object3D) => {
    if (moving.includes(o.name)) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && (mesh.material as THREE.Material).userData.twin) out.push(mesh);
    o.children.forEach(look);
  };
  look(group);
  return out;
}

/** Makes our own models in a group glow, or stop. */
export function light(group: THREE.Object3D, lit: boolean) {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const look = (mesh.material as THREE.Material | undefined)?.userData;
    if (look?.twin && look.lit !== lit) mesh.material = look.twin();
  });
}

const baked = new WeakMap<THREE.Object3D, THREE.BufferGeometry>();

/** A model's shape. Everything that shows the model shares the one copy, so never change it. */
export function geometryOf({ scene }: { scene: THREE.Object3D }): THREE.BufferGeometry {
  let geometry = baked.get(scene);
  if (!geometry) baked.set(scene, (geometry = bakedParts(scene)[0].geometry));
  return geometry;
}

/** The same thing after a fire: black from the ground up, in patches. */
const charred = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function burn(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  let burnt = charred.get(geometry);
  if (burnt) return burnt;
  burnt = geometry.clone();
  const { position: p, color } = burnt.attributes;
  for (let i = 0; i < p.count; i++) {
    const left = THREE.MathUtils.clamp(0.1 + 0.28 * p.getY(i) + 0.3 * Math.sin(p.getX(i) * 2.3 + 1) * Math.sin(p.getZ(i) * 1.9), 0.07, 0.75);
    color.setXYZ(i, color.getX(i) * left, color.getY(i) * left * 0.96, color.getZ(i) * left * 0.92);
  }
  charred.set(geometry, burnt);
  return burnt;
}

type OwnModelProps = { burnt?: boolean; name: string; scale?: number; sway?: number } & Omit<ThreeElements['mesh'], 'scale'>;

/** One of our own models placed in the world. */
export function OwnModel({ path, scale = 1, sway = 0, burnt, ...props }: Omit<OwnModelProps, 'name'> & { path: string }) {
  const gltf = useGltf(path);
  const windowed = useContext(Windowed);
  return <mesh geometry={burnt ? burn(geometryOf(gltf)) : geometryOf(gltf)} material={sharedMaterial(sway, windowed)} scale={scale} castShadow receiveShadow {...props} />;
}

export interface Spot {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
}
/** Sorts things into groups by name. */
export function groups<T, K>(all: readonly T[], of: (t: T) => K): [K, T[]][] {
  const by = new Map<K, T[]>();
  for (const t of all) by.set(of(t), [...(by.get(of(t)) ?? []), t]);
  return [...by];
}

/** How wide an area is drawn together, in meters. */
const LOT = 30;

/** A model that lies about in many places, for next to nothing: all that are near each other are drawn at once. Fixed for good. */
export function Repeated({ path, spots }: { path: string; spots: Spot[] }) {
  const gltf = useGltf(path);
  const lots = useMemo(() => {
    const o = new THREE.Object3D();
    return groups(spots, ({ position: [x, , z] }) => `${Math.floor(x / LOT)} ${Math.floor(z / LOT)}`).map(([, lot]) => {
      const mesh = new THREE.InstancedMesh(geometryOf(gltf), sharedMaterial(0, false, false, true), lot.length);
      mesh.customDepthMaterial = MANY_DEPTH;
      lot.forEach(({ position, rotation, scale }, i) => {
        o.position.set(...position);
        o.rotation.set(...rotation);
        o.scale.setScalar(scale);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
  }, [gltf, spots]);
  return lots.map((mesh, i) => <primitive key={i} object={mesh} />);
}

export const ForestModel = ({ name, ...props }: OwnModelProps) => <OwnModel path={model(name)} {...props} />;

// --------------------------------------------------------------------------
// The old pines

const PINES = ['old_pine_a', 'old_pine_b', 'old_pine_c', 'dead_pine'];
/** Which pine each tree is: mostly living, about one in seven a dead snag. */
const PINE_MIX = [0, 1, 2, 0, 1, 2, 3];
/** Full detail this close to the player; a few hundred triangles beyond. A phone's screen is too small to show it from as far. */
const NEAR = uiStore.get().touch ? 24 : 36;
/** Pines cast shadows this close, whichever way they are drawn. */
export const SHADED = 36;
/** A phone draws the shadows of the light ones: at that size nobody can tell, and it's a tenth of the work. */
const LIGHT_SHADOWS = uiStore.get().touch;
const GHOST_MAX = 32;
const PINE_SWAY = 0.0006;
/** How far the camera can turn (radians) or move (meters) before the trees in view are picked again. */
const TURNED = 0.07;
const MOVED = 2;

/** Tells when the camera or the hero has moved enough that what is in view has to be picked again. */
class Look {
  private x = 1e9;
  private z = 1e9;
  private eye = new THREE.Vector3();
  private facing = new THREE.Quaternion();
  private lens = 0;

  constructor(private readonly turned = TURNED) {}

  moved(camera: THREE.Camera, x: number, z: number, anyway = false) {
    const lens = camera.projectionMatrix.elements[0];
    const still = Math.hypot(x - this.x, z - this.z) < MOVED && this.eye.distanceTo(camera.position) < MOVED && this.facing.angleTo(camera.quaternion) < this.turned;
    if (still && lens === this.lens && !anyway) return false;
    Object.assign(this, { x, z, lens });
    this.eye.copy(camera.position);
    this.facing.copy(camera.quaternion);
    return true;
  }

  /** How far something this far from the hero can come into view before the next time. The camera trails up to 30 m behind. */
  slack(distance: number) {
    return MOVED + (distance + 32) * this.turned;
  }
}

/** Passes on the first so many of the places that a model is drawn in. */
function send(m: THREE.InstancedMesh, count: number) {
  if (!count) return;
  m.instanceMatrix.clearUpdateRanges();
  m.instanceMatrix.addUpdateRange(0, count * 16);
  m.instanceMatrix.needsUpdate = true;
}

/** The ball around a model. */
function ballOf(g: THREE.BufferGeometry) {
  if (!g.boundingSphere) g.computeBoundingSphere();
  return g.boundingSphere!;
}

/** How each old pine looks where it stands, for when it comes down. Set once they are planted. */
export const oldPines = {
  geometry: (_tree: number): THREE.BufferGeometry => new THREE.BufferGeometry(),
  matrix: (_tree: number): THREE.Matrix4 => new THREE.Matrix4(),
};

/** Something that is never seen, only its shadow. How many of it there are is in `userData.casts`. */
function onlyShadow(m: THREE.InstancedMesh) {
  m.castShadow = true;
  m.userData.casts = 0;
  m.onBeforeShadow = () => void (m.count = m.userData.casts);
  m.onAfterShadow = () => void (m.count = 0);
  return m;
}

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
      const kind = PINE_MIX[Math.floor(rand() * PINE_MIX.length)];
      // There is no heartwood in a dead one.
      variant.push(t.heart && kind === 3 ? 0 : kind);
      e.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
      return new THREE.Matrix4().compose(
        new THREE.Vector3(t.x, h(t.x, t.z) - 0.05, t.z),
        q.setFromEuler(e),
        new THREE.Vector3(s, s * (0.85 + rand() * 0.35), s),
      );
    });
    const solid = forestMaterial(PINE_SWAY, false, 0, 0, true);
    // Its bark can't be made out from there.
    const distant = forestMaterial(PINE_SWAY);
    const ghostly = forestMaterial(PINE_SWAY);
    Object.assign(ghostly, { transparent: true, opacity: 0.16, depthWrite: false, forceSinglePass: true });
    const instanced = (g: THREE.BufferGeometry, m: THREE.Material, max: number, shadow: boolean) => {
      const mesh = new THREE.InstancedMesh(g, m, max);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.customDepthMaterial = MANY_DEPTH;
      mesh.receiveShadow = shadow;
      mesh.raycast = () => {};
      return mesh;
    };
    const n = world.trees.length;
    const pines = PINES.map((_, v) => ({
      near: Object.assign(instanced(geometryOf(near[v]), solid, n, true), { castShadow: !LIGHT_SHADOWS }),
      far: instanced(geometryOf(far[v]), distant, n, false),
      shadow: LIGHT_SHADOWS ? onlyShadow(instanced(geometryOf(far[v]), distant, n, false)) : null,
      ghost: instanced(geometryOf(near[v]), ghostly, GHOST_MAX, false),
    }));
    const stumps = instanced(geometryOf(cut), forestMaterial(0, false, 0, 0, true), config.zone.decor.treeCount, true);
    // Clicks and hovers test a plain column around each trunk, so you can click past the branches.
    const hit = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.75, 9, 6).translate(0, 4.5, 0), solid, n);
    matrices.forEach((m, i) => hit.setMatrixAt(i, m));
    hit.computeBoundingSphere();
    hit.visible = false;
    const group = new THREE.Group();
    group.add(hit, stumps, ...pines.flatMap((p) => [p.near, p.far, p.ghost, ...(p.shadow ? [p.shadow] : [])]));
    // The ball around each tree
    const balls = matrices.map((m, i) => {
      return ballOf(pines[variant[i]].near.geometry).clone().applyMatrix4(m);
    });
    oldPines.geometry = (i) => pines[variant[i]].near.geometry;
    oldPines.matrix = (i) => matrices[i];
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

  const look = useMemo(() => new Look(), []);
  const shown = useRef('');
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
    /** At the camera's back, but with branches that reach past it: their needles would be as wide as the screen. */
    const behind = new Set<number>();
    if (len2 > 0.01) {
      world.trees.forEach((t, i) => {
        if (felled[i]) return;
        const u = ((t.x - cx) * dx + (t.z - cz) * dz) / len2;
        // Those round the edge are drawn bigger than they are down for.
        if (u < 0.1 && Math.hypot(t.x - cx, t.z - cz) < (t.border ? 6.5 : 5.4) * t.scale) return void behind.add(i);
        if (ghosts.size >= GHOST_MAX) return;
        if (u < -0.15 || u > 0.97) return;
        const d = Math.hypot(cx + dx * u - t.x, cz + dz * u - t.z);
        if (d < 2 * t.scale + 0.3) ghosts.add(i);
      });
    }
    const key = `${[...ghosts].join()}|${[...behind].join()}|${Object.keys(felled).join()}`;
    if (!look.moved(camera, px, pz, key !== shown.current)) return;
    shown.current = key;

    const { pines, stumps, matrices, variant, balls } = built;
    const all = [stumps, ...pines.flatMap((p) => [p.near, p.far, p.ghost])];
    for (const m of all) m.count = 0;
    for (const p of pines) if (p.shadow) p.shadow.userData.casts = 0;
    world.trees.forEach((t, i) => {
      const d = Math.hypot(t.x - px, t.z - pz);
      // The camera trails up to 30 m behind the player and can see past it by that much.
      if (d > MIST_END + 32) return;
      const { center: c, radius: r } = balls[i];
      const slack = look.slack(d);
      if (!view.sees(c.x, c.y, c.z, r + slack) && !(d < SHADED && view.seesShadow(c.x, c.y, c.z, r + slack))) return;
      const p = pines[variant[i]];
      const m = felled[i] ? stumps : ghosts.has(i) ? p.ghost : d < NEAR ? p.near : p.far;
      if (!behind.has(i)) m.setMatrixAt(m.count++, matrices[i]);
      if (p.shadow && d < SHADED && m !== stumps && m !== p.ghost) p.shadow.setMatrixAt(p.shadow.userData.casts++, matrices[i]);
    });
    for (const m of all) send(m, m.count);
    for (const { shadow } of pines) if (shadow) send(shadow, shadow.userData.casts);
  });
  return <primitive object={built.group} {...handlers} />;
}

// --------------------------------------------------------------------------
// Undergrowth: nothing here blocks movement or takes clicks

/** How far off plants are drawn, in meters, and how wide the square patches are that are drawn or left out as one. A phone's screen is too small for the furthest. */
const FAR = { range: uiStore.get().touch ? 38 : 60, patch: 9 };
/** Small things, only seen from close by, and closer still on a phone. */
const CLOSE = uiStore.get().touch ? { range: 15, patch: 5 } : { range: 24, patch: 6 };

const UNDERGROWTH = [
  { name: 'grass', count: 9000, min: 0.7, max: 1.5, clear: 0.9, sway: 0.09, ...FAR },
  { name: 'fern', count: 900, min: 0.7, max: 1.3, clear: 1.6, sway: 0.03, ...FAR },
  { name: 'bramble', count: 260, min: 0.7, max: 1.2, clear: 2, sway: 0, ...FAR },
  { name: 'deadwood', count: 130, min: 0.7, max: 1.2, clear: 2.2, sway: 0, ...FAR },
  { name: 'grass', count: 30000, min: 0.4, max: 0.9, clear: 0.7, sway: 0.09, ...CLOSE },
  { name: 'pebbles', count: 2600, min: 0.6, max: 1.4, clear: 0.7, sway: 0, ...CLOSE },
  { name: 'litter', count: 5000, min: 0.7, max: 1.3, clear: 0.7, sway: 0, ...CLOSE },
];

/** True where the ground should stay bare: the ore camp, around ore and around what is worth finding. */
function trodden(x: number, z: number) {
  const { camp, camps, nodes } = config.zone;
  if ((world.toStream({ x, z })?.gap ?? 9) < 2) return true;
  if (camps.some((o) => o.clearings.some((c, i) => Math.hypot(x - c.x, z - c.z) < (i ? 2 : 8)))) return true;
  if (z < 30 && trod(x, z) > 0.2) return true;
  if (Math.hypot(x - camp.x, z - camp.z) < camp.radius - 1) return true;
  return nodes.some((n) => (n.type === 'rock' || n.type === 'richOre') && Math.hypot(n.x - x, n.z - z) < 3.4);
}

/** How thickly plants grow in the clearing, against 1 out in the forest: thin but for the edges, and nothing where people walk. */
function kept(x: number, z: number) {
  const { town } = config.zone;
  if (trod(x, z) > 0.1 || (world.toStream({ x, z })?.gap ?? 9) < 2.2) return 0;
  const edge = Math.min(x - town.minX, town.maxX - x, z - town.minZ);
  return edge < 0 ? 0.6 : Math.max(0.16, 0.7 - edge * 0.07);
}

function Scatter({ name, count, min, max, clear, sway, range, patch, seed }: (typeof UNDERGROWTH)[number] & { seed: number }) {
  const gltf = useGltf(model(name));
  const { mesh, lots } = useMemo(() => {
    const rand = mulberry32(seed);
    const { forest, nodes } = config.zone;
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const cells = new Map<string, { x: number; z: number; plants: THREE.Matrix4[] }>();
    const plant = (x: number, z: number, s: number, turn: number) => {
      const cx = Math.floor(x / patch);
      const cz = Math.floor(z / patch);
      let cell = cells.get(`${cx},${cz}`);
      if (!cell) cells.set(`${cx},${cz}`, (cell = { x: (cx + 0.5) * patch, z: (cz + 0.5) * patch, plants: [] }));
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
    // The same again in camp, where most of it is kept down
    const { town } = config.zone;
    const EDGE = 7;
    const wide = town.maxX - town.minX + EDGE * 2;
    const deep = EDGE - town.minZ;
    const share = (wide * deep) / ((forest.maxX - forest.minX + 12) * (forest.maxZ + 6));
    for (let i = 0; i < count * share * 2; i++) {
      const x = town.minX - EDGE + rand() * wide;
      const z = town.minZ - EDGE + rand() * deep;
      const s = min + rand() * (max - min);
      const turn = rand() * Math.PI * 2;
      // Fallen branches are somebody's firewood by now.
      if (name === 'deadwood' && world.inTown({ x, z })) continue;
      if (rand() < kept(x, z) * (name === 'bramble' || name === 'deadwood' ? 0.25 : 0.7)) plant(x, z, s, turn);
    }
    const all = new THREE.InstancedMesh(geometryOf(gltf), forestMaterial(sway, false, 0, range), [...cells.values()].reduce((sum, c) => sum + c.plants.length, 0));
    all.count = 0;
    all.frustumCulled = false;
    all.receiveShadow = true;
    all.raycast = () => {};
    const { center, radius } = ballOf(all.geometry);
    const reach = (center.length() + radius) * max;
    const lots = [...cells.values()].map(({ x, z, plants }) => {
      const at = new Float32Array(plants.length * 16);
      plants.forEach((m, i) => m.toArray(at, i * 16));
      const heights = plants.map((m) => m.elements[13]);
      const low = Math.min(...heights);
      const high = Math.max(...heights);
      return { x, y: (low + high) / 2, z, radius: Math.hypot(patch * 0.71, (high - low) / 2) + reach, at };
    });
    return { mesh: all, lots };
  }, [gltf, count, min, max, clear, sway, range, patch, seed]);
  useEffect(() => () => void mesh.dispose(), [mesh]);
  // All that is near and in view goes into the one drawing. A drawing for each patch took a phone longer than the plants did.
  const look = useMemo(() => new Look(TURNED / 3), []);
  const listed = useRef('');
  useFrame(({ camera }) => {
    const { x, z } = controller.pos;
    if (!look.moved(camera, x, z)) return;
    const near = lots.filter((l) => {
      const d = Math.hypot(l.x - x, l.z - z);
      return d < range + patch * 0.71 + MOVED && view.sees(l.x, l.y, l.z, l.radius + look.slack(d));
    });
    const key = near.map((l) => `${l.x} ${l.z}`).join();
    if (key === listed.current) return;
    listed.current = key;
    mesh.count = 0;
    for (const { at } of near) {
      (mesh.instanceMatrix.array as Float32Array).set(at, mesh.count * 16);
      mesh.count += at.length / 16;
    }
    send(mesh, mesh.count);
  });
  return <primitive object={mesh} />;
}

export function Undergrowth() {
  return (
    <>
      {UNDERGROWTH.map((u, i) => (
        <Scatter key={i} {...u} seed={60 + i} />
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
