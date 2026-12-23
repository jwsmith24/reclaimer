// The people of the outpost (art/folk.py). They are there once the core says so. Each stands at one
// spot, busy with something, and looks round when you come near. Who they are is in people.json. The smith is
// met out in the forest, by his cart, and has goblins to see to first. The scholar can be walked to the crypt and back.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PersonConfig } from '../../core/config';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { config, gameStore, onGameEvent, uiStore, useGame, world } from '../store';
import { anvilBlow, axeBlow, minersBlow } from '../audio/effects';
import armedIdleClip from './clips/armedIdle.json';
import idleClip from './clips/idle.json';
import runClip from './clips/run.json';
import slashClip from './clips/slash.json';
import walkClip from './clips/walk.json';
import { loadClip, play } from './clips';
import { clickable, smoothing, view } from './common';
import { useRig, type Rig } from './creatures';
import { contactShadow } from './Entities';
import { sawing } from './Outpost';
import { chop, heroStrides, KNEEL_UP_CLIP, stance, toolBeat, toolSwing } from './hero';
import { Trail } from './trail';

const IDLE = loadClip(idleClip);
const ARMED_IDLE = loadClip(armedIdleClip);
const SLASH = loadClip(slashClip);
const WALK = loadClip(walkClip);
const RUN = loadClip(runClip);
/** They notice you from this far off, in meters. */
const NOTICES = 5;

const UPPER_ARM = new THREE.Vector3(-0.075, -0.26, -0.01);
const FOREARM = new THREE.Vector3(-0.055, -0.24, 0.05);
const SHOULDER = new THREE.Vector3(-0.195, 1.45, -0.01);
const WAIST = new THREE.Vector3(0, 1.1, 0);
const to = new THREE.Vector3();
const elbow = new THREE.Vector3();
const rest = new THREE.Vector3();
const shoulder = new THREE.Vector3();
const q = new THREE.Quaternion();
const before = new THREE.Quaternion();
const lean = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);

/**
 * Bends an arm so that the wrist is at a point, and turns the hand so that what points along `held` at rest points
 * along `dir`. All in the body's own axes: x to its left, y up, z the way it faces. `bow` is how far the body leans.
 */
function reach(r: Rig, side: 'l' | 'r', wrist: THREE.Vector3, held: THREE.Vector3, dir: THREE.Vector3, bow: number, weight: number) {
  const s = side === 'l' ? -1 : 1;
  lean.setFromAxisAngle(X, bow);
  shoulder.copy(SHOULDER).setX(SHOULDER.x * s).sub(WAIST).applyQuaternion(lean).add(WAIST);
  const [a, b] = [UPPER_ARM.length(), FOREARM.length()];
  to.copy(wrist).sub(shoulder);
  const d = Math.min(to.length(), (a + b) * 0.995);
  to.normalize();
  // The elbow hangs down and a little out.
  const along = (a * a - b * b + d * d) / (2 * d);
  elbow.set(-0.5 * s, -0.8, -0.35);
  elbow.addScaledVector(to, -elbow.dot(to)).normalize().multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along))).addScaledVector(to, along);
  before.copy(lean);
  const turn = (bone: string, from: THREE.Vector3, toward: THREE.Vector3) => {
    q.setFromUnitVectors(rest.copy(from).normalize(), toward.normalize());
    r.fade(bone, weight);
    // Each bone turns on top of the one before it.
    r.blend(bone, before.clone().invert().multiply(q), weight);
    before.copy(q);
  };
  const mirrored = (v: THREE.Vector3) => rest.copy(v).setX(v.x * s).clone();
  const lower = to.clone().multiplyScalar(d).sub(elbow);
  turn(`ua_${side}`, mirrored(UPPER_ARM), elbow.clone());
  turn(`fa_${side}`, mirrored(FOREARM), lower);
  turn(`hand_${side}`, held, dir.clone());
}

