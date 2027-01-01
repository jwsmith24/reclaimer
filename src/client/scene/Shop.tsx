// The back room of the mage's shop (art/shop.py), the mage himself (art/folk.py), and what is between his
// gate and wherever it goes. A new game begins in here, seen through your own eyes.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { controller } from '../controller';
import { beatTime, comeOut, ENTRANCE, OPENING, type Beat } from '../opening';
import { fillable, nextTalk } from '../../core/quests';
import { config, localPlayer, onGameEvent, setUi, uiStore, useGame, useUi } from '../store';
import { angleDiff, dist, yawTo } from '../../core/world';
import { clickable, smoothing, view } from './common';
import { useRig, type Rig } from './creatures';
import { poseFace } from './face';
import { loadClip, play, type Clip } from './clips';
import beckonClip from './clips/beckon.json';
import castOutClip from './clips/castOut.json';
import castUpClip from './clips/castUp.json';
import idleClip from './clips/calmIdle.json';
import raiseHandClip from './clips/raiseHand.json';
import shakeHeadClip from './clips/shakeHead.json';
import talkClip from './clips/talk.json';
import talkMoreClip from './clips/talkMore.json';
import { Cutaway, CutRound, Shining } from './Cutaway';
import { Furniture, Lent } from './Furniture';
import { CounterVase, Jar } from './Vase';
import { Gate, NOISE } from './Gate';
import { BareFloor } from './Rooms';

/** Far from everything else. Inside the group, the counter and the gate are toward +z. */
const AT: [number, number, number] = [0, 0, 600];
const MAGE = { x: -1.75, z: 2.12 };

const UPPER_ARM = new THREE.Vector3(-0.075, -0.26, -0.01);
const FOREARM = new THREE.Vector3(-0.055, -0.24, 0.05);
const FINGERS = new THREE.Vector3(0, -1, 0);
const to = new THREE.Vector3();
const rest = new THREE.Vector3();
const elbow = new THREE.Vector3();
const bend = new THREE.Vector3();
const from = new THREE.Vector3();
const joints = { shoulder: new THREE.Vector3(), elbow: new THREE.Vector3(), wrist: new THREE.Vector3() };
const q = new THREE.Quaternion();
const about = new THREE.Quaternion();
const above = new THREE.Quaternion();
/** From the world into the body's own axes, and only the turn of that. */
const home = new THREE.Matrix4();
const homeward = new THREE.Quaternion();
const turned = new THREE.Matrix4();

/** The turn that brings one direction to another, and then `roll` about where it now points. */
function aim(out: THREE.Quaternion, from: THREE.Vector3, toward: THREE.Vector3, roll: number) {
  out.setFromUnitVectors(rest.copy(from).normalize(), toward.normalize());
  return out.premultiply(about.setFromAxisAngle(toward, roll));
}

/** Turns a bone so that it lies in the body as `to` says, or that much of the way there. */
function lay(r: Rig, name: string, to: THREE.Quaternion, weight: number) {
  const { bone, world } = r.joint(name);
  bone.parent!.getWorldQuaternion(above).premultiply(homeward);
  bone.quaternion.slerp(above.invert().multiply(to).multiply(world), weight);
  bone.updateMatrixWorld(true);
}

/**
 * Puts a hand somewhere, on top of the pose the body already has: the wrist at a point, and the fingers along `dir`.
 * All in the body's own axes: x to its left, y up, z the way it faces. `roll` turns the hand about its fingers. Partway,
 * at `weight`, the hand is on its way there from where the pose had it, and comes over rather than through what is between.
 */
