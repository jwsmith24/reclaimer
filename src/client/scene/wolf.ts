// How the wolf moves. Mixamo only has clips for two legs, so its gaits are worked out here: each paw
// is given a path that stays put while it bears weight, and the leg is bent to reach it.
import * as THREE from 'three';
import { pulse, through, type Motion, type Rig } from './creatures';

const { clamp, lerp: mix, euclideanModulo: wrap } = THREE.MathUtils;
const smooth = (t: number, a = 0, b = 1) => THREE.MathUtils.smoothstep(t, a, b);

/** Side view: up and forward. Turning by a positive angle tips forward down, as `Rig.turn` does. */
type P = { y: number; z: number };
const at = (y: number, z: number): P => ({ y, z });
const add = (a: P, b: P) => at(a.y + b.y, a.z + b.z);
const sub = (a: P, b: P) => at(a.y - b.y, a.z - b.z);
const spin = (p: P, a: number) => at(p.y * Math.cos(a) - p.z * Math.sin(a), p.y * Math.sin(a) + p.z * Math.cos(a));
const angle = (p: P) => Math.atan2(p.z, p.y);
const size = (p: P) => Math.hypot(p.y, p.z);
const near = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// Where its joints rest, from art/creatures.py.
const HIPS = at(0.9, -0.5);
const CHEST = at(0.93, -0.12);
/** Shoulder, elbow, wrist, toe; and hip, stifle, hock, toe. */
const LEGS = {
  f: [at(0.84, 0.36), at(0.48, 0.27), at(0.11, 0.31), at(0.04, 0.44)],
  h: [at(0.86, -0.48), at(0.53, -0.36), at(0.3, -0.66), at(0.05, -0.56)],
};

/** How it goes at a walk, a trot and a gallop. Phases are when each paw lands, in strides. */
const GAITS = [
  { stride: 1.25, bears: 0.56, lift: 0.1, hr: 0.5, fl: 0.25, fr: 0.75 },
  { stride: 1.7, bears: 0.4, lift: 0.14, hr: 0.5, fl: 0.5, fr: 1 },
  { stride: 2.9, bears: 0.22, lift: 0.24, hr: 0.12, fl: 0.58, fr: 1.45 },
];
type Gait = (typeof GAITS)[number];

function gaitAt(speed: number): Gait {
  const trot = smooth(speed, 2, 2.8);
  const run = smooth(speed, 3.8, 5.4);
  const g = {} as Gait;
  for (const key of Object.keys(GAITS[0]) as (keyof Gait)[]) g[key] = mix(mix(GAITS[0][key], GAITS[1][key], trot), GAITS[2][key], run);
  return g;
}

/** Meters per stride. */
export const wolfStride = (speed: number) => gaitAt(speed).stride;

/** Where a paw is, from where it rests, `t` strides after landing; and how far it is folded back. */
function paw(t: number, g: Gait) {
  const q = wrap(t, 1);
  const span = g.bears * g.stride;
  if (q < g.bears) {
    const s = q / g.bears;
    return { z: span * (0.5 - s), y: 0, fold: smooth(s, 0.6, 1) * 0.5, lands: 1 - smooth(s, 0, 0.3) };
  }
  // Forward again, leaving and meeting the ground at the ground's own pace.
  const s = (q - g.bears) / (1 - g.bears);
  const pull = -span * Math.min(1.2, ((1 - g.bears) / g.bears) * 0.6);
  const z = -span / 2 + span * s * s * (3 - 2 * s) + pull * (s * (1 - s) * (1 - s) - s * s * (1 - s));
  return { z, y: g.lift * Math.sin(Math.PI * s ** 0.85), fold: 0.5 * (1 - s) + Math.sin(Math.PI * Math.min(1, s * 1.15)) * 0.7, lands: smooth(s, 0.6, 1) };
}