interface Mood {
  time: number;
  dt: number;
  /** 0 to 1: how much of their attention you have, and whether you are talking. */
  heed: number;
  talk: number;
  /** Where you are from the way they face: + is to their left. */
  toward: number;
}

const wrist = new THREE.Vector3();
const dir = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
const LADLE = new THREE.Vector3(0, 0, -1);

/** Looks round with the whole upper body, the head most of all. */
function look(r: Rig, m: Mood, down: number) {
  const y = THREE.MathUtils.clamp(m.toward, -1.35, 1.35) * m.heed;
  r.turn('chest', 0, y * 0.18);
  r.turn('neck', 0.3 * down * (1 - m.heed), y * 0.27);
  r.turn('head', 0.45 * down * (1 - m.heed) + Math.max(0, Math.sin(m.time * 2.3)) * 0.05 * m.talk, y * 0.5, Math.sin(m.time * 1.1) * 0.05 * m.talk);
}

/** Stirs the pot whatever else is going on. */
function poseBess(r: Rig, m: Mood, pot: THREE.Vector3) {
  play(r, IDLE, m.time / 9, 0.55);
  const bow = 0.2 - 0.06 * m.talk;
  r.turn('spine', bow * 0.5);
  r.turn('chest', bow * 0.5);
  look(r, m, 1);
  const a = m.time * (1.9 - 0.7 * m.talk);
  wrist.set(-0.1 + Math.cos(a) * 0.055, pot.y + 0.36, 0.6 + Math.sin(a) * 0.045);
  dir.set(pot.x + Math.cos(a) * 0.12, pot.y, pot.z - 0.06 + Math.sin(a) * 0.1).sub(wrist);
  reach(r, 'r', wrist, LADLE, dir, bow, 1);
  // The other hand on her hip, or held out to make a point
  const g = m.talk * (0.6 + 0.4 * Math.sin(m.time * 1.3));
  wrist.set(0.235 + 0.06 * g, 1.09 + 0.1 * g, 0.03 + 0.3 * g);
  reach(r, 'l', wrist, DOWN, dir.set(-0.75 + 0.9 * g, -0.45 + 0.5 * g, 0.45 + 0.5 * g), bow, 1);
}

interface Going {
  /** Meters per second, and strides taken. */
  speed: number;
  stride: number;
  /** 0 to 1: ducking behind her arms, and knocked to her knees. */
  afraid: number;
  down: number;
}

/** Walks or runs. Returns how high that carries the body. */
function stride(r: Rig, g: Going, pace: number, run: number) {
  let rise = 0;
  if (pace < 0.01) return rise;
  if (run < 0.99) rise += pace * (1 - run) * play(r, WALK, g.stride, pace * (1 - run));
  if (run > 0.01) rise += pace * run * play(r, RUN, g.stride, pace * run);
  return rise;
}

/** Hides behind both arms. Returns how far that lowers the body. */
function duck(r: Rig, m: Mood, hide: number) {
  const shake = Math.sin(m.time * 19) * 0.006;
  r.turn('spine', 0.22 * hide);
  r.turn('chest', 0.2 * hide);
  r.turn('neck', 0.25 * hide);
  r.turn('head', 0.2 * hide, 0.35 * hide);
  for (const s of ['l', 'r'] as const) {
    const side = s === 'l' ? 1 : -1;
    reach(r, s, wrist.set(0.07 * side + shake, s === 'l' ? 1.6 : 1.52, 0.33), DOWN, dir.set(-0.75 * side, 0.6, -0.15), 0.42, hide);
    r.turn(`th_${s}`, -0.35 * hide);
    r.turn(`sh_${s}`, 0.55 * hide);
    r.turn(`ft_${s}`, -0.2 * hide);
  }
  return 0.07 * hide;
}

