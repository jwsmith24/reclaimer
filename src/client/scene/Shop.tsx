// The back room of the mage's shop (art/shop.py), where a new game begins, the mage himself (art/folk.py), and what is
// between his gate and the one at camp. Seen through your own eyes. It is only loaded for a new game.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { controller } from '../controller';
import { beatTime, comeOut, ENTRANCE, OPENING, type Beat } from '../opening';
import { setUi, uiStore, useUi } from '../store';
import { smoothing, view } from './common';
import { useRig, type Rig } from './creatures';
import { poseFace } from './face';
import { useGltf } from './assets';
import { Bottle } from './Bottle';
import { geometryOf, OwnModel } from './Forest';
import { MIDDLE, NOISE, Ring } from './Gate';

/** Far from everything else. Inside the group, the counter and the gate are toward +z. */
const AT: [number, number, number] = [0, 0, 600];
const GATE = { x: 2.6, z: 3.35 };
const MAGE = { x: -1.75, z: 2.12 };

const UPPER_ARM = new THREE.Vector3(-0.075, -0.26, -0.01);
const FOREARM = new THREE.Vector3(-0.055, -0.24, 0.05);
const SHOULDER = new THREE.Vector3(-0.195, 1.45, -0.01);
const WAIST = new THREE.Vector3(0, 1.1, 0);
const FINGERS = new THREE.Vector3(0, -1, 0);
const X = new THREE.Vector3(1, 0, 0);
const to = new THREE.Vector3();
const elbow = new THREE.Vector3();
const rest = new THREE.Vector3();
const shoulder = new THREE.Vector3();
const q = new THREE.Quaternion();
const before = new THREE.Quaternion();
const lean = new THREE.Quaternion();
const about = new THREE.Quaternion();

/** The turn that brings one direction to another, and then `roll` about where it now points. */
function aim(out: THREE.Quaternion, from: THREE.Vector3, toward: THREE.Vector3, roll: number) {
  out.setFromUnitVectors(rest.copy(from).normalize(), toward.normalize());
  return out.premultiply(about.setFromAxisAngle(toward, roll));
}

/**
 * Bends an arm so that the wrist is at a point and the fingers point along `dir`. All in the body's own axes: x to its
 * left, y up, z the way it faces. `bow` is how far the body leans, and `roll` turns the hand about its fingers.
 */
