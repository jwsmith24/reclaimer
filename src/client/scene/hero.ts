// The hero: one skinned model from art/hero.py holding every outfit and weapon. This picks
// which pieces show and poses the bones, using the same rig as the wolf and the ogre.
import * as THREE from 'three';
import { cycle, loadClip, play, type Clip } from './clips';
import armedRunClip from './clips/armedRun.json';
import armedIdleClip from './clips/armedIdle.json';
import blockClip from './clips/block.json';
import bowAwayClip from './clips/bowAway.json';
import bowBackClip from './clips/bowBack.json';
import bowDrawClip from './clips/bowDraw.json';
import bowEquipClip from './clips/bowEquip.json';
import bowIdleClip from './clips/bowIdle.json';
import bowLeftClip from './clips/bowLeft.json';
import bowRightClip from './clips/bowRight.json';
import bowRunClip from './clips/bowRun.json';
import bowShootClip from './clips/bowShoot.json';
import bowWalkLeftClip from './clips/bowWalkLeft.json';
import bowWalkRightClip from './clips/bowWalkRight.json';
import idleClip from './clips/idle.json';
import kickClip from './clips/kick.json';
import kneelUpClip from './clips/kneelUp.json';
import leapClip from './clips/leap.json';
import openClip from './clips/open.json';
import runClip from './clips/run.json';
import runningLeapClip from './clips/runningLeap.json';
import slashClip from './clips/slash.json';
import spinClip from './clips/spin.json';
import sprintClip from './clips/sprint.json';
import strafeClip from './clips/strafe.json';
import walkClip from './clips/walk.json';
import walkStartClip from './clips/walkStart.json';
import walkStopClip from './clips/walkStop.json';
import { BITES } from '../../core/game';
import type { EquipSlot, GearId, UpgradeId } from '../../core/types';
import { CAST } from './cast';
import type { Angles, Rig } from './creatures';
import { embered, lookOf, stoke } from './ember';

export type Tool = 'axe' | 'pickaxe' | 'hammer' | 'rod';

const WEAPONS: Partial<Record<GearId, string>> = { wornBlade: 'worn_blade', ironBlade: 'iron_blade', darkIronBlade: 'iron_blade', emberBlade: 'ember_blade' };
const CHEST: Partial<Record<GearId, string>> = { wolfhideJerkin: 'jerkin', ironArmor: 'plate', emberArmor: 'plate' };
const HEAD: Partial<Record<GearId, string>> = { ironHelmet: 'helm', emberHelmet: 'helm' };
const OFF_HAND: Partial<Record<GearId, string>> = { ironShield: 'shield', emberShield: 'shield' };

/** Swinging a tool of some sort, or picking with bare hands. */
export type Labor = 'chop' | 'mine' | 'pick' | 'fish';

export interface Outfit {
  equipment: Record<EquipSlot, GearId | null>;
  /** Has arrows in the quiver. */
  arrows: boolean;
  upgrades: UpgradeId[];
  /** How far along drawing the weapon and shield is: 0 put away, 1 in hand. */
  draw: number;
  /** How far along bringing out the bow is, the same way. */
  bow: number;
  /** Something other than the weapon to hold: a gathering tool, or nothing at all. */
  holding?: Tool | 'nothing';
  /** The string is held back. */
  pulled: boolean;
}

/** What can be seen under the flap of the Bottomless Pack, which is lit from somewhere else. */
const INSIDE = new THREE.MeshBasicMaterial({ color: '#a9dcff' });

/** For each piece, as it comes and with a fire in it. */
const fired = new WeakMap<THREE.Object3D, { own: THREE.Material; ember: THREE.Material }>();

const ALWAYS_LIT = (piece: string) => piece === 'cloak' || piece.startsWith('ember_');
/** What iron and ember have in common but for the fire. */
const SHARED = new Set(['plate', 'helm', 'shield', 'shield_back']);
/**
 * Gives everything of ember its fire, before it is ever worn: building the shaders for it takes long enough that the game would
 * stop as it was put on. What can be iron too has a twin nobody sees, so that both are built with the rest of the scene.
 */
