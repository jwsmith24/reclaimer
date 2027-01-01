// The Everburning Lantern on the hero's belt. It hangs, so it stays upright and swings as he moves.
import { useMemo } from 'react';
import * as THREE from 'three';
import { controller } from '../controller';
import { useGltf } from './assets';
import type { Rig } from './creatures';
import { flaring } from './light';

/** Where its strap comes off his belt, in front of his right hip and over the pouch there. */
const HOOK = new THREE.Vector3(-0.2, 1.05, 0.165);
/** How far down the strap holds it (meters). */
const STRAP = 0.1;
/** His leg holds it off a little. */
const LEANS = -0.12;
/** How fast it swings, and how soon it stops. */
const PULL = 60;
const DRAG = 5;
/** As far as it swings (radians). */
const MOST = 0.5;

const at = new THREE.Vector3();
const was = new THREE.Vector3();
const moves = new THREE.Vector3();

/** It, and what hangs it from him again each frame. */
export function useLantern() {
  const gltf = useGltf('gear/lantern.glb');
  return useMemo(() => {
    const lantern = new THREE.Group();
    const body = gltf.scene.clone();
    body.position.y = -STRAP;
    body.rotation.y = 0.5;
    body.scale.setScalar(0.85);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.02, STRAP + 0.02, 0.006).translate(0, -STRAP / 2, 0), new THREE.MeshLambertMaterial({ color: '#2b1c12' }));
    strap.raycast = () => {};
    lantern.add(body, strap);
    let glass: THREE.MeshStandardMaterial | undefined;
    body.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.raycast = () => {};
      o.castShadow = true;
      glass = o.material as THREE.MeshStandardMaterial;
    });
    lantern.rotation.order = 'YXZ';
    lantern.visible = false;
    const swing = { x: 0, z: 0, vx: 0, vz: 0 };
    const pace = new THREE.Vector3();
    const hang = (rig: Rig, dt: number, carried: boolean) => {
      const fresh = !lantern.visible;
      lantern.visible = carried;
      if (!carried || !dt) return;
      rig.point('hips', HOOK, at);
      was.copy(lantern.position);
      lantern.position.copy(at);
      // Set down somewhere else, it did not fly there.
      if (fresh || was.distanceToSquared(at) > 1) {
        pace.set(0, 0, 0);
        return;
      }
      // What his hips do to it: it lags as they set off, and goes on as they stop.
      moves.subVectors(at, was).divideScalar(dt);
      const [ax, az] = [moves.x - pace.x, moves.z - pace.z];
      pace.lerp(moves, 1 - Math.exp(-dt * 12));
      const [s, c] = [Math.sin(controller.yaw), Math.cos(controller.yaw)];
      const [ahead, left] = [ax * s + az * c, ax * c - az * s];
      const step = Math.min(dt, 0.033);
      swing.vx += (-PULL * swing.x + ahead * 7) * step;
      swing.vz += (-PULL * swing.z - left * 7) * step;
      swing.vx *= Math.exp(-DRAG * step);
      swing.vz *= Math.exp(-DRAG * step);
      swing.x = THREE.MathUtils.clamp(swing.x + swing.vx * step, -MOST, 0.08);
      swing.z = THREE.MathUtils.clamp(swing.z + swing.vz * step, -MOST, 0.1);
      lantern.rotation.set(LEANS + swing.x, controller.yaw, swing.z);
      if (glass) glass.emissiveIntensity = 3 + 0.25 * Math.sin(performance.now() / 110) + 5 * flaring();
    };
    return { lantern, hang };
  }, [gltf]);
}
