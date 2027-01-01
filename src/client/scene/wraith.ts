// The Morvane wraith. He has no feet to put anywhere: he hangs in the air, and his robe comes along behind.
import * as THREE from 'three';
import { pulse, through, type Motion, type Rig } from './creatures';

const smooth = (t: number, a = 0, b = 1) => THREE.MathUtils.smoothstep(t, a, b);
const mix = THREE.MathUtils.lerp;
const ROBE = ['robe1', 'robe2', 'robe3'] as const;
/** How high the ends of his robe are off the ground (meters). */
const HANGS = 0.16;
/** How long before a blow is due he draws his arm back for it. */
const DRAWS_BACK_MS = 650;
export const WRAITH_FALLS_MS = 1900;

/** How brightly the chain on him burns: up as he gathers it, and out when he dies. */
export function wraithGlow(m: Motion) {
  if (m.sinceDeath !== null) return through(m.sinceDeath, [[0, 2], [500, 2.4], [WRAITH_FALLS_MS, 0.5]]);
  const flare = m.cast ? smooth(m.cast.progress) : through(m.sinceSlam, [[0, 1], [150, 1.3], [800, 0]]);
  return 1 + 0.25 * Math.sin(m.time * 1.3) + 1.6 * flare;
}

/** Both arms at once: outward is the same for either. */
function arms(r: Rig, bone: 'ua' | 'fa' | 'hand', x: number, out = 0, twist = 0) {
  r.turn(`${bone}_l`, x, twist, out);
  r.turn(`${bone}_r`, x, -twist, -out);
}

