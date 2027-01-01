// The magma golem, who stands by the foundry's basin. He is too heavy to move like anyone, so he is posed here
// rather than by recorded clips: the hero's walk had him bouncing on his toes.
import * as THREE from 'three';
import { loadClip, play } from './clips';
import idleClip from './clips/idle.json';
import { through, type Motion, type Rig } from './creatures';

const IDLE = loadClip(idleClip);
const smooth = (t: number, a = 0, b = 1) => THREE.MathUtils.smoothstep(t, a, b);
const mix = THREE.MathUtils.lerp;

/** Meters per stride. */
export const GOLEM_STRIDE = 2.7;
/** The bottoms of his feet at rest: heel and toe of each. */
export const GOLEM_SOLES: [string, THREE.Vector3][] = (['ft_l', 'ft_r'] as const).flatMap((bone, i) =>
  [-0.42, 0.7].map((z) => [bone, new THREE.Vector3(i ? -0.75 : 0.75, 0, z)] as [string, THREE.Vector3]));
/** How his jaw turns to shut, from the half open it was made with, and as far as it goes. */
const SHUT = -0.17;
const WIDE = 0.24;
export const GOLEM_FALLS_MS = 3400;

/** How brightly the lava in him burns: it flares as he gathers himself, and goes out when he dies. */
export function golemGlow(m: Motion) {
  if (m.sinceDeath !== null) return through(m.sinceDeath, [[0, 1], [250, 1.7], [900, 1], [GOLEM_FALLS_MS, 0.3], [GOLEM_FALLS_MS + 2500, 0.04]]);
  const flare = m.cast ? smooth(m.cast.progress) : through(m.sinceSlam, [[0, 1], [120, 1.2], [900, 0]]);
  const roar = through(m.sinceRoar, [[0, 0], [500, 1], [1900, 1], [2600, 0]]);
  return 1 + 0.08 * Math.sin(m.time * 1.7) + 0.9 * Math.max(flare, roar * 0.7);
}

/** Both sides of him at once: outward is the same for either. */
function pair(r: Rig, bone: string, x: number, out = 0, twist = 0) {
  r.turn(`${bone}_l`, x, twist, out);
  r.turn(`${bone}_r`, x, -twist, -out);
}

/** Sinks at the knees with his feet flat, by `k` of a deep crouch. */
function crouch(r: Rig, k: number) {
  pair(r, 'th', -0.85 * k, 0.12 * k);
  pair(r, 'sh', 1.25 * k);
  pair(r, 'ft', -0.4 * k);
}

/** His legs at rest, seen from the side: how long, how far back each part leans, and where the hip and ankle are. */
const THIGH = { long: 0.641, lean: 0.062 };
const SHIN = { long: 0.857, lean: 0.2 };
const HIP = { x: 0.4, y: 1.83, z: 0.04 };
const ANKLE = { y: 0.35, z: -0.17 };
/** From the ankle forward to the tip of the toes, which he rolls over, and back to the heel, which lands first. */
const TOE = 0.87;
const HEEL = 0.25;
/** The part of a stride that each foot is on the ground. */
const PLANTED = 0.62;
/** How far his heel comes up behind him, in radians. More would have him bouncing on his toes. */
const ROLL = 0.24;
/** The bones follow what is asked of them this many seconds late, so his legs are asked for a little ahead of time. */
const LATE = 0.045;