/** On the road, where all of them go on foot: walking beside the wagon, and then either fighting or keeping their heads down. */
function poseTravelling(r: Rig, m: Mood, g: Going, id: string, fighting: boolean) {
  const pace = THREE.MathUtils.smoothstep(g.speed, 0.2, 1.2);
  const run = THREE.MathUtils.smoothstep(g.speed, 2.6, 4.2);
  const own = (id.charCodeAt(0) % 7) * 0.31;
  if (fighting && pace < 0.5) return id === 'joss' ? poseJoss(r, m, 'fighting', { x: 0, z: 0 }) : poseSpear(r, m);
  play(r, IDLE, m.time / 9 + own, 0.85 * (1 - pace));
  let rise = stride(r, g, pace, run);
  // Looks at the trees more than at the road
  const gaze = Math.sin(m.time * 0.5 + own * 5) * 0.4 * (1 - g.afraid);
  r.turn('head', 0, gaze);
  r.turn('chest', 0, gaze * 0.2);
  const hide = g.afraid * (1 - pace);
  if (hide > 0.01) rise -= duck(r, m, hide);
  r.root.position.y = rise;
}

/** Wick with the point of his spear between himself and them. */
function poseSpear(r: Rig, m: Mood) {
  play(r, ARMED_IDLE, m.time / 2.2, 1);
  const { swungAt, struckAt } = fights.wick;
  const jolt = Math.max(0, 1 - (performance.now() - struckAt) / 260);
  const t = (performance.now() - swungAt) / 520;
  const thrust = t < 1 ? THREE.MathUtils.smoothstep(t, 0.05, 0.25) * (1 - THREE.MathUtils.smoothstep(t, 0.4, 1)) : 0;
  r.turn('chest', 0.1 * thrust - 0.14 * jolt, 0.25 * thrust);
  r.root.position.y = 0;
  reach(r, 'r', wrist.set(-0.24, 1.08, 0.02 + 0.42 * thrust), DOWN, dir.set(-0.05, 0.12, -1), 0, 1);
  reach(r, 'l', wrist.set(0.0, 1.13, 0.40 + 0.14 * thrust), DOWN, dir.set(-0.5, 0.2, 0.8), 0, 1);
}

/** Writes at her table or in her notebook, walks and runs after you, and hides behind her arms when it comes to that. */
function poseAnna(r: Rig, m: Mood, g: Going, working: boolean) {
  const pace = THREE.MathUtils.smoothstep(g.speed, 0.2, 1.2) * (1 - g.down);
  const run = THREE.MathUtils.smoothstep(g.speed, 2.6, 4.2);
  const still = 1 - pace;
  play(r, IDLE, m.time / 9 + 0.4, 0.8 * still);
  let rise = stride(r, g, pace, run);
  look(r, m, 0.3 * still);
  const hide = Math.max(g.afraid * still, 0);
  const calm = still * (1 - hide) * (1 - g.down);
  if (hide > 0.01) rise -= duck(r, m, hide);
  if (g.down > 0) {
    // On one knee, getting her breath; the clip is of getting up from there.
    const k = THREE.MathUtils.smoothstep(g.down, 0, 0.3);
    const spent = THREE.MathUtils.smoothstep(g.down, 0.7, 1);
    rise = THREE.MathUtils.lerp(rise, play(r, KNEEL_UP_CLIP, (1 - g.down) * 0.75, k, { over: true }), k);
    r.turn('spine', 0.2 * spent);
    r.turn('chest', (0.18 + Math.sin(m.time * 2.6) * 0.03) * spent);
    r.turn('head', 0.25 * spent);
  }
  r.root.position.y = rise;
  if (calm < 0.01) return;
  if (working) {
    // Over the map, with a hand flat on it and the other one drawing
    const w = calm * (1 - m.talk);
    r.turn('spine', 0.16 * w);
    r.turn('chest', 0.16 * w);
    r.turn('head', 0.2 * w);
    const t = m.time * 0.6;
    reach(r, 'l', wrist.set(0.2, 1.05, 0.42), DOWN, dir.set(-0.1, -0.45, 0.9), 0.32, w);
    wrist.set(-0.12 + 0.05 * Math.sin(t) + 0.008 * Math.sin(m.time * 13), 1.07, 0.46 + 0.04 * Math.sin(t * 1.7));
    reach(r, 'r', wrist, DOWN, dir.set(0.35, -0.75, 0.55), 0.32, w);
    if (m.talk < 0.01) return;
  }
  const fold = calm * (working ? m.talk : 1);
  const breath = Math.sin(m.time * 1.5) * 0.004;
  reach(r, 'l', wrist.set(0.085, 1.075 + breath, 0.2), DOWN, dir.set(-0.8, -0.55, 0.12), 0, fold);
  const say = m.talk * Math.max(0, Math.sin(m.time * 0.9)) ** 0.7;
  wrist.set(-0.085 - 0.12 * say, 1.09 + breath + 0.09 * say, 0.215 + 0.12 * say);
  reach(r, 'r', wrist, DOWN, dir.set(0.8 - 1.0 * say, -0.5 + 0.35 * say, 0.12 + 0.75 * say), 0, fold);
}

