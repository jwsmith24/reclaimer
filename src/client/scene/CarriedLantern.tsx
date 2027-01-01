// The Everburning Lantern, which floats along beside the hero and leaves both his hands free.
import { useMemo } from 'react';
import * as THREE from 'three';
import { controller } from '../controller';
import { world } from '../store';
import { useGltf } from './assets';
import { smoothing } from './common';
import { lanternAt } from './light';

/** Where it likes to be: to his left, a little ahead, and about as high as his head (meters). */
const BESIDE = { left: 0.75, ahead: 0.25, up: 1.75 };
/** Further off than this it was set down somewhere else, and did not fly there. */
const LEFT_BEHIND = 6;
/** How far it leans into where it is going, for each meter a second. */
const LEANS = 0.07;

const to = new THREE.Vector3();
const was = new THREE.Vector3();

/** It, and what moves it each frame. */
export function useLantern() {
  const gltf = useGltf('gear/lantern.glb');
  return useMemo(() => {
    const lantern = new THREE.Group();
    const body = gltf.scene.clone();
    lantern.add(body);
    let glass: THREE.MeshStandardMaterial | undefined;
    body.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.raycast = () => {};
      o.castShadow = true;
      glass = o.material as THREE.MeshStandardMaterial;
    });
    lantern.visible = false;
    let bright = 1;
    const float = (dt: number, owned: boolean) => {
      const fresh = !lantern.visible;
      lantern.visible = owned;
      if (!owned || !dt) return;
      const t = performance.now() / 1000;
      const { pos, yaw } = controller;
      const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
      to.set(pos.x + c * BESIDE.left + s * BESIDE.ahead, 0, pos.z - s * BESIDE.left + c * BESIDE.ahead);
      to.y = world.heightAt(pos.x, pos.z) + BESIDE.up + Math.sin(t * 1.7) * 0.05 + Math.sin(t * 0.9) * 0.03;
      was.copy(lantern.position);
      // It keeps up, but only just.
      if (fresh || was.distanceTo(to) > LEFT_BEHIND) lantern.position.copy(was.copy(to));
      else lantern.position.lerp(to, smoothing(dt, 7));
      const [vx, vz] = [(lantern.position.x - was.x) / dt, (lantern.position.z - was.z) / dt];
      const ease = smoothing(dt, 6);
      lantern.rotation.x += (THREE.MathUtils.clamp(vz * LEANS, -0.4, 0.4) - lantern.rotation.x) * ease;
      lantern.rotation.z += (THREE.MathUtils.clamp(-vx * LEANS, -0.4, 0.4) - lantern.rotation.z) * ease;
      body.rotation.y = t * 0.3;
      lanternAt.copy(lantern.position);
      // Hardly lit by day, and it comes up in the dark.
      bright += ((world.below(pos) ? 1 : 0.25) - bright) * smoothing(dt, 2);
      if (glass) glass.emissiveIntensity = bright * (3.2 + 0.3 * Math.sin(t * 9));
    };
    return { lantern, float };
  }, [gltf]);
}