function place(r: Rig, side: 'l' | 'r', { at, dir }: Hand, weight: number, roll = 0) {
  if (weight < 0.001) return;
  const s = side === 'l' ? -1 : 1;
  // Measured from where he stands, not from his hips, or a hand on the counter would sway with them
  const stands = r.root.parent!;
  stands.updateMatrixWorld(true);
  home.copy(stands.matrixWorld).invert();
  homeward.setFromRotationMatrix(turned.extractRotation(home));
  const { shoulder, elbow: was, wrist } = joints;
  for (const [name, out] of [['ua', shoulder], ['fa', was], ['hand', wrist]] as const) r.joint(`${name}_${side}`).bone.getWorldPosition(out).applyMatrix4(home);
  const [a, b] = [UPPER_ARM.length(), FOREARM.length()];
  to.copy(wrist).lerp(at, weight);
  to.y += Math.sin(weight * Math.PI) * Math.min(0.07, wrist.distanceTo(at) * 0.25);
  to.sub(shoulder);
  const d = Math.min(to.length(), (a + b) * 0.995);
  to.normalize();
  // The elbow hangs down and a little out, or stays the side it was.
  const along = (a * a - b * b + d * d) / (2 * d);
  bend.copy(was).sub(shoulder).normalize().lerp(rest.set(-0.5 * s, -0.8, -0.35), weight);
  bend.addScaledVector(to, -bend.dot(to)).normalize();
  elbow.copy(bend).multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along))).addScaledVector(to, along);
  const lower = bend.copy(to).multiplyScalar(d).sub(elbow);
  const turn = (name: string, length: THREE.Vector3, was: THREE.Vector3, toward: THREE.Vector3) => {
    // As the pose has it, but pointing the new way, and then with the twist that goes with where the hand is going
    const { bone, world } = r.joint(name);
    bone.getWorldQuaternion(q).premultiply(homeward).multiply(about.copy(world).invert());
    q.premultiply(about.setFromUnitVectors(was.normalize(), rest.copy(toward).normalize()));
    lay(r, name, q, 1);
    lay(r, name, aim(q, from.copy(length).setX(length.x * s), toward.clone(), 0), weight);
  };
  turn(`ua_${side}`, UPPER_ARM, was.clone().sub(shoulder), elbow);
  // Where that has brought the forearm
  const { bone } = r.joint(`hand_${side}`);
  turn(`fa_${side}`, FOREARM, bone.getWorldPosition(from).applyMatrix4(home).sub(shoulder).sub(elbow).clone(), lower);
  for (const name of side === 'r' ? ['hand_r', 'pen_r'] : ['hand_l']) lay(r, name, aim(q, FINGERS, dir.clone(), roll), weight);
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
  /** Where each hand is, or null while it goes with whatever he is saying. */
  l: Hand | null;
  r: Hand | null;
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

/** What his body does, as it was recorded, and how many seconds that takes him. */
interface Move {
  clip: Clip;
  seconds: number;
  /** He was sitting down for it. */
  upper?: boolean;
}
const move = (clip: Parameters<typeof loadClip>[0], seconds: number, upper = false): Move => ({ clip: loadClip(clip), seconds, upper });
const MOVES = {
  stands: move(idleClip, 3.6),
  talks: move(talkClip, 3.2),
  talksOn: move(talkMoreClip, 3.4, true),
  shakesHead: move(shakeHeadClip, 2.6),
  raisesHand: move(raiseHandClip, 2.6),
  castsUp: move(castUpClip, 0.7),
  castsOut: move(castOutClip, 0.6),
  beckons: move(beckonClip, 2.6),
};
type Doing = keyof typeof MOVES;
const mirrored = (does: Doing) => ({ does, mirrored: true });
/** One gesture runs into another, so that nobody sees the same one twice in a row. */
const TALKING: { does: Doing; mirrored: boolean }[] = [
  { does: 'talks', mirrored: false },
  { does: 'talksOn', mirrored: true },
  { does: 'talks', mirrored: true },
  { does: 'talksOn', mirrored: false },
];
/** What he does, unless `talks`, which goes on for as long as it is left to. */
type Cue = Doing | { does: Doing; mirrored: boolean };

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
const WRITING: Bearing = { l: hand(0.27, 1.12, 0.46, -0.45, -0.15, 0.88), r: pointing(v(-0.045, 1.096, 0.64), v(0.3, -0.5, 0.8), PALM_DOWN), roll: PALM_DOWN, bow: 0.2, down: 0.42, aside: 0.05, tilt: 0.04, turn: 0, writes: 1 };

/** What he is at while nobody is being taken on: his order book, until you come up to him, and giving you something. */
type Mood = 'writes' | 'attends' | 'speaks' | 'gives';