const AHEAD = new THREE.Vector3(0, 0, 1);
/** Of a blow at the anvil, from one to the next. */
const STRIKE_SECONDS = 1.15;
/** How far into it the hammer comes down. */
const LANDS = 0.62;
const SLASH_MS = 620;

const joss = { blows: 0 };
/** When those of them who can fight last struck out, and were last struck at. */
const fights: Record<string, { swungAt: number; struckAt: number }> = Object.fromEntries(['joss', 'wick'].map((id) => [id, { swungAt: -1e9, struckAt: -1e9 }]));
onGameEvent((e) => {
  if ((e.type === 'damageDealt' || e.type === 'missed') && fights[e.sourceId]) fights[e.sourceId].swungAt = performance.now();
  if (e.type === 'blocked' && fights[e.targetId]) fights[e.targetId].struckAt = performance.now();
});

/** Fights with the hammer, works at the anvil, or stands about with it in his hand. */
function poseJoss(r: Rig, m: Mood, doing: 'fighting' | 'forging' | null, at: { x: number; z: number }) {
  if (doing === 'fighting') {
    play(r, ARMED_IDLE, m.time / 2.4, 1);
    const jolt = Math.max(0, 1 - (performance.now() - fights.joss.struckAt) / 260);
    r.turn('chest', -0.16 * jolt, 0.12 * jolt);
    r.turn('head', 0.1 * jolt);
    const t = (performance.now() - fights.joss.swungAt) / SLASH_MS;
    if (t < 1) play(r, SLASH, 0.2 + 0.38 * t, Math.min(1, t * 9, (1 - t) * 5), { over: true });
    return;
  }
  play(r, IDLE, m.time / 9 + 0.7, 0.8);
  if (doing !== 'forging') return look(r, m, 0.2);
  // He stops to talk.
  const work = 1 - m.talk;
  const t = (m.time / STRIKE_SECONDS) % 1;
  const blows = Math.floor(m.time / STRIKE_SECONDS + 1 - LANDS);
  if (blows !== joss.blows) {
    if (blows === joss.blows + 1 && work > 0.5) anvilBlow(at);
    joss.blows = blows;
  }
  // Up slowly, down hard, and a little bounce
  const up = t < LANDS ? THREE.MathUtils.smoothstep(t, 0.08, LANDS - 0.14) * (1 - THREE.MathUtils.smoothstep(t, LANDS - 0.12, LANDS)) : 0.12 * Math.sin(((t - LANDS) / (1 - LANDS)) * Math.PI);
  const bow = (0.3 - 0.16 * up) * work;
  r.turn('spine', bow * 0.5);
  r.turn('chest', bow * 0.5, 0.12 * up * work);
  look(r, { ...m, heed: m.heed * (0.35 + 0.65 * m.talk) }, 0.7);
  wrist.set(-0.17 - 0.12 * up, 0.985 + 0.52 * up, 0.5 - 0.24 * up);
  dir.set(0.1 * (1 - up), -0.06 + 1.1 * up, 1 - 1.15 * up);
  reach(r, 'r', wrist, AHEAD, dir, bow, work);
  // The other holds the bar on the anvil.
  reach(r, 'l', wrist.set(0.21, 1.0, 0.42), DOWN, dir.set(-0.45, -0.25, 0.9), bow, work);
}

