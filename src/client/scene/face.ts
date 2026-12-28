// The hero's face: blinking, looking about, and what fighting does to it. The bones are in art/hero.py (FACE_BONES).
import * as THREE from 'three';
import { pulse, through, type Rig } from './creatures';
import { blink, glance } from './gaze';

const { clamp, lerp: mix, smoothstep: smooth } = THREE.MathUtils;

/** How far a lid turns to close: SHUT in art/hero.py. */
const SHUT = 0.5;

export interface FaceMotion {
  time: number;
  dt: number;
  pace: number;
  /** Weapon out, or in a fight. */
  drawn: boolean;
  /** Eyes on the work in hand: down, and still. */
  busy: boolean;
  /** Which way the target is, + to the left, or null without one. */
  bearing: number | null;
  /** Progress of a Heavy Swing wind-up, or of taking aim, from 0 to 1, or null. */
  windUp: number | null;
  aim: number | null;
  /** The last blow was a special one. */
  special: boolean;
  /** Milliseconds since each. */
  sinceSwing: number;
  sinceHit: number;
}

/** Call after the body is posed. */
export function poseFace(r: Rig, m: FaceMotion) {
  const fight = r.ease('fight', m.drawn ? 1 : 0, 5, m.dt);
  const busy = r.ease('busy', m.busy ? 1 : 0, 5, m.dt);
  const aiming = r.ease('aiming', m.aim !== null ? 1 : 0, 9, m.dt);
  const winded = r.ease('winded', clamp(m.pace - 1, 0, 1), 1.2, m.dt);
  const breath = 0.5 + 0.5 * Math.sin(m.time * mix(1.7, 7, winded));
  // Teeth set while a heavy blow is gathered, and a shout as it goes
  const strain = m.windUp === null ? 0 : smooth(m.windUp, 0, 0.3);
  const shout = pulse(m.sinceSwing, m.special ? 520 : 300) * (m.special ? 1 : 0.4);
  const pain = m.sinceHit < 420 ? through(m.sinceHit, [[0, 0], [50, 1], [180, 1], [420, 0]]) : 0;
  const effort = Math.max(strain, shout, pain);

  const [aside, down] = glance(m.time);
  const roam = (1 - busy) * (1 - aiming) * (m.bearing === null ? 1 : 0.15);
  const yaw = clamp(aside * roam + r.ease('bearing', clamp(m.bearing ?? 0, -0.32, 0.32), 14, m.dt), -0.34, 0.34);
  const pitch = down * roam + 0.2 * busy;
  // The upper lids ride along with the eyes.
  const narrow = clamp(0.05 * fight + 0.08 * strain + 0.1 * shout + 0.36 * pain + 0.06 * aiming + pitch * 0.7, -0.06, SHUT);
  const shut = blink(m.time) * (1 - aiming);
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    r.snap(`eye_${side}`, pitch, yaw);
    // The eye away from the string half closes to aim.
    r.snap(`lid_${side}`, mix(narrow + (side === 'l' ? 0.16 * aiming : 0), SHUT, shut));
    const frown = 0.4 * fight + 0.3 * aiming + 0.7 * effort;
    r.turn(`brow_${side}`, 0.022 * Math.min(1, frown) + 0.008 * shut - 0.012 * (1 - fight) * smooth(Math.abs(aside), 0.12, 0.25) * roam, 0, s * 0.14 * Math.min(1, frown));
  }
  r.turn('jaw', 0.17 * shout + 0.1 * pain + winded * (0.05 + 0.05 * breath) - 0.012 * strain);
}
