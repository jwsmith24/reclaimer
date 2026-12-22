// The hero: one skinned model from art/hero.py holding every outfit and weapon. This picks
// which pieces show and poses the bones, using the same rig as the wolf and the ogre.
import * as THREE from 'three';
import { cycle, loadClip, play, type Clip } from './clips';
import armedRunClip from './clips/armedRun.json';
import armedIdleClip from './clips/armedIdle.json';
import blockClip from './clips/block.json';
import idleClip from './clips/idle.json';
import kickClip from './clips/kick.json';
import leapClip from './clips/leap.json';
import openClip from './clips/open.json';
import runClip from './clips/run.json';
import slashClip from './clips/slash.json';
import spinClip from './clips/spin.json';
import sprintClip from './clips/sprint.json';
import strafeClip from './clips/strafe.json';
import walkClip from './clips/walk.json';
import walkStartClip from './clips/walkStart.json';
import walkStopClip from './clips/walkStop.json';
import type { EquipSlot, GearId, UpgradeId } from '../../core/types';
import type { Angles, Rig } from './creatures';

export type Tool = 'axe' | 'pickaxe';

const WEAPONS: Partial<Record<GearId, string>> = { woodenSword: 'wooden_sword', ironBlade: 'iron_blade', ironAxe: 'axe' };
const CHEST: Partial<Record<GearId, string>> = { wolfhideJerkin: 'jerkin', ironArmor: 'plate' };
const HEAD: Partial<Record<GearId, string>> = { wolfhideHelmet: 'hood', ironHelmet: 'helm' };
const OFF_HAND: Partial<Record<GearId, string>> = { ironShield: 'shield' };

export interface Outfit {
  equipment: Record<EquipSlot, GearId | null>;
  upgrades: UpgradeId[];
  /** How far along drawing the weapon and shield is: 0 on the back, 1 in hand. */
  draw: number;
  /** Something other than the weapon to hold: a gathering tool, or nothing at all. */
  holding?: Tool | 'nothing';
}

/** Shows the pieces that match what the hero wears and holds. */
export function dressHero(rig: Rig, o: Outfit) {
  const { mainHand, offHand, chest, head, neck } = o.equipment;
  const body = (chest && CHEST[chest]) ?? 'vest';
  const weapon = mainHand && WEAPONS[mainHand];
  const helmet = head && HEAD[head];
  const shield = offHand && OFF_HAND[offHand];
  const inHand = o.holding ?? (o.draw > GRAB ? weapon : null);
  const show = new Set<string | null | undefined>([
    'face',
    'clothes',
    body,
    neck && `amulet_${body}`,
    helmet || 'hair',
    shield && (o.draw > GRAB_SHIELD && !o.holding ? shield : `${shield}_back`),
    inHand,
    weapon && inHand !== weapon ? `${weapon}_back` : null,
    weapon && weapon !== 'axe' ? 'scabbard' : null,
    o.upgrades.includes('wolfhideSatchel') ? 'satchel' : null,
  ]);
  for (const m of rig.meshes) m.visible = show.has(m.name);
}


/** What the hero is doing this frame. Times are in milliseconds since the thing happened. */
export interface HeroMotion {
  time: number;
  /** 0 standing still, 1 at a run, 2 at a sprint. */
  pace: number;
  /** 0 running, 1 walking. */
  walk: number;
  /** Strides taken so far, counted from the ground covered. The left foot lands on each whole one. */
  stride: number;
  /** Which way they are moving, from the way they face: + is to their left. */
  heading: number;
  /** Lean into a turn, in radians: + is to their left. */
  bank: number;
  armed: boolean;
  drawn: boolean;
  /** How far along drawing is, from 0 (on the back) to 1 (in hand). Sheathing runs it backward. */
  draw: number;
  /** Carrying a shield, on the arm or the back. */
  hasShield: boolean;
  /** Shield on the arm, not slung on the back. */
  shield: boolean;
  gather: 'chop' | 'mine' | 'pick' | null;
  bandaging: boolean;
  /** Progress of a Heavy Swing wind-up from 0 to 1. */
  windUp: number | null;
  /** Taking the first step of a walk. */
  settingOff: boolean;
  /** Since a walk ended, and which foot was in front when it did. */
  sinceStop: number;
  leftAhead: boolean;
  /** Pushing at a door or a lid: where in that clip, or null. */
  opening: number | null;
  swing: Swing | null;
  sinceSwing: number;
  sinceHit: number;
}