/** Works the frame saw while there is wood to be cut, and otherwise looks at what is wrong with everything. */
function poseEdda(r: Rig, m: Mood, busy: boolean, size: number) {
  play(r, IDLE, m.time / 9 + 0.55, 0.8);
  if (busy) {
    const up = sawing.up;
    const bow = 0.16 - 0.35 * up;
    r.turn('spine', bow * 0.5);
    r.turn('chest', bow * 0.5);
    look(r, { ...m, heed: m.heed * m.talk }, 0.6);
    const y = (1.42 + up) / size;
    reach(r, 'l', wrist.set(0.055, y - 0.10, 0.44), AHEAD, dir.set(-0.5, 0.35, 0.8), bow, 1);
    reach(r, 'r', wrist.set(-0.055, y + 0.02, 0.44), AHEAD, dir.set(0.5, 0.35, 0.8), bow, 1);
    return;
  }
  look(r, m, 0.1);
  // Hands on her hips, until she has a point to make
  const g = m.talk * Math.max(0, Math.sin(m.time * 1.1)) ** 0.7;
  reach(r, 'l', wrist.set(0.225, 1.085, 0.03), DOWN, dir.set(-0.75, -0.45, 0.45), 0, 1);
  reach(r, 'r', wrist.set(-0.225 + 0.02 * g, 1.085 + 0.12 * g, 0.03 + 0.32 * g), DOWN, dir.set(0.75 - 0.9 * g, -0.45 + 0.5 * g, 0.45 + 0.5 * g), 0, 1);
}

/** Leans on his spear, and looks from the paper to the place and back. */
function poseWick(r: Rig, m: Mood) {
  play(r, IDLE, m.time / 9 + 0.7, 0.6);
  const reads = (1 - m.heed) * +(Math.sin(m.time * 0.5) > 0) + m.talk * 0.35 * +(Math.sin(m.time * 0.9) > 0.3);
  look(r, m, reads);
  reach(r, 'r', wrist.set(-0.34, 1.09, 0.2), DOWN, dir.copy(DOWN), 0, 1); // the spear stays upright
  reach(r, 'l', wrist.set(0.13, 1.10 + 0.05 * reads, 0.25), DOWN, dir.set(-0.85, 0.02, 0.35), 0, 1);
}

/** Writes in the ledger, and looks up from it for you. */
function posePell(r: Rig, m: Mood) {
  play(r, IDLE, m.time / 9 + 0.2, 0.7);
  look(r, m, 1);
  reach(r, 'l', wrist.set(0.12, 1.13, 0.235), DOWN, dir.set(-0.85, 0.02, 0.35), 0, 1);
  // Along the line, and back for the next one, and nothing at all while he thinks or listens
  const line = (m.time * 0.35) % 1;
  const busy = (1 - m.heed) * +(Math.sin(m.time * 0.31) > -0.5);
  wrist.set(-0.13 + 0.05 * line * busy, 1.225 + 0.05 * (1 - busy) + Math.sin(m.time * 17) * 0.004 * busy, 0.265);
  reach(r, 'r', wrist, DOWN, dir.set(0.75, -0.42, 0.35), 0, 1);
}

