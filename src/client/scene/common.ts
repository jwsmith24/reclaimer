import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { useGame, sendIntent, setUi, gameStore } from '../store';
import { wasClick } from '../controller';
import type { Entity } from '../../core/types';

/** Comma-joined ids of entities of one type. Strings compare by value, so this only re-renders on add/remove. */
export function useEntityIds(type: Entity['type']): string[] {
  const joined = useGame((s) =>
    Object.values(s.entities)
      .filter((e) => e.type === type)
      .map((e) => e.id)
      .join(','),
  );
  return joined ? joined.split(',') : [];
}

/** Where the mist turns solid (meters ahead of the camera). Nothing past it is drawn. */
export const MIST_END = 90;

const frustum = new THREE.Frustum();
const seen = new THREE.Matrix4();
const ahead = new THREE.Vector3();
const eye = new THREE.Vector3();
const ball = new THREE.Sphere();

/** What the camera can see, for things three.js can't leave out by itself: instances, and bodies that move with their bones. */
export const view = {
  /** Once a frame, as soon as the camera is in place. */
  update(camera: THREE.Camera) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    camera.getWorldDirection(ahead);
    camera.getWorldPosition(eye);
  },
  /** Whether any of a ball is in view and this side of the mist. */
  sees(x: number, y: number, z: number, radius: number) {
    if ((x - eye.x) * ahead.x + (y - eye.y) * ahead.y + (z - eye.z) * ahead.z > MIST_END + radius) return false;
    ball.center.set(x, y, z);
    ball.radius = radius;
    return frustum.intersectsSphere(ball);
  },
  /** The same for the shadow of something that size standing there. The sun is to the south-west, so it falls the other way. */
  seesShadow(x: number, y: number, z: number, radius: number) {
    return view.sees(x - radius * 0.75, y - radius, z + radius * 0.5, radius);
  },
};

export const smoothing = (dt: number, rate = 12) => 1 - Math.exp(-dt * rate);

/** When an entity last took a click, so a decor tree behind it in the same click stays quiet. */
export let entityClickAt = -1e9;

/** Pointer handlers shared by everything clickable in the world. */
export function clickable(id: string, kind: 'target' | 'interact') {
  return {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.button !== 0 || !wasClick()) return;
      const e2 = gameStore.get()?.entities[id];
      entityClickAt = performance.now();
      // Corpses are looted rather than targeted (with every corpse nearby); shift-click takes it all.
      if (e2?.type === 'enemy' && e2.state === 'dead') {
        sendIntent({ type: 'interact', targetId: id, lootAll: e.nativeEvent.shiftKey });
      } else if (kind === 'target') sendIntent({ type: 'target', targetId: id });
      else sendIntent({ type: 'interact', targetId: id });
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setUi({ hoverId: id });
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      setUi({ hoverId: null });
      document.body.style.cursor = '';
    },
  };
}
