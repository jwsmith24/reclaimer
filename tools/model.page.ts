// What tools/model.ts opens in the browser: one model on a gray background, seen from several sides or playing a clip.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { loadClip, play } from '../src/client/scene/clips';
import { Rig } from '../src/client/scene/creatures';
import { weathered } from '../src/client/scene/surfaces';

export interface Sitting {
  model: string;
  /** The pieces to show, or all of them. */
  show?: string[];
  /** Get close to these pieces, or bones. */
  near?: string;
  clip?: string;
  /** How wide each picture is, and how high. */
  size: [number, number];
}

export async function photograph({ model, show, near, clip, size: [w, h] }: Sitting) {
  const { scene: loaded } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`/models/${model}.glb`);
  let bones = false;
  loaded.traverse((o) => void (bones ||= (o as THREE.Bone).isBone));
  const rig = bones ? new Rig(loaded) : null;
  const root = rig?.root ?? loaded;
  const pieces: { name: string; triangles: number }[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    pieces.push({ name: m.name, triangles: (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3 });
    m.visible = !show || show.includes(m.name);
    if (rig || !m.geometry.hasAttribute('_surface')) return;
    const paint = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    paint.onBeforeCompile = weathered;
    m.material = paint;
  });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x50555a);
  const sun = new THREE.DirectionalLight(0xfff0dd, 4);
  sun.position.set(5, 5, 4);
  const behind = new THREE.DirectionalLight(0xccd8ff, 1.6);
  behind.position.set(-4, 4, -5);
  scene.add(root, new THREE.HemisphereLight(0xdde6ff, 0x554433, 1.8), sun, behind);
  root.updateMatrixWorld(true);

  const box = new THREE.Box3();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh || (near ? m.name !== near : !m.visible)) return;
    if (m.isSkinnedMesh) m.computeBoundingBox();
    box.union(m.isSkinnedMesh ? m.boundingBox! : new THREE.Box3().setFromObject(m));
  });
  const bone = near && box.isEmpty() ? root.getObjectByName(near) : null;
  if (bone) box.setFromCenterAndSize(bone.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0.3, 0.3, 0.3));
  if (box.isEmpty()) throw new Error(`Nothing to see. It has ${pieces.map((p) => p.name).join(', ')}.`);
  const middle = box.getCenter(new THREE.Vector3());
  const across = box.getSize(new THREE.Vector3());

  const recorded = clip ? loadClip((await import(`../src/client/scene/clips/${clip}.json`)).default) : null;
  const [columns, rows] = recorded ? [6, 2] : [4, 1];
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(w * columns, h * rows);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setScissorTest(true);
  document.body.append(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(26, w / h, 0.01, 200);
  // Far enough for its height, and for its width whichever way it is turned
  const far = (Math.max(across.y, (Math.hypot(across.x, across.z) * h) / w) / 2 / Math.tan((13 * Math.PI) / 180)) * 1.1;
  for (let i = 0; i < columns * rows; i++) {
    // From in front, each side of it, and behind; or, with a clip, a little to one side throughout
    const turn = recorded ? 0.4 : [0.35, 1.5, Math.PI + 0.5, -1.2][i];
    if (rig && recorded) {
      root.position.y = play(rig, recorded, i / (columns * rows - +!!recorded.travel), 1);
      rig.settle(1);
    }
    camera.position.set(middle.x + Math.sin(turn) * far, middle.y + far * 0.12, middle.z + Math.cos(turn) * far);
    camera.lookAt(middle);
    const at = [(i % columns) * w, (rows - 1 - Math.floor(i / columns)) * h, w, h] as const;
    renderer.setViewport(...at);
    renderer.setScissor(...at);
    renderer.render(scene, camera);
  }
  return { pieces, size: [w * columns, h * rows] };
}