/** Walks by putting each foot where it should be and bending the leg to reach. Returns how far his hips sink. */
function tread(r: Rig, stride: number, speed: number, k: number) {
  // One slow sink and rise for each step, lowest just after the foot lands
  const wave = (s: number) => -0.115 - 0.02 * Math.cos((s - 0.1) * Math.PI * 4);
  const aside = 0.12 * Math.sin((stride - 0.07) * Math.PI * 2);
  const ahead = stride + (speed * LATE) / GOLEM_STRIDE;
  const sink = wave(ahead);
  const lean = 0.12 * Math.sin((ahead - 0.07) * Math.PI * 2);
  const yaw = -0.11 * Math.cos((ahead - 0.02) * Math.PI * 2);
  const reach = GOLEM_STRIDE * PLANTED;
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    const t = THREE.MathUtils.euclideanModulo(ahead + (s > 0 ? 0 : 0.5), 1);
    let z: number;
    let y = ANKLE.y;
    let pitch: number;
    if (t < PLANTED) {
      z = reach / 2 - t * GOLEM_STRIDE;
      pitch = ROLL * smooth(t / PLANTED, 0.55, 1);
    } else {
      // Forward and low. It leaves the ground, and meets it, going back as fast as the ground does, so it never skids.
      const u = (t - PLANTED) / (1 - PLANTED);
      const slope = -GOLEM_STRIDE * (1 - PLANTED);
      z = -reach / 2 + slope * u + (reach - slope) * u * u * (3 - 2 * u);
      y += 0.17 * Math.sin(Math.PI * u) ** 2;
      pitch = mix(ROLL, 0, smooth(u, 0, 0.6)) - 0.08 * Math.sin(Math.PI * smooth(u, 0.4, 1)) ** 2;
    }
    if (pitch > 0) {
      z += TOE * (1 - Math.cos(pitch)) + ANKLE.y * Math.sin(pitch);
      y += TOE * Math.sin(pitch) - ANKLE.y * (1 - Math.cos(pitch));
    } else y -= HEEL * Math.sin(pitch);
    const dz = z - 0.12 - (HIP.z - s * HIP.x * Math.sin(yaw));
    const dy = y - (HIP.y + sink);
    const far = Math.min(Math.hypot(dz, dy), THIGH.long + SHIN.long - 0.004);
    const along = Math.atan2(-dz, -dy);
    const inner = (a: number, b: number) => Math.acos(THREE.MathUtils.clamp((a * a + far * far - b * b) / (2 * a * far), -1, 1));
    const thigh = along - inner(THIGH.long, SHIN.long) - THIGH.lean;
    const shin = along + inner(SHIN.long, THIGH.long) - SHIN.lean;
    const tilt = -lean / 1.45;
    r.turn(`th_${side}`, thigh * k, -yaw * k, tilt * k);
    r.turn(`sh_${side}`, (shin - thigh) * k);
    r.turn(`ft_${side}`, (pitch - shin) * k, 0, -tilt * k);
  }
  r.turn('hips', 0, yaw * k);
  // A hair above the ground, which would otherwise push him up by whatever his legs are off by
  return { sink: (wave(stride) + 0.028) * k, yaw: yaw * k, aside: aside * k };
}