const { clamp, lerp: mix, smoothstep: smooth } = THREE.MathUtils;
const RAD = Math.PI / 180;

/**
 * One leg through a running stride, in degrees at even steps from the moment the foot lands:
 * on the ground for the first quarter, then folding under the body and reaching forward again.
 * Hip: + is forward. Knee: + is bent. Ankle: + is toes down.
 */
const RUN = [
  [30, 18, 2, -14, -22, -14, 4, 22, 36, 42, 40, 35],
  [22, 42, 46, 32, 26, 48, 74, 86, 78, 54, 32, 20],
  [-2, -14, -18, 4, 24, 20, 10, 4, 0, -2, -4, -4],
];

/** The same for a walk: heel first, over a nearly straight leg, and off the toes past the halfway mark. */
const WALK = [
  [27, 21, 12, 3, -7, -15, -19, -12, 4, 19, 28, 30],
  [5, 14, 14, 9, 6, 9, 22, 44, 60, 54, 30, 8],
  [0, 6, -2, -6, -12, -14, -8, 8, 9, 4, 0, -3],
];

const RUN_CLIP = loadClip(runClip);
/** Running to the right, side on, with the shield arm and the eyes toward the enemy. */
const STRAFE_CLIP = loadClip(strafeClip);
const ARMED_RUN_CLIP = loadClip(armedRunClip);
const SPRINT_CLIP = loadClip(sprintClip);
const OPEN_CLIP = loadClip(openClip);
const IDLE_CLIP = loadClip(idleClip);
const ARMED_IDLE_CLIP = loadClip(armedIdleClip);
const BLOCK_CLIP = loadClip(blockClip);
const LEAP_CLIP = loadClip(leapClip);
const WALK_CLIP = loadClip(walkClip);
const WALK_START_CLIP = loadClip(walkStartClip);
/** From the last step to standing. It is the right foot that is ahead when it begins. */
const WALK_STOP_CLIP = loadClip(walkStopClip);

/**
 * Blows: the part of a clip to play, and when in it the blade lands. Damage has already been dealt
 * when a blow starts, so the way to `lands` is hurried and the rest takes its time.
 */
const blow = (clip: Clip, from: number, lands: number, to: number, landsMs: number, ms: number) => ({ clip, from, lands, to, landsMs, ms });
const SLASH_CLIP = loadClip(slashClip);
const SPIN_CLIP = loadClip(spinClip);
const SWINGS = {
  forehand: blow(SLASH_CLIP, 0.22, 0.4, 0.56, 150, 520),
  backhand: blow(SLASH_CLIP, 0.42, 0.55, 0.8, 130, 560),
  /** Both cuts in one go. */
  combo: blow(SLASH_CLIP, 0.22, 0.4, 0.8, 150, 850),
  spin: blow(SPIN_CLIP, 0.2, 0.44, 0.9, 280, 950),
  /** The end of the spin without the turn: a long step into a wide cut. */
  lunge: blow(SPIN_CLIP, 0.35, 0.46, 0.9, 170, 800),
  low: blow(LEAP_CLIP, 0.14, 0.25, 0.43, 170, 680),
  heavy: blow(LEAP_CLIP, 0.66, 0.71, 0.98, 80, 1050),
  kick: blow(loadClip(kickClip), 0.2, 0.45, 0.9, 170, 720),
};
export type Swing = keyof typeof SWINGS;
/** A plain blow never cuts one of the special ones short. */
export const stillSwinging = (swing: Swing | null, since: number) => !!swing && swing !== 'forehand' && swing !== 'backhand' && since < SWINGS[swing].ms * 0.8;

/** The wind-up for the heavy blow coils for most of its time, then leaps, to come down as it ends. */
const windUpAt = (t: number) => (t < 0.8 ? mix(0.36, 0.47, t / 0.8) : mix(0.47, 0.66, (t - 0.8) / 0.2));

/** How long the shield stays up after taking a blow. */
const BLOCK_MS = 520;

