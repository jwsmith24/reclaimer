// The people of the outpost (art/folk.py). They are there once the core says they have come. Each stands at one
// spot, busy with something, and looks round when you come near. Who they are is in people.json. The smith is
// met out in the forest, by his cart, and has goblins to see to first.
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
import slashClip from './clips/slash.json';
import { loadClip, play } from './clips';
import { clickable, smoothing, view } from './common';
import { useRig, type Rig } from './creatures';
import { contactShadow } from './Entities';
import { OwnModel } from './Forest';
import { sawing } from './Outpost';
import { chop, stance, toolBeat, toolSwing } from './hero';

const IDLE = loadClip(idleClip);
const ARMED_IDLE = loadClip(armedIdleClip);
const SLASH = loadClip(slashClip);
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

/** Waits, with her hands folded. */
function poseAnna(r: Rig, m: Mood) {
  play(r, IDLE, m.time / 9 + 0.4, 0.8);
  look(r, m, 0.25);
  const breath = Math.sin(m.time * 1.5) * 0.004;
  reach(r, 'l', wrist.set(0.085, 1.075 + breath, 0.2), DOWN, dir.set(-0.8, -0.55, 0.12), 0, 1);
  const g = m.talk * Math.max(0, Math.sin(m.time * 0.9)) ** 0.7;
  wrist.set(-0.085 - 0.12 * g, 1.09 + breath + 0.09 * g, 0.215 + 0.12 * g);
  reach(r, 'r', wrist, DOWN, dir.set(0.8 - 1.0 * g, -0.5 + 0.35 * g, 0.12 + 0.75 * g), 0, 1);
}

const AHEAD = new THREE.Vector3(0, 0, 1);
/** Of a blow at the anvil, from one to the next. */
const STRIKE_SECONDS = 1.15;
/** How far into it the hammer comes down. */
const LANDS = 0.62;
const SLASH_MS = 620;

const joss = { swungAt: -1e9, struckAt: -1e9, blows: 0 };
onGameEvent((e) => {
  if ((e.type === 'damageDealt' || e.type === 'missed') && e.sourceId === 'joss') joss.swungAt = performance.now();
  if (e.type === 'blocked' && e.targetId === 'joss') joss.struckAt = performance.now();
});

/** Fights with the hammer, works at the anvil, or stands about with it in his hand. */
function poseJoss(r: Rig, m: Mood, doing: 'fighting' | 'forging' | null, at: { x: number; z: number }) {
  if (doing === 'fighting') {
    play(r, ARMED_IDLE, m.time / 2.4, 1);
    const jolt = Math.max(0, 1 - (performance.now() - joss.struckAt) / 260);
    r.turn('chest', -0.16 * jolt, 0.12 * jolt);
    r.turn('head', 0.1 * jolt);
    const t = (performance.now() - joss.swungAt) / SLASH_MS;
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

const SIZE: Record<string, number> = { wick: 1.0, edda: 0.96, bess: 0.94, anna: 0.93, joss: 1.03, pell: 1.0, tam: 1.02, hob: 0.97, garrick: 1.07, nessa: 0.97 };
const PACE: Record<string, number> = { tam: 0.86, hob: 0.72, garrick: 0.7, nessa: 0.9 };

function Person({ who }: { who: PersonConfig }) {
  const rig = useRig(`folk/${who.id}.glb`);
  const shadow = useMemo(contactShadow, []);
  const mood = useRef({ heed: 0, talk: 0, toward: 0 });
  const size = SIZE[who.id] ?? 1;
  const spot = useGame((s) => {
    const e = s.entities[who.id];
    return e?.type === 'structure' ? `${e.pos.x},${e.pos.z}` : '';
  });
  const [x, z] = spot.split(',').map(Number);
  const group = useRef<THREE.Group>(null);
  const y = world.heightAt(x, z);
  // The pot over the campfire, as they see it
  const pot = useMemo(() => {
    const fire = config.zone.structures.find((s) => s.structure === 'campfire')!;
    const at = new THREE.Vector3(fire.x - x, world.heightAt(fire.x, fire.z) + 0.98 - y, fire.z - z);
    return at.applyAxisAngle(new THREE.Vector3(0, 1, 0), -who.yaw).divideScalar(size);
  }, [x, y, z, who, size]);
  useFrame(({ clock }, dt) => {
    overlay.setPosition(who.id, x, y, z);
    const seen = view.sees(x, y + 0.9, z, 1.4);
    rig.show(seen, seen || view.seesShadow(x, y + 0.9, z, 1.4));
    if (!seen) return;
    const m = mood.current;
    const state = gameStore.get()!;
    const e = state.entities[who.id];
    // Round to whatever he is fighting, where the rest never turn at all
    const facing = (e?.type === 'structure' && e.yaw) || 0;
    const about = facing - group.current!.rotation.y;
    const yaw = (group.current!.rotation.y += Math.atan2(Math.sin(about), Math.cos(about)) * smoothing(dt, 9));
    const [dx, dz] = [controller.pos.x - x, controller.pos.z - z];
    const panel = uiStore.get().panel;
    const talking = panel?.kind === 'person' && panel.structureId === who.id;
    const turn = Math.atan2(dx, dz) - yaw;
    const toward = Math.atan2(Math.sin(turn), Math.cos(turn));
    // Nobody looks at what is straight behind them, unless it speaks.
    const near = Math.hypot(dx, dz) < NOTICES && (talking || Math.abs(toward) < 2.2);
    m.heed += (+near - m.heed) * smoothing(dt, 3);
    m.talk += (+talking - m.talk) * smoothing(dt, 4);
    m.toward += (toward - m.toward) * smoothing(dt, 5);
    const now = { ...m, time: clock.elapsedTime, dt };
    if (who.id === 'bess') poseBess(rig, now, pot);
    else if (who.id === 'anna') poseAnna(rig, now);
    else if (who.id === 'edda') poseEdda(rig, now, who.work?.x === x && state.buildings.lumberYard.queue.length > 0, size);
    else if (who.id === 'wick') poseWick(rig, now);
    else if (who.id === 'pell') posePell(rig, now);
    else if (who.id !== 'joss') poseDigging(rig, now, who.id, { x, z });
    else {
      const { flags, buildings } = state;
      const fighting = flags.cartAmbushed && !flags.smithSaved;
      const forging = who.work?.x === x && buildings.forge.queue.length > 0;
      poseJoss(rig, now, fighting ? 'fighting' : forging ? 'forging' : null, { x, z });
    }
    rig.settle(smoothing(dt, 14));
  });
  return (
    <group ref={group} position={[x, y, z]} scale={size} {...clickable(who.id, 'interact')}>
      <primitive object={rig.root} />
      <primitive object={shadow} position={[0, 0.025, 0]} />
      <mesh position={[0, 0.95, 0]} visible={false}>
        <boxGeometry args={[0.8, 1.9, 0.7]} />
      </mesh>
    </group>
  );
}

const { cart } = config.zone;

export function Folk() {
  const here = useGame((s) => config.people.filter((p) => s.entities[p.id]).map((p) => p.id).join());
  return (
    <>
      <OwnModel path="outpost/smith_cart.glb" position={[cart.x, world.heightAt(cart.x, cart.z), cart.z]} rotation={[0, cart.yaw, 0]} />
      {config.people.filter((p) => here.split(',').includes(p.id)).map((p) => (
        <Person key={p.id} who={p} />
      ))}
    </>
  );
}