function reach(r: Rig, side: 'l' | 'r', wrist: THREE.Vector3, dir: THREE.Vector3, bow: number, roll = 0) {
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
  const turn = (bones: string[], from: THREE.Vector3, toward: THREE.Vector3, twist = 0) => {
    aim(q, from, toward, twist);
    // Each bone turns on top of the one before it.
    const step = before.clone().invert().multiply(q);
    for (const bone of bones) {
      r.fade(bone, 1);
      r.blend(bone, step, 1);
    }
    before.copy(q);
  };
  const mirrored = (v: THREE.Vector3) => rest.copy(v).setX(v.x * s).clone();
  const lower = to.clone().multiplyScalar(d).sub(elbow);
  turn([`ua_${side}`], mirrored(UPPER_ARM), elbow.clone());
  turn([`fa_${side}`], mirrored(FOREARM), lower);
  turn(side === 'r' ? ['hand_r', 'pen_r'] : ['hand_l'], FINGERS, dir.clone(), roll);
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A wrist, and the way the fingers point from it. */
interface Hand {
  at: THREE.Vector3;
  dir: THREE.Vector3;
}
const hand = (x: number, y: number, z: number, dx: number, dy: number, dz: number): Hand => ({ at: v(x, y, z), dir: v(dx, dy, dz).normalize() });

/** What he is doing with himself: his hands, how far he leans over the counter, where he looks (down and to his left), and which way he has turned (0 is toward you). */
interface Bearing {
  l: Hand;
  r: Hand;
  bow: number;
  down: number;
  aside: number;
  tilt: number;
  turn: number;
  /** How far the right hand is turned palm down. */
  roll: number;
  /** 1 while the quill is moving. */
  writes: number;
}
/** Hands flat on the counter, a little apart. */
const LEFT = hand(0.24, 1.105, 0.44, -0.4, -0.12, 0.9);
const RIGHT = hand(-0.24, 1.105, 0.44, 0.4, -0.12, 0.9);
/** The hand that holds the quill (`pen_hand` in art/folk.py) at rest: its wrist, the point of the quill, and the way the quill leans from there. */
const PEN = { wrist: v(-0.325, 0.95, 0.03), nib: v(-0.285, 0.772, 0.0754), up: v(-0.6, 0.75, 0.28).normalize() };
/** Where the wrist goes for the point of the quill to be at `nib`. */
function pointing(nib: THREE.Vector3, dir: THREE.Vector3, roll: number): Hand {
  const turned = aim(new THREE.Quaternion(), FINGERS, dir.normalize(), roll);
  return { at: nib.clone().sub(PEN.nib.clone().sub(PEN.wrist).applyQuaternion(turned)), dir };
}
const PALM_DOWN = -0.95;
const WRITING: Bearing = { l: hand(0.27, 1.12, 0.46, -0.45, -0.15, 0.88), r: pointing(v(-0.06, 1.096, 0.6), v(0.3, -0.5, 0.8), PALM_DOWN), roll: PALM_DOWN, bow: 0.2, down: 0.42, aside: 0.05, tilt: 0.04, turn: 0, writes: 1 };

/** What changes, and when, in seconds into each part. What isn't named stays as it was, and he eases from each to the next. */
const ACTS: Record<Beat, [number, Partial<Bearing>][]> = {
  enter: [
    [0, WRITING],
    [ENTRANCE.looks, { writes: 0 }],
    // Over the top of his spectacles, before he straightens up
    [ENTRANCE.looks + 0.35, { down: 0.02, aside: 0, tilt: -0.03 }],
    [ENTRANCE.looks + 0.9, { bow: 0.1, roll: -0.5, r: hand(-0.16, 1.2, 0.42, 0.1, -0.1, 1) }],
  ],
  hire: [
    [0, { writes: 0, down: 0, aside: 0, bow: 0.07, tilt: 0 }],
    [0.5, { r: hand(-0.18, 1.24, 0.43, 0.1, 0.25, 0.95), tilt: 0.07 }],
    [2.2, { r: hand(-0.2, 1.16, 0.44, 0.25, -0.05, 0.95), tilt: 0.02 }],
    [3.4, { tilt: -0.04, down: 0.05 }],
  ],
  job: [
    // Down goes the quill
    [0, { r: hand(-0.27, 1.14, 0.42, 0.1, -0.3, 0.95), down: 0.22, aside: -0.2, writes: 0 }],
    [0.9, { down: 0, aside: 0, roll: 0, r: hand(-0.25, 1.22, 0.4, 0.1, 0.15, 0.95) }],
    // The shelves behind him
    [1.6, { r: hand(-0.36, 1.33, 0.36, -0.55, 0.45, 0.7), aside: -0.3, tilt: 0.05, bow: 0.04 }],
    [3.2, { r: RIGHT, aside: 0, tilt: 0 }],
    // And on the other hand
    [4.2, { l: hand(0.25, 1.26, 0.45, 0.2, 0.25, 0.95), tilt: -0.05, down: 0.04 }],
    [5.8, { l: LEFT, tilt: 0.02 }],
  ],
  world: [
    // As tall as that
    [0.3, { r: hand(-0.27, 1.3, 0.42, -0.2, 0.35, 0.9), l: LEFT, tilt: 0.04, bow: 0.03 }],
    [1.6, { r: hand(-0.3, 1.46, 0.38, -0.25, 0.7, 0.65), down: -0.1 }],
    [3.0, { r: RIGHT, down: 0, tilt: -0.03 }],
    // Leaning in, since this is the good part
    [4.4, { bow: 0.17, down: -0.02, l: hand(0.2, 1.17, 0.5, 0.05, 0.1, 1) }],
    [6.6, { bow: 0.06, l: LEFT, tilt: 0.03 }],
  ],
  why: [
    // Down the list in the book, with a finger on it
    [0.2, { down: 0.4, aside: 0, l: hand(0.12, 1.13, 0.46, -0.3, -0.2, 0.9), r: RIGHT, bow: 0.14, tilt: 0.03 }],
    [2.4, { down: 0, l: LEFT, bow: 0.06, tilt: -0.05 }],
    [3.2, { down: 0, r: hand(-0.24, 1.24, 0.46, 0.1, 0.25, 0.95), bow: 0.06, tilt: 0.02 }],
    [4.6, { r: RIGHT }],
    [5.6, { r: hand(-0.22, 1.19, 0.47, 0.1, 0.1, 1), bow: 0.09 }],
    [7, { r: RIGHT, bow: 0.06 }],
  ],
  bottle: [
    // Under the counter for it, and up it comes in both hands
    [0, { l: hand(0.2, 0.96, 0.3, -0.3, -0.45, 0.8), r: hand(-0.2, 0.96, 0.3, 0.3, -0.45, 0.8), bow: 0.26, down: 0.4, aside: 0, tilt: 0 }],
    [0.9, { l: hand(0.165, 1.24, 0.36, -0.15, 0.05, 1), r: hand(-0.165, 1.24, 0.36, 0.15, 0.05, 1), bow: 0.05, down: 0.2 }],
    [2, { l: hand(0.165, 1.27, 0.45, -0.15, 0.05, 1), r: hand(-0.165, 1.27, 0.45, 0.15, 0.05, 1), bow: 0.1, down: 0, tilt: 0.06 }],
    [4, { tilt: -0.02 }],
  ],
  gate: [
    // He turns to it, and up goes an arm
    [0, { l: hand(0.25, 0.98, 0.2, -0.2, -0.75, 0.6), r: hand(-0.27, 1.12, 0.36, 0, 0.1, 1), bow: 0, down: 0, aside: -0.35, tilt: 0 }],
    [0.25, { turn: -1.15, aside: -0.3 }],
    [0.8, { r: hand(-0.24, 1.36, 0.44, 0, 0.45, 0.9) }],
    [OPENING.waves - 0.2, { r: hand(-0.2, 1.52, 0.46, 0, 0.85, 0.5) }],
    [2.7, { r: hand(-0.27, 1.16, 0.36, -0.1, 0, 1) }],
    // And back to you: after you
    [3.3, { turn: -0.5, aside: 0.1, r: hand(-0.45, 1.16, 0.27, -0.85, 0.1, 0.5), bow: 0.05, tilt: 0.05 }],
    [5.4, { r: hand(-0.3, 1.0, 0.2, -0.1, -0.7, 0.7), tilt: 0 }],
  ],
  through: [[0, {}]],
};

/** For `poseFace`: nothing to fight. */
const CALM = { pace: 0, drawn: false, bearing: 0, windUp: null, aim: null, special: false, sinceSwing: Infinity, sinceHit: Infinity };
const mix = THREE.MathUtils.lerp;
const NUMBERS = ['bow', 'down', 'aside', 'tilt', 'turn', 'roll', 'writes'] as const;
const copyOf = (b: Bearing): Bearing => ({ ...b, l: { at: b.l.at.clone(), dir: b.l.dir.clone() }, r: { at: b.r.at.clone(), dir: b.r.dir.clone() } });
function toward(b: Bearing, goal: Bearing, k: number) {
  for (const n of NUMBERS) b[n] = mix(b[n], goal[n], k);
  for (const side of ['l', 'r'] as const) {
    b[side].at.lerp(goal[side].at, k);
    b[side].dir.lerp(goal[side].dir, k);
  }
}

/** Where the quill lies once he has put it down, from where he stands. */
const PUT_DOWN = { at: v(-0.26, 1.075, 0.58), leans: new THREE.Quaternion().setFromEuler(new THREE.Euler(1.5, -0.9, 0, 'YXZ')) };
/** How the quill sits in the hand at rest, with the end of the feather bending back over it. */
const IN_HAND = (() => {
  const back = v(0, -1, 0).addScaledVector(PEN.up, PEN.up.y).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(PEN.up.clone().cross(back), PEN.up, back));
})();
const QUILL = (() => {
  // A vane on either side of the shaft, bending back a little toward the end. The nib is at the origin.
  const at: number[] = [];
  const bend = (y: number) => -0.9 * y * y;
  const steps = 12;
  for (let i = 0; i < steps; i++)
    for (const s of [-1, 1]) {
      const [a, b] = [i / steps, (i + 1) / steps].map((k) => ({ y: 0.085 + 0.2 * k, w: 0.021 * Math.sin(Math.PI * k ** 0.6) * (s > 0 ? 1 : 0.65) }));
      at.push(0, a.y, bend(a.y), s * a.w, a.y + 0.012, bend(a.y), s * b.w, b.y + 0.012, bend(b.y), 0, a.y, bend(a.y), s * b.w, b.y + 0.012, bend(b.y), 0, b.y, bend(b.y));
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.computeVertexNormals();
  return g;
})();

function Mage() {
  const rig = useRig('folk/mage.glb');
  const body = useRef<THREE.Group>(null);
  const quill = useRef<THREE.Group>(null);
  const bottle = useRef<THREE.Group>(null);
  const line = useRef(0);
  // What he means to do, and that eased twice over, so that he neither starts nor stops with a jerk.
  const [mind] = useState(() => ({ beat: null as Beat | null, done: 0, goal: copyOf(WRITING), mid: copyOf(WRITING), now: copyOf(WRITING), put: 0 }));
  useFrame(({ clock }, rawDt) => {
    const beat = uiStore.get().opening ?? 'through';
    const [t, time, dt] = [beatTime(), clock.elapsedTime, Math.min(rawDt, 0.1)];
    const m = mind;
    if (m.beat !== beat) Object.assign(m, { beat, done: 0 });
    for (const acts = ACTS[beat]; m.done < acts.length && acts[m.done][0] <= t; m.done++) Object.assign(m.goal, acts[m.done][1]);
    const k = smoothing(dt, 6.5);
    toward(m.mid, m.goal, k);
    toward(m.now, m.mid, k);
    const b = m.now;
    if (body.current) body.current.rotation.y = b.turn;

    // He breathes, shifts his weight, and nods along to what he says. Never all at once, and never still.
    const breath = Math.sin(time * 1.5) * 0.012;
    const says = beat === 'enter' || beat === 'through' ? 0 : Math.max(0, Math.min(1, t * 2, (6 - t) / 1.5));
    const nod = says * (Math.max(0, Math.sin(time * 4.1) * Math.sin(time * 1.27)) * 0.07 + Math.sin(time * 2.3) * 0.015);
    rig.turn('spine', b.bow * 0.5, b.turn * 0.04, Math.sin(time * 0.5) * 0.012);
    rig.turn('chest', b.bow * 0.5 - breath, b.aside * 0.2, Math.sin(time * 0.5 + 0.6) * 0.012);
    rig.turn('neck', b.down * 0.4 - b.bow * 0.35, b.aside * 0.3, b.tilt * 0.4);
    rig.turn('head', b.down * 0.6 - b.bow * 0.35 + nod, b.aside * 0.5 + Math.sin(time * 0.43) * 0.03 * (1 - b.writes), b.tilt * 0.6 + Math.sin(time * 0.9) * 0.02 * says);

    // He looks at whoever he is talking to, and down at the page. No words can be heard, so his mouth only has to keep moving.
    poseFace(rig, { ...CALM, time, dt, busy: b.writes > 0.5 || b.down > 0.2 });
    rig.turn('jaw', says * (0.02 + 0.1 * Math.max(0, Math.sin(time * 15) * 0.6 + Math.sin(time * 9.3 + 1) * 0.5) * (0.6 + 0.4 * Math.sin(time * 2.1))));

    // Along the line in small strokes, and back to start the next one
    line.current += dt * b.writes;
    const along = (line.current % 2.6) / 2.6;
    const across = along < 0.86 ? along / 0.86 : 1 - THREE.MathUtils.smoothstep(along, 0.86, 1);
    const lifts = along < 0.86 ? 0 : Math.sin(((along - 0.86) / 0.14) * Math.PI) * 0.02;
    const wrist = still.copy(b.r.at);
    wrist.x += b.writes * (0.09 - across * 0.16 + Math.sin(time * 17) * 0.003);
    wrist.y += b.writes * (lifts + Math.sin(time * 23) * 0.0015) + breath * 0.3;
    wrist.z += b.writes * Math.sin(time * 21) * 0.005;
    // A hand in the air is never quite still.
    const free = (1 - b.writes) * THREE.MathUtils.smoothstep(b.r.at.y, 1.12, 1.25) * (beat === 'bottle' ? 0.25 : 1);
    wrist.add(rest.set(Math.sin(time * 1.3) * 0.012, Math.sin(time * 1.9) * 0.012, Math.sin(time * 0.8) * 0.01).multiplyScalar(free));
    reach(rig, 'l', b.l.at, b.l.dir, b.bow);
    reach(rig, 'r', wrist, b.r.dir, b.bow, b.roll);
    rig.settle(1);

    if (quill.current) {
      const down = beat !== 'enter' && beat !== 'hire' && (beat !== 'job' || t > 0.75);
      m.put = mix(m.put, +down, smoothing(dt, 9));
      // One hand for holding it, and another once he has let go
      rig.size('pen_r', +(m.put < 0.12));
      rig.size('hand_r', +(m.put >= 0.12));
      const turned = aim(q, FINGERS, shoulder.copy(b.r.dir), b.roll);
      quill.current.position.copy(PEN.nib).sub(PEN.wrist).applyQuaternion(turned).add(wrist).lerp(PUT_DOWN.at, m.put);
      quill.current.quaternion.copy(turned).multiply(IN_HAND).slerp(PUT_DOWN.leans, m.put);
    }
    if (bottle.current) {
      const mine = beat === 'gate' ? THREE.MathUtils.smoothstep(t, 0, 0.55) : 0;
      bottle.current.visible = (beat === 'bottle' && t > 0.55) || (beat === 'gate' && mine < 1);
      if (beat === 'bottle') {
        // Whatever is between his hands, right in front of him
        held.addVectors(b.l.at, wrist).multiplyScalar(0.5).add(rest.set(0, -0.09, 0.115));
        bottle.current.position.copy(held);
        bottle.current.rotation.set(0.06, 0.5 + Math.sin(time * 0.7) * 0.1, Math.sin(time * 0.9) * 0.04);
      } else bottle.current.position.set(held.x, held.y - mine * 0.45, held.z + mine * 0.75);
    }
  });
  return (
    <group position={[MAGE.x, 0, MAGE.z]} rotation={[0, Math.PI, 0]}>
      <group ref={quill}>
        <mesh geometry={QUILL}>
          <meshLambertMaterial color="#efe9da" side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0.06, -0.003]} rotation={[-0.09, 0, 0]}>
          <cylinderGeometry args={[0.0026, 0.0008, 0.12, 5]} />
          <meshLambertMaterial color="#cfc3a4" />
        </mesh>
      </group>
      <Bottle ref={bottle} visible={false} />
      <group ref={body}>
        <primitive object={rig.root} />
      </group>
    </group>
  );
}
const still = new THREE.Vector3();
const held = new THREE.Vector3();

