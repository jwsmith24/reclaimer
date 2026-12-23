// Loads our models from public/models. The scripts that build them are in art/.
import { useEffect } from 'react';
import { useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Resolves under Vite's base so the build also works from a sub-path (e.g. GitHub Pages). */
export const modelUrl = (path: string) => `${import.meta.env.BASE_URL}models/${path}`;

/** The models are packed by art/pack.mjs. */
const unpack = (loader: GLTFLoader) => void loader.setMeshoptDecoder(MeshoptDecoder);

export const useGltf = (path: string): GLTF => useLoader(GLTFLoader, modelUrl(path), unpack);

/** Everything needed before play begins. The rooms under the ground are big, and follow once it has. */
export const ALL_MODELS = [
  'hero.glb',
  'folk/bess.glb',
  'folk/anna.glb',
  'folk/joss.glb',
  'folk/wick.glb',
  'folk/edda.glb',
  'folk/pell.glb',
  'folk/garrick.glb',
  'folk/nessa.glb',
  'folk/tam.glb',
  'folk/hob.glb',
  'creatures/wolf.glb',
  'creatures/ogre.glb',
  'creatures/goblin.glb',
  'creatures/goblinArcher.glb',
  'creatures/mule.glb',
  'creatures/brute.glb',
  'creatures/zombie.glb',
  'creatures/spider.glb',
  ...['old_pine_a', 'old_pine_b', 'old_pine_c', 'dead_pine'].flatMap((n) => [`forest/${n}.glb`, `forest/${n}_far.glb`]),
  ...['silverleaf', 'silverleaf_cut', 'young_pine', 'old_stump', 'young_stump', 'rock_a', 'rock_b', 'rock_c'].map((n) => `forest/${n}.glb`),
  ...['grass', 'fern', 'bramble', 'deadwood'].map((n) => `forest/${n}.glb`),
  ...[
    ...['stake_a', 'stake_b', 'stake_c', 'stake_broken', 'stake_rail', 'ivy', 'gate', 'campfire', 'log_seat', 'chest', 'board'],
    ...['barrel', 'crate', 'crate_open', 'sacks', 'goods_table', 'wagon', 'tent', 'tent_torn', 'lumber_yard_ruin', 'forge_ruin', 'study_ruin'],
    ...['lumber_yard', 'saw', 'plank', 'forge', 'weapon_rack', 'study', 'tan_frame', 'hide_wolf', 'hide_scraped'],
    ...['mine', 'mine_boards', 'mine_cart', 'mine_cart_mended', 'mill_holed', 'mill_sound', 'mill_saw_broken', 'mill_wheel', 'mill_wheel_frame', 'mill_saw', 'windfall', 'windfall_cut', 'totem', 'totem_burnt', 'spoil', 'bones', 'signpost', 'hammer', 'strongbox', 'strongbox_lid'],
    'road_wagon', 'road_wheel', 'sound_cart', 'road_camp', 'tongs', 'anvil_block',
  ].map((n) => `outpost/${n}.glb`),
  ...[
    ...['crypt', 'headstone_a', 'headstone_b', 'headstone_c', 'rock_mossy_a', 'rock_mossy_b', 'paving_a', 'paving_b', 'paving_c', 'totem', 'arch', 'arch_wide', 'pillar', 'pillar_broken', 'brazier'],
    ...['tomb', 'tomb_lid'],
  ].map((n) => `crypt/${n}.glb`),
  ...['glowcap', 'hunter', 'weathered_bow', 'arrow', 'nest', 'nest_burnt', 'prop_cracked', 'prop_new'].map((n) => `mine/${n}.glb`),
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
