// The people of the outpost (art/folk.py). They are there once the core says they have come. Each stands at one
// spot, busy with something, and looks round when you come near. Who they are is in people.json.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PersonConfig } from '../../core/config';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { config, uiStore, useGame, world } from '../store';
import idleClip from './clips/idle.json';
import { loadClip, play } from './clips';
import { clickable, smoothing, view } from './common';
import { useRig, type Rig } from './creatures';
import { contactShadow } from './Entities';

const IDLE = loadClip(idleClip);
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

const SIZE: Record<string, number> = { bess: 0.94, anna: 0.93 };

function Person({ who }: { who: PersonConfig }) {
  const rig = useRig(`folk/${who.id}.glb`);
  const shadow = useMemo(contactShadow, []);
  const mood = useRef({ heed: 0, talk: 0, toward: 0 });
  const size = SIZE[who.id] ?? 1;
  const { x, z, yaw } = who;
  const y = world.heightAt(x, z);
  // The pot over the campfire, as they see it
  const pot = useMemo(() => {
    const fire = config.zone.structures.find((s) => s.structure === 'campfire')!;
    const at = new THREE.Vector3(fire.x - x, world.heightAt(fire.x, fire.z) + 0.98 - y, fire.z - z);
    return at.applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw).divideScalar(size);
  }, [x, y, z, yaw, size]);
  useFrame(({ clock }, dt) => {
    overlay.setPosition(who.id, x, y, z);
    const seen = view.sees(x, y + 0.9, z, 1.4);
    rig.show(seen, seen || view.seesShadow(x, y + 0.9, z, 1.4));
    if (!seen) return;
    const m = mood.current;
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
    else poseAnna(rig, now);
    rig.settle(smoothing(dt, 14));
  });
  return (
    <group position={[x, y, z]} rotation={[0, yaw, 0]} scale={size} {...clickable(who.id, 'interact')}>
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
  return config.people.filter((p) => here.split(',').includes(p.id)).map((p) => <Person key={p.id} who={p} />);
}