/** Ground covered by one stride of the walk. */
const WALK_STRIDE = 1.85;
const setOff = WALK_START_CLIP.travel!;
/** Frames of the setting-off clip: the first foot leaving the ground, and the left one landing in step with the walk. */
const [LIFTS, LANDS] = [10, 28];
/** Where a walk's stride starts counting from, so that it reaches 0 as that left foot lands. */
export const WALK_LEAD = -(setOff[LANDS] - setOff[LIFTS]) / WALK_STRIDE;
/** The moment of the setting-off clip that has covered as much ground as we have. */
function setOffAt(stride: number) {
  const gone = setOff[LANDS] + stride * WALK_STRIDE;
  const i = Math.max(1, setOff.findIndex((d) => d >= gone));
  return (i - 1 + clamp((gone - setOff[i - 1]) / (setOff[i] - setOff[i - 1]), 0, 1)) / (setOff.length - 1);
}

/** How long bringing the feet together takes, and the part of the stopping clip that does it. */
const STOP_MS = 1050;
const STOP_SPAN = [0.38, 0.86] as const;

/**
 * Where in the idle clip to be. It spends half its four seconds searching the woods to either side,
 * too much to loop: so mostly the calm start sways back and forth, and now and then it all plays.
 */
function idleAt(time: number) {
  const u = time % 18;
  return u < 14 ? 0.03 * Math.sin((u / 14) * Math.PI * 6) : (u - 14) / 4;
}

/** Where in the draw the hand has hold of the hilt, and the weapon changes from back to hand. */
const GRAB = 0.46;
/** The shield goes a little sooner, before the arm behind it would show through. */
const GRAB_SHIELD = 0.34;

/**
 * Arm angles for the draw, worked out so the fist closes on the sheathed hilt with the blade in
 * line, then clears the scabbard over the shoulder. The left arm reaches for the slung shield.
 */
const REACH: [string, Angles, Angles][] = [
  ['ua_r', [-1.65, 0.7, -0.9], [-1.78, 0.92, -0.9]],
  ['fa_r', [-2.31, 0.7, -0.2], [-0.66, -0.45, -0.19]],
  ['hand_r', [0.18, -0.1, -0.14], [-0.56, -0.48, -0.19]],
];
const REACH_SHIELD: [string, Angles, Angles][] = [
  ['ua_l', [1.1, -0.4, -0.29], [0.35, 0.1, 0.75]],
  ['fa_l', [-0.37, 0.75, -1.2], [-0.9, 0.2, -0.2]],
];

function drawPose(r: Rig, t: number, weapon: boolean, shield: boolean) {
  const weight = smooth(t, 0, 0.36) * (1 - smooth(t, 0.72, 1));
  const clear = smooth(t, 0.52, 0.76);
  const arms = [...(weapon ? REACH : []), ...(shield ? REACH_SHIELD : [])];
  for (const [bone, grab, out] of arms) {
    r.aim(bone, [mix(grab[0], out[0], clear), mix(grab[1], out[1], clear), mix(grab[2], out[2], clear)], weight);
  }
  if (!weapon) return;
  // The head dips aside for the elbow, and the shoulders open as the blade comes free.
  r.turn('head', 0.1 * weight, 0.22 * weight, 0.1 * weight * (1 - clear));
  r.turn('spine', 0, 0.1 * weight * (1 - 2 * clear));
}

const legQ = new THREE.Quaternion();
const pelvisQ = new THREE.Quaternion();
const euler = new THREE.Euler();

/**
 * Thigh angles that undo the pelvis exactly. Just subtracting its angles is not enough: with the
 * leg raised, what is left over swings the knee and foot from side to side.
 */
function legAngles(pelvis: Angles, toward: number, swing: number, splay: number): Angles {
  pelvisQ.setFromEuler(euler.set(...pelvis, 'XYZ')).invert();
  legQ.setFromEuler(euler.set(-swing, toward, splay, 'YXZ')).premultiply(pelvisQ);
  euler.setFromQuaternion(legQ, 'XYZ');
  return [euler.x, euler.y, euler.z];
}

export const backingUp = (heading: number) => Math.abs(heading) > Math.PI * 0.6;

/**
 * Strides taken over some meters of ground: negative when backing up. Takes the gait being moved to,
 * not the eased one: the speed changes at once, and an old stride length would make the legs whirl.
 */
export const heroStrides = (meters: number, pace: number, heading: number, walk: number) =>
  backingUp(heading) ? -meters / mix(2.4, 1.2, walk) : meters / mix(mix(3.7, 4.8, clamp(pace - 1, 0, 1)), WALK_STRIDE, walk);