export function poseWraith(r: Rig, m: Motion, body: THREE.Object3D) {
  const t = m.time;
  if (m.sinceDeath !== null) return fall(r, m.sinceDeath, body);
  const go = r.ease('go', smooth(m.speed, 0.1, 2.6), 3.5, m.dt);
  const fight = r.ease('fight', m.fighting ? 1 : 0, 3, m.dt);
  const swerve = r.ease('swerve', THREE.MathUtils.clamp(m.turning, -2, 2), 3, m.dt);
  const reel = r.ease('reel', m.reeling ? 1 : 0, m.reeling ? 16 : 4, m.dt);

  // Carried along by the chest, with everything under it a little late
  const lean = 0.3 * go + 0.06 * fight - 0.42 * reel;
  r.turn('spine', lean * 0.5 + 0.03 * Math.sin(t * 0.9), 0, 0.03 * Math.sin(t * 0.7));
  r.turn('chest', lean * 0.5 + 0.04 * Math.sin(t * 1.3 + 0.6));
  r.turn('neck', -lean * 0.45);
  r.turn('head', 0.14 - lean * 0.45 + 0.3 * reel, 0.22 * Math.sin(t * 0.43) * (1 - fight), 0.07 * Math.sin(t * 0.8));
  ROBE.forEach((bone, i) => {
    const late = t * 1.9 - i * 0.95;
    const wave = 0.05 + 0.035 * i;
    r.turn(bone, 0.24 * go + 0.05 * i * go - 0.2 * reel + wave * Math.sin(late) * (1 + 0.5 * go), -0.14 * swerve, 0.7 * wave * Math.sin(late * 0.73 + 1.3) - 0.1 * swerve);
  });

  // At rest they hang a little away from him, and once he is after you they reach.
  const drift = 0.05 * Math.sin(t * 1.1);
  arms(r, 'ua', mix(-0.1, -0.72, fight) + 0.3 * go * (1 - fight) + drift, mix(-0.36, -0.3, fight));
  arms(r, 'fa', mix(-0.22, -0.6, fight) - drift, mix(-0.05, -0.2, fight));
  arms(r, 'hand', mix(0.1, -0.15, fight) + 0.1 * Math.sin(t * 1.5));
  r.turn('ua_l', 0.08 * Math.sin(t * 0.83), 0, 0.05 * Math.sin(t * 0.61));
  r.turn('ua_r', 0.08 * Math.sin(t * 0.77 + 2), 0, 0.05 * Math.sin(t * 0.67 + 1));

  // One long rake, from each side in turn. The arm goes up before it is due, so that it only has to come down.
  const due = m.untilSwing !== null && m.untilSwing < DRAWS_BACK_MS && m.untilSwing > -250;
  const back = r.ease('back', due ? 1 - smooth(m.untilSwing!, DRAWS_BACK_MS * 0.3, DRAWS_BACK_MS) : 0, due ? 20 : 6, m.dt);
  const since = m.sinceSwing;
  const striking = since < 850;
  const k = striking ? through(since, [[0, 1], [420, 1], [850, 0]]) : back;
  if (k > 0.01) {
    const next = (striking ? m.swings : m.swings + 1) % 2;
    const [s, sign] = next ? (['l', 1] as const) : (['r', -1] as const);
    const down = striking ? smooth(since, 0, 170) : 0;
    r.aim(`ua_${s}`, [mix(-1.5, -0.55, down), sign * mix(0.3, -0.75, down), sign * mix(0.15, -0.35, down)], k);
    r.aim(`fa_${s}`, [mix(-1.15, -0.25, down), 0, 0], k);
    r.aim(`hand_${s}`, [mix(-0.4, 0.35, down), 0, 0], k);
    r.turn('chest', mix(-0.1, 0.22, down) * k, sign * mix(0.3, -0.38, down) * k);
    r.turn('spine', 0.1 * down * k, sign * mix(0.1, -0.16, down) * k);
  }

  // The chain: both arms go up and out as it gathers, he rises with them, and then throws them forward.
  const slam = m.cast ? 0 : through(m.sinceSlam, [[0, 1], [380, 1], [950, 0]]);
  const up = Math.max(r.ease('up', m.cast ? smooth(m.cast.progress, 0, 0.55) : 0, m.cast ? 20 : 5, m.dt) * (slam > 0 ? 0 : 1), slam);
  if (up > 0.01) {
    const thrown = slam > 0 ? smooth(m.sinceSlam, 0, 140) : 0;
    const shake = m.cast && m.cast.progress > 0.6 ? 0.02 * Math.sin(t * 42) : 0;
    for (const [s, sign] of [['l', 1], ['r', -1]] as const) {
      r.aim(`ua_${s}`, [mix(-1.1, -1.35, thrown) + shake, sign * mix(0.1, -0.45, thrown), sign * mix(0.95, -0.3, thrown)], up);
      r.aim(`fa_${s}`, [mix(-0.8, -0.05, thrown), 0, sign * mix(0.35, 0, thrown)], up);
      r.aim(`hand_${s}`, [mix(-0.5, 0.25, thrown), 0, 0], up);
    }
    r.turn('spine', mix(-0.12, 0.22, thrown) * up);
    r.turn('chest', mix(-0.2, 0.26, thrown) * up);
    r.turn('head', mix(0.12, -0.3, thrown) * up);
  }

  // The light has him: his arms come up between it and his face.
  if (reel > 0.01) {
    for (const [s, sign] of [['l', 1], ['r', -1]] as const) {
      r.aim(`ua_${s}`, [-1.35, sign * -0.5, sign * -0.25], reel);
      r.aim(`fa_${s}`, [-1.25, sign * -0.35, 0], reel);
    }
  }
  body.rotation.set(0, 0, -0.05 * swerve + 0.05 * reel * Math.sin(t * 9));
  body.position.set(0, HANGS + 0.06 * Math.sin(t * 1.25) + 0.22 * up * (slam > 0 ? 0 : 1), 0.45 * pulse(since, 500) * 0.6 - 0.25 * reel);
}

/** What held him up lets go: he sinks into his robe, and then goes over on his face. */
function fall(r: Rig, since: number, body: THREE.Object3D) {
  const sink = smooth(since, 0, 800);
  const over = smooth(since, 500, WRAITH_FALLS_MS) ** 1.5;
  const arch = 1 - smooth(since, 200, 700);
  r.turn('spine', -0.25 * arch * sink + 0.1 * over);
  r.turn('chest', -0.3 * arch * sink + 0.06 * over);
  r.turn('head', mix(0.5 * sink, -0.15, over), 0.5 * over);
  // His robe is under him until he has gone over, and lies out flat behind him after that.
  const folded = sink * (1 - over);
  r.turn('robe1', 0.75 * folded);
  r.turn('robe2', 0.6 * folded + 0.05 * over);
  r.turn('robe3', 0.5 * folded + 0.06 * over, 0, 0.1 * over);
  r.turn('ua_l', -0.5 * folded - 0.25 * over, 0, 0.1 * over);
  r.turn('ua_r', -0.5 * folded - 0.1 * over, 0, 0.35 * over);
  r.turn('fa_l', -0.35 * folded, 0, 0.5 * over);
  r.turn('fa_r', -0.35 * folded, 0, 0.15 * over);
  body.rotation.set(1.5 * over, 0, 0);
  body.position.set(0, mix(HANGS, 0.2, over) - 1.0 * folded, -1.15 * over);
}