/** What changes, and when, in seconds into each part. What isn't named stays as it was, and he eases from each to the next. */
const ACTS: Record<Beat | Mood, [number, Partial<Bearing> & { does?: Cue }][]> = {
  enter: [
    [0, { ...WRITING, does: 'stands' }],
    [ENTRANCE.looks, { writes: 0 }],
    // Over the top of his spectacles, before he straightens up
    [ENTRANCE.looks + 0.35, { down: 0.02, aside: 0, tilt: -0.03 }],
    [ENTRANCE.looks + 0.9, { bow: 0.05, roll: -0.5, r: hand(-0.16, 1.2, 0.42, 0.1, -0.1, 1) }],
  ],
  hire: [
    // Quill still in hand, and waving it about
    [0, { does: 'talks', writes: 0, down: 0, aside: 0, bow: 0.03, tilt: 0, l: LEFT, r: null }],
    [2.6, { l: null, tilt: 0.04 }],
    [5.4, { does: 'stands', l: LEFT, r: hand(-0.18, 1.14, 0.43, 0.2, -0.05, 0.95), tilt: -0.03 }],
  ],
  job: [
    // Down goes the quill
    [0, { does: 'stands', r: hand(-0.27, 1.14, 0.42, 0.1, -0.3, 0.95), down: 0.22, aside: -0.2, writes: 0, bow: 0.05 }],
    [0.95, { does: 'talks', down: 0, aside: 0, roll: 0, r: null }],
    // The shelves behind him
    [2.0, { r: hand(-0.4, 1.36, 0.3, -0.7, 0.4, 0.55), aside: -0.32, tilt: 0.05, bow: 0.02 }],
    [3.3, { r: null, aside: 0, tilt: 0 }],
    // And on the other hand
    [4.1, { l: null, r: RIGHT, tilt: -0.04, down: 0.03 }],
    [6.2, { does: 'stands', l: LEFT, tilt: 0.02 }],
  ],
  world: [
    // As tall as that
    [0.2, { does: mirrored('raisesHand'), r: null, l: LEFT, tilt: 0.03, bow: 0.02, down: -0.04 }],
    [2.5, { does: 'talks', down: 0, tilt: -0.03 }],
    // Leaning in, since this is the good part
    [4.2, { bow: 0.14, down: -0.02, l: null }],
    [7.0, { does: 'stands', bow: 0.05, l: LEFT, r: RIGHT, tilt: 0.03 }],
  ],
  why: [
    // Down the list in the book, with a finger on it
    [0.1, { does: 'stands', down: 0.4, aside: 0, l: hand(0.12, 1.13, 0.46, -0.3, -0.2, 0.9), r: RIGHT, bow: 0.14, tilt: 0.03 }],
    [2.0, { does: 'shakesHead', down: 0, l: LEFT, bow: 0.05 }],
    [3.9, { does: 'talks', r: null }],
    [6.0, { l: null, r: RIGHT, bow: 0.09 }],
    [8.0, { does: 'stands', l: LEFT, bow: 0.05 }],
  ],
  jar: [
    // Over there, through the gate
    [0, { does: 'stands', l: LEFT, r: RIGHT, bow: 0.04, down: 0.1, aside: 0, tilt: 0 }],
    [0.5, { l: hand(0.42, 1.3, 0.34, 0.72, 0.15, 0.6), aside: 0.34, down: 0.02, tilt: 0.05 }],
    [2.6, { does: 'talks', l: null, r: null, aside: 0, down: 0, tilt: -0.03 }],
    // You, in that shirt
    [6.4, { does: 'stands', l: LEFT, r: hand(-0.2, 1.22, 0.44, 0.15, 0.05, 1), down: 0.2, bow: 0.06, tilt: 0.05 }],
    [8.2, { r: RIGHT, down: 0 }],
  ],
  axe: [
    // Up from under the counter, and across it
    [0, { does: 'stands', l: LEFT, r: hand(-0.2, 1.0, 0.3, 0.1, -0.5, 0.8), bow: 0.22, down: 0.35, aside: -0.1, tilt: 0 }],
    [0.8, { r: hand(-0.18, 1.14, 0.5, 0.2, 0, 1), bow: 0.08, down: 0.15 }],
    [1.6, { does: 'talks', r: null, l: null, down: 0, aside: 0, tilt: 0.04 }],
    [6.0, { does: 'stands', l: LEFT, r: RIGHT, tilt: 0 }],
  ],
  gate: [
    // He looks to it, turns to it, and up goes an arm
    [0, { does: 'stands', l: null, r: hand(-0.27, 1.12, 0.36, 0, 0.1, 1), bow: 0, down: 0, aside: -0.4, tilt: 0 }],
    [0.2, { turn: -1.15 }],
    [0.6, { does: mirrored('castsUp'), r: null, aside: -0.15 }],
    [OPENING.waves - 0.15, { does: mirrored('castsOut') }],
    // And back to you: after you
    [2.5, { does: 'stands' }],
    [2.9, { does: 'beckons', turn: -0.5, aside: 0.12, tilt: 0.04 }],
    [5.4, { does: 'stands', tilt: 0 }],
  ],
  through: [[0, {}]],
  // Once you work here
  writes: [[0, { does: 'stands', writes: 0, turn: 0, tilt: 0, bow: 0.1 }], [0.7, { ...WRITING }]],
  attends: [
    [0, { writes: 0 }],
    [0.25, { down: 0, tilt: -0.03 }],
    [0.6, { does: 'stands', bow: 0.03, roll: 0, l: LEFT, r: RIGHT, tilt: 0 }],
  ],
  speaks: [
    [0, { does: 'talks', writes: 0, down: 0, tilt: -0.03, bow: 0.03, roll: 0, l: null, r: null }],
    [5.2, { does: 'stands', l: LEFT, r: RIGHT, tilt: 0 }],
  ],
  gives: [
    [0, { does: 'stands', writes: 0, bow: 0.1, down: 0.2, roll: 0, l: hand(0.18, 1.14, 0.44, -0.2, 0, 1), r: hand(-0.18, 1.14, 0.44, 0.2, 0, 1) }],
    [0.9, { does: 'talks', down: 0, bow: 0.04, l: null, r: null }],
    [5.2, { does: 'stands', l: LEFT, r: RIGHT, bow: 0.03 }],
  ],
};