/** Both arms and the body for a two-handed blow: 0 is raised over the right shoulder, 1 has landed. */
function chop(r: Rig, t: number, low: number, k = 1) {
  r.turn('spine', mix(-0.1, 0.16 + low * 0.2, t) * k, mix(-0.3, 0.2, t) * k);
  r.turn('chest', mix(-0.14, 0.2 + low * 0.15, t) * k, mix(-0.35, 0.25, t) * k);
  r.turn('head', mix(0.1, 0.05, t) * k, mix(0.55, -0.35, t) * k);
  r.turn('ua_r', mix(-2.0, -0.85 + low * 0.3, t) * k, 0, mix(-0.2, 0.3, t) * k);
  r.turn('fa_r', mix(-1.35, -0.35, t) * k, mix(0, 0.2, t) * k);
  r.turn('hand_r', mix(-0.3, 0.75, t) * k);
  r.turn('ua_l', mix(-1.75, -0.8 + low * 0.3, t) * k, mix(-1.0, -0.5, t) * k, mix(-0.55, -0.35, t) * k);
  r.turn('fa_l', mix(-1.2, -0.45, t) * k);
}

/** Weight over bent knees, left foot leading. */
function stance(r: Rig, k: number) {
  r.turn('hips', 0, -0.35 * k);
  r.turn('spine', 0.08 * k, 0.15 * k);
  r.turn('chest', 0.05 * k, 0.1 * k);
  r.turn('head', -0.08 * k, 0.1 * k);
  r.turn('th_l', -0.52 * k, 0.15 * k, 0.08 * k);
  r.turn('sh_l', 0.55 * k);
  r.turn('th_r', 0.16 * k, -0.2 * k, -0.12 * k);
  r.turn('sh_r', 0.42 * k);
  r.turn('ft_l', -0.05 * k);
  r.turn('ft_r', -0.45 * k);
}