/** Where you stand and what you look at, for each thing he says: first with a wide picture, then a tall one. */
const SHOTS = {
  enter: [v(1.0, 1.62, -3.3), v(-0.9, 1.35, 2.1), v(0.3, 1.62, -3.4), v(-1.2, 1.2, 2.1)],
  hire: [v(-1.55, 1.62, 0.12), v(-1.65, 1.36, 2.1), v(-1.7, 1.62, 0.1), v(-1.75, 1.27, 2.1)],
  job: [v(-1.35, 1.62, -0.02), v(-1.5, 1.36, 2.1), v(-1.55, 1.62, 0.15), v(-1.72, 1.27, 2.1)],
  world: [v(-1.7, 1.62, 0.1), v(-1.7, 1.37, 2.1), v(-1.72, 1.62, 0.22), v(-1.75, 1.28, 2.1)],
  why: [v(-1.45, 1.62, -0.05), v(-1.6, 1.4, 2.1), v(-1.6, 1.62, 0.12), v(-1.72, 1.3, 2.1)],
  bottle: [v(-1.6, 1.62, 0.2), v(-1.68, 1.33, 1.9), v(-1.7, 1.62, 0.2), v(-1.75, 1.2, 1.9)],
  gate: [v(-0.2, 1.66, -2.6), v(0.75, 1.2, 2.6), v(0.2, 1.66, -3.4), v(0.95, 0.95, 2.6)],
};
const eye = new THREE.Vector3();
const sight = new THREE.Vector3();