/** For `poseFace`: nothing to fight. */
const CALM = { pace: 0, drawn: false, bearing: 0, windUp: null, aim: null, special: false, sinceSwing: Infinity, sinceHit: Infinity };
const mix = THREE.MathUtils.lerp;

/** Seconds each part of him takes to follow: the head is quick, and the rest of him comes after. */
const LAG = { down: 0.16, aside: 0.17, tilt: 0.3, roll: 0.2, writes: 0.12, bow: 0.32, turn: 0.3 };
const NUMBERS = Object.keys(LAG) as (keyof typeof LAG)[];
/** Seconds from one move to the next, and for a hand to get where it is going. */
const BLEND = 0.5;
const REACH = 0.55;

/** Follows something without a jerk at either end: it speeds up, and slows as it gets there. */
class Follower {
  private speed = 0;
  constructor(public now: number) {}
  to(goal: number, lag: number, dt: number) {
    const w = 2 / lag;
    const x = w * dt;
    const k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const off = this.now - goal;
    const push = (this.speed + w * off) * dt;
    this.speed = (this.speed - w * push) * k;
    this.now = goal + (off + push) * k;
    return this.now;
  }
}

/** A hand on its way between places, or let go of: `held` is how much of it is where it was put. */
class Grasp {
  held = 1;
  readonly now: Hand;
  private x: Follower[];
  constructor(at: Hand) {
    this.now = { at: at.at.clone(), dir: at.dir.clone() };
    this.x = [...at.at.toArray(), ...at.dir.toArray()].map((n) => new Follower(n));
  }
  follow(goal: Hand | null, dt: number) {
    if (goal) {
      const to = [...goal.at.toArray(), ...goal.dir.toArray()];
      // From wherever the talking has it, it goes straight there.
      if (this.held <= 0) this.x = to.map((n) => new Follower(n));
      const [x, y, z, a, b, c] = this.x.map((f, i) => f.to(to[i], 0.26, dt));
      this.now.at.set(x, y, z);
      this.now.dir.set(a, b, c).normalize();
    }
    this.held = THREE.MathUtils.clamp(this.held + (goal ? dt : -dt) / REACH, 0, 1);
    return THREE.MathUtils.smootherstep(this.held, 0, 1);
  }
}