export function kindle(rig: Rig) {
  for (const m of rig.meshes) {
    if (fired.has(m) || !(ALWAYS_LIT(m.name) || SHARED.has(m.name))) continue;
    const own = m.material as THREE.Material;
    const ember = embered(own, lookOf(m.name));
    fired.set(m, { own, ember });
    if (ALWAYS_LIT(m.name)) {
      m.material = ember;
      continue;
    }
    const twin = m.clone(false);
    twin.name = '';
    twin.material = ember;
    twin.visible = false;
    m.parent!.add(twin);
  }
}

/** Shows the pieces that match what the hero wears and holds. */
export function dressHero(rig: Rig, o: Outfit) {
  const { mainHand, offHand, ranged, chest, head, neck, back } = o.equipment;
  const body = (chest && CHEST[chest]) ?? 'vest';
  const weapon = mainHand && WEAPONS[mainHand];
  const helmet = head && HEAD[head];
  const shield = offHand && OFF_HAND[offHand];
  const bow = ranged === 'huntersBow';
  const aiming = bow && !o.holding && o.bow > GRAB_BOW;
  const inHand = o.holding ?? (o.draw > GRAB && !aiming ? weapon : null);
  // The back has room for one of them, so with a bow the blade hangs at the hip.
  const hip = bow ? '_hip' : '';
  const show = new Set<string | null | undefined | false>([
    'face',
    'clothes',
    body,
    body !== 'vest' && `belt_${body}`,
    body === 'jerkin' && 'fur_jerkin',
    neck && `amulet_${body}`,
    helmet || 'hair',
    chest === 'emberArmor' && 'ember_spines',
    head === 'emberHelmet' && 'ember_crest',
    back && 'cloak',
    shield && (o.draw > GRAB_SHIELD && !o.holding && !aiming ? shield : `${shield}_back`),
    inHand,
    weapon && inHand !== weapon ? `${weapon}${hip || '_back'}` : null,
    weapon && `scabbard${hip}`,
    // What is carried on the back hangs from a strap that fits what is worn.
    weapon && !hip && `strap_${body}`,
    // An axe of your own making hangs from the belt, unless the blade is there.
    !(weapon && hip) && o.holding !== 'axe' && (o.upgrades.includes('ironAxe') || o.upgrades.includes('darkIronAxe')) && 'axe_hip',
    // There is room for one pack, and everything goes in the better.
    ...(o.upgrades.includes('sturdyPack') ? ['bottomless', 'bottomless_light'] : [o.upgrades.includes('wolfhideSatchel') && 'satchel']),
    aiming ? 'bow' : bow && 'bow_back',
    aiming && (o.pulled ? 'bow_drawn' : 'bow_string'),
    // A slung shield would cover the quiver, so then it hangs from the belt.
    o.arrows && (shield ? 'quiver_hip' : 'quiver'),
    o.arrows && !shield && `cord_${body}`,
  ]);
  stoke(performance.now() / 1000);
  // The iron has the same shape, and no fire in it.
  const ember = new Set<string | false>([chest === 'emberArmor' && 'plate', head === 'emberHelmet' && 'helm', ...(offHand === 'emberShield' ? ['shield', 'shield_back'] : [])]);
  for (const m of rig.meshes) {
    m.visible = show.has(m.name);
    const f = SHARED.has(m.name) && fired.get(m);
    if (f) m.material = ember.has(m.name) ? f.ember : f.own;
    if (m.name === 'bottomless_light') m.material = INSIDE;
  }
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
  /** How far along drawing is, from 0 (put away) to 1 (in hand). Sheathing runs it backward. */
  draw: number;
  /** The blade hangs at the hip rather than on the back. */
  atHip: boolean;
  /** There is a pack over the cloak, which holds down what is under it. */
  pack: boolean;
  /** Carrying a shield, on the arm or the back. */
  hasShield: boolean;
  /** Shield on the arm, not slung on the back. */
  shield: boolean;
  gather: Labor | null;
  /** Swings of the tool since the work began. */
  swings: number;
  /** Fishing: how long since the line was cast, in seconds, and whether something has hold of it. */
  line: { seconds: number; bite: boolean } | null;
  bandaging: boolean;
  /** Progress of a Heavy Swing wind-up from 0 to 1. */
  windUp: number | null;
  /** Taking the first step of a walk. */
  settingOff: boolean;
  /** Since a walk ended, and which foot was in front when it did. */
  sinceStop: number;
  /** Milliseconds since getting off the knee that picking and bandaging are done on. */
  sinceKnelt: number;
  leftAhead: boolean;
  /** Pushing at a door or a lid: where in that clip, or null. */
  opening: number | null;
  /** How far along bringing out the bow is, from 0 (on the back) to 1 (in hand), and whether it is on its way out. */
  bow: number;
  bowComing: boolean;
  /** Progress of drawing an arrow and taking aim, from 0 to 1, or null. */
  aim: number | null;
  /** Since the last arrow was let go. */
  sinceShot: number;
  /** Which way the target is from the way they face: + is to their left. */
  bearing: number;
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
export const KNEEL_UP_CLIP = loadClip(kneelUpClip);
/** How long it takes to get up. */
const UP_MS = 1150;
const LEAP_CLIP = loadClip(leapClip);
const RUNNING_LEAP_CLIP = loadClip(runningLeapClip);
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
/** How the heavy blow ends when it came out of a run, before he runs on. */
const RUNNING_HEAVY = blow(RUNNING_LEAP_CLIP, 0.5, 0.54, 0.7, 70, 420);
/** How far down the tool is, by how many swings it has made: up slowly, down fast, then a beat while the blade bites. */
export function toolSwing(swings: number) {
  const c = swings % 1;
  return c < 0.45 ? 1 - smooth(c, 0, 0.45) : smooth(c, 0.5, BITES + 0.02);
}
/** Counts up by one each time the picking hand comes down. */
export const pickBeat = (time: number) => Math.floor((time * 5) / (Math.PI * 2));

export type Swing = keyof typeof SWINGS;
/** A plain blow never cuts one of the special ones short. */
export const stillSwinging = (swing: Swing | null, since: number) => !!swing && swing !== 'forehand' && swing !== 'backhand' && since < SWINGS[swing].ms * 0.8;

/** The wind-up for the heavy blow coils for most of its time, then leaps, to come down as it ends. */
const windUpAt = (t: number) => (t < 0.8 ? mix(0.36, 0.47, t / 0.8) : mix(0.47, 0.66, (t - 0.8) / 0.2));

// The bow, which has a set of its own.
const BOW = {
  idle: loadClip(bowIdleClip),
  run: loadClip(bowRunClip),
  back: loadClip(bowBackClip),
  left: loadClip(bowLeftClip),
  right: loadClip(bowRightClip),
  walkLeft: loadClip(bowWalkLeftClip),
  walkRight: loadClip(bowWalkRightClip),
  equip: loadClip(bowEquipClip),
  away: loadClip(bowAwayClip),
  /** Reaching over the shoulder for an arrow, and drawing it to the cheek. */
  draw: loadClip(bowDrawClip),
  shoot: loadClip(bowShootClip),
};
/** Where in bringing out the bow the hand has hold of it. */
const GRAB_BOW = 0.36;
/** Where in the draw the arrow is out of the quiver, and where it is on the string. */
const [ARROW_OUT, ARROW_NOCKED] = [0.42, 0.62];
/** The part of the shooting clip after the string is let go, and how long that takes. */
const LOOSED = [0.625, 0.95] as const;
const LOOSED_MS = 950;
export const arrowShows = (aim: number | null) => aim !== null && aim > ARROW_OUT;
export const stringHeld = (aim: number | null) => aim !== null && aim > ARROW_NOCKED;
/** Where the right hand holds the string, at rest, from art/hero.py. */
export const STRING_HAND = new THREE.Vector3(-0.332, 0.853, 0.045);
/** The thin end of the fishing rod. */
export const ROD_END = new THREE.Vector3(-0.32, 0.853, 1.99);
/** Where the left hand holds the bow. */
export const BOW_HAND = new THREE.Vector3(0.332, 0.853, 0.045);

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

/** Where in the draw the hand has hold of the hilt, and the weapon changes to the hand. */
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
/** The same for a blade at the left hip: across the belly to the hilt, with the body turned into it, then out ahead. */
const REACH_HIP: typeof REACH = [
  ['ua_r', [-0.33, 1.22, 0.06], [-0.87, 0.72, 0.3]],
  ['fa_r', [-0.88, 1.45, 0.15], [-0.87, 0.75, 0.1]],
  ['hand_r', [0.77, 0.4, -0.38], [1.48, -0.41, 0.2]],
];
const REACH_SHIELD: [string, Angles, Angles][] = [
  ['ua_l', [1.1, -0.4, -0.29], [0.35, 0.1, 0.75]],
  ['fa_l', [-0.37, 0.75, -1.2], [-0.9, 0.2, -0.2]],
];

function drawPose(r: Rig, t: number, weapon: boolean, shield: boolean, atHip: boolean) {
  const weight = smooth(t, 0, 0.36) * (1 - smooth(t, 0.72, 1));
  const clear = smooth(t, 0.52, 0.76);
  const arms = [...(weapon ? (atHip ? REACH_HIP : REACH) : []), ...(shield ? REACH_SHIELD : [])];
  for (const [bone, grab, out] of arms) {
    r.aim(bone, [mix(grab[0], out[0], clear), mix(grab[1], out[1], clear), mix(grab[2], out[2], clear)], weight);
  }
  if (!weapon) return;
  if (atHip) {
    const twist = mix(0.32, -0.05, clear);
    r.aim('spine', [0.09 * (1 - clear), twist, 0], weight);
    r.aim('chest', [0.09 * (1 - clear), twist, 0], weight);
    r.turn('head', 0.12 * weight * (1 - clear), -1.2 * twist * weight);
    return;
  }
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

/** Strides over some meters with the bow in hand, whose clips go every way there is. */
export function bowStrides(meters: number, heading: number, walk: number) {
  const { ahead, behind, aside } = shares(heading);
  return meters / mix(3.7 * ahead + 2.3 * behind + 2.75 * aside, 1.85 * ahead + 1.15 * behind + 1.86 * aside, walk);
}

/** How much of a step is forward, backward and sideways. */
function shares(heading: number) {
  const off = Math.abs(heading);
  const ahead = 1 - smooth(off, 0.5, 1.15);
  const behind = smooth(off, 1.95, 2.6);
  return { ahead, behind, aside: 1 - ahead - behind };
}

/**
 * Strides taken over some meters of ground: negative when backing up. Takes the gait being moved to,
 * not the eased one: the speed changes at once, and an old stride length would make the legs whirl.
 */
export const heroStrides = (meters: number, pace: number, heading: number, walk: number) =>
  backingUp(heading) ? -meters / mix(2.4, 1.2, walk) : meters / mix(mix(3.7, 4.8, clamp(pace - 1, 0, 1)), WALK_STRIDE, walk);

/** Both arms and the body for a two-handed blow: 0 is raised over the right shoulder, 1 has landed. */
/** The axe or the pickaxe, from right up (0) to right down (1). */
export function chop(r: Rig, t: number, low: number, k = 1) {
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
export function stance(r: Rig, k: number) {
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

  if (m.line) {
    // Back over the shoulder, forward, and then held out over the water. It is dragged down when something bites.
    const { seconds: t, bite } = m.line;
    const back = smooth(t, 0, 0.25) * (1 - smooth(t, 0.28, CAST.lets));
    const held = smooth(t, 0.3, CAST.lands);
    const tug = bite ? 0.16 + Math.sin(m.time * 26) * 0.07 : Math.sin(m.time * 1.3) * 0.02;
    stance(r, 0.55);
    r.turn('spine', 0.05 - back * 0.16 + (bite ? -0.1 : 0));
    r.turn('chest', 0, 0.1);
    r.turn('ua_r', -0.4 - back * 1.65 + tug, 0.25, 0);
    r.turn('fa_r', -0.5 - back * 0.7 + held * 0.3);
    r.turn('ua_l', -0.62 - back * 0.9 + tug, -0.55, 0);
    r.turn('fa_l', -0.62 - back * 0.4, -0.3);
  } else if (m.gather && m.gather !== 'pick') {
    stance(r, 0.8);
    chop(r, toolSwing(m.swings), m.gather === 'chop' ? 0 : 1);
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

  // Up off that knee, unless there is somewhere to be.
  const rising = m.sinceKnelt / UP_MS;
  if (!busy && rising < 1 && still > 0.01) {
    const k = (1 - smooth(rising, 0.65, 1)) * still;
    float = mix(float, play(r, KNEEL_UP_CLIP, rising * 0.62, k, { over: true }), k);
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
    const coil = smooth(m.windUp, 0, 0.18);
    strike(LEAP_CLIP, windUpAt(m.windUp), coil * still, 1);
    // Out of a run he takes off from his stride. The clip is as long as the wind-up, so it keeps its own pace.
    strike(RUNNING_LEAP_CLIP, mix(0.04, RUNNING_HEAVY.from, m.windUp), coil * (1 - still), 1);
    if (m.windUp > 0.5 && m.windUp < 0.8) r.turn('chest', Math.sin(m.time * 40) * 0.012);
  } else if (swing && swinging) {
    // On the move the special blows would lose their footwork, so they become plain ones.
    const plain = m.swing !== 'kick' && m.swing !== 'heavy' && pace > 0.5;
    const b = plain && swing.clip !== SLASH_CLIP ? SWINGS[m.swing === 'spin' ? 'forehand' : 'backhand'] : swing;
    const s = m.sinceSwing;
    const at = (b: ReturnType<typeof blow>) =>
      s < b.landsMs ? mix(b.from, b.lands, s / b.landsMs) : mix(b.lands, b.to, clamp((s - b.landsMs) / (b.ms - b.landsMs), 0, 1));
    const fading = (b: ReturnType<typeof blow>) => 1 - smooth(s, b.ms * 0.72, b.ms);
    if (m.swing === 'heavy') {
      strike(b.clip, at(b), fading(b) * still, 1);
      strike(RUNNING_LEAP_CLIP, at(RUNNING_HEAVY), (1 - smooth(s, 100, RUNNING_HEAVY.ms)) * (1 - still), 1);
    } else strike(b.clip, at(b), smooth(s, -20, 60) * fading(b), m.swing === 'kick' ? 1 : still);
  } else if (m.shield && !busy && m.sinceHit < BLOCK_MS) {
    // The shield comes up to meet what hit it.
    const u = m.sinceHit / BLOCK_MS;
    strike(BLOCK_CLIP, mix(0.3, 0.75, smooth(u, 0, 0.35)), smooth(u, 0, 0.15) * (1 - smooth(u, 0.55, 1)), still);
  }
  const flinch = m.sinceHit < 260 ? Math.sin((m.sinceHit / 260) * Math.PI) : 0;
  r.turn('chest', -0.16 * flinch, 0.1 * flinch);
  r.turn('head', 0.18 * flinch);

  if (m.draw > 0 && m.draw < 1 && !busy) drawPose(r, m.draw, m.armed, m.hasShield, m.atHip);

  body.rotation.z = -m.bank * pace;
  const rides = m.bow > 0 ? poseBow(r, m, float) : float;
  const knee = Math.max(+(m.gather === 'pick' || m.bandaging), rising < 1 ? 1 - smooth(rising, 0.3, 0.9) : 0);
  hang(r, m, knee);
  return rides;
}

/** The cloak: it streams out behind as he runs, swings with each step, and stirs when he stands. */
function hang(r: Rig, m: HeroMotion, knee: number) {
  const back = backingUp(m.heading);
  const pace = clamp(m.pace, 0, 1);
  const sprint = clamp(m.pace - 1, 0, 1);
  const wind = pace * (back ? -0.05 : mix(mix(0.42, 0.72, sprint), 0.16, m.walk));
  const step = Math.sin(m.stride * Math.PI * 4) * pace * mix(0.07, 0.03, m.walk);
  const sway = Math.sin(m.stride * Math.PI * 2) * pace * 0.05 - Math.sin(m.heading) * pace * 0.16 - m.bank * 0.5;
  const stir = Math.sin(m.time * 1.3) * 0.018 + Math.sin(m.time * 2.9 + 1) * 0.010;
  const flap = Math.sin(m.time * 11) * 0.06 * pace * mix(0.5, 1, sprint) * (1 - m.walk);
  const held = m.pack ? 0.15 : 0.5;
  // Bent over or on one knee, it hangs straight down, and lies on the ground behind him.
  r.turn('cape_1', wind * held + stir + knee * 0.15, 0, sway * held);
  r.turn('cape_2', wind * (1.25 - held) + step + flap + stir * 1.6 + knee * 0.75, 0, sway);
}

/** Everything done with the bow in hand, over whatever the rest of the body was doing. */
function poseBow(r: Rig, m: HeroMotion, float: number): number {
  const pace = clamp(m.pace, 0, 1);
  const sprint = clamp(m.pace - 1, 0, 1);
  /** How far the bow has taken over. The clips for fetching it and putting it away start and end empty-handed. */
  const all = smooth(m.bow, 0, 0.18);
  const { ahead, behind, aside } = shares(m.heading);
  const left = m.heading > 0;
  r.fadeAll(all);
  let rise = 0;
  const layer = (clip: Clip, t: number, share: number, how?: Parameters<typeof play>[4]) => {
    if (share > 0.01) rise += share * play(r, clip, t, all * share, how);
  };
  const still = 1 - pace;
  const run = pace * (1 - m.walk);
  const walk = pace * m.walk;
  layer(BOW.idle, m.time / 5.1, still);
  layer(BOW.run, m.stride, run * ahead, { reach: mix(1.15, 1.35, sprint) });
  layer(BOW.back, m.stride, pace * behind, { reach: mix(1.2, 0.6, m.walk) });
  layer(left ? BOW.left : BOW.right, m.stride, run * aside, { reach: 1.15 });
  layer(left ? BOW.walkLeft : BOW.walkRight, m.stride, walk * aside);
  // There is no clip for walking ahead with a bow, so the legs walk and the arms stand.
  layer(WALK_CLIP, m.stride, walk * ahead, { arms: { l: 0.35, r: 0.6 } });
  // What the clip's own direction leaves over is made up by the hips, and taken back by the chest.
  const round = (h: number) => Math.atan2(Math.sin(h), Math.cos(h));
  const over = all * pace * (ahead * m.heading + behind * round(m.heading - Math.PI) + aside * (m.heading - (left ? 1 : -1) * (Math.PI / 2)));
  r.turn('hips', 0, over);
  r.turn('spine', 0, -over * 0.5);
  r.turn('chest', 0, -over * 0.5);

  /** Something done with the arms: with the whole body standing, from the waist up on the move. */
  const act = (clip: Clip, t: number, weight: number) => {
    if (still > 0.01) rise = mix(rise, play(r, clip, t, weight * still, { over: true }), weight * still);
    if (still < 0.99) play(r, clip, t, weight * (1 - still), { over: true, upper: true });
  };
  if (m.bow < 1) act(m.bowComing ? BOW.equip : BOW.away, m.bowComing ? m.bow : 1 - m.bow, all * (m.bowComing ? 1 - smooth(m.bow, 0.9, 1) : 1));
  const drawn = m.aim === null ? 0 : smooth(m.aim, 0, 0.12);
  const loosed = m.sinceShot < LOOSED_MS ? 1 - smooth(m.sinceShot, LOOSED_MS * 0.55, LOOSED_MS) : 0;
  if (loosed > 0) act(BOW.shoot, mix(...LOOSED, m.sinceShot / LOOSED_MS), loosed);
  if (m.aim !== null) act(BOW.draw, m.aim, drawn);
  // Kick is the one blow there is with the bow out, and takes the whole body.
  const { kick } = SWINGS;
  if (m.swing === 'kick' && m.sinceSwing < kick.ms) {
    const s = m.sinceSwing;
    const at = s < kick.landsMs ? mix(kick.from, kick.lands, s / kick.landsMs) : mix(kick.lands, kick.to, (s - kick.landsMs) / (kick.ms - kick.landsMs));
    const k = smooth(s, -20, 60) * (1 - smooth(s, kick.ms * 0.72, kick.ms));
    rise = mix(rise, play(r, kick.clip, at, k, { over: true }), k);
  }
  // Turn at the waist to face the target.
  const face = clamp(m.bearing, -1.1, 1.1) * (m.aim === null ? loosed : smooth(m.aim, 0.45, 0.85));
  r.turn('hips', 0, face * 0.3);
  r.turn('spine', 0, face * 0.35);
  r.turn('chest', 0, face * 0.35);

  // The limbs give as the string comes back, and shiver when it goes.
  const pull = m.aim === null ? 0 : smooth(m.aim, ARROW_NOCKED, 1);
  const bend = 0.17 * pull + (m.sinceShot < 260 ? 0.05 * Math.sin(m.sinceShot / 14) * (1 - m.sinceShot / 260) : 0);
  r.turn('bow_t', -bend);
  r.turn('bow_b', bend);
  return mix(float, mix(rise, -0.2, walk), all);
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