/** You do the looking. It begins with a walk up to the counter, and ends with one straight into the gate. */
function Eyes({ shown }: { shown: boolean }) {
  const { camera } = useThree();
  const was = useRef<{ at: THREE.Vector3; look: THREE.Vector3 } | null>(null);
  const goal = useRef({ at: v(0, 0, 0), look: v(0, 0, 0) });
  const from = useRef({ at: v(0, 0, 0), look: v(0, 0, 0), walking: false });
  useFrame((_, dt) => {
    const beat = uiStore.get().opening;
    if (!shown || !beat) return;
    const wide = +((camera as THREE.PerspectiveCamera).aspect >= 1);
    const shot = (of: keyof typeof SHOTS) => SHOTS[of].slice(wide ? 0 : 2);
    const t = beatTime();
    if (beat === 'through') {
      const f = from.current;
      if (!f.walking) {
        f.at.copy(was.current?.at ?? SHOTS.gate[0]);
        f.look.copy(was.current?.look ?? SHOTS.gate[1]);
        f.walking = true;
      }
      const k = Math.min(1, t / OPENING.walk);
      // Up to the middle of it first, and faster all the time
      const across = THREE.MathUtils.smoothstep(k, 0, 0.75);
      eye.set(mix(f.at.x, GATE.x, across), MIDDLE + 0.12 + Math.abs(Math.sin(t * 7)) * 0.035, mix(f.at.z, GATE.z, k * k));
      sight.lerpVectors(f.look, rest.set(GATE.x, MIDDLE, GATE.z + 2), across);
    } else {
      const walk = beat === 'enter' ? THREE.MathUtils.smootherstep(t, 0.4, ENTRANCE.walk) : 1;
      const to = beat === 'enter' ? 'hire' : beat;
      const g = goal.current;
      g.at.lerpVectors(shot('enter')[0], shot(to)[0], walk);
      g.look.lerpVectors(shot('enter')[1], shot(to)[1], walk);
      // First him, with his hand up, and then what it does
      if (beat === 'gate') g.look.x = mix(wide ? -0.5 : -1.15, g.look.x, THREE.MathUtils.smoothstep(t, OPENING.waves - 0.3, OPENING.waves + 1.2));
      const m = (was.current ??= { at: g.at.clone(), look: g.look.clone() });
      // Coming in you are where you are. After that you drift from one place to the next.
      const soon = beat === 'enter' ? 1 : smoothing(dt, 1.5);
      m.at.lerp(g.at, soon);
      m.look.lerp(g.look, soon);
      // Nobody stands perfectly still, and steps can be felt.
      const steps = Math.sin(walk * Math.PI) * Math.abs(Math.sin(t * 4.2)) * 0.03 * +(beat === 'enter');
      eye.copy(m.at).add(rest.set(Math.sin(performance.now() / 1900) * 0.02, Math.sin(performance.now() / 1300) * 0.012 + steps, 0));
      sight.copy(m.look);
    }
    camera.position.copy(eye).add(rest.set(...AT));
    camera.lookAt(sight.add(rest));
    view.update(camera);
  });
  return null;
}