/** Bends a leg so its toe reaches `toe`, with the paw turned by `flat`. `tilt` is how far its body has tipped. */
function bend(r: Rig, end: 'f' | 'h', side: string, top: P, toe: P, flat: number, tilt: number) {
  const [a, b, c, d] = LEGS[end];
  const upper = sub(b, a);
  const lower = sub(c, b);
  const reach = sub(sub(toe, spin(sub(d, c), flat)), top);
  const [u, l] = [size(upper), size(lower)];
  const far = clamp(size(reach), Math.abs(u - l) + 0.02, (u + l) * 0.998);
  // An elbow points back, a stifle forward.
  const open = Math.acos(clamp((u * u + far * far - l * l) / (2 * u * far), -1, 1)) * (end === 'f' ? 1 : -1);
  const first = angle(reach) + open;
  const knee = at(Math.cos(first) * u, Math.sin(first) * u);
  const rest = near(first - angle(upper));
  const shin = near(angle(sub(at(Math.cos(angle(reach)) * far, Math.sin(angle(reach)) * far), knee)) - angle(lower));
  r.turn(`${end}u_${side}`, rest - tilt);
  r.turn(`${end}l_${side}`, near(shin - rest));
  r.turn(`${end}f_${side}`, near(flat - shin));
}

/** Poses the wolf's bones, and moves `body` for leaning, lunging and falling over. */
export function poseWolf(r: Rig, m: Motion, body: THREE.Object3D) {
  if (m.sinceDeath !== null) {
    // The front goes first, then it rolls onto its side and settles.
    const t = m.sinceDeath / 700;
    const buckle = through(t, [[0, 0], [0.35, 1], [0.8, 0]]);
    const over = through(t, [[0.12, 0], [0.72, 1.03], [0.86, 0.97], [1, 1]]);
    body.rotation.set(0.22 * buckle, 0, (over * Math.PI) / 2);
    body.position.set(over * 0.85, over * 0.17 - 0.12 * buckle, 0);
    for (const s of ['l', 'r']) {
      r.turn(`fu_${s}`, (s === 'l' ? -0.35 : -0.05) * over + 0.5 * buckle);
      r.turn(`fl_${s}`, 0.5 * over - 1.1 * buckle);
      r.turn(`hu_${s}`, (s === 'l' ? 0.3 : 0.05) * over - 0.4 * buckle);
      r.turn(`hl_${s}`, 0.25 * over + 0.5 * buckle);
    }
    r.turn('neck', 0.15 * over + 0.4 * buckle, 0, -0.25 * over);
    r.turn('jaw', 0.3);
    r.turn('tail1', 0.2 * over);
    return;
  }
  const g = gaitAt(m.speed);
  const go = smooth(m.speed, 0.05, 0.9);
  const run = smooth(m.speed, 3.8, 5.4);
  const trot = smooth(m.speed, 2, 2.8) * (1 - run);
  const fight = r.ease('fight', m.fighting ? 1 : 0, 6, m.dt);
  const flee = r.ease('flee', m.fleeing ? 1 : 0, 6, m.dt);
  const reel = r.ease('reel', m.reeling ? 1 : 0, 8, m.dt);
  const calm = (1 - fight) * (1 - flee);
  const turning = clamp(m.turning, -3, 3);
  const wave = (peak: number, times = 1) => Math.cos((m.stride - peak) * Math.PI * 2 * times);
  const breath = Math.sin(m.time * mix(1.9, 4.2, fight));

  // A bite: coil a little, drive off the hind legs with jaws wide, snap, and come back.
  const bite = m.sinceSwing / 520;
  const drive = through(bite, [[0, 0], [0.3, 1], [1, 0]]);
  const coil = through(bite, [[0, 0], [0.1, 1], [0.3, 0]]);
  const howl = through(m.sinceHowl / 1700, [[0, 0], [0.22, 1], [0.72, 1], [1, 0]]);

  // At a gallop the back is a spring: gathered as the front paws leave, stretched as the hind ones do.
  const gather = wave(0.88) * run * go;
  const tip = (wave(0.68) * 0.09 * run + wave(0.1, 2) * 0.012 * (1 - run)) * go - 0.07 * drive + 0.03 * coil;
  const hips = tip - 0.2 * gather + 0.05 * howl;
  const chest = 0.36 * gather + 0.012 * breath - 0.06 * howl;
  const sink = -(0.055 + 0.015 * trot + 0.02 * run) * go - 0.035 * fight - 0.05 * coil;
  const bob = (wave(0.93) * 0.05 * run + wave(0.45, 2) * (0.022 * trot + 0.008 * (1 - trot) * (1 - run))) * go;
  const root = at(sink + bob, 0.1 * drive - 0.06 * coil);

  r.turn('hips', hips, turning * 0.03, wave(0.3) * 0.035 * go * (1 - run) + turning * -0.02 * run);
  r.turn('chest', chest, turning * 0.09, -wave(0.3) * 0.05 * go * (1 - run));
  const hipsAt = add(HIPS, root);
  const chestAt = add(hipsAt, spin(sub(CHEST, HIPS), hips));
  const legs = [['h', 'l', 0], ['h', 'r', g.hr], ['f', 'l', g.fl], ['f', 'r', g.fr]] as const;
  for (const [end, side, lands] of legs) {
    const front = end === 'f';
    const p = paw(m.stride - lands, g);
    // The front paws leave the ground with a bite, and land with it.
    const hop = front ? 0.09 * drive : 0;
    const [top, , , rest] = LEGS[end];
    const toe = at(rest.y + p.y * go * (front ? 1 : 0.8) + hop, rest.z + p.z * go - (front ? 0.05 * go : 0) + hop * 0.8);
    const flat = go * (front ? p.fold * 1.25 : p.fold * 0.75 - p.lands * 0.18);
    const shoulder = front ? add(chestAt, spin(sub(top, CHEST), hips + chest)) : add(hipsAt, spin(sub(top, HIPS), hips));
    bend(r, end, side, shoulder, toe, flat, front ? hips + chest : hips);
  }

  // The head stays level and on its quarry while the back works beneath it.
  const level = -(hips + chest) * 0.8;
  const look = through(wrap(m.time / 9, 1), [[0.1, 0], [0.18, 1], [0.38, 1], [0.48, -0.7], [0.7, -0.7], [0.8, 0]]) * calm * (1 - go * 0.6);
  const sniff = through(wrap(m.time / 17, 1), [[0.5, 0], [0.58, 1], [0.8, 1], [0.88, 0]]) * calm * (1 - run);
  const nod = wave(0.05, 2) * 0.03 * go * (1 - run);
  r.turn('neck', level * 0.6 + nod + 0.16 * run + 0.3 * fight * (1 - 0.5 * run) + 0.2 * flee + 0.5 * sniff, look * 0.4 + turning * 0.1, 0);
  r.turn('head', level * 0.4 - 0.18 * fight - 0.1 * run + sniff * (0.12 + 0.04 * Math.sin(m.time * 11)), look * 0.35 + turning * 0.06, look * 0.08);
  r.turn('jaw', 0.03 + fight * (0.14 + 0.03 * breath) + 0.1 * run * (1 - fight));
  r.turn('neck', through(bite, [[0, 0], [0.12, -0.42], [0.32, 0.3], [0.5, 0.2], [1, 0]]) - 0.95 * howl);
  r.turn('head', through(bite, [[0, 0], [0.14, -0.28], [0.32, 0.2], [1, 0]]) - (0.45 + 0.02 * Math.sin(m.time * 14)) * howl);
  r.turn('jaw', through(bite, [[0, 0], [0.12, 0.8], [0.22, 0.75], [0.32, -0.15], [0.6, 0]]) + 0.35 * howl);

  // The tail follows a beat behind everything.
  const wag = (lag: number) => Math.sin(m.time * 1.7 - lag) * 0.14 * calm * (1 - run) + wave(0.3 + lag * 0.15) * 0.1 * go - turning * 0.1;
  r.turn('tail1', 0.3 * go * (1 - flee) + 0.25 * run + 0.35 * fight - 0.75 * flee - 0.5 * gather * 0.3 - hips, wag(0));
  r.turn('tail2', 0.15 * go * (1 - flee) + 0.15 * run - 0.5 * flee - wave(1.02) * 0.14 * run * go, wag(0.8) * 1.3);

  body.rotation.set(0, 0, Math.sin(m.time * 8) * 0.09 * reel - turning * 0.035 * run);
  body.position.set(0, root.y + pulse(m.sinceSwing, 420) * 0.02, root.z + drive * 0.3);
  // Its bones hang from the hips, which `body` has just moved; the paws were placed with that in mind.
}