export function poseGolem(r: Rig, m: Motion, body: THREE.Object3D) {
  body.rotation.set(0, 0, 0);
  body.position.x = 0;
  if (m.sinceDeath !== null) {
    // Reels back with his mouth open, goes down on his knees, hangs there, and falls on his face.
    const t = m.sinceDeath;
    const reel = through(t, [[0, 0], [260, 1], [700, 0.6], [1300, 0]]);
    const kneel = through(t, [[350, 0], [1150, 1], [2150, 1], [3000, 0]]);
    const over = through(t, [[1950, 0], [2850, 1]]) ** 2;
    const slump = through(t, [[900, 0], [1500, 1], [2400, 0.7], [GOLEM_FALLS_MS, 0.25]]);
    r.turn('hips', -0.12 * reel + 0.1 * kneel + 1.47 * over);
    r.turn('spine', -0.15 * reel + 0.16 * slump + 0.06 * over);
    r.turn('chest', -0.25 * reel + 0.25 * slump, 0.12 * over);
    r.turn('head', -0.35 * reel + 0.35 * slump - 0.7 * over, 0.45 * over);
    r.turn('jaw', mix(0.1, WIDE, reel));
    r.turn('th_l', -0.12 * kneel - 0.17 * over, 0, 0.1);
    r.turn('th_r', 0.05 * kneel - 0.24 * over, 0, -0.12);
    r.turn('sh_l', 1.5 * kneel + 0.12 * over);
    r.turn('sh_r', 1.42 * kneel + 0.2 * over);
    pair(r, 'ft', 0.55 * kneel + 1.05 * over);
    pair(r, 'ua', 0.25 * reel - 0.15 * slump, 0.45 * reel + 0.12);
    r.turn('ua_l', -1.75 * over, 0, 0.35 * over);
    r.turn('ua_r', -0.95 * over, 0, -0.4 * over);
    r.turn('fa_l', -0.7 * over);
    r.turn('fa_r', -0.5 * over);
    // So heavy that he ends up some way into the ash
    body.position.set(0, -0.32 * over, -0.35 * reel + 0.5 * over);
    return;
  }
  const walk = smooth(m.speed, 0.05, 1);
  const still = 1 - walk;
  const fight = r.ease('fight', m.fighting ? 1 : 0, 4, m.dt);
  const phase = m.stride * Math.PI * 2;
  const breath = Math.sin(m.time * 1.25);
  const { sink, yaw, aside } = tread(r, m.stride, m.speed, walk);
  const rise = play(r, IDLE, m.time / 15, still * 0.35, { arms: { l: 0.3, r: 0.3 } }) * still * 0.35;
  // His shoulders lean out over the foot he stands on, and come round against his hips. His arms hang, and swing late.
  const swing = Math.cos(phase - 0.55);
  r.turn('spine', 0.05 + 0.07 * walk + breath * 0.012, -yaw * 0.9, -aside * 0.3);
  r.turn('chest', 0.05 - breath * 0.022, -yaw * 1.2, -aside * 0.35);
  r.turn('ua_l', 0.26 * swing * walk);
  r.turn('ua_r', -0.26 * swing * walk);
  r.turn('fa_l', (0.1 * swing - 0.1) * walk);
  r.turn('fa_r', (-0.1 * swing - 0.1) * walk);
  // Clear of his thighs, which are as wide as they are
  pair(r, 'ua', breath * 0.02 - 0.08 * fight, 0.12 + 0.05 * walk + 0.08 * fight + breath * 0.012);
  pair(r, 'fa', -0.12 - 0.3 * fight * still);
  const look = through(THREE.MathUtils.euclideanModulo(m.time / 15, 1), [[0.1, 0], [0.22, 0.4], [0.42, 0.4], [0.58, -0.4], [0.8, -0.4], [0.94, 0]]);
  r.turn('head', -0.1 - 0.05 * walk + breath * 0.02, look * (1 - fight) * still + yaw * 1.1, aside * 0.5);
  r.turn('jaw', mix(SHUT, -0.05, fight) + breath * 0.02);
  const ready = fight * still;
  crouch(r, 0.16 * ready);
  let low = ready;
  let lunge = 0;

  if (m.cast || m.sinceSlam < 1300) {
    // Up go the fists, both or one, and he with them; then down with all of him behind it. He is slow to get up from that.
    const up = m.cast ? smooth(m.cast.progress, 0, 0.75) : 1 - smooth(m.sinceSlam, 0, 130);
    const down = m.cast ? 0 : through(m.sinceSlam, [[0, 0], [130, 1.06], [230, 0.98], [700, 1], [1300, 0]]);
    const both = m.cast ? m.cast.both : m.bothSlammed;
    const shake = m.cast && m.cast.progress > 0.6 ? Math.sin(m.time * 42) * 0.018 : 0;
    const busy = Math.max(up, Math.min(1, down));
    pair(r, 'ua', 0, -0.1 * busy);
    r.turn('hips', 0.42 * down);
    r.turn('spine', -0.1 * up + 0.4 * down);
    r.turn('chest', -0.16 * up + 0.42 * down + shake, both ? 0 : -0.4 * up + 0.3 * down);
    r.turn('head', 0.12 * up - 0.85 * down, both ? 0 : 0.35 * up - 0.2 * down);
    r.turn('jaw', (WIDE + 0.12) * busy);
    r.turn('ua_r', -2.3 * up - 0.8 * down, 0, 0.12 * busy);
    r.turn('fa_r', -0.6 * up + 0.2 * down);
    if (both) {
      r.turn('ua_l', -2.3 * up - 0.8 * down, 0, -0.12 * busy);
      r.turn('fa_l', -0.6 * up + 0.2 * down);
    } else r.turn('ua_l', 0.35 * down, 0, 0.25 * busy);
    crouch(r, 0.95 * down);
    pair(r, 'th', -0.42 * down);
    low = Math.max(low, Math.min(1, down * 1.2));
    lunge = 0.25 * down - 0.12 * up;
  } else {
    // A fist from either side in turn, thrown from the hips
    const t = m.sinceSwing / 1250;
    if (t < 1) {
      const s = m.swings % 2 ? 1 : -1;
      const [a, b] = s > 0 ? ['l', 'r'] : ['r', 'l'];
      const back = through(t, [[0, 0.5], [0.05, 1], [0.2, 0], [1, 0]]);
      const hit = through(t, [[0.05, 0], [0.2, 1], [0.45, 1], [1, 0]]);
      r.turn('hips', 0, s * (0.18 * back - 0.2 * hit) * still);
      r.turn('spine', 0.3 * hit, s * (0.2 * back - 0.22 * hit));
      r.turn('chest', 0.34 * hit, s * (0.35 * back - 0.45 * hit));
      r.turn('head', -0.4 * hit, s * (-0.4 * back + 0.6 * hit));
      r.turn(`ua_${a}`, 0.5 * back - 1.2 * hit, -s * 0.4 * hit, s * (0.45 * back + 0.05 * hit));
      r.turn(`fa_${a}`, -1.1 * back - 0.1 * hit);
      r.turn(`ua_${b}`, 0.3 * hit, 0, -s * 0.2 * hit);
      r.turn(`fa_${b}`, -0.5 * hit);
      r.turn('jaw', 0.25 * hit);
      crouch(r, 0.5 * hit * still);
      low = Math.max(low, hit * still);
      lunge = 0.4 * hit * still;
    }
    // Fists out, chest up, and the fire in him showing
    const roar = through(m.sinceRoar, [[0, 0], [350, -0.35], [800, 1], [2000, 1], [2700, 0]]) * (t < 1 ? 0 : 1);
    if (roar) {
      const shake = roar > 0.8 ? Math.sin(m.time * 38) * 0.018 : 0;
      r.turn('spine', -0.14 * roar);
      r.turn('chest', -0.3 * roar + shake);
      r.turn('head', -0.22 * roar + shake, Math.sin(m.time * 2.6) * 0.18 * Math.max(0, roar));
      r.turn('jaw', (WIDE + 0.17) * Math.max(0, roar) + shake);
      pair(r, 'ua', 0.3 * roar, 0.62 * roar);
      pair(r, 'fa', -0.75 * Math.abs(roar));
      crouch(r, 0.3 * Math.abs(roar) * still);
      low = Math.max(low, Math.abs(roar) * still);
    }
  }
  const dizzy = r.ease('reel', m.reeling ? 1 : 0, 6, m.dt);
  r.turn('spine', 0.18 * dizzy, 0, Math.sin(m.time * 2.8) * 0.1 * dizzy);
  r.turn('head', 0.3 * dizzy, Math.sin(m.time * 2.2) * 0.3 * dizzy);
  // Well under the ground when his knees are bent: whoever draws him sets his feet on it.
  body.position.set(0, mix(rise * 1.65 + sink, -3, smooth(low, 0, 0.12)), lunge);
}