const beats: Record<string, number> = {};
/** Works at the rock, and leans on nothing while talking. */
/** The miners at the rock, and the woodcutters each at a tree. Not in step with each other, nor quite as fast as you. */
function poseDigging(r: Rig, m: Mood, id: string, at: { x: number; z: number }) {
  const time = m.time * PACE[id] + (id === 'hob' ? 0.4 : 0);
  const wood = id === 'garrick' || id === 'nessa';
  play(r, IDLE, m.time / 9, 0.8);
  const work = 1 - m.talk;
  if (work > 0.02) {
    stance(r, 0.8 * work);
    chop(r, toolSwing(time), wood ? 0 : 1, work);
    const beat = toolBeat(time, wood ? 'chop' : 'mine');
    if (work > 0.5 && beat === beats[id] + 1) (wood ? axeBlow : minersBlow)(at);
    beats[id] = beat;
  }
  look(r, { ...m, heed: m.heed * m.talk }, 0);
}

/** Stands about with nothing to dig or cut yet, shifting from one foot to the other. */
function poseWaiting(r: Rig, m: Mood, id: string) {
  const own = (id.charCodeAt(0) % 7) * 0.31;
  play(r, IDLE, m.time / (8 + own) + own, 0.9);
  // Looks round at the place from time to time, or at whoever is shouting
  const gaze = Math.sin(m.time * 0.23 + own * 4) * 0.45 * (1 - m.heed);
  r.turn('chest', 0, gaze * 0.25);
  r.turn('head', 0, gaze);
  look(r, m, 0.15);
}

/** Sewn, not beaten. */
const isLeather = (output: string) => output.startsWith('wolfhide');

const SIZE: Record<string, number> = { wick: 1.0, edda: 0.96, bess: 0.94, anna: 0.93, joss: 1.03, pell: 1.0, tam: 1.02, hob: 0.97, garrick: 1.07, nessa: 0.97 };
const PACE: Record<string, number> = { tam: 0.86, hob: 0.72, garrick: 0.7, nessa: 0.9 };

