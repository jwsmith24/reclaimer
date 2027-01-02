// Loads our models from public/models. The scripts that build them are in art/.
import { useEffect, useState } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Resolves under Vite's base so the build also works from a sub-path (e.g. GitHub Pages). */
export const modelUrl = (path: string) => `${import.meta.env.BASE_URL}models/${path}`;

/** The models are packed by art/pack.mjs. */
const unpack = (loader: GLTFLoader) => void loader.setMeshoptDecoder(MeshoptDecoder);

export const useGltf = (path: string): GLTF => useLoader(GLTFLoader, modelUrl(path), unpack);
/** Several at once. */
export const useGltfs = (paths: string[]): GLTF[] => useLoader(GLTFLoader, paths.map(modelUrl), unpack);

/** Everything needed before play begins. The rooms under the ground are big, and follow once it has. */
export const ALL_MODELS = [
  'hero.glb',
  'creatures/wolf.glb',
  'creatures/ogre.glb',
  'creatures/goblin.glb',
  'creatures/goblinArcher.glb',
  'creatures/brute.glb',
  'gear/lantern.glb',
  'creatures/spider.glb',
  'creatures/flamingSkeleton.glb',
  'creatures/magmaGolem.glb',
  ...['old_pine_a', 'old_pine_b', 'old_pine_c', 'dead_pine'].flatMap((n) => [`forest/${n}.glb`, `forest/${n}_far.glb`]),
  ...['silverleaf', 'silverleaf_cut', 'redcap', 'redcap_cut', 'young_pine', 'old_stump', 'young_stump', 'rock_a', 'rock_b', 'rock_c'].map((n) => `forest/${n}.glb`),
  ...['grass', 'fern', 'bramble', 'deadwood', 'pebbles', 'litter'].map((n) => `forest/${n}.glb`),
  ...[
    ...['log_seat', 'chest', 'barrel', 'crate', 'crate_open', 'sacks'],
    ...['hammer', 'pack', 'map_table'],
    ...['road_camp', 'tent', 'tent_torn', 'totem', 'mine', 'digging', 'spoil', 'bones', 'signpost', 'strongbox', 'strongbox_lid'],
  ].map((n) => `outpost/${n}.glb`),
  ...[
    ...['rock_mossy_a', 'rock_mossy_b', 'totem', 'arch_wide', 'brazier'],
  ].map((n) => `crypt/${n}.glb`),
  ...['cookpot', 'stitcher', 'lathe', 'smelter', 'autoforge'].map((n) => `machines/${n}.glb`),
  'foundry/doors.glb',
  'foundry/halls.glb',
  ...[0, 1, 2].map((n) => `foundry/wheel_${n}.glb`),
  'foundry/stamp.glb',
  'foundry/cart.glb',
  'foundry/cart_empty.glb',
  ...[0, 1, 2].map((n) => `foundry/press_${n}.glb`),
  ...['column', 'stump', 'mouth_wide', 'mouth', 'altar'].map((n) => `lair/${n}.glb`),
  ...['glowcap', 'glowcap_cut', 'arrow', 'cocoon', 'nest', 'nest_burnt'].map((n) => `mine/${n}.glb`),
  ...['iron', 'darkIron', 'ember'].map((n) => `ore/${n}.glb`),
  'folk/mage.glb',
  ...['room', 'glow', 'camp_jar', 'flask', 'flask_dark', 'flask_stand'].map((n) => `shop/${n}.glb`),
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
/** The longest to wait for shaders, in milliseconds. */
const PATIENCE = 8000;
/** Rendered inside the scene's Suspense: it mounts only once every model is in place. */
export function SceneReady() {
  const { gl, scene, camera } = useThree();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let gone = false;
    // What is hidden for now too, or the game stops for a moment the first time it shows.
    const built = gl.compileAsync(scene, camera).catch(() => {}).then(() => upload(gl, scene));
    // Should it never answer, play begins all the same, and the first pictures take longer.
    void Promise.race([built, new Promise((late) => setTimeout(late, PATIENCE))]).then(() => {
      if (gone) return;
      setReady(true);
      mounted = true;
      downloaded = true;
      finish();
    });
    return () => void (gone = true);
  }, [gl, scene, camera]);
  return ready ? null : <Undrawn />;
}

/**
 * Sends the pictures on bodies and ore to the graphics card, one at a time. Otherwise each goes when its creature first comes into
 * view, and a phone stops for it in the middle of a walk. What the hero has but doesn't wear waits, since it takes up room.
 */
async function upload(gl: THREE.WebGLRenderer, scene: THREE.Scene) {
  const pictures = new Set<THREE.Texture>();
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh || !m.visible || !(m.isSkinnedMesh || (m.material as THREE.MeshLambertMaterial).normalMap)) return;
    const { map, normalMap, roughnessMap, metalnessMap, emissiveMap, userData } = m.material as THREE.MeshStandardMaterial;
    for (const t of [map, normalMap, roughnessMap, metalnessMap, emissiveMap, userData.relief as THREE.Texture | null]) if (t?.image) pictures.add(t);
  });
  for (const t of pictures) {
    gl.initTexture(t);
    await new Promise((rest) => setTimeout(rest));
  }
}

/** Leaves the picture alone while shaders are being built, since drawing with them would stop everything until they are. */
function Undrawn() {
  // One that comes after the rest does the drawing in place of the canvas.
  useFrame(() => {}, 1);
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
  for (const m of ALL_MODELS) useLoader.preload(GLTFLoader, modelUrl(m), unpack);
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