/** The moves he is in the middle of, the last of them taking over from the others. */
class Moves {
  private on: { move: Move; mirrored: boolean; since: number; weight: number }[] = [];
  private cue: Cue = 'stands';
  private turn = 0;
  start(cue: Cue, now: number) {
    if (cue === this.cue && this.on.length) return;
    this.cue = cue;
    if (cue === 'talks') return this.add(TALKING[this.turn++ % TALKING.length], now);
    this.add(typeof cue === 'string' ? { does: cue, mirrored: false } : cue, now);
  }
  private add({ does, mirrored }: { does: Doing; mirrored: boolean }, now: number) {
    this.on.push({ move: MOVES[does], mirrored, since: now, weight: this.on.length ? 0 : 1 });
  }
  /** Returns how far the hips ride above their rest. */
  play(rig: Rig, now: number, dt: number) {
    if (!this.on.length) this.start('stands', now);
    const last = this.on[this.on.length - 1];
    if (this.cue === 'talks' && now - last.since > last.move.seconds - BLEND) this.add(TALKING[this.turn++ % TALKING.length], now);
    this.on.forEach((m, i) => (m.weight = THREE.MathUtils.clamp(m.weight + (i === this.on.length - 1 ? dt : -dt) / BLEND, 0, 1)));
    this.on = this.on.filter((m, i) => m.weight > 0 || i === this.on.length - 1);
    const share = this.on.map((m) => THREE.MathUtils.smoothstep(m.weight, 0, 1) + 1e-4);
    const all = share.reduce((a, b) => a + b);
    return this.on.reduce((rise, { move: { clip, seconds, upper }, mirrored, since }, i) => {
      // Those that loop are half a turn along in the mirror. He starts each at its beginning.
      const t = (now - since) / seconds + (mirrored && !clip.travel ? 0.5 : 0);
      const up = play(rig, clip, t, share[i] / all, { mirrored, upper });
      return rise + (upper ? 0 : up * (share[i] / all));
    }, 0);
  }
}