function Person({ who }: { who: PersonConfig }) {
  const rig = useRig(`folk/${who.id}.glb`);
  const shadow = useMemo(contactShadow, []);
  const mood = useRef({ heed: 0, talk: 0, toward: 0 });
  const size = SIZE[who.id] ?? 1;
  const group = useRef<THREE.Group>(null);
  const going = useRef({ at: new THREE.Vector3(NaN), trail: new Trail(), speed: 0, stride: 0, afraid: 0, down: 0 });
  // The pot over the campfire, as they see it
  const pot = useMemo(() => {
    const fire = config.zone.structures.find((s) => s.structure === 'campfire')!;
    const at = new THREE.Vector3(fire.x - who.x, world.heightAt(fire.x, fire.z) + 0.98 - world.heightAt(who.x, who.z), fire.z - who.z);
    return at.applyAxisAngle(new THREE.Vector3(0, 1, 0), -who.yaw).divideScalar(size);
  }, [who, size]);
  useFrame(({ clock }, dt) => {
    const state = gameStore.get()!;
    const e = state.entities[who.id];
    if (e?.type !== 'structure') return;
    const g = going.current;
    const from = g.at.clone();
    // The rest are only ever put somewhere else when nobody is there to see it.
    const jumped = !(Math.hypot(e.pos.x - g.at.x, e.pos.z - g.at.z) < 8);
    const { road } = state;
    const afoot = !!e.escort || !!road;
    if (jumped || !afoot) {
      g.trail.clear();
      g.at.set(e.pos.x, 0, e.pos.z);
    }
    if (afoot) {
      g.trail.add(state.now, e.pos.x, e.pos.z);
      const to = g.trail.at(Date.now());
      const soft = smoothing(dt, 14);
      g.at.x += (to.x - g.at.x) * soft;
      g.at.z += (to.z - g.at.z) * soft;
    }
    g.at.y = world.heightAt(g.at.x, g.at.z);
    const { x, y, z } = g.at;
    const step = jumped || !afoot ? 0 : Math.hypot(x - from.x, z - from.z);
    if (dt > 0) g.speed += (step / dt - g.speed) * smoothing(dt, 8);
    g.stride += heroStrides(step / size, 1, 0, 1 - THREE.MathUtils.smoothstep(g.speed, 2.6, 4.2));
    const fighting = road?.phase === 'fight' && !!config.zone.road.people[who.id]?.fights;
    g.afraid += (+(!!e.escort?.afraid || (road?.phase === 'fight' && !fighting)) - g.afraid) * smoothing(dt, 6);
    // Down in a moment, and up in her own time.
    g.down = THREE.MathUtils.clamp(g.down + (e.escort?.down ? 3 : -0.75) * dt, 0, 1);
    group.current!.position.copy(g.at);
    overlay.setPosition(who.id, x, y, z);
    const seen = view.sees(x, y + 0.9, z, 1.4);
    rig.show(seen, seen || view.seesShadow(x, y + 0.9, z, 1.4));
    if (!seen) return;
    const m = mood.current;
    // Round to whatever he is fighting or where she is going, where the rest never turn at all
    const facing = e.yaw ?? 0;
    const about = facing - group.current!.rotation.y;
    const yaw = (group.current!.rotation.y += Math.atan2(Math.sin(about), Math.cos(about)) * smoothing(dt, 9));
    const [dx, dz] = [controller.pos.x - x, controller.pos.z - z];
    const panel = uiStore.get().panel;
    const talking = panel?.kind === 'person' && panel.structureId === who.id;
    const turn = Math.atan2(dx, dz) - yaw;
    const toward = Math.atan2(Math.sin(turn), Math.cos(turn));
    // Nobody looks at what is straight behind them, unless it speaks.
    const near = !road && Math.hypot(dx, dz) < NOTICES && (talking || Math.abs(toward) < 2.2);
    m.heed += (+near - m.heed) * smoothing(dt, 3);
    m.talk += (+talking - m.talk) * smoothing(dt, 4);
    m.toward += (toward - m.toward) * smoothing(dt, 5);
    const now = { ...m, time: clock.elapsedTime, dt };
    if (!road) rig.root.position.y = who.id === 'anna' ? rig.root.position.y : 0;
    if (road) poseTravelling(rig, now, g, who.id, fighting);
    else if (who.id === 'bess') poseBess(rig, now, pot);
    else if (who.id === 'anna') poseAnna(rig, now, g, !!e.escort?.busy || (who.work?.x === x && !e.escort));
    else if (who.id === 'edda') poseEdda(rig, now, who.work?.x === x && state.buildings.lumberYard.queue.length > 0, size);
    else if (who.id === 'wick') poseWick(rig, now);
    else if (who.id === 'pell') posePell(rig, now);
    else if (who.id !== 'joss') {
      if (e.working) poseDigging(rig, now, who.id, { x, z });
      else poseWaiting(rig, now, who.id);
    }
    else {
      const { flags, buildings } = state;
      const fighting = flags.cartAmbushed && !flags.smithSaved;
      const [order] = buildings.forge.queue;
      const forging = who.work?.x === x && !!order && !isLeather(order.output);
      poseJoss(rig, now, fighting ? 'fighting' : forging ? 'forging' : null, { x, z });
    }
    rig.settle(smoothing(dt, 14));
  });
  return (
    <group ref={group} scale={size} {...clickable(who.id, 'interact')}>
      <primitive object={rig.root} />
      <primitive object={shadow} position={[0, 0.025, 0]} />
      <mesh position={[0, 0.95, 0]} visible={false}>
        <boxGeometry args={[0.8, 1.9, 0.7]} />
      </mesh>
    </group>
  );
}

export function Folk() {
  const here = useGame((s) => config.people.filter((p) => s.entities[p.id]).map((p) => p.id).join());
  return (
    <>
      {config.people.filter((p) => here.split(',').includes(p.id)).map((p) => (
        <Person key={p.id} who={p} />
      ))}
    </>
  );
}
