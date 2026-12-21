// KayKit models (CC0, Kay Lousberg, www.kaylousberg.com), served from public/models.
import { useMemo } from 'react';
import { useLoader, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/** Resolves under Vite's base so the build also works from a sub-path (e.g. GitHub Pages). */
export const modelUrl = (path: string) => `${import.meta.env.BASE_URL}models/${path}`;

export const useGltf = (path: string): GLTF => useLoader(GLTFLoader, modelUrl(path));

export const ALL_MODELS = [
  'Knight.glb',
  'env/tree_single_A.gltf',
  'env/tree_single_B.gltf',
  'env/tree_single_A_cut.gltf',
  'env/tree_single_B_cut.gltf',
  'env/rock_single_C.gltf',
  'env/rock_single_E.gltf',
  'env/rock_single_D.gltf',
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

/** Starts every download at once instead of one suspense waterfall per component. */
export function preloadModels() {
  for (const m of ALL_MODELS) useLoader.preload(GLTFLoader, modelUrl(m));
}

/** A copy of a static model with its own materials, so hover glow stays per entity. */
export function cloneStatic(scene: THREE.Object3D): THREE.Object3D {
  const c = scene.clone(true);
  c.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = (m.material as THREE.Material).clone();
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
    m.material = (m.material as THREE.Material).clone();
    m.castShadow = true;
    m.frustumCulled = false;
  });
  return c;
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
