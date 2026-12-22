// The hero: one skinned model from art/hero.py holding every outfit and weapon. This picks
// which pieces show and poses the bones, using the same rig as the wolf and the ogre.
import * as THREE from 'three';
import type { GearId, UpgradeId } from '../../core/types';
import type { Rig } from './creatures';

export type Tool = 'axe' | 'pickaxe';

const WEAPONS: Partial<Record<GearId, string>> = { woodenSword: 'wooden_sword', ironBlade: 'iron_blade', ironAxe: 'axe' };
const CHEST: Partial<Record<GearId, string>> = { wolfhideJerkin: 'jerkin', ironArmor: 'plate' };
const HEAD: Partial<Record<GearId, string>> = { wolfhideHelmet: 'hood', ironHelmet: 'helm' };
const OFF_HAND: Partial<Record<GearId, string>> = { ironShield: 'shield' };

export interface Outfit {
  equipment: Record<'mainHand' | 'offHand' | 'chest' | 'head', GearId | null>;
  upgrades: UpgradeId[];
  /** Weapon and shield in hand rather than on the back. */
  drawn: boolean;
  /** Something other than the weapon to hold: a gathering tool, or nothing at all. */
  holding?: Tool | 'nothing';
}

/** Shows the pieces that match what the hero wears and holds. */
export function dressHero(rig: Rig, o: Outfit) {
  const { mainHand, offHand, chest, head } = o.equipment;
  const weapon = mainHand && WEAPONS[mainHand];
  const helmet = head && HEAD[head];
  const shield = offHand && OFF_HAND[offHand];
  const inHand = o.holding ?? (o.drawn ? weapon : null);
  const show = new Set<string | null | undefined>([
    'face',
    'clothes',
    (chest && CHEST[chest]) ?? 'vest',
    helmet || 'hair',
    shield && (o.drawn && !o.holding ? shield : `${shield}_back`),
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
  /** 0 standing still, 1 at a run, more when sprinting. */
  pace: number;
  /** Meters covered, so feet keep up with the ground. */
  traveled: number;
  /** Which way they are moving, from the way they face: + is to their left. */
  heading: number;
  armed: boolean;
  drawn: boolean;
  /** Shield on the arm, not slung on the back. */
  shield: boolean;
  gather: 'chop' | 'mine' | 'pick' | null;
  bandaging: boolean;
  /** Progress of a Heavy Swing wind-up from 0 to 1. */
  windUp: number | null;
  swing: 'down' | 'across' | 'heavy' | 'kick' | null;
  sinceSwing: number;
  sinceHit: number;
}

export const SWING_MS = { down: 520, across: 520, heavy: 800, kick: 560 };

const { clamp, lerp: mix, smoothstep: smooth } = THREE.MathUtils;
const THIGH = 0.44;
const SHIN = 0.44;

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

/** Poses the hero's bones, and moves `body` so the lower foot stays on the ground. */
export function poseHero(r: Rig, m: HeroMotion, body: THREE.Object3D) {
  const moving = clamp(m.pace, 0, 1);
  const sprint = clamp((m.pace - 1) / 0.6, 0, 1);
  const still = 1 - moving;
  const breath = Math.sin(m.time * 1.7);
  let lift = 0;

  // Legs run toward the heading while the chest keeps facing ahead; backing up runs in reverse.
  const back = Math.abs(m.heading) > Math.PI * 0.6;
  const toward = back ? Math.atan2(-Math.sin(m.heading), -Math.cos(m.heading)) : m.heading;
  const veer = clamp(toward, -1.2, 1.2) * moving;
  const phase = ((m.traveled * Math.PI * 2) / mix(back ? 1.9 : 2.75, 3.6, sprint)) * (back ? -1 : 1);
  const reach = moving * (back ? 0.42 : mix(0.72, 0.95, sprint));
  if (moving > 0.01) {
    for (const [side, s] of [['l', 1], ['r', -1]] as const) {
      const forward = Math.sin(phase) * s;
      const swinging = Math.max(0, Math.cos(phase) * s);
      const planted = Math.max(0, -Math.cos(phase) * s);
      r.turn(`th_${side}`, -forward * reach - 0.16 * moving);
      r.turn(`sh_${side}`, (0.28 + swinging * mix(1.35, 1.75, sprint) * (back ? 0.5 : 1)) * moving);
      r.turn(`ft_${side}`, (swinging * 0.45 + Math.max(0, -forward) * 0.4 - planted * 0.12) * moving);
    }
    r.turn('hips', 0, veer + Math.sin(phase) * -0.1 * moving);
    r.turn('spine', (back ? 0.02 : mix(0.13, 0.26, sprint)) * moving, -veer * 0.5);
    r.turn('chest', mix(0.05, 0.1, sprint) * moving, -veer * 0.5 + Math.sin(phase) * 0.24 * moving);
    r.turn('head', -mix(0.12, 0.26, sprint) * moving, Math.sin(phase) * -0.14 * moving);
    lift = Math.abs(Math.cos(phase)) ** 2 * mix(0.045, 0.075, sprint) * moving;
  }

  // Arms: pumping on the run, easy at rest, blade up in a fight
  const guard = m.drawn && m.armed ? 1 : 0;
  const pump = Math.sin(phase) * moving;
  r.turn('ua_l', pump * 0.75 * (m.shield ? 0.35 : 1) + 0.1 * moving + breath * 0.012, 0, 0.05 + breath * 0.008);
  r.turn('fa_l', -(1.05 + sprint * 0.35) * moving - 0.16 * still);
  r.turn('ua_r', -pump * mix(0.75, 0.4, guard) + 0.1 * moving + breath * 0.012, 0, -0.05 - breath * 0.008);
  r.turn('fa_r', -mix(1.05 + sprint * 0.35, 0.55, guard) * moving - 0.16 * still);
  r.turn('chest', breath * 0.012);
  r.turn('head', -breath * 0.01);

  const busy = m.gather || m.bandaging || m.windUp !== null;
  if (guard && !busy) {
    r.turn('hand_r', 0.35 * moving);
    if (still > 0) {
      stance(r, still);
      r.turn('ua_r', -0.5 * still, 0, -0.1 * still);
      r.turn('fa_r', -0.8 * still, 0.25 * still);
      r.turn('hand_r', 0.45 * still + breath * 0.02);
      if (!m.shield) {
        r.turn('ua_l', -0.25 * still, 0, 0.18 * still);
        r.turn('fa_l', -0.85 * still, -0.35 * still);
      }
    }
    if (m.shield) {
      // Forearm across the body, so the face of the shield points ahead
      r.turn('ua_l', -0.4, -1.1, 0.12);
      r.turn('fa_l', -1.15 + 0.7 * moving);
    }
  } else if (!busy) {
    // Standing around: weight on one leg, glancing about
    const look = Math.sin(m.time * 0.43) * Math.sin(m.time * 0.19);
    r.turn('head', 0, look * 0.6 * still);
    r.turn('chest', 0, look * 0.12 * still);
    r.turn('th_l', -0.1 * still, 0.12 * still, 0.07 * still);
    r.turn('sh_l', 0.14 * still);
    r.turn('th_r', 0.02 * still, -0.1 * still, -0.05 * still);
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
  } else if (m.windUp !== null) {
    stance(r, 1);
    const t = smooth(m.windUp, 0, 0.8);
    const strain = m.windUp > 0.6 ? Math.sin(m.time * 40) * 0.012 : 0;
    chop(r, 0, 0, t);
    r.turn('chest', -0.12 * t + strain, -0.2 * t);
    r.turn('hand_r', -0.35 * t);
  }

  const t = m.swing ? m.sinceSwing / SWING_MS[m.swing] : 1;
  if (m.swing && t < 1) {
    // Damage has already landed when a swing starts, so the wind-up is only a flicker.
    const hit = smooth(t, 0.12, 0.42);
    const ease = 1 - smooth(t, 0.62, 1);
    if (m.swing === 'kick') {
      const out = smooth(t, 0.15, 0.35) * (1 - smooth(t, 0.5, 0.75));
      r.turn('hips', -0.12 * ease, 0.25 * ease);
      r.turn('spine', -0.28 * ease);
      r.turn('head', 0.2 * ease);
      r.turn('th_r', mix(-1.35, -1.6, out) * ease);
      r.turn('sh_r', mix(1.5, 0.05, out) * ease - 0.3 * ease);
      r.turn('ft_r', -0.45 * ease);
      r.turn('ua_l', -0.3 * ease, 0, 0.55 * ease);
      r.turn('ua_r', 0.2 * ease, 0, -0.4 * ease);
    } else if (m.swing === 'heavy') {
      chop(r, smooth(t, 0, 0.25), 0.8, ease);
      r.turn('th_l', -0.4 * ease * still);
      r.turn('sh_l', 0.4 * ease * still);
    } else {
      const down = m.swing === 'down';
      const a = down ? 1 : -1;
      r.turn('hips', 0, mix(-0.12, 0.25, hit) * a * ease * still);
      r.turn('spine', 0.1 * hit * ease, mix(-0.2, 0.3, hit) * a * ease);
      r.turn('chest', 0.1 * hit * ease, mix(-0.45, 0.45, hit) * a * ease);
      r.turn('head', 0, mix(0.45, -0.6, hit) * a * ease);
      if (down) {
        // From above the right shoulder to the left hip
        r.turn('ua_r', mix(-1.9, -0.45, hit) * ease, mix(0, 0.4, hit) * ease, mix(-0.45, 0.35, hit) * ease);
        r.turn('fa_r', mix(-0.6, 0.35, hit) * ease, mix(0, 0.45, hit) * ease);
        r.turn('hand_r', mix(-0.3, 0.7, hit) * ease);
      } else {
        // Backhand, level, left to right
        r.turn('ua_r', mix(-1.0, -0.75, hit) * ease, mix(1.0, -0.6, hit) * ease, mix(0.35, -0.55, hit) * ease);
        r.turn('fa_r', mix(-0.6, 0.65, hit) * ease, mix(0.9, -0.3, hit) * ease);
        r.turn('hand_r', mix(0.3, 0.6, hit) * ease);
      }
    }
  }
  const flinch = m.sinceHit < 260 ? Math.sin((m.sinceHit / 260) * Math.PI) : 0;
  r.turn('chest', -0.16 * flinch, 0.1 * flinch);
  r.turn('head', 0.18 * flinch);

  // Drop the body until the leg that reaches lowest touches the ground.
  const length = (s: 'l' | 'r') => {
    const th = r.pitch(`th_${s}`);
    const knee = th + r.pitch(`sh_${s}`);
    return THIGH * Math.cos(th) + Math.max(0, SHIN * Math.cos(knee));
  };
  body.position.y = Math.max(length('l'), length('r')) - THIGH - SHIN + lift;
}
