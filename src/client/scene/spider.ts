// How spiders move. Eight legs step in two sets of four, each foot staying put while it bears
// weight. In the mine one waits head down on a thread under the roof, and drops when something passes below.
import * as THREE from 'three';
import { pulse, through, type Motion, type Rig } from './creatures';

const { lerp: mix, euclideanModulo: wrap } = THREE.MathUtils;
const smooth = (t: number, a = 0, b = 1) => THREE.MathUtils.smoothstep(t, a, b);

/** Directions from straight ahead and reach of each pair of legs, from art/creatures.py. */
const LEGS = [[28, 1.3], [66, 1.12], [108, 1.1], [150, 1.38]].map(([deg, reach]) => ({ a: (deg * Math.PI) / 180, reach }));
/** Where the body's middle and the spinnerets rest. */
const MIDDLE = 0.62;
const SPINNERET = { y: 0.76, z: -1.17 };
/** How high under the roof it hangs. */
const HANGS_AT = 3.3;
/** Part of a stride each foot is on the ground for. */
const BEARS = 0.58;

export const spiderStride = (speed: number) => mix(0.75, 1.35, smooth(speed, 0.8, 5));

/** Returns how far up the thread is still attached to its spinnerets, or null once it has let go. */
export function poseSpider(r: Rig, m: Motion, body: THREE.Object3D) {
  const t = m.sinceRise === null ? 0 : Math.min(1, m.sinceRise / m.riseTime);
  const fell = smooth(t, 0.08, 0.42) ** 2;
  // Down in one go, but up again hand over hand.
  const hang = r.ease('hang', m.sinceRise === null ? 1 : 1 - fell, m.sinceRise === null ? 2 : 60, m.dt);
  const dead = m.sinceDeath === null ? 0 : smooth(m.sinceDeath, 60, 420);
  const curl = m.sinceDeath === null ? 0 : smooth(m.sinceDeath, 120, 900);
  const go = smooth(m.speed, 0.15, 1.2) * (1 - hang) * (1 - dead);
  const still = 1 - go;
  const land = pulse(m.sinceRise === null ? -1 : m.sinceRise - 0.4 * m.riseTime, 320) * (1 - dead);
  const threat = (m.sinceRise === null ? 0 : m.riseTime ? pulse(m.sinceRise - 0.62 * m.riseTime, 620) : pulse(m.sinceRoar, 620)) * (1 - dead);
  const bite = m.sinceSwing / 560;
  const rear = through(bite, [[0, 0], [0.16, 1], [0.34, 0]]) * (1 - dead) + threat * 0.9;
  const lunge = through(bite, [[0.12, 0], [0.34, 1], [0.5, 0.8], [1, 0]]) * (1 - dead);
  const breath = Math.sin(m.time * 1.6);

  // Body
  const tip = 1.38 * hang * (1 - dead) - 0.3 * rear + 0.16 * lunge + 0.02 * breath;
  const bob = Math.sin(m.stride * Math.PI * 4) * 0.018 * go;
  const height = mix(MIDDLE - 0.13 * land + 0.1 * rear + bob, HANGS_AT + 0.05 * Math.sin(m.time * 0.9), hang * (1 - dead));
  const flip = Math.PI * dead;
  body.rotation.set(tip, 0.25 * Math.sin(m.time * 0.45) * hang, flip + Math.sin(m.time * 0.7) * 0.05 * hang);
  body.position.set(0, mix(height - MIDDLE * Math.cos(tip), 1.02 + 0.35 * pulse(m.sinceDeath ?? -1, 380), dead), -MIDDLE * Math.sin(tip) + 0.4 * lunge);

  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    LEGS.forEach(({ a, reach }, i) => {
      const x = Math.sin(a) * reach;
      const z = Math.cos(a) * reach;
      // Alternate feet land together: 1 and 3 of one side with 2 and 4 of the other.
      const phase = wrap(m.stride + ((i + (s > 0 ? 0 : 1)) % 2) * 0.5 + i * 0.03, 1);
      const length = spiderStride(m.speed) * BEARS;
      const swung = phase < BEARS ? 0 : (phase - BEARS) / (1 - BEARS);
      const step = (phase < BEARS ? 0.5 - phase / BEARS : mix(-0.5, 0.5, smooth(swung))) * length * go;
      const lift = Math.sin(swung * Math.PI) * go;
      // Shuffling round on the spot, and the odd restless foot
      const fidget = pulse(wrap(m.time * 0.35 + i * 0.37 + (s > 0 ? 0 : 0.21), 1) * 1000 - 700, 300) * still * (1 - hang) * (1 - dead);
      const sweep = Math.atan2(x, z + step) - a;
      const stretched = Math.hypot(x, z + step) - reach;
      const up = (bone: string, by: number) => r.turn(`${bone}${i}_${side}`, -Math.cos(a) * by, 0, s * Math.sin(a) * by);
      const front = i === 0 ? 1 : i === 1 ? 0.25 : 0;
      r.turn(`a${i}_${side}`, 0, s * (sweep + (i < 2 ? -0.12 : 0.12) * (rear * front + 0.5 * hang)));
      up('a', 0.36 * lift + 0.12 * fidget + 0.32 * land - 0.35 * stretched + 0.95 * rear * front - 0.35 * lunge * front + 0.42 * hang - 0.2 * curl);
      up('b', -0.08 * lift + 0.45 * stretched - 0.3 * land + 0.35 * rear * front + 0.5 * lunge * front - (0.75 + 0.05 * breath) * hang - 1.0 * curl);
      up('c', -0.3 * lift - 0.45 * hang - 0.75 * curl + 0.25 * rear * front);
      // Level the feet while the body tips
      if (!hang && !dead) up('a', -tip * Math.cos(a) * 0.9 * (1 - front * rear));
    });
    r.turn(`jaw_${side}`, -0.7 * rear + 0.25 * lunge - 0.05 * Math.sin(m.time * 6), 0, s * 0.35 * rear);
  }
  r.turn('belly', -0.12 * rear + 0.06 * breath * still + 0.1 * Math.sin(m.stride * Math.PI * 4) * go - 0.25 * hang, Math.sin(m.stride * Math.PI * 2) * 0.06 * go);
  if (hang < 0.02 || dead > 0.02) return null;
  return body.position.y + SPINNERET.y * Math.cos(tip) - SPINNERET.z * Math.sin(tip);
}