/** How far open his mouth is, from 0 to 1, and how hard he leans on what he is saying: words, with a breath between every few. */
function speech(t: number) {
  const chance = (n: number) => Math.abs(Math.sin(n * 127.1 + 3.7) * 43758.5453) % 1;
  // Syllables, some long and some short
  const x = t * 4.6 + 0.5 * Math.sin(t * 1.9) + 0.3 * Math.sin(t * 4.3);
  const i = Math.floor(x);
  const phrase = x / 9.5;
  const gap = THREE.MathUtils.smoothstep(Math.abs((phrase % 1) - 0.5), 0.4, 0.46);
  const loud = (0.35 + 0.65 * chance(i)) * (chance(i + 50) < 0.12 ? 0.15 : 1);
  return { open: Math.sin((x - i) * Math.PI) ** 0.8 * loud * (1 - gap), stress: chance(i) > 0.72 ? Math.sin((x - i) * Math.PI) ** 2 * (1 - gap) : 0 };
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

/** When he last gave you something. */
let gaveAt = -1e9;
onGameEvent((e) => {
  if (e.type === 'questDone' || e.type === 'orderFilled') gaveAt = performance.now();
});
/** He looks up when you come near, and doesn't go back to his book until you have gone a little further. */
function mood(was: Beat | Mood | null): Mood {
  const { saidAt, panel } = uiStore.get();
  const now = performance.now();
  // What he says as he gives it goes with the giving.
  if (now - gaveAt < 7000 && saidAt - gaveAt < 300) return 'gives';
  if (panel?.kind === 'talk' && now - saidAt < 6500) return 'speaks';
  const p = localPlayer();
  const near = panel?.kind === 'order' || panel?.kind === 'talk' || p?.cast?.targetId === 'mage' || dist(controller.pos, config.zone.shop.mage) < (was && was !== 'writes' ? 4.2 : 3.2);
  return near ? 'attends' : 'writes';
}

function Mage({ shown }: { shown: boolean }) {
  const rig = useRig('folk/mage.glb');
  useEffect(() => () => rig.forget(), [rig]);
  const body = useRef<THREE.Group>(null);
  const quill = useRef<THREE.Group>(null);
  const line = useRef(0);
  const [mind] = useState(() => ({
    beat: null as Beat | Mood | null,
    since: 0,
    said: 0,
    done: 0,
    goal: { ...WRITING },
    now: Object.fromEntries(NUMBERS.map((n) => [n, new Follower(WRITING[n])])) as Record<keyof typeof LAG, Follower>,
    l: new Grasp(WRITING.l!),
    r: new Grasp(WRITING.r!),
    moves: new Moves(),
    nod: new Follower(0),
    put: 0,
  }));
  useFrame(({ clock }, rawDt) => {
    const opening = uiStore.get().opening;
    const m = mind;
    const beat = opening ?? mood(m.beat);
    // Out of sight he waits.
    if (!shown) return;
    const { saidAt } = uiStore.get();
    if (m.beat !== beat || (beat === 'speaks' && m.said !== saidAt)) Object.assign(m, { beat, done: 0, since: performance.now(), said: saidAt });
    const [t, time, dt] = [opening ? beatTime() : (performance.now() - m.since) / 1000, clock.elapsedTime, Math.min(rawDt, 0.1)];
    for (const acts = ACTS[beat]; m.done < acts.length && acts[m.done][0] <= t; m.done++) {
      const { does, ...rest } = acts[m.done][1];
      Object.assign(m.goal, rest);
      if (does) m.moves.start(does, time);
    }
    // He keeps an eye on whoever he is talking to, and turns to them once they are well round to one side.
    if (beat === 'attends' || beat === 'gives' || beat === 'speaks') {
      const round = angleDiff(config.zone.shop.mage.yaw, yawTo(config.zone.shop.mage, controller.pos));
      m.goal.turn = THREE.MathUtils.clamp(round * 0.45, -0.5, 0.5);
      m.goal.aside = THREE.MathUtils.clamp(round - m.goal.turn, -0.6, 0.6);
    }
    const b = {} as Record<keyof typeof LAG, number>;
    for (const n of NUMBERS) b[n] = m.now[n].to(m.goal[n], LAG[n], dt);
    if (body.current) body.current.rotation.y = b.turn;

    // The recordings have him breathe, sway and lean into his words. This is only where he looks, and how far he bends to it.
    rig.root.position.y = m.moves.play(rig, time, dt);
    const says = beat === 'enter' || beat === 'through' || beat === 'writes' || beat === 'attends' ? 0 : Math.max(0, Math.min(1, t * 2, (6 - t) / 1.5));
    const { open, stress } = speech(time);
    const nod = m.nod.to(stress * says, 0.16, dt) * 0.085;
    rig.turn('spine', b.bow * 0.5);
    rig.turn('chest', b.bow * 0.5 + nod * 0.15, b.aside * 0.2);
    rig.turn('neck', b.down * 0.4 - b.bow * 0.35 + nod * 0.3, b.aside * 0.3, b.tilt * 0.4);
    rig.turn('head', b.down * 0.6 - b.bow * 0.35 + nod, b.aside * 0.5, b.tilt * 0.6);

    // He looks at whoever he is talking to, and down at the page. No words can be heard, so his mouth only has to keep moving.
    poseFace(rig, { ...CALM, time, dt, busy: b.writes > 0.5 || b.down > 0.2 });
    rig.turn('jaw', says * open * 0.085);
    rig.settle(1);

    // Along the line in small strokes, and back to start the next one
    line.current += dt * b.writes;
    const along = (line.current % 2.6) / 2.6;
    const across = along < 0.86 ? along / 0.86 : 1 - THREE.MathUtils.smoothstep(along, 0.86, 1);
    const lifts = along < 0.86 ? 0 : Math.sin(((along - 0.86) / 0.14) * Math.PI) * 0.02;
    const held = { l: m.l.follow(m.goal.l, dt), r: m.r.follow(m.goal.r, dt) };
    const at = still.at.copy(m.r.now.at);
    at.x += b.writes * (0.09 - across * 0.16 + Math.sin(time * 17) * 0.003);
    at.y += b.writes * (lifts + Math.sin(time * 23) * 0.0015);
    at.z += b.writes * Math.sin(time * 21) * 0.005;
    still.dir.copy(m.r.now.dir);
    place(rig, 'l', m.l.now, held.l);
    place(rig, 'r', still, held.r, b.roll);

    if (quill.current) {
      const down = beat !== 'enter' && beat !== 'hire' && (beat !== 'job' || t > 0.75) && (beat !== 'writes' || t < 1.2) && (beat !== 'attends' || t > 0.9 || m.put > 0.5);
      m.put = mix(m.put, +down, smoothing(dt, 9));
      // One hand for holding it, and another once he has let go
      const [shown, other] = m.put < 0.12 ? ['pen_r', 'hand_r'] : ['hand_r', 'pen_r'];
      rig.size(shown, 1);
      rig.size(other, 0);
      // It goes wherever the hand has gone: the one that is shown, since the other is shrunk to nothing and points nowhere.
      const { bone, world } = rig.joint(shown);
      quill.current.parent!.updateWorldMatrix(true, false);
      rig.point(shown, PEN.nib, quill.current.position).applyMatrix4(home.copy(quill.current.parent!.matrixWorld).invert()).lerp(PUT_DOWN.at, m.put);
      bone.getWorldQuaternion(q).premultiply(about.setFromRotationMatrix(turned.extractRotation(home))).multiply(about.copy(world).invert());
      quill.current.quaternion.copy(q).multiply(IN_HAND).slerp(PUT_DOWN.leans, m.put);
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
      {/* Unseen: he is easier to click with the counter in front of him than without. */}
      <mesh position={[0, 0.95, 0.25]} visible={false} {...clickable('mage', 'interact')}>
        <boxGeometry args={[1, 1.9, 1.1]} />
      </mesh>
      <group ref={body}>
        <primitive object={rig.root} />
      </group>
    </group>
  );
}
const still: Hand = { at: v(0, 0, 0), dir: v(0, 0, 0) };

/** Where you stand and what you look at, for each thing he says: first with a wide picture, then a tall one. */
const SHOTS = {
  enter: [v(1.0, 1.62, -3.3), v(-0.9, 1.35, 2.1), v(0.3, 1.62, -3.4), v(-1.2, 1.2, 2.1)],
  hire: [v(-1.55, 1.62, 0.12), v(-1.65, 1.36, 2.1), v(-1.7, 1.62, 0.1), v(-1.75, 1.27, 2.1)],
  job: [v(-1.35, 1.62, -0.02), v(-1.5, 1.36, 2.1), v(-1.55, 1.62, 0.15), v(-1.72, 1.27, 2.1)],
  world: [v(-1.7, 1.62, 0.1), v(-1.7, 1.37, 2.1), v(-1.72, 1.62, 0.22), v(-1.75, 1.28, 2.1)],
  why: [v(-1.45, 1.62, -0.05), v(-1.6, 1.4, 2.1), v(-1.6, 1.62, 0.12), v(-1.72, 1.3, 2.1)],
  jar: [v(-1.35, 1.62, 0.0), v(-1.7, 1.35, 2.1), v(-1.6, 1.62, 0.15), v(-1.74, 1.26, 2.1)],
  axe: [v(-1.35, 1.66, -0.05), v(-1.6, 1.28, 2.1), v(-1.6, 1.66, 0.1), v(-1.72, 1.2, 2.1)],
  gate: [v(-0.2, 1.66, -2.6), v(0.75, 1.2, 2.6), v(0.2, 1.66, -3.4), v(0.95, 0.95, 2.6)],
};
const eye = new THREE.Vector3();
const sight = new THREE.Vector3();

/** You do the looking. It begins with a walk up to the counter. */
function Eyes({ shown }: { shown: boolean }) {
  const { camera } = useThree();
  const was = useRef<{ at: THREE.Vector3; look: THREE.Vector3 } | null>(null);
  const goal = useRef({ at: v(0, 0, 0), look: v(0, 0, 0) });
  useFrame((_, dt) => {
    const beat = uiStore.get().opening;
    if (!shown || !beat || beat === 'through') return void (was.current = null);
    const wide = +((camera as THREE.PerspectiveCamera).aspect >= 1);
    const shot = (of: keyof typeof SHOTS) => SHOTS[of].slice(wide ? 0 : 2);
    const t = beatTime();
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
    camera.position.copy(eye).add(rest.set(...AT));
    camera.lookAt(sight.add(rest));
    view.update(camera);
  });
  return null;
}

const GOLD = new THREE.MeshLambertMaterial({ color: '#f0b440', emissive: '#c07a14', emissiveIntensity: 0.75 });
const DOT = new THREE.SphereGeometry(0.05, 12, 8);
const STROKE = new THREE.CylinderGeometry(0.062, 0.034, 0.26, 12).translate(0, 0.24, 0);
/** The hook of a question mark, and the stub under it. */
const HOOK = new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3([[-0.1, 0.33], [-0.085, 0.41], [0, 0.45], [0.09, 0.405], [0.1, 0.32], [0.03, 0.24], [0, 0.19], [0, 0.11]].map(([x, y]) => new THREE.Vector3(x, y, 0))),
  28,
  0.034,
  8,
);

/** Over his head: a question mark when he is waiting to hear that something is done, and an exclamation mark when he wants something new. */
function Wants() {
  const wants = useGame((s) => {
    const p = localPlayer(s)!;
    return nextTalk(s, p, config)?.what ?? (fillable(s, p, config).length ? 'handIn' : null);
  });
  const busy = useUi((u) => u.opening !== null || u.panel?.kind === 'talk');
  const mark = useRef<THREE.Group>(null);
  useFrame(({ clock, camera }) => {
    const m = mark.current;
    if (!m) return;
    m.position.y = 2.02 + Math.sin(clock.elapsedTime * 2.4) * 0.05;
    m.rotation.y = Math.atan2(camera.position.x - MAGE.x - AT[0], camera.position.z - MAGE.z - AT[2]);
  });
  return (
    <group ref={mark} position={[MAGE.x, 2.02, MAGE.z]} visible={!!wants && !busy}>
      <mesh geometry={DOT} material={GOLD} raycast={() => {}} />
      <mesh geometry={STROKE} material={GOLD} visible={wants === 'offer'} raycast={() => {}} />
      <mesh geometry={HOOK} material={GOLD} visible={wants !== 'offer'} raycast={() => {}} />
    </group>
  );
}

/** The jar with your camp in it, and the axe and the pickaxe he lends you. They hang beside him, as the lantern does, until you take them. */
function Lending() {
  const both = useRef<Record<'jar' | 'axe' | 'pickaxe', THREE.Group | null>>({ jar: null, axe: null, pickaxe: null });
  const out = useRef(0);
  useFrame(({ clock }, dt) => {
    const { opening, shows } = uiStore.get();
    const held = (opening === 'axe' || opening === 'jar') && beatTime() > 0.9 ? opening : shows;
    out.current = held ? Math.min(1, out.current + dt * 2.2) : 0;
    const up = THREE.MathUtils.smoothstep(out.current, 0, 1);
    for (const tool of ['jar', 'axe', 'pickaxe'] as const) {
      const g = both.current[tool]!;
      g.visible = held === tool;
      g.position.y = 1.2 + up * 0.26 + Math.sin(clock.elapsedTime * 1.9) * 0.015;
      g.rotation.y = (1 - up) * -2.4 + Math.sin(clock.elapsedTime * 0.7) * 0.18;
      g.scale.setScalar(0.4 + 0.6 * up);
    }
  });
  return (
    <>
      {(['jar', 'axe', 'pickaxe'] as const).map((tool) => (
        <group key={tool} ref={(g) => void (both.current[tool] = g)} position={[-2.2, 1.2, 1.45]} visible={false}>
          {tool === 'jar' ? <Jar position={[0, -0.16, 0]} scale={1.3} /> : <Lent tool={tool} long={0.5} />}
        </group>
      ))}
    </>
  );
}

export function Shop({ shown }: { shown: boolean }) {
  const flame = useRef<THREE.PointLight>(null);
  const opening = useUi((u) => (u.opening !== null && u.opening !== 'through') || u.panel?.kind === 'talk');
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (flame.current) flame.current.intensity = 11 + Math.sin(t * 8.3) * 0.25 + Math.sin(t * 13.1) * 0.2;
  });
  return (
    <>
      <group position={AT}>
        <Eyes shown={shown} />
        <CutRound round={!opening} />
        <Cutaway path="shop/room.glb" />
        <Shining path="shop/glow.glb" />
        <pointLight ref={flame} position={[-2.3, 2.35, 0.3]} color="#ffb066" intensity={11} distance={12} decay={1.2} />
        <pointLight position={[0.55, 2.5, -0.5]} color="#ffb068" intensity={10} distance={12} decay={1.2} />
        <Mage shown={shown} />
        <Wants />
        <Lending />
        <CounterVase position={[-2.16, 1.09, 1.4]} />
      </group>
      <BareFloor x={AT[0]} z={AT[2]} size={[11.2, 9]} />
      <Furniture />
      <Gate end="shop" />
      <ShopReady />
    </>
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

/** Over everything, the first time you go through. */
export function Tunnel() {
  const shown = useUi((u) => u.opening !== null || u.firstTrip);
  return shown && <Well />;
}

function Well() {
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
    uTime.value = t;
    uIn.value = +(opening === 'through');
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

/** Once it is there to be seen. */
function ShopReady() {
  useEffect(() => {
    setUi({ shopReady: true });
    return () => setUi({ shopReady: false });
  }, []);
  return null;
}