const gateIsOpen = (now: number) => {
  const beat = uiStore.get().opening;
  const t = beat === 'gate' ? beatTime() - OPENING.waves : beat === 'through' ? 60 : -1;
  return { awake: t > 0, waking: beat === 'gate' ? Math.min(1, beatTime() / OPENING.waves) : 0, through: t > 0 ? now - t * 1000 : -1e9 };
};

/** What shines by itself is brightest in the middle, so that it looks round. */
const SHINE = {
  vertexShader: `
    varying vec3 vShine;
    varying float vFacing;
    void main() {
      vShine = color.rgb;
      vec4 at = modelViewMatrix * vec4(position, 1.0);
      vFacing = abs(dot(normalize(normalMatrix * normal), normalize(at.xyz)));
      gl_Position = projectionMatrix * at;
    }`,
  fragmentShader: `
    varying vec3 vShine;
    varying float vFacing;
    void main() {
      gl_FragColor = vec4(vShine * (0.2 + 0.7 * vFacing * vFacing * vFacing), 1.0);
      #include <colorspace_fragment>
    }`,
};

export function Shop({ shown }: { shown: boolean }) {
  const glow = geometryOf(useGltf('shop/glow.glb'));
  const shine = useMemo(() => new THREE.ShaderMaterial({ ...SHINE, vertexColors: true }), []);
  useEffect(() => () => shine.dispose(), [shine]);
  const flame = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (flame.current) flame.current.intensity = 11 + Math.sin(t * 8.3) * 0.25 + Math.sin(t * 13.1) * 0.2;
  });
  return (
    <group position={AT}>
      <Eyes shown={shown} />
      <OwnModel path="shop/room.glb" />
      <mesh geometry={glow} material={shine} />
      <pointLight ref={flame} position={[-2.3, 2.35, 0.3]} color="#ffb066" intensity={11} distance={12} decay={1.2} />
      <pointLight position={[0.55, 2.5, -0.5]} color="#ffb068" intensity={10} distance={12} decay={1.2} />
      <Mage />
      <group position={[GATE.x, 0, GATE.z]} rotation={[0, Math.PI, 0]}>
        <Ring read={gateIsOpen} />
      </group>
    </group>
  );
}

