import { addEffect, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { radiusOf } from '../../core/interact';
import { dist } from '../../core/world';
import { useGame, sendIntent, setUi, gameStore, config, localPlayer, uiStore, world } from '../store';
import { controller, wasClick } from '../controller';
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

let foundryDue = false;
/**
 * Whether it is time to have the foundry ready. Nobody gets there before the way is open, but by then you are at its doors with
 * no time to spare, so it is made ready on the way: from when you go down the mine with what it takes to get across the chasm.
 */
export function useFoundryDue(): boolean {
  return useGame((s) => {
    const p = s.entities[s.playerId];
    if (s.flags.foundryOpen) return true;
    if (p?.type !== 'player' || !p.upgrades.includes('grapplingHook')) return (foundryDue = false);
    // And it stays, whoever turns back.
    return (foundryDue ||= world.below(p.pos) === 'mine');
  });
}

/** Where the mist turns solid (meters ahead of the camera). Nothing past it is drawn. */
export const MIST_END = 90;

/** The most pixels to draw to a CSS pixel. Phones have very fine screens and small graphics chips. */
export const FINEST = Math.max(1, Math.min(window.devicePixelRatio, uiStore.get().touch ? 1.5 : 2));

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
  /** How far from the camera this is. */
  distance(x: number, y: number, z: number) {
    return Math.hypot(x - eye.x, y - eye.y, z - eye.z);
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

/** When the browser began the frame being drawn, by `performance.now()`. */
const frame = { began: 0 };
addEffect((t) => void (frame.began = t));
/**
 * How long ago that was (ms). Frames are shown at even intervals, but a tick of the core can hold up the work on one.
 * What moves has to be where it is when the frame is due, not when we get round to it, or it goes by fits and starts.
 */
export function sinceFrame() {
  const late = performance.now() - frame.began;
  return late > 0 && late < 100 ? late : 0;
}
/** Makes the time between frames, as every `useFrame` gets it, the time between when they began. */
export function steady(clock: THREE.Clock) {
  clock.getDelta = () => {
    if (!clock.running) {
      clock.start();
      return 0;
    }
    const now = performance.now() - sinceFrame();
    const dt = Math.max(0, (now - clock.oldTime) / 1000);
    clock.oldTime = now;
    clock.elapsedTime += dt;
    return dt;
  };
}

/**
 * Leaves where everything in a group is as it was, for as long as `still` says so. The renderer works it out for every
 * last thing in the world at every frame, moved or not, seen or not, and a phone feels it.
 */
export function holdStill(group: THREE.Object3D, still: () => boolean) {
  const place = THREE.Object3D.prototype.updateMatrixWorld;
  group.updateMatrixWorld = (force) => {
    if (!still()) place.call(group, force);
  };
}

export const smoothing = (dt: number, rate = 12) => 1 - Math.exp(-dt * rate);

/** When an entity last took a click, so a decor tree behind it in the same click stays quiet. */
export let entityClickAt = -1e9;

/** A tap on something: use it, or select an enemy. If it is out of reach, go there first; a second tap on an enemy closes in. */
function tapEntity(e: Entity) {
  const fighting = e.type === 'enemy' && e.state !== 'dead';
  if (fighting && localPlayer()?.targetId !== e.id) return sendIntent({ type: 'target', targetId: e.id });
  controller.goTo({ id: e.id, act: fighting ? 'attack' : 'interact' });
}

/** A click on bare ground clears the target. A tap goes there, or to the small thing a fingertip just missed. */
export function clickGround(e: ThreeEvent<MouseEvent>) {
  if (e.button !== 0 || !wasClick()) return;
  if (!uiStore.get().touch) return sendIntent(localPlayer()?.cast?.fishing ? { type: 'interact' } : { type: 'target', targetId: null });
  const at = { x: e.point.x, z: e.point.z };
  const missed = Object.values(gameStore.get()?.entities ?? {})
    .filter((o) => (o.type === 'enemy' && (o.state !== 'dead' || o.loot.length > 0)) || (o.type === 'node' && !o.readyAt) || o.type === 'bag')
    .map((o) => ({ o, off: dist(o.pos, at) - radiusOf(o, config) }))
    .sort((a, b) => a.off - b.off)[0];
  if (missed && missed.off < 0.8) tapEntity(missed.o);
  else if (localPlayer()?.upgrades.includes('fishingRod') && (world.zoneAt(at) === 'foundry' ? world.toLava(at) : world.toWater(at)) < 0) controller.goTo({ at, within: 3.5, then: () => sendIntent({ type: 'interact' }) });
  else controller.goTo({ at });
}

/** Pointer handlers shared by everything clickable in the world. */
export function clickable(id: string, kind: 'target' | 'interact') {
  return {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.button !== 0 || !wasClick()) return;
      const e2 = gameStore.get()?.entities[id];
      entityClickAt = performance.now();
      if (uiStore.get().touch) return void (e2 && tapEntity(e2));
      // Corpses are looted rather than targeted (with every corpse nearby); shift-click takes it all.
      if (e2?.type === 'enemy' && e2.state === 'dead') {
        sendIntent({ type: 'interact', targetId: id, lootAll: e.nativeEvent.shiftKey });
      } else if (kind === 'target') sendIntent({ type: 'target', targetId: id });
      else sendIntent({ type: 'interact', targetId: id });
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setUi({ hoverId: id });
      const e2 = gameStore.get()?.entities[id];
      document.body.style.cursor = `var(--cursor-${e2?.type === 'enemy' && e2.state !== 'dead' ? 'attack' : 'use'})`;
    },
    onPointerOut: () => {
      setUi({ hoverId: null });
      document.body.style.cursor = '';
    },
  };
}

/** How far along a cast is, from 0 to 1. */
export const castProgress = (c: { startedAt: number; endsAt: number }) =>
  Math.min(1, Math.max(0, (Date.now() - c.startedAt) / (c.endsAt - c.startedAt)));
