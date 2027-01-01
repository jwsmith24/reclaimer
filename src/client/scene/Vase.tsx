// The vase of flowers on the mage's counter, and the jar like it that your camp comes in.
import type { ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const GLAZE = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 });
const MATT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });

/** One color all over, or by height, so that everything here is a mesh or two. */
function tint(g: THREE.BufferGeometry, color: string | ((y: number) => string)) {
  const at = g.getAttribute('position');
  const c = new THREE.Color();
  const colors = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) c.set(typeof color === 'string' ? color : color(at.getY(i))).toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const PROFILE = [[0, 0], [0.05, 0], [0.056, 0.006], [0.082, 0.05], [0.0945, 0.099], [0.0946, 0.101], [0.0945, 0.106], [0.0943, 0.108], [0.0932, 0.117], [0.093, 0.119], [0.0905, 0.135], [0.09, 0.137], [0.066, 0.178], [0.043, 0.2], [0.038, 0.218], [0.044, 0.238], [0.054, 0.246], [0.049, 0.247], [0.034, 0.22], [0.034, 0.19]];
const VASE = tint(
  new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 28),
  (y) => (y > 0.24 ? '#a3946e' : y > 0.118 && y < 0.136 ? '#a3946e' : y > 0.1 && y < 0.107 ? '#a3946e' : '#23494f'),
);
/** Seven stems out of one neck. `droop` lays them wider. */
function bunch(droop: number) {
  const parts: THREE.BufferGeometry[] = [];
  const COLORS = ['#a8433c', '#d9cba6', '#b98432', '#8a4a66', '#d9cba6', '#a8433c', '#b98432'];
  COLORS.forEach((color, i) => {
    const turn = i * 2.4;
    const lean = (i ? 0.055 + 0.022 * (i % 3) : 0.01) * droop;
    const tall = 0.17 + 0.028 * ((i * 5) % 4) - 0.02 * droop;
    const top = new THREE.Vector3(Math.cos(turn) * lean, tall, Math.sin(turn) * lean);
    const stem = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, -0.04, 0), new THREE.Vector3(top.x * 0.25, tall * 0.6, top.z * 0.25), top);
    parts.push(tint(new THREE.TubeGeometry(stem, 6, 0.0028, 4).toNonIndexed(), '#46592f'));
    const face = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(top.x * 2.4, 0.1, top.z * 2.4).normalize());
    for (let k = 0; k < 6; k++) {
      const petal = new THREE.SphereGeometry(0.0125, 6, 4).toNonIndexed().scale(1.25, 0.35, 0.8).translate(0.0155, 0, 0).rotateZ(0.35).rotateY((k * Math.PI) / 3);
      parts.push(tint(petal.applyQuaternion(face).translate(top.x, top.y, top.z), color));
    }
    parts.push(tint(new THREE.SphereGeometry(0.0085, 6, 5).toNonIndexed().applyQuaternion(face).translate(top.x, top.y + 0.003, top.z), '#6b4a1e'));
    const leaf = new THREE.SphereGeometry(0.02, 6, 4).toNonIndexed().scale(1, 0.15, 0.4).translate(0.02, 0, 0).rotateZ(0.5).rotateY(-turn);
    parts.push(tint(leaf.translate(top.x * 0.3, tall * 0.5, top.z * 0.3), '#506a38'));
  });
  for (const g of parts) for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
  return mergeGeometries(parts);
}
const STANDING = bunch(1);

/** What the mage keeps a camp in. */
export const Jar = (props: ThreeElements['mesh']) => <mesh geometry={VASE} material={GLAZE} raycast={() => {}} {...props} />;

/** On the mage's counter. */
export const CounterVase = (props: ThreeElements['group']) => (
  <group {...props}>
    <Jar />
    <mesh geometry={STANDING} material={MATT} position={[0, 0.2, 0]} raycast={() => {}} />
  </group>
);