/** Poses the hero's bones. Returns how high the body rides mid-stride, for `groundHero`. */
export function poseHero(r: Rig, m: HeroMotion, body: THREE.Object3D): number {
  const pace = clamp(m.pace, 0, 1);
  const sprint = clamp(m.pace - 1, 0, 1);
  const still = 1 - pace;
  // Going forward plays clips. What is worked out here is for backing up.
  const back = backingUp(m.heading);
  const run = back ? 0 : pace * (1 - m.walk);
  const stroll = back ? 0 : pace * m.walk;
  const moving = back ? pace : 0;
  const { walk } = m;
  // How much of the run's lean and pumping is left at a walk.
  const drive = mix(1, 0.25, walk);
  const breath = Math.sin(m.time * 1.7);
  let float = -1;

  // Legs run toward the heading while the chest keeps facing ahead; backing up runs in reverse.
  const toward = back ? Math.atan2(-Math.sin(m.heading), -Math.cos(m.heading)) : m.heading;
  const heading = clamp(toward, -1.2, 1.2);
  const veer = heading * moving;
  const phase = m.stride * Math.PI * 2;
  const bend = back ? 0.65 : mix(1, 1.28, sprint);
  if (moving > 0.01) {
    const hips: number[] = [];
    for (const [side, offset] of [['l', 0], ['r', 0.5]] as const) {
      const [hip, knee, ankle] = RUN.map(
        (c, i) => mix(cycle(c, m.stride + offset) * bend, cycle(WALK[i], m.stride + offset) * (back ? 0.7 : 1), walk) * RAD * moving,
      );
      hips.push(hip);
      r.turn(`sh_${side}`, knee);
      r.turn(`ft_${side}`, ankle);
    }
    // The trunk pitches forward from the hips, so the thighs give the same angle back.
    const lean = (back ? -0.04 : mix(0.13, 0.2, sprint)) * drive * moving;
    // Hips turn with the leading leg and shoulders turn against them, a beat later. The back
    // gives a little on every landing.
    const twist = Math.cos(phase) * moving * mix(1, 0.7, walk);
    const counter = Math.cos(phase - 0.35) * moving * mix(1, 0.4, walk);
    const sway = Math.sin(phase + 0.5) * moving;
    const give = Math.cos((m.stride - 0.16) * Math.PI * 4) * moving * drive;
    const swing = twist * mix(0.1, 0.16, sprint);
    const pelvis: Angles = [lean, veer - swing, sway * 0.04];
    r.turn('hips', ...pelvis);
    // The legs swing straight along the heading, whatever the pelvis is doing.
    r.turn('th_l', ...legAngles(pelvis, veer, hips[0], 0.03 * moving));
    r.turn('th_r', ...legAngles(pelvis, veer, hips[1], -0.03 * moving));
    r.turn('spine', (back ? 0.04 : mix(0.11, 0.17, sprint)) * drive * moving + give * 0.03, -veer * 0.5 + counter * 0.16, -sway * 0.05);
    r.turn('chest', (back ? 0.04 : mix(0.12, 0.16, sprint)) * drive * moving + give * 0.035, -veer * 0.5 + counter * 0.22, -sway * 0.05);
    r.turn('neck', -mix(0.06, 0.12, sprint) * drive * moving, -counter * 0.1);
    r.turn('head', (-mix(0.17, 0.26, sprint) - Math.cos((m.stride - 0.22) * Math.PI * 4) * 0.035) * drive * moving, -counter * 0.12, sway * 0.03);
    // Highest between steps, with both feet off the ground; lowest over the planted foot
    float = Math.cos((m.stride - 0.39) * Math.PI * 4) * (back ? 0.008 : mix(0.018, 0.035, sprint)) - mix(0.05, 0.088, sprint);
    // A walk never leaves the ground, so the body simply rides on the lower foot.
    float = mix(float, -0.2, walk);
  }
  const guard = m.drawn && m.armed ? 1 : 0;
  // Running sideways with a weapon out has a clip of its own; to the left it is mirrored.
  const strafe = (m.armed ? smooth(m.draw, 0.5, 0.9) : 0) * smooth(Math.abs(m.heading), 0.95, 1.4) * (back ? 0 : 1);
  const left = m.heading > 0;
  /** How far the shield is held by our own pose instead of a clip's. Strafing left is mirrored, so has it in the wrong hand. */
  const ownShield = moving + stroll + (left ? strafe * run : 0);
  let rise = 0;
  if (run * strafe > 0.01) {
    const k = run * strafe;
    rise += strafe * play(r, STRAFE_CLIP, m.stride, k, { reach: mix(1.2, 1.32, sprint), arms: { l: left && m.shield ? 0.4 : 1, r: 1 }, mirrored: left });
    // Square the chest up a little, and fully for a blow, so it lands ahead.
    const square = (left ? -1 : 1) * mix(0.55, 1.15, m.sinceSwing < 700 ? 1 : 0) * k;
    r.turn('spine', 0, square * 0.5);
    r.turn('chest', 0, square * 0.5);
    r.turn('head', 0, (left ? -1 : 1) * 0.6 * k - square);
  }
  if (run * (1 - strafe) > 0.01) {
    const k = run * (1 - strafe);
    const ready = m.armed ? smooth(m.draw, 0.5, 0.9) : 0;
    const gaits = [
      [RUN_CLIP, (1 - ready) * (1 - sprint), 1.2],
      [SPRINT_CLIP, (1 - ready) * sprint, 1.05],
      [ARMED_RUN_CLIP, ready, mix(1.05, 1.12, sprint)],
    ] as const;
    for (const [clip, share, reach] of gaits) if (share > 0.01) rise += (1 - strafe) * share * play(r, clip, m.stride, k * share, { reach });
    r.turn('hips', 0.06 * sprint * ready * k, heading * k);
    r.turn('spine', 0, -heading * 0.5 * k);
    r.turn('chest', 0, -heading * 0.5 * k);
  }
  if (run > 0.01) float = mix(-0.2, rise, run);
  float = mix(-1, float, pace);
  if (stroll > 0.01) {
    const arms = { l: m.shield ? 0.4 : 1, r: mix(1, 0.35, guard) };
    // The first step from standing leads into the walk without the feet slipping.
    const first = m.settingOff ? 1 - smooth(m.stride, -0.08, 0.08) : 0;
    if (first > 0) play(r, WALK_START_CLIP, setOffAt(m.stride), stroll * first, { arms });
    if (first < 1) play(r, WALK_CLIP, m.stride, stroll * (1 - first), { arms });
    r.turn('hips', 0, heading * stroll);
    r.turn('spine', 0, -heading * 0.5 * stroll);
    r.turn('chest', 0, -heading * 0.5 * stroll);
    r.turn('fa_r', -0.8 * guard * stroll);
  }

  const busy = m.gather || m.bandaging || m.windUp !== null || m.opening !== null;
  // Standing around with nothing in hand is a clip as well, turned so the hero mostly looks ahead.
  const rest = guard || busy ? 0 : still;
  const onGuard = guard && (!busy || m.windUp !== null) ? still : 0;
  if (onGuard > 0.01) play(r, ARMED_IDLE_CLIP, m.time / 2.53, onGuard);
  if (rest > 0.01) {
    // Coming to a stop, the foot left behind is brought in first.
    const stopping = 1 - smooth(m.sinceStop, STOP_MS * 0.65, STOP_MS);
    if (stopping > 0) play(r, WALK_STOP_CLIP, mix(...STOP_SPAN, smooth(m.sinceStop / STOP_MS, 0, 1) * 0.4 + clamp(m.sinceStop / STOP_MS, 0, 1) * 0.6), rest * stopping, { mirrored: m.leftAhead });
    play(r, IDLE_CLIP, idleAt(m.time), rest * (1 - stopping));
    r.turn('hips', 0, 0.4 * rest * (1 - stopping));
  }
  if (m.opening !== null) play(r, OPEN_CLIP, m.opening, 1);
  /** How much of the standing pose is left to us. */
  const own = m.opening !== null || m.windUp !== null ? 0 : still - rest - onGuard;

  // Arms: pumping on the walk, blade up in a fight
  // Each arm goes with the opposite leg, further back than forward, closing at the elbow in front.
  const pump = Math.cos(phase - 0.3) * moving * (back ? 0.5 : mix(0.72, 1.2, sprint)) * mix(1, 0.7, walk);
  const flop = Math.cos(phase - 0.9) * moving * (back ? 0.5 : mix(0.75, 1, sprint)) * mix(1, 0.45, walk);
  const loose = m.shield ? 0.35 : 1;
  const free = mix(1, 0.4, guard);
  // Elbows are held bent on the run and hang nearly straight at a walk.
  const elbow = mix(-1.35, -0.36, walk);
  const out = mix(0.12, 0.04, walk) * moving;
  const side = 0.05 * (own + moving) + mix(0.05, -0.12, walk) * moving;
  r.turn('ua_l', pump * 0.7 * loose + out + breath * 0.012, -0.22 * drive * moving * loose, side + breath * 0.008);
  r.turn('fa_l', elbow * moving + flop * 0.34 * loose - 0.26 * own);
  r.turn('hand_l', flop * 0.15);
  r.turn('ua_r', -pump * 0.7 * free + out + breath * 0.012, 0.22 * drive * moving * free, -side - breath * 0.008);
  r.turn('fa_r', mix(elbow, -1.05, guard) * moving - flop * 0.34 * free - 0.26 * own);
  r.turn('chest', breath * 0.012);
  r.turn('head', -breath * 0.01);

  if (guard && !busy) {
    r.turn('hand_r', -0.4 * (moving + stroll));
    if (m.shield) {
      // Forearm across the body, so the face of the shield points ahead
      r.turn('ua_l', -0.4 * ownShield, -1.1 * ownShield, 0.12 * ownShield);
      r.turn('fa_l', (-1.15 + 0.7 * pace) * ownShield);
    }
  }

  if (m.gather === 'chop' || m.gather === 'mine') {
    // Up slowly, down fast, then a beat while the blade bites
    const c = (m.time * 0.95) % 1;
    const t = c < 0.5 ? 1 - smooth(c, 0, 0.5) : smooth(c, 0.55, 0.7);
    stance(r, 0.8);
    chop(r, t, m.gather === 'mine' ? 1 : 0);
  } else if (m.gather === 'pick' || m.bandaging) {
    // Down on the right knee
    r.turn('th_l', -1.5, 0.1, 0.1);
    r.turn('sh_l', 1.52);
    r.turn('th_r', 0.12, 0, -0.05);
    r.turn('sh_r', 1.5);
    r.turn('ft_r', 0.55);
    const work = Math.sin(m.time * 5);
    if (m.bandaging) {
      r.turn('spine', 0.18);
      r.turn('chest', 0.14);
      r.turn('head', 0.38, 0.2);
      r.turn('ua_l', -0.6, -0.8, 0);
      r.turn('fa_l', -1.2);
      r.turn('ua_r', -0.65 + work * 0.1, 0.65 + work * 0.12, 0);
      r.turn('fa_r', -1.3 + Math.cos(m.time * 5) * 0.16);
    } else {
      r.turn('spine', 0.42);
      r.turn('chest', 0.3);
      r.turn('head', 0.15);
      r.turn('ua_l', -1.25, 0, -0.12);
      r.turn('fa_l', -0.15 + work * 0.08, -0.2);
      r.turn('ua_r', -1.3 + work * 0.1, 0, 0.12);
      r.turn('fa_r', -0.2 - work * 0.1, 0.2);
    }
  }

  /** Plays a blow over whatever else is going on: all of the body at a standstill, only from the waist up on the move. */
  const strike = (clip: Clip, t: number, weight: number, whole: number) => {
    if (whole > 0.01) float = mix(float, play(r, clip, t, weight * whole, { over: true }), weight * whole);
    if (whole > 0.99) return;
    const k = weight * (1 - whole);
    play(r, clip, t, k, { over: true, upper: true });
    // Straight ahead, however far the hips have turned to run.
    r.turn('spine', 0, -(heading * (stroll + run * (1 - strafe)) + (left ? 1.34 : -1.34) * strafe * run + veer) * k);
  };
  const swing = m.swing && SWINGS[m.swing];
  const swinging = !!swing && m.sinceSwing < swing.ms;
  if (m.windUp !== null) {
    strike(LEAP_CLIP, windUpAt(m.windUp), smooth(m.windUp, 0, 0.18), 1);
    if (m.windUp > 0.5 && m.windUp < 0.8) r.turn('chest', Math.sin(m.time * 40) * 0.012);
  } else if (swing && swinging) {
    // On the move the special blows would lose their footwork, so they become plain ones.
    const plain = m.swing !== 'kick' && m.swing !== 'heavy' && pace > 0.5;
    const b = plain && swing.clip !== SLASH_CLIP ? SWINGS[m.swing === 'spin' ? 'forehand' : 'backhand'] : swing;
    const s = m.sinceSwing;
    const t = s < b.landsMs ? mix(b.from, b.lands, s / b.landsMs) : mix(b.lands, b.to, clamp((s - b.landsMs) / (b.ms - b.landsMs), 0, 1));
    const from = m.swing === 'heavy' ? 1 : smooth(s, -20, 60);
    strike(b.clip, t, from * (1 - smooth(s, b.ms * 0.72, b.ms)), m.swing === 'kick' ? 1 : still);
  } else if (m.shield && !busy && m.sinceHit < BLOCK_MS) {
    // The shield comes up to meet what hit it.
    const u = m.sinceHit / BLOCK_MS;
    strike(BLOCK_CLIP, mix(0.3, 0.75, smooth(u, 0, 0.35)), smooth(u, 0, 0.15) * (1 - smooth(u, 0.55, 1)), still);
  }
  const flinch = m.sinceHit < 260 ? Math.sin((m.sinceHit / 260) * Math.PI) : 0;
  r.turn('chest', -0.16 * flinch, 0.1 * flinch);
  r.turn('head', 0.18 * flinch);

  if (m.draw > 0 && m.draw < 1 && !busy) drawPose(r, m.draw, m.armed, m.hasShield);

  body.rotation.z = -m.bank * pace;
  return float;
}

/** Points that can touch the ground, at rest: heel, ball and toe of each foot, and the kneeling knee. */
const TOUCH: [string, THREE.Vector3][] = [
  ...([['l', 1], ['r', -1]] as const).flatMap(([side, s]) =>
    [-0.075, 0.09, 0.165].map((z): [string, THREE.Vector3] => [`ft_${side}`, new THREE.Vector3(s * 0.115, z > 0.1 ? 0.015 : 0, z)]),
  ),
  ['sh_r', new THREE.Vector3(-0.105, 0.5, 0.075)],
];

/** Once the bones have moved, sets the body down on its lowest point, or at `float` if that is higher. */
export function groundHero(r: Rig, body: THREE.Object3D, float: number) {
  body.position.y = Math.max(-r.lowest(TOUCH), float);
}
