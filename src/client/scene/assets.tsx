// KayKit models (CC0, Kay Lousberg, www.kaylousberg.com), served from public/models.
import { useEffect, useMemo } from 'react';
import { useLoader, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/** Resolves under Vite's base so the build also works from a sub-path (e.g. GitHub Pages). */
export const modelUrl = (path: string) => `${import.meta.env.BASE_URL}models/${path}`;

export const useGltf = (path: string): GLTF => useLoader(GLTFLoader, modelUrl(path));

export const ALL_MODELS = [
  'Rogue.glb',
  'gear/sword_1handed.gltf',
  'gear/axe_1handed.gltf',
  ...['old_pine_a', 'old_pine_b', 'old_pine_c', 'dead_pine'].flatMap((n) => [`forest/${n}.glb`, `forest/${n}_far.glb`]),
  ...['young_pine', 'old_stump', 'young_stump', 'rock_a', 'rock_b', 'rock_c'].map((n) => `forest/${n}.glb`),
  ...['grass', 'fern', 'bramble', 'deadwood'].map((n) => `forest/${n}.glb`),
  'env/building_lumbermill_blue.gltf',
  'env/building_blacksmith_blue.gltf',
  'env/building_mine_blue.gltf',
  'env/building_stage_A.gltf',
  'env/tent.gltf',
  'env/barrel.gltf',
  'env/crate_A_big.gltf',
  'env/crate_open.gltf',
  'env/resource_lumber.gltf',
  'env/resource_stone.gltf',
  'env/wheelbarrow.gltf',
  'env/weaponrack.gltf',
  'env/sack.gltf',
];

// Download progress for the loading overlay. GLTFLoader reports through the default manager.
type LoadState = { loaded: number; total: number; done: boolean };
let loadState: LoadState = { loaded: 0, total: ALL_MODELS.length, done: false };
const loadListeners = new Set<() => void>();
const setLoad = (next: LoadState) => {
  loadState = next;
  loadListeners.forEach((l) => l());
};
THREE.DefaultLoadingManager.onProgress = (_url, loaded, total) =>
  setLoad({ loaded, total: Math.max(total, loadState.total), done: loadState.done });
let downloaded = false;
let mounted = false;
const finish = () => setLoad({ ...loadState, loaded: loadState.total, done: downloaded && mounted });
THREE.DefaultLoadingManager.onLoad = () => {
  downloaded = true;
  finish();
};
/** Rendered inside the scene's Suspense: it mounts only once every model is in place. */
export function SceneReady() {
  useEffect(() => {
    mounted = true;
    downloaded = true;
    finish();
  }, []);
  return null;
}
export const loadProgress = {
  get: () => loadState,
  subscribe: (l: () => void) => {
    loadListeners.add(l);
    return () => loadListeners.delete(l);
  },
};

/** Starts every download at once instead of one suspense waterfall per component. */
export function preloadModels() {
  for (const m of ALL_MODELS) useLoader.preload(GLTFLoader, modelUrl(m));
}

/**
 * Weathers a KayKit material: mutes its candy colors by `amount` (0 to 1) and darkens it
 * a little, so the pack's buildings and hero sit in the same world as the forest.
 */
function weather(m: THREE.Material, amount: number): THREE.Material {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      vec3 gray = vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * vec3(1.04, 1.0, 0.93);
      diffuseColor.rgb = mix(diffuseColor.rgb, gray, ${amount.toFixed(2)}) * ${(1 - amount * 0.35).toFixed(2)};`,
    );
  };
  m.customProgramCacheKey = () => `weather-${amount}`;
  return m;
}

/** A copy of a static model with its own materials, so hover glow stays per entity. */
export function cloneStatic(scene: THREE.Object3D): THREE.Object3D {
  const c = scene.clone(true);
  c.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = weather((m.material as THREE.Material).clone(), 0.55);
    m.castShadow = true;
    m.receiveShadow = true;
  });
  return c;
}

/** A copy of a rigged model (bones rebound) with its own materials. */
export function cloneRigged(scene: THREE.Object3D): THREE.Object3D {
  const c = cloneSkinned(scene);
  c.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = weather((m.material as THREE.Material).clone(), 0.3);
    m.castShadow = true;
    m.frustumCulled = false;
  });
  return c;
}

/**
 * A copy of a palette texture with some of its colors turned into a gray ramp. Tinting a
 * material only multiplies, so green cloth can never go gray that way; this repaints it.
 * `match` picks pixels by hue (degrees), saturation, and value; `dark` and `light` are the
 * gray ends for the darkest and brightest of them.
 */
export function repaint(
  map: THREE.Texture,
  match: (h: number, s: number, v: number) => boolean,
  dark: string,
  light: string,
): THREE.Texture {
  const img = map.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const lo = hex(dark);
  const hi = hex(light);
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    if (!d) continue;
    const hue = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
    if (!match(hue, d / max, max / 255)) continue;
    // The palette's cloth and leather run from about 0.2 to 0.8 in value.
    const t = Math.min(1, Math.max(0, (max / 255 - 0.2) / 0.6));
    for (let k = 0; k < 3; k++) px[i + k] = lo[k] + (hi[k] - lo[k]) * t;
  }
  ctx.putImageData(data, 0, 0);
  const out = new THREE.CanvasTexture(canvas);
  out.flipY = map.flipY;
  out.colorSpace = map.colorSpace;
  out.wrapS = map.wrapS;
  out.wrapT = map.wrapT;
  return out;
}

export function useStatic(path: string): THREE.Object3D {
  const { scene } = useGltf(path);
  return useMemo(() => cloneStatic(scene), [scene]);
}

/** Mesh parts with node transforms baked into the geometry, ready for InstancedMesh. */
export function bakedParts(scene: THREE.Object3D): { geometry: THREE.BufferGeometry; material: THREE.Material }[] {
  scene.updateMatrixWorld(true);
  const out: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    out.push({ geometry: m.geometry.clone().applyMatrix4(m.matrixWorld), material: m.material as THREE.Material });
  });
  return out;
}

/** A static model placed in the world. */
export function Model({
  path,
  scale = 1,
  ...props
}: { path: string; scale?: number } & Omit<ThreeElements['group'], 'scale'>) {
  const obj = useStatic(path);
  return (
    <group {...props}>
      <primitive object={obj} scale={scale} />
    </group>
  );
}