const TUNNEL = {
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }',
  // Down a well of cloud, faster and faster, with stars streaking by. The dark at the end of it comes up to meet you.
  fragmentShader: `
    varying vec2 vUv;
    uniform float uTime;
    uniform float uIn;
    uniform float uEnd;
    uniform float uAspect;
    ${NOISE}
    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      p *= uAspect > 1.0 ? vec2(uAspect, 1.0) : vec2(1.0, 1.0 / uAspect);
      p += vec2(sin(uTime * 1.7), cos(uTime * 1.3)) * 0.12;
      float r = length(p);
      float depth = 0.55 / (r + 0.04);
      float along = depth + uTime * uTime * 0.55 + uTime * 1.2;
      float a = atan(p.y, p.x) + depth * 0.35 + uTime * 0.25;
      // Round the well and back to where it began without a seam
      vec2 round = vec2(cos(a), sin(a));
      float c = clouds(round * 1.7 + vec2(along * 0.9, -along * 0.4));
      float d = clouds(round * 2.6 - vec2(along * 0.5, along * 1.1) + 40.0);
      vec3 color = mix(vec3(0.01, 0.02, 0.08), vec3(0.03, 0.2, 0.36), c);
      color += vec3(0.12, 0.75, 0.95) * smoothstep(0.5, 0.85, c) * 0.9;
      color += vec3(0.5, 0.16, 0.85) * smoothstep(0.48, 0.85, d) * 0.75;
      color *= smoothstep(0.0, 0.7, r) * 1.15 + 0.12;
      for (int i = 0; i < 3; i++) {
        float lanes = 38.0 + float(i) * 22.0;
        float turn = (atan(p.y, p.x) / 6.2831853 + 0.5) * lanes;
        float lane = floor(turn);
        float far = fract(hash(vec2(lane, float(i))) * 9.0 + uTime * (0.5 + 0.16 * uTime) * (0.6 + 0.6 * hash(vec2(lane, 7.0))));
        float at = far * far * 2.6;
        float streak = smoothstep(0.03 + at * 0.28, 0.0, abs(r - at)) * smoothstep(0.5, 0.1, abs(fract(turn) - 0.5)) * step(0.45, hash(vec2(lane, float(i) + 3.0)));
        color += vec3(0.75, 0.95, 1.0) * streak * far;
      }
      float edge = uEnd * 3.4;
      float ragged = (clouds(p * 3.0 + uTime) - 0.5) * 0.35;
      color *= smoothstep(edge - 0.5, edge + 0.05, r + ragged + 0.45 * (1.0 - uEnd));
      gl_FragColor = vec4(color, uIn);
      #include <colorspace_fragment>
    }`,
};

