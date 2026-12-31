// What can be mined: a heap of rock with ore in it, the loose pieces that lie on it, and what is left once it is mined out.
// Each kind is one sculpted model in public/models/ore, with these three in it by name: `ore`, `lump` and `spent`.
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { NodeEntity } from '../../core/types';

export type OreKind = 'iron' | 'darkIron' | 'ember';

/** Which ore a node holds, if any. */
export const oreIn = (type: NodeEntity['nodeType']): OreKind | null =>
  type === 'rock' || type === 'richOre' ? 'iron' : type === 'darkIron' || type === 'ember' ? type : null;

/** How brightly each glows by itself while it is whole. */
const GLOW: Record<OreKind, number> = { iron: 0, darkIron: 0.9, ember: 0.85 };
/** In how many steps the heat goes out of ember as it is mined. */
const STEPS = 4;
/** The most loose pieces on a heap. */
const PIECES = 12;

const part = (gltf: GLTF, name: string) => gltf.scene.getObjectByName(name) as THREE.Mesh;

const looks = new Map<string, THREE.MeshLambertMaterial>();

/**
 * How a kind looks with so much of its heat left (0 to 1). All that look alike share one. Its twin has the glow of
 * something under the pointer. It has no shine, which would turn whole faces white.
 */
export function oreLook(gltf: GLTF, kind: OreKind, heat: number, lit = false): THREE.MeshLambertMaterial {
  const step = Math.ceil(heat * STEPS);
  const key = `${kind} ${step} ${lit}`;
  let m = looks.get(key);
  if (!m) {
    const { map, normalMap, emissiveMap } = part(gltf, 'ore').material as THREE.MeshStandardMaterial;
    // Under the pointer the whole of it glows, by its own colors, as well as what is hot.
    m = new THREE.MeshLambertMaterial({ map, normalMap, emissiveMap: lit ? map : emissiveMap });
    if (lit) m.emissive.set('#ffe9a0').multiplyScalar(0.9);
    else m.emissive.setScalar((GLOW[kind] * step) / STEPS);
    // The blue goes out of the rock along with the ore, so that nobody takes it for more.
    if (kind === 'darkIron' && !step) m.color.set('#fff0dc');
    m.userData = { lit, twin: () => oreLook(gltf, kind, heat, !lit) };
    looks.set(key, m);
  }
  return m;
}

const places = new Map<OreKind, THREE.Matrix4[]>();

/** Where the loose pieces lie on a heap: each dropped straight down onto it, so that none float. */
function placesOn(heap: THREE.Mesh, kind: OreKind): THREE.Matrix4[] {
  let all = places.get(kind);
  if (all) return all;
  const o = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const lean = new THREE.Quaternion();
  const ray = new THREE.Raycaster();
  const rock = new THREE.Mesh(heap.geometry, new THREE.MeshBasicMaterial());
  all = [];
  for (let i = 0; i < PIECES; i++) {
    const out = 0.25 + ((i * 5) % PIECES) * 0.052;
    ray.set(new THREE.Vector3(Math.sin(i * 2.4) * out, 10, Math.cos(i * 2.4) * out), new THREE.Vector3(0, -1, 0));
    const [hit] = ray.intersectObject(rock);
    if (!hit) continue;
    o.position.copy(hit.point);
    if (kind === 'darkIron') {
      // Crystals grow out of the rock.
      o.quaternion.setFromAxisAngle(up, i * 1.7).premultiply(lean.setFromUnitVectors(up, hit.face!.normal.clone().lerp(up, 0.45).normalize()));
      o.position.y -= 0.03;
      o.scale.setScalar(0.65 + ((i * 7) % 5) * 0.1);
    } else {
      o.rotation.set(i, i * 1.5, 0.4);
      o.position.y += 0.03;
      o.scale.setScalar(0.6 + ((i * 7) % 5) * 0.13);
    }
    o.updateMatrix();
    all.push(o.matrix.clone());
  }
  places.set(kind, all);
  return all;
}

/** The loose pieces for one heap. Lower its `count` as they are mined: the last to be laid go first. */
export function loosePieces(gltf: GLTF, kind: OreKind): THREE.InstancedMesh {
  const at = placesOn(part(gltf, 'ore'), kind);
  const pieces = new THREE.InstancedMesh(part(gltf, 'lump').geometry, oreLook(gltf, kind, 1), at.length);
  at.forEach((m, i) => pieces.setMatrixAt(i, m));
  pieces.computeBoundingSphere();
  pieces.castShadow = pieces.receiveShadow = true;
  return pieces;
}

export const heapOf = (gltf: GLTF) => part(gltf, 'ore').geometry;
export const spentOf = (gltf: GLTF) => part(gltf, 'spent').geometry;
