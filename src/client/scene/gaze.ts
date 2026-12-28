// When the hero blinks, and where the eyes wander. It all follows from the time alone.
import * as THREE from 'three';

const { lerp: mix, smoothstep: smooth } = THREE.MathUtils;

/** Seconds between blinks, on average. */
const BLINK_EVERY = 3.6;
/** Seconds the eyes rest on one thing. */
const GLANCE = 1.7;

/** The same number from 0 to 1 every time for a whole number. */
const chance = (n: number) => THREE.MathUtils.euclideanModulo(Math.sin(n * 127.1 + 11.7) * 43758.5453, 1);

/** Down fast, up slower, in seconds. */
const lid = (t: number) => smooth(t, 0, 0.07) * (1 - smooth(t, 0.11, 0.27));

/** How far the eyes are closed by blinking, from 0 to 1. Uneven, and now and then twice in a row. */
export function blink(time: number) {
  const n = Math.floor(time / BLINK_EVERY);
  const t = time - n * BLINK_EVERY - chance(n) * (BLINK_EVERY - 0.8);
  return Math.max(lid(t), chance(n + 0.5) > 0.8 ? lid(t - 0.36) : 0);
}

/** Where the eyes wander to: + is to the left, and + is down. They jump, and then hold still. */
export function glance(time: number): [aside: number, down: number] {
  const n = Math.floor(time / GLANCE);
  const at = (n: number): [number, number] => (chance(n + 0.25) < 0.45 ? [0, 0] : [(chance(n) - 0.5) * 0.5, (chance(n + 0.75) - 0.4) * 0.16]);
  const [a, b] = [at(n - 1), at(n)];
  const k = smooth(time - n * GLANCE, 0, 0.06);
  return [mix(a[0], b[0], k), mix(a[1], b[1], k)];
}