/** Over everything, while the shop goes and the forest comes. */
export function Tunnel() {
  const { size } = useThree();
  const material = useMemo(
    () => new THREE.ShaderMaterial({ ...TUNNEL, uniforms: { uTime: { value: 0 }, uIn: { value: 0 }, uEnd: { value: 0 }, uAspect: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  const mesh = useRef<THREE.Mesh>(null);
  const opening = useUi((u) => u.opening);
  useFrame(() => {
    const t = opening === 'through' ? beatTime() : 0;
    const { uTime, uIn, uEnd, uAspect } = material.uniforms;
    uTime.value = Math.max(0, t - OPENING.stars);
    uIn.value = THREE.MathUtils.smoothstep(t, OPENING.stars, OPENING.walk);
    uEnd.value = THREE.MathUtils.clamp((t - OPENING.dark) / (OPENING.over - OPENING.dark), 0, 1) ** 2;
    uAspect.value = size.width / size.height;
    if (mesh.current) mesh.current.visible = uIn.value > 0;
    if (opening === 'through' && (t > OPENING.over || controller.keys.size || controller.stick || controller.pressing)) comeOut();
  });
  return (
    <mesh ref={mesh} material={material} renderOrder={1000} frustumCulled={false} visible={false} raycast={() => {}}>
      <planeGeometry />
    </mesh>
  );
}

/** Once it is there to be seen. Rendered beside the shop, inside its Suspense. */
export function ShopReady() {
  useEffect(() => {
    setUi({ shopReady: true });
    return () => setUi({ shopReady: false });
  }, []);
  return null;
}
