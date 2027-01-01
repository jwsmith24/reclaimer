import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { EnemyEntity, EnemyType, Entity, NodeEntity, PlayerEntity, StructureKind, Wielded } from '../../core/types';
import type { EnemySpecialConfig } from '../../core/config';
import { footstep, heavyStep, picking } from '../audio/effects';
import { ARRIVAL, controller } from '../controller';
import { overlay } from '../overlay';
import { config, gameStore, onGameEvent, useGame, setUi, uiStore, world } from '../store';
import { castProgress, clickable, holdStill, MIST_END, sinceFrame, smoothing, useEntityIds, view } from './common';
import { poseWraith, WRAITH_FALLS_MS, wraithGlow } from './wraith';
import { BRUTE_SOLES, GOBLIN_SOLES, goblinStride, OGRE_SOLES, OGRE_STRIDE, poseArcher, poseGoblin, poseOgre, poseSkeleton, poseZombie, SKELETON_SOLES, skeletonStride, useRig, ZOMBIE_STRIDE, type Motion, type Rig } from './creatures';
import { GOLEM_FALLS_MS, GOLEM_SOLES, GOLEM_STRIDE, golemGlow, poseGolem } from './golem';
import { Trail } from './trail';
import { poseWolf, wolfStride } from './wolf';
import { ForestModel, light, SHADED } from './Forest';
import { Glowcaps } from './Mine';
import { useGltf } from './assets';
import { heapOf, loosePieces, oreIn, oreLook, spentOf, type OreKind } from './ore';
import { nodeTurn } from './Work';
import { FlaskAtWork } from './Flask';
import { useLantern } from './CarriedLantern';
import { arrowShows, backingUp, BOW_HAND, bowStrides, dressHero, groundHero, heroStrides, ROD_END, pickBeat, poseHero, stillSwinging, STRING_HAND, stringHeld, WALK_LEAD, type HeroMotion, type Labor, type Swing } from './hero';
import { poseFace } from './face';
import { rodTip } from './Fishing';
import { poseSpider, spiderStride } from './spider';
import { Arrows, useArrow } from './Arrows';

const h = (x: number, z: number) => world.heightAt(x, z);
const get = (id: string): Entity | undefined => gameStore.get()?.entities[id];

/** Timestamps of recent hits and swings per entity, for simple reactive animation. */
const anim = new Map<string, { hitAt: number; hitBy: string | null; swingAt: number; shotAt: number; howlAt: number; blockAt: number; ability: string | null }>();
const animOf = (id: string) => {
  let a = anim.get(id);
  if (!a) anim.set(id, (a = { hitAt: -1e9, hitBy: null, swingAt: -1e9, shotAt: -1e9, howlAt: -1e9, blockAt: -1e9, ability: null }));
  return a;
};
onGameEvent((e) => {
  if (e.type === 'howl') animOf(e.entityId).howlAt = performance.now();
  if (e.type === 'shot') animOf(e.sourceId).shotAt = performance.now();
  // The shield comes up to it, as it does for a blow that hurts.
  if (e.type === 'blocked') {
    // A blow that never got through leaves no mark on an enemy.
    animOf(e.targetId)[get(e.targetId)?.type === 'enemy' ? 'blockAt' : 'hitAt'] = performance.now();
    Object.assign(animOf(e.sourceId), { swingAt: performance.now(), ability: null });
  }
  if (e.type === 'damageDealt') {
    Object.assign(animOf(e.targetId), { hitAt: performance.now(), hitBy: e.ability });
    // The arrow left the bow a moment ago.
    if (e.ability && ARROWS.has(e.ability)) return;
    const src = animOf(e.sourceId);
    src.swingAt = performance.now();
    src.ability = e.ability ?? null;
  }
});

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const nockTo = new THREE.Vector3();

/** Makes a whole body glow. Asked every frame, though it seldom changes. */
function setEmissive(group: THREE.Object3D, color: string, intensity: number) {
  const glow = intensity ? `${color} ${intensity}` : '';
  if (group.userData.glow === glow) return;
  group.userData.glow = glow;
  group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
    if (m && 'emissive' in m && !m.userData.fixed) {
      // One that glows by itself flares up in its own colors, and never goes out.
      const own = ((m as THREE.Material).userData.ownGlow ??= m.emissiveMap ? m.emissiveIntensity : 0) as number;
      if (!own) m.emissive.set(color);
      m.emissiveIntensity = own ? own * (1 + 4 * intensity) : intensity;
    }
  });
}

// --------------------------------------------------------------------------
// Player

/** What the hero is working at, if anything. */
function laboring(p: PlayerEntity): Labor | null {
  const c = p.cast;
  if (c?.kind !== 'gather') return null;
  if (c.fishing) return 'fish';
  if (c.blows) return c.blows.kind;
  const n = c.targetId ? get(c.targetId) : undefined;
  if (n?.type === 'structure' && n.structure === 'job') return 'pick';
  return n?.type === 'node' ? 'pick' : null;
}

/** The blow each ability strikes, by its name in the combat events. Anything else is a plain slash. */
const { strike, hamstring, heavySwing, kick, shoot, pinningShot, focusedShot } = config.abilities.abilities;
/** What the damage an arrow does goes by, whoever shot it. */
const ARROWS = new Set([shoot.name, pinningShot.name, focusedShot.name, ...Object.values(config.enemies.types).flatMap((t) => (t.specials ?? []).filter((s) => s.arrowSpeed).map((s) => s.name))]);
const SWINGS_OF: Record<string, Swing[] | undefined> = {
  [strike.name]: ['combo', 'lunge', 'spin'],
  [hamstring.name]: ['low'],
  [heavySwing.name]: ['heavy'],
  [kick.name]: ['kick'],
};
/** Picks one of an ability's blows at random, but never the same as last time when there is a choice. */
function pickSwing(ability: string, last: Swing | undefined): Swing | undefined {
  const all = SWINGS_OF[ability];
  const fresh = all && all.length > 1 ? all.filter((s) => s !== last) : all;
  return fresh?.[Math.floor(Math.random() * fresh.length)];
}

/** How much of the opening clip each thing gets: a push for a door or a lid. */
const OPENING: Partial<Record<StructureKind, [number, number]>> = { cryptDoor: [0.05, 0.42], strongbox: [0.05, 0.42], mineDoor: [0.05, 0.42] };
function opening(p: PlayerEntity): number | null {
  const s = p.cast?.kind === 'gather' && p.cast.targetId ? get(p.cast.targetId) : undefined;
  const span = s?.type === 'structure' ? OPENING[s.structure] : undefined;
  return span ? THREE.MathUtils.lerp(...span, castProgress(p.cast!)) : null;
}

/** The weapon comes out for a fight and goes back where it hangs a few seconds after it, unless Z drew it. */
const SHEATHE_AFTER = 6000;
/** How long drawing and sheathing take. A fight hurries the draw. */
const DRAW_MS = 750;
const DRAW_IN_FIGHT_MS = 480;
const SHEATHE_MS = 950;
/** The same for the bow. */
const BOW_OUT_MS = 700;
const BOW_AWAY_MS = 850;
/** The part of the cast that goes to fetching the bow, when it is still on the back. */
const FETCH = 0.36;
let patch: { geometry: THREE.BufferGeometry; material: THREE.Material } | undefined;
function makePatch() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(0,0,0,0.62)');
  fade.addColorStop(0.5, 'rgba(0,0,0,0.34)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 64, 64);
  return {
    geometry: new THREE.PlaneGeometry(1.15, 1.5).rotateX(-Math.PI / 2),
    material: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
  };
}
/** A soft dark patch underfoot. Under the trees there is no sunlit shadow to tie a body to the ground. They all share the one picture. */
export const contactShadow = () => {
  patch ??= makePatch();
  const mesh = new THREE.Mesh(patch.geometry, patch.material);
  mesh.raycast = () => {};
  return mesh;
};


function PlayerModel({ id }: { id: string }) {
  const group = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const rig = useRig('hero.glb');
  const shadow = useMemo(contactShadow, []);
  const arrow = useArrow();
  const flask = useRef<THREE.Group>(null);
  const { lantern, hang } = useLantern();
  const glow = useRef<THREE.Mesh>(null);
  const track = useRef({ x: controller.pos.x, z: controller.pos.z, stride: 0, pace: 0, walk: 0, going: false, settingOff: false, setOffStride: 0, stoppedAt: -1e9, kneltAt: -1e9, leftAhead: false, heading: 0, course: 0, bank: 0, fightAt: -1e9, drawn: false, draw: 0, bow: 0, useBow: false, wielding: 'blade' as Wielded, castAt: 0, fetching: false, byHand: false, facing: false, swingAt: -1e9, seenSwingAt: -1e9, swings: 0, lastSwing: {} as Record<string, Swing>, swing: null as HeroMotion['swing'], beat: 0, lit: false });

  useFrame((_, dt) => {
    const g = group.current;
    const p = get(id);
    if (!g || !inner.current || !p || p.type !== 'player') return;
    const { x, z } = controller.pos;
    const y = h(x, z);
    g.position.set(x, y, z);
    g.rotation.y = controller.yaw;
    // Not here yet
    g.visible = controller.arrivedAt === null || performance.now() - controller.arrivedAt > ARRIVAL.steps * 1000;
    overlay.setPosition(id, x, y, z);
    // Lay the shadow along the slope, in the hero's own axes.
    const sin = Math.sin(controller.yaw) * 0.5;
    const cos = Math.cos(controller.yaw) * 0.5;
    shadow.position.y = 0.025;
    shadow.rotation.set(-(h(x + sin, z + cos) - h(x - sin, z - cos)), 0, h(x + cos, z - sin) - h(x - cos, z + sin));

    const m = track.current;
    const now = performance.now();
    const a = animOf(id);
    const dx = x - m.x;
    const dz = z - m.z;
    m.x = x;
    m.z = z;
    const step = Math.hypot(dx, dz);
    const walking = controller.moving && step < 3;
    // Taken from the controls, not measured: uneven frames would make a measured pace jitter.
    // Backing up and being slowed still use full strides, only fewer of them.
    const pace = !walking ? 0 : controller.sprintingNow ? 2 : 1;
    const atWalk = (uiStore.get().walking || controller.arrivedAt !== null) && !controller.sprintingNow ? 1 : 0;
    if (walking && !m.going) {
      const course = Math.atan2(dx, dz) - controller.yaw;
      m.settingOff = !!atWalk && m.pace < 0.2 && !backingUp(Math.atan2(Math.sin(course), Math.cos(course)));
      if (m.settingOff) m.stride = WALK_LEAD;
      m.setOffStride = m.stride;
    } else if (!walking && m.going) {
      // A step or more of walking ends by bringing the feet together.
      const walked = m.walk > 0.5 && !backingUp(m.heading) && m.stride - m.setOffStride > 0.25;
      m.stoppedAt = walked ? now : -1e9;
      m.leftAhead = THREE.MathUtils.euclideanModulo(m.stride + 0.1, 1) < 0.5;
    }
    m.going = walking;
    if (!atWalk || m.stride > 0.1) m.settingOff = false;
    if (walking) {
      const steps = Math.floor(m.stride * 2);
      m.stride += m.useBow && m.drawn ? bowStrides(step, m.heading, atWalk) : heroStrides(step, pace, m.heading, atWalk);
      // A foot comes down at the start and the middle of every stride.
      if (Math.floor(m.stride * 2) > steps) footstep(pace === 2 ? 'sprint' : atWalk ? 'walk' : 'run');
      // Turn the legs smoothly when the direction changes.
      let d = Math.atan2(dx, dz) - controller.yaw - m.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      m.heading += d * smoothing(dt, 14);
      // Keep it within half a turn: after circling once, a full turn must read as straight ahead again.
      m.heading = Math.atan2(Math.sin(m.heading), Math.cos(m.heading));
    }
    // Setting off from rest, start in the right gait instead of easing into it.
    m.walk += (atWalk - m.walk) * (m.pace < 0.05 ? 1 : smoothing(dt, 7));
    m.pace += (pace - m.pace) * smoothing(dt, 9);

    // Lean into turns, as far as the speed and the tightness of the turn call for.
    const course = controller.yaw + m.heading;
    const bend = Math.atan2(Math.sin(course - m.course), Math.cos(course - m.course));
    m.course = course;
    const bank = dt > 0 ? THREE.MathUtils.clamp((bend / dt) * 0.07 * m.pace * (1 - 0.7 * m.walk), -0.24, 0.24) : 0;
    m.bank += (bank - m.bank) * smoothing(dt, 7);

    if (a.swingAt > m.seenSwingAt) {
      m.seenSwingAt = a.swingAt;
      const special = a.ability ? pickSwing(a.ability, m.lastSwing[a.ability]) : undefined;
      if (a.ability && special) m.lastSwing[a.ability] = special;
      if (special || !stillSwinging(m.swing, now - m.swingAt)) {
        m.swingAt = a.swingAt;
        m.swing = special ?? (m.swings++ % 2 ? 'backhand' : 'forehand');
      }
    }
    const target = p.targetId ? get(p.targetId) : undefined;
    const facingFoe = target?.type === 'enemy' && target.state !== 'dead' && Math.hypot(target.pos.x - x, target.pos.z - z) < 12;
    const windingUp = p.cast?.ability === 'heavySwing';
    const shooting = p.cast?.ability === 'shoot' || p.cast?.ability === 'focusedShot';
    const inCombat = Object.values(gameStore.get()!.entities).some(
      (e) => e.type === 'enemy' && e.targetId === id && e.state !== 'dead' && e.state !== 'reset',
    );
    // Changing over brings out the new one, though not for good.
    const swapped = p.wielding !== m.wielding;
    m.wielding = p.wielding;
    if (swapped || inCombat || windingUp || shooting || now - a.swingAt < 100 || now - a.hitAt < 100 || (facingFoe && !m.facing)) {
      m.fightAt = now;
      m.drawn = true;
      m.byHand = false;
    } else if (controller.sheathePressed) {
      m.drawn = !m.drawn;
      m.byHand = true;
    } else if (facingFoe) {
      m.fightAt = now;
    } else if (!m.byHand && now - m.fightAt > SHEATHE_AFTER) {
      m.drawn = false;
    }
    controller.sheathePressed = false;
    m.facing = facingFoe;
    if (uiStore.get().drawn !== m.drawn) setUi({ drawn: m.drawn });
    m.useBow = p.wielding === 'bow' && !!p.equipment.ranged;
    // A kick leaves the bow where it is.
    const blow = !m.useBow && (now - a.swingAt < 100 || windingUp);
    const shot = shooting || now - a.shotAt < 100;
    // The blade goes away before the bow comes out, unless there is no time for it.
    const sheathing = m.useBow && m.bow === 0 && m.draw > 0 && !shot;
    if (shooting && p.cast!.startedAt !== m.castAt) {
      m.castAt = p.cast!.startedAt;
      m.fetching = m.bow < 0.8;
    }
    const drawing = shooting ? castProgress(p.cast!) : 0;
    const bowOut = m.useBow && m.drawn;
    if (blow) m.bow = 0;
    else if (shooting) m.bow = m.fetching ? Math.max(m.bow, Math.min(1, drawing / FETCH)) : 1;
    else if (now - a.shotAt < 100) m.bow = 1;
    else if (sheathing) m.bow = 0;
    else if (bowOut) m.bow = Math.min(1, m.bow + (dt * 1000) / BOW_OUT_MS);
    else m.bow = Math.max(0, m.bow - (dt * 1000) / BOW_AWAY_MS);
    const aim = !shooting ? null : m.fetching ? Math.max(0, (drawing - FETCH) / (1 - FETCH)) : 0.08 + 0.92 * drawing;
    // A blow can't wait for the draw to finish.
    if (sheathing) m.draw = Math.max(0, m.draw - (dt * 1000) / DRAW_IN_FIGHT_MS);
    else if (m.useBow || m.bow > 0) m.draw = 0;
    else if (blow) m.draw = 1;
    else if (m.drawn) m.draw = Math.min(1, m.draw + (dt * 1000) / (inCombat ? DRAW_IN_FIGHT_MS : DRAW_MS));
    else m.draw = Math.max(0, m.draw - (dt * 1000) / SHEATHE_MS);
    const gather = laboring(p);
    const bandaging = p.cast?.ability === 'bandage';
    const push = opening(p);
    if (gather === 'pick' || bandaging) m.kneltAt = now;
    const beat = gather === 'pick' ? pickBeat(now / 1000) : 0;
    if (beat > m.beat && m.beat) picking();
    m.beat = beat;

    dressHero(rig, {
      equipment: p.equipment,
      arrows: p.quiver > 0,
      upgrades: p.upgrades,
      draw: m.draw,
      bow: m.bow,
      pulled: stringHeld(aim),
      holding: gather === 'fish' ? 'rod' : gather === 'chop' ? 'axe' : gather === 'mine' ? 'pickaxe' : gather === 'forge' || gather === 'build' ? 'hammer' : gather || bandaging || push !== null ? 'nothing' : undefined,
    });
    const float = poseHero(
      rig,
      {
        time: now / 1000,
        pace: m.pace,
        walk: m.walk,
        stride: m.stride,
        heading: m.heading,
        bank: m.bank,
        armed: !!p.equipment.mainHand && m.bow === 0,
        drawn: m.draw > 0.7,
        draw: m.draw,
        atHip: !!p.equipment.ranged,
        hasShield: p.equipment.offHand === 'ironShield',
        shield: p.equipment.offHand === 'ironShield' && m.draw > 0.7 && !gather && !bandaging && push === null,
        gather,
        swings: gather && p.cast ? (Date.now() - p.cast.startedAt) / 1000 / config.player.swingSeconds : 0,
        line: p.cast?.fishing ? { seconds: (Date.now() - p.cast.startedAt) / 1000, bite: p.cast.fishing.bitten } : null,
        bandaging,
        opening: push,
        settingOff: m.settingOff,
        sinceStop: now - m.stoppedAt,
        sinceKnelt: now - m.kneltAt,
        leftAhead: m.leftAhead,
        windUp: windingUp ? castProgress(p.cast!) : null,
        bow: gather || bandaging || push !== null ? 0 : m.bow,
        bowComing: bowOut,
        aim: aim === null ? null : Math.min(1, aim),
        sinceShot: now - a.shotAt,
        bearing: target ? wrapAngle(Math.atan2(target.pos.x - x, target.pos.z - z) - controller.yaw) : 0,
        swing: m.swing,
        sinceSwing: now - m.swingAt,
        sinceHit: now - a.hitAt,
      },
      inner.current,
    );
    poseFace(rig, {
      time: now / 1000,
      dt,
      pace: m.pace,
      drawn: m.draw > 0.7 || m.bow > 0.5,
      busy: !!gather || bandaging || push !== null,
      bearing: facingFoe ? wrapAngle(Math.atan2(target.pos.x - x, target.pos.z - z) - controller.yaw) : null,
      windUp: windingUp ? castProgress(p.cast!) : null,
      aim: aim === null ? null : Math.min(1, aim),
      special: m.swing !== 'forehand' && m.swing !== 'backhand',
      sinceSwing: now - m.swingAt,
      sinceHit: now - a.hitAt,
    });
    // Running legs are already smooth, and easing them any more would only make them lag.
    rig.detail(view.distance(g.position.x, g.position.y + 1, g.position.z));
    rig.settle(smoothing(dt, 26 + 50 * Math.min(1, m.pace)));
    groundHero(rig, inner.current, float);
    // The arrow lies between the hand on the string and the hand on the bow.
    arrow.visible = arrowShows(aim) && !gather;
    if (arrow.visible) {
      rig.point('hand_r', STRING_HAND, arrow.position);
      arrow.lookAt(rig.point('hand_l', BOW_HAND, nockTo));
    }
    hang(rig, dt, p.upgrades.includes('lantern'));
    if (flask.current) {
      flask.current.visible = gather === 'brew';
      if (flask.current.visible) flask.current.position.addVectors(rig.point('hand_r', STRING_HAND, nockTo), rig.point('hand_l', BOW_HAND, flask.current.position)).multiplyScalar(0.5);
      flask.current.rotation.y = controller.yaw;
    }
    if (gather === 'fish') rig.point('hand_r', ROD_END, rodTip);
    // The waystone at work: a ring of light opens around the hero, and takes them.
    const leaving = p.cast?.ability === 'waystone' ? castProgress(p.cast) : 0;
    if (glow.current && m.lit !== leaving > 0) {
      m.lit = glow.current.visible = leaving > 0;
      if (!m.lit) setEmissive(rig.root, '#5fd8ff', 0);
    }
    if (glow.current && m.lit) {
      glow.current.scale.setScalar(1.6 - 0.9 * leaving + 0.05 * Math.sin(now / 90));
      (glow.current.material as THREE.MeshBasicMaterial).opacity = Math.min(1, leaving * 3);
      setEmissive(rig.root, '#5fd8ff', leaving * leaving * 0.9);
    }
  });
  return (
    <>
    <primitive object={arrow} />
    <primitive object={lantern} />
      <group ref={flask} visible={false}>
        <FlaskAtWork />
      </group>
    <group ref={group}>
      <primitive object={shadow} />
      <mesh ref={glow} position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false} raycast={() => null}>
        <ringGeometry args={[0.72, 1, 48]} />
        <meshBasicMaterial color="#8fe8ff" transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <group ref={inner}>
        <primitive object={rig.root} />
      </group>
    </group>
    </>
  );
}

// --------------------------------------------------------------------------
// Enemies

/** Points of light on a bone: where, how big, and what color. */
interface Sparks {
  at: [number, number, number][];
  size: number;
  color: string;
}
interface Creature {
  /** Whose body it has, if not one of its own. */
  model?: string;
  /** Returns how high up its thread begins, for one that hangs from it. */
  pose: (r: Rig, m: Motion, body: THREE.Object3D) => void | number | null;
  /** Meters per stride at a speed. */
  /** Points on the soles of its feet, for those whose clips were made for another build. */
  soles: [string, THREE.Vector3][] | null;
  /** Its deaths are clips, which end with it on the ground beside where it stood. */
  falls?: boolean;
  /** How long it takes to come to rest when it dies, if longer than most (ms). */
  fallsMs?: number;
  /** The ground shakes as it walks. */
  heavy?: boolean;
  /** How brightly its own fire burns, where 1 is as it was made. */
  glow?: (m: Motion) => number;
  /** How tightly its bones follow the pose: high for quick feet, low for weight. */
  settle: number;
  stride: (speed: number) => number;
  /** A simple unseen shape that takes the clicks: center height, then width, height and depth. */
  hit: { y: number; size: [number, number, number] };
  /** How many times life size to draw it. */
  scale?: number;
  /** How high the loot sparkle floats over the corpse. */
  sparkle: number;
  /** Eyes that can be seen where nothing else can. */
  eyes?: Sparks;
  /** What else of it catches some light where there is none, on and off. */
  glints?: Sparks & { bone: string };
  /** It can be seen through, until a light is on it and it can be hurt. */
  ghost?: boolean;
}
/** Puts points of light on a bone, which neither light nor mist makes any difference to. */
function sparksOn(body: THREE.Object3D, name: string, { at, size, color }: Sparks) {
  const all = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 8, 6), new THREE.MeshBasicMaterial({ color, fog: false, toneMapped: false }), at.length);
  at.forEach((p, i) => all.setMatrixAt(i, new THREE.Matrix4().makeTranslation(...p)));
  all.frustumCulled = false;
  all.raycast = () => {};
  const bone = body.getObjectByName(name)!;
  bone.visible = true;
  for (let o = bone.parent; o && o !== body; o = o.parent) o.visible = true;
  bone.add(all);
  return all;
}
/** How much of a ghost there is to see. */
const FAINT = 0.42;
/** Makes a body one that can be seen through, and returns what sets how far. Its own depth goes down first, or its insides would show. */
function ghostly(rig: Rig) {
  const skins = rig.meshes.map((m) => {
    const look = m.material as THREE.Material;
    look.transparent = true;
    const first = new THREE.SkinnedMesh(m.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true }));
    first.bind(m.skeleton, m.bindMatrix);
    first.frustumCulled = false;
    first.raycast = () => {};
    // It has the lighter version in it too, and only one of them is to be drawn.
    first.onBeforeRender = m.onBeforeRender;
    first.renderOrder = 1;
    m.renderOrder = 2;
    m.parent!.add(first);
    return { m, look, first };
  });
  return (there: number) => {
    for (const { m, look, first } of skins) {
      look.opacity = there;
      first.visible = m.visible && there < 0.99;
    }
  };
}
/** Where the chain crosses the wraith's chest. */
const CHAIN: Sparks['at'] = [[0.2, 0.27, 0.2], [0.09, 0.19, 0.25], [0, 0.138, 0.26], [-0.1, 0.2, 0.25], [-0.21, 0.28, 0.2], [0.11, 0.0, 0.25], [-0.12, 0.01, 0.25], [0.19, -0.11, 0.21], [-0.19, -0.12, 0.21]];
const ZOMBIE_EYES: NonNullable<Creature['eyes']> = { at: [[0.035, 0.1, 0.1], [-0.035, 0.1, 0.1]], size: 0.014, color: '#d8e86a' };
/** A brute is a goblin that never stopped growing. */
const BRUTE = 1.5;
const SPIDER: Creature = { model: 'spider', pose: poseSpider, stride: spiderStride, soles: null, settle: 70, hit: { y: 0.6, size: [1.9, 1.2, 2] }, sparkle: 1.1 };
const CREATURES: Record<EnemyType, Creature> = {
  wolf: { pose: poseWolf, stride: wolfStride, soles: null, settle: 140, hit: { y: 0.75, size: [0.7, 1.3, 2.2] }, sparkle: 1.1 },
  ogre: { pose: poseOgre, stride: () => OGRE_STRIDE, soles: OGRE_SOLES, falls: true, heavy: true, settle: 22, hit: { y: 2.05, size: [3, 4.1, 2.2] }, sparkle: 2.4 },
  goblin: { pose: poseGoblin, stride: goblinStride, soles: GOBLIN_SOLES, falls: true, settle: 40, hit: { y: 0.65, size: [0.9, 1.35, 0.9] }, sparkle: 0.9 },
  goblinArcher: { pose: poseArcher, stride: goblinStride, soles: GOBLIN_SOLES, falls: true, settle: 40, hit: { y: 0.65, size: [0.9, 1.35, 0.9] }, sparkle: 0.9 },
  brute: { pose: poseGoblin, scale: BRUTE, stride: (speed) => goblinStride(speed / BRUTE) * BRUTE, soles: BRUTE_SOLES, falls: true, settle: 26, hit: { y: 0.95, size: [1.3, 1.95, 1.3] }, sparkle: 1.2 },
  spider: SPIDER,
  woodSpider: SPIDER,
  zombie: { pose: poseZombie, stride: () => ZOMBIE_STRIDE, soles: null, falls: true, settle: 25, hit: { y: 0.9, size: [0.9, 1.8, 0.9] }, sparkle: 0.9, eyes: ZOMBIE_EYES },
  wraith: { pose: poseWraith, stride: () => 3, soles: null, glow: wraithGlow, fallsMs: WRAITH_FALLS_MS, settle: 16, hit: { y: 1.35, size: [1.2, 2.5, 1] }, sparkle: 1, ghost: true, eyes: { at: [[0.036, 0.083, 0.15], [-0.036, 0.083, 0.15]], size: 0.015, color: '#a8ecff' }, glints: { bone: 'chest', at: CHAIN, size: 0.013, color: '#7fd4f5' } },
  flamingSkeleton: { pose: poseSkeleton, stride: skeletonStride, soles: SKELETON_SOLES, falls: true, settle: 30, hit: { y: 1, size: [0.9, 2, 0.9] }, sparkle: 0.9 },
  magmaGolem: { pose: poseGolem, stride: () => GOLEM_STRIDE, soles: GOLEM_SOLES, falls: true, fallsMs: GOLEM_FALLS_MS, heavy: true, glow: golemGlow, settle: 22, hit: { y: 2.05, size: [2.8, 4.1, 2] }, sparkle: 2 },
};
/** Blows struck with both fists at once. */
const BOTH_FISTS = new Set<string | null>(['earthshatter', 'eruption']);

const TELEGRAPH_LIFT = 0.1;

/**
 * A special's danger area: a cone in front of the one casting it, or a circle around them,
 * with the same range and angle the core uses for the hit. It is built from rings so it
 * can drape over the terrain instead of sinking into rises.
 */
function Telegraph({ sp, radius, name, color = '#ff3a20' }: { sp: EnemySpecialConfig; radius: number; name: string; color?: string }) {
  const cfgRange = sp.range;
  const mesh = useRef<THREE.Mesh>(null);
  const geo = useMemo(
    () =>
      // Centered on -Y: laid flat by rotateX(-PI/2), -Y becomes +Z, the way the ogre faces.
      // Radius matches the hit check: range from the ogre's edge plus the player's radius.
      new THREE.RingGeometry(
        0.05,
        cfgRange + radius + config.player.radius,
        // Fine enough to follow the ground, however big it is
        Math.max(32, Math.round(sp.coneDegrees / 5)),
        Math.max(8, Math.round(cfgRange * 1.5)),
        -Math.PI / 2 - (sp.coneDegrees * Math.PI) / 360,
        (sp.coneDegrees * Math.PI) / 180,
      ),
    [cfgRange, radius, sp.coneDegrees],
  );
  // How high the ground is under each point at full size, and where that was measured. Asking takes long enough
  // to feel on a phone, and whoever is casting stands still.
  const ground = useRef({ x: NaN, z: NaN, yaw: NaN, up: new Float32Array(0) });
  useFrame(() => {
    const m = mesh.current;
    if (!m || !m.visible) return;
    const { position } = geo.attributes;
    const across = geo.parameters.thetaSegments + 1;
    const [inner, outer] = [geo.parameters.innerRadius, geo.parameters.outerRadius];
    const rings = geo.parameters.phiSegments;
    const caster = m.parent!.parent!;
    const { x, y, z } = caster.position;
    const yaw = caster.rotation.y;
    const g = ground.current;
    if (!(Math.hypot(x - g.x, z - g.z) < 0.02 && Math.abs(yaw - g.yaw) < 0.01)) {
      const up = g.up.length ? g.up : new Float32Array(position.count);
      const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
      for (let i = 0; i < position.count; i++) {
        // Laid flat, the shape's own -Y is ahead.
        const [right, ahead] = [position.getX(i), -position.getY(i)];
        up[i] = world.heightAt(x + right * cos + ahead * sin, z - right * sin + ahead * cos) + TELEGRAPH_LIFT - y;
      }
      ground.current = { x, z, yaw, up };
    }
    // One that is still growing reaches only so far along each spoke.
    const { up } = ground.current;
    const size = m.scale.x;
    for (let i = 0; i < position.count; i++) {
      const spoke = i % across;
      const at = Math.max(0, ((inner + ((outer - inner) * Math.floor(i / across)) / rings) * size - inner) / (outer - inner)) * rings;
      const ring = Math.min(rings - 1, Math.floor(at));
      const near = up[ring * across + spoke];
      position.setZ(i, near + (up[(ring + 1) * across + spoke] - near) * (at - ring));
    }
    position.needsUpdate = true;
  });
  return (
    <mesh ref={mesh} geometry={geo} rotation={[-Math.PI / 2, 0, 0]} name={name} visible={false} renderOrder={2} frustumCulled={false}>
      <meshBasicMaterial
        color={color}
        // The same color however bright the place is
        toneMapped={false}
        transparent
        opacity={0.35}
        depthWrite={false}
        side={THREE.DoubleSide}
        forceSinglePass
        polygonOffset
        polygonOffsetFactor={-2}
        userData={{ fixed: true }}
      />
    </mesh>
  );
}

/** Where a spider's thread ends, up in the dark. */
const ROOF = 7;

/** A body is down by then, and what is on it can be marked. */
const FALLS_MS = 1500;
/** How long a hit's red glow takes to fade. */
const HIT_GLOW_MS = 220;

/** How far a creature's limbs and weapons may stick out of its hit box (meters). */
const REACH = 1.5;
/** The sun's shadows reach no further than this from the player (meters). */
const SHADOWS_END = 70;

function EnemyModel({ id }: { id: string }) {
  const group = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const initial = get(id) as EnemyEntity;
  const thread = useRef<THREE.Mesh>(null);
  const hitBox = useRef<THREE.Mesh>(null);
  const parts = useRef(new Map<string, THREE.Object3D | undefined>());
  const kind = CREATURES[initial.enemyType];
  // Some of the crypt's dead never lay down.
  const stands = /[13]$/.test(id);
  const { radius, attackRange, riseSeconds = 0, specials = [] } = config.enemies.types[initial.enemyType];
  const pos = useRef(new THREE.Vector3(initial.pos.x, h(initial.pos.x, initial.pos.z), initial.pos.z));
  const yaw = useRef(initial.yaw);
  const rig = useRig(`creatures/${kind.model ?? initial.enemyType}.glb`);
  const shadow = useMemo(contactShadow, []);
  const eyes = useMemo(() => (kind.eyes ? sparksOn(rig.root, 'head', kind.eyes) : null), [rig, kind]);
  const glints = useMemo(() => (kind.glints ? sparksOn(rig.root, kind.glints.bone, kind.glints) : null), [rig, kind]);
  const thin = useMemo(() => (kind.ghost ? ghostly(rig) : null), [rig, kind]);
  // What the pose needs to remember between frames
  const track = useRef({
    speed: 0,
    stride: 0,
    turning: 0,
    trail: new Trail(),
    swingAt: -1e9,
    swings: 0,
    offset: Math.abs(initial.pos.x * 7.3 + initial.pos.z * 3.1) % 20,
    roseAt: initial.state === 'idle' && riseSeconds > 0 ? null : (-1e9 as number | null),
    diedAt: initial.state === 'dead' ? -1e9 : null as number | null,
    felled: false,
    noticedAt: -1e9,
    calm: initial.state === 'idle',
    /** How long it has lain without getting up, in seconds, and how high that puts it. */
    lain: 0,
    lies: 0,
    cast: null as string | null,
    slamAt: -1e9,
    slam: null as string | null,
    /** How much of it is there, from 0 to 1, for one that can be seen through. */
    there: 0,
    /** What its own fire adds to its glow, or takes from it. */
    burns: 0,
  });
  useFrame((_, dt) => {
    const g = group.current;
    const e = get(id);
    if (!g || !e || e.type !== 'enemy') return;
    const m = track.current;
    const fromX = pos.current.x;
    const fromZ = pos.current.z;
    // Snap after respawns or big jumps instead of sliding across the map.
    const jumped = Math.hypot(pos.current.x - e.pos.x, pos.current.z - e.pos.z) > 8;
    if (jumped) {
      pos.current.set(e.pos.x, 0, e.pos.z);
      m.trail.clear();
    }
    m.trail.add(gameStore.get()!.now, e.pos.x, e.pos.z);
    const at = m.trail.at(Date.now() - sinceFrame());
    // Softens setting off and pulling up, which the core does at once.
    const soft = smoothing(dt, 14);
    pos.current.x += (at.x - pos.current.x) * soft;
    pos.current.z += (at.z - pos.current.z) * soft;
    pos.current.y = h(pos.current.x, pos.current.z);
    let d = e.yaw - yaw.current;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    // Unhurried when nothing is happening.
    const turn = d * smoothing(dt, e.state === 'idle' ? 4 : 10);
    yaw.current += turn;
    if (dt > 0) m.turning += (turn / dt - m.turning) * smoothing(dt, 6);
    g.position.copy(pos.current);
    g.rotation.y = yaw.current;
    overlay.setPosition(id, pos.current.x, pos.current.y, pos.current.z);
    // Lost in the mist: nothing to draw or pose. The camera trails up to 30 m behind the player.
    g.visible = Math.hypot(pos.current.x - controller.pos.x, pos.current.z - controller.pos.z) < MIST_END + 5;
    if (!g.visible) return rig.show(false, false);

    const a = animOf(id);
    const now = performance.now() - sinceFrame();
    const dead = e.state === 'dead';
    const step = jumped ? 0 : Math.hypot(pos.current.x - fromX, pos.current.z - fromZ);
    if (dt > 0) m.speed += (step / dt - m.speed) * smoothing(dt, 8);
    const steps = Math.floor(m.stride * 2);
    m.stride += step / kind.stride(m.speed);
    if (kind.heavy && !dead && Math.floor(m.stride * 2) > steps) heavyStep(e.pos);
    if (a.swingAt > m.swingAt) {
      m.swingAt = a.swingAt;
      m.swings++;
    }
    if (!dead) m.diedAt = null;
    else if (m.diedAt === null) {
      m.diedAt = now;
      m.felled = a.hitBy === heavySwing.name;
    }
    if (m.calm && (e.state === 'chase' || e.state === 'attack')) m.noticedAt = now;
    m.calm = e.state === 'idle';
    // The crypt's dead lie still until someone comes near, and the core holds them still while they get up.
    if (e.state === 'idle' && riseSeconds > 0) m.roseAt = null;
    else m.roseAt ??= now;
    // Those that lie still have them shut.
    if (eyes) eyes.visible = !dead && (stands || e.state !== 'idle' || !riseSeconds);
    const sinceRise = m.roseAt === null ? null : now - m.roseAt;
    const rising = sinceRise !== null && sinceRise < riseSeconds * 1000;
    const reeling = !rising && gameStore.get()!.now < e.staggeredUntil;
    // A cast that ends without a stagger has landed, whether or not it hit anyone.
    if (m.cast && !e.cast && !reeling && !dead && (e.state === 'attack' || e.state === 'chase')) {
      m.slamAt = now;
      m.slam = m.cast;
    }
    m.cast = e.cast?.ability ?? null;
    // The core only says that a blow has landed, so to be seen coming it has to be worked out from when the next is due.
    const foe = e.targetId ? get(e.targetId) : undefined;
    const close = foe?.type === 'player' && Math.hypot(foe.pos.x - e.pos.x, foe.pos.z - e.pos.z) - radius - config.player.radius <= attackRange + (e.state === 'chase' ? 1.2 : 0);
    const untilSwing = close && !e.cast && !reeling && (e.state === 'attack' || e.state === 'chase') ? e.swingReadyAt - Date.now() + sinceFrame() : null;
    // Out of sight it isn't posed, and is in the right pose at once when it comes into view. Its height is last frame's.
    const middle = pos.current.y + kind.hit.y + (inner.current?.position.y ?? 0);
    const size = Math.hypot(...kind.hit.size) / 2 + REACH;
    const { x, z } = pos.current;
    const shaded = Math.hypot(x - controller.pos.x, z - controller.pos.z) < SHADOWS_END && view.seesShadow(x, middle, z, size);
    const drawn = view.sees(x, middle, z, size);
    rig.show(drawn || shaded, shaded);
    rig.detail(view.distance(x, middle, z), kind.hit.size[1]);
    if (thin) {
      const solid = dead || gameStore.get()!.now < e.litUntil;
      m.there += ((solid ? 1 : FAINT) - m.there) * smoothing(dt, solid ? 14 : 3);
      thin(m.there);
    }
    if (glints) {
      glints.visible = !dead || e.loot.length > 0;
      // They catch the light and lose it again, never all at once.
      const look = glints.material as THREE.MeshBasicMaterial;
      look.color.set(kind.glints!.color).multiplyScalar(0.35 + 0.65 * Math.max(0, Math.sin(now / 620 + Math.sin(now / 1700) * 2)));
    }
    if (inner.current && (drawn || shaded)) {
      const motion: Motion = {
        time: now / 1000 + m.offset,
        dt,
        turning: m.turning,
        speed: m.speed,
        stride: m.stride,
        sinceSwing: now - a.swingAt,
        untilSwing,
        swings: m.swings,
        sinceHowl: now - a.howlAt,
        sinceBlock: now - a.blockAt,
        sinceRoar: now - m.noticedAt,
        sinceRise,
        riseTime: riseSeconds * 1000,
        sinceDeath: m.diedAt === null ? null : now - m.diedAt,
        felled: m.felled,
        fighting: e.state === 'chase' || e.state === 'attack',
        fleeing: e.state === 'flee',
        reeling,
        stands,
        cast: e.cast ? { both: BOTH_FISTS.has(e.cast.ability), progress: castProgress(e.cast) } : null,
        sinceSlam: now - m.slamAt,
        bothSlammed: BOTH_FISTS.has(m.slam),
      };
      const spun = kind.pose(rig, motion, inner.current);
      if (kind.glow) m.burns = (kind.glow(motion) - 1) / 4;
      rig.settle(smoothing(dt, dead ? 20 : kind.settle));
      if (thread.current) {
        thread.current.visible = typeof spun === 'number';
        if (typeof spun === 'number') {
          thread.current.position.set(inner.current.position.x, (spun + ROOF) / 2, inner.current.position.z);
          thread.current.scale.y = Math.max(0.01, ROOF - spun);
        }
      }
      // Feet meet the ground, whatever the clip had in mind for longer or shorter legs.
      if (kind.falls && (dead || (riseSeconds > 0 && !stands && (sinceRise === null || rising)))) {
        // On its back and not on its feet, so all of it counts. Once it has come to rest there is nothing new to measure.
        m.lain = rising ? 0 : m.lain + dt;
        const size = kind.scale ?? 1;
        if (m.lain < 4) m.lies = -rig.lowestSkin() * size;
        inner.current.position.y = m.lies + (dead ? inner.current.position.y * size : 0);
        if (dead) inner.current.position.z *= size;
      } else m.lain = 0;
      const flat = !!kind.falls && (dead || (riseSeconds > 0 && !stands && sinceRise === null));
      // The patch under it goes where the body does, and is as long as the body when that lies down. Up on a thread there is none.
      const [wide, tall, deep] = kind.hit.size;
      shadow.visible = !thread.current?.visible;
      shadow.position.set(inner.current.position.x, 0.03, inner.current.position.z);
      shadow.scale.set(wide, 1, (flat ? tall : deep) / 1.3);
      if (kind.falls && hitBox.current) {
        // The box to click lies down with it.
        hitBox.current.rotation.x = flat ? -Math.PI / 2 : 0;
        hitBox.current.position.y = flat ? kind.hit.size[2] / 2 - inner.current.position.y : kind.hit.y;
      }
      if (kind.soles && !dead) inner.current.position.y = Math.max(-rig.lowest(kind.soles) * (kind.scale ?? 1), inner.current.position.y);
    }
    // A faint glow invites a click, so what is already targeted goes without: in a fight the
    // enemy keeps passing under the pointer, and would flicker.
    const player = get(gameStore.get()!.playerId);
    const targeted = player?.type === 'player' && player.targetId === id;
    const hover = uiStore.get().hoverId === id && !targeted;
    const sting = 1 - (now - a.hitAt) / HIT_GLOW_MS;
    const kicked = !dead && e.cast?.interruptible;
    if (kicked) setEmissive(g, '#ffb020', (0.04 + 0.17 * castProgress(e.cast!) + 0.05 * Math.sin(now / 70)) * (kind.heavy ? 1 : 0.4) + m.burns);
    else if (sting > 0 && !dead) setEmissive(g, '#c01408', 0.16 * sting + m.burns);
    else if (hover && !dead) setEmissive(g, '#ffe9c8', 0.045 + m.burns);
    else setEmissive(g, '#000000', m.burns);

    // Looking for one by name goes through every bone, so that is only done once.
    const named = (name: string) => {
      if (!parts.current.has(name)) parts.current.set(name, g.getObjectByName(name));
      return parts.current.get(name);
    };
    const sparkle = named('sparkle');
    if (sparkle) {
      const s = gameStore.get();
      sparkle.visible = dead && (!kind.falls || now - m.diedAt! > (kind.fallsMs ?? FALLS_MS)) && e.loot.length > 0 && e.lootOwnerId === s?.playerId;
      if (sparkle.visible) {
        sparkle.rotation.y = now / 400;
        // Over the body, which may have been thrown some way.
        sparkle.position.z = kind.falls ? (inner.current?.position.z ?? 0) : 0;
        sparkle.position.y = kind.sparkle + Math.sin(now / 300) * 0.12;
      }
    }

    if (specials.length) {
      const c = dead ? null : e.cast;
      const t = c ? castProgress(c) : 0;
      const show = (name: string, visible: boolean, opacity: number, size = 1) => {
        const m = named(name) as THREE.Mesh | undefined;
        if (!m) return;
        m.visible = visible;
        m.scale.set(size, size, 1);
        (m.material as THREE.MeshBasicMaterial).opacity = opacity;
      };
      for (const sp of specials) {
        const on = c?.ability === sp.id;
        // One with a second shape inside it lands when the inner fills the outer.
        if (sp.interruptible) {
          show(sp.id, on, 0.26);
          show(`${sp.id}-fill`, on, 0.3, Math.max(0.02, t));
        } else show(sp.id, on, 0.15 + 0.45 * t);
      }
    }
  });
  return (
    <group ref={group} {...clickable(id, 'target')}>
      <primitive object={shadow} />
      <group ref={inner}>
        <group scale={kind.scale ?? 1}>
          <primitive object={rig.root} />
        </group>
        <mesh ref={hitBox} position={[0, kind.hit.y, 0.1]} visible={false}>
          <boxGeometry args={kind.hit.size} />
        </mesh>
      </group>
      {initial.enemyType === 'spider' && (
        <mesh ref={thread} raycast={() => null}>
          <cylinderGeometry args={[0.012, 0.012, 1, 4]} />
          <meshLambertMaterial color="#c9c7bb" userData={{ fixed: true }} />
        </mesh>
      )}
      <mesh name="sparkle" visible={false} raycast={() => null}>
        <octahedronGeometry args={[0.18, 0]} />
        <meshBasicMaterial color="#ffd54a" toneMapped={false} />
        <mesh raycast={() => null}>
          <sphereGeometry args={[0.38, 12, 8]} />
          <meshBasicMaterial color="#ffcf3a" transparent opacity={0.25} depthWrite={false} toneMapped={false} />
        </mesh>
      </mesh>
      {/* Gold, like the cast bar and the glow, for those that can be kicked */}
      {specials.filter((sp) => !sp.arrowSpeed).map((sp) => (
        <group key={sp.id}>
          <Telegraph name={sp.id} sp={sp} radius={radius} color={sp.interruptible ? '#ffbe1a' : undefined} />
          {sp.interruptible && <Telegraph name={`${sp.id}-fill`} sp={sp} radius={radius} color="#ffbe1a" />}
        </group>
      ))}
    </group>
  );
}

// --------------------------------------------------------------------------
// Gathering nodes

/** A heap of ore. `mined` is what `NodeModel` needs in order to take pieces off it. */
function OreModel({ kind, rot, scale, full, depleted, mined }: { kind: OreKind; rot: number; scale: number; full: RefObject<THREE.Group | null>; depleted: RefObject<THREE.Group | null>; mined: RefObject<Mined | null> }) {
  const gltf = useGltf(`ore/${kind}.glb`);
  const heap = useRef<THREE.Mesh>(null);
  const pieces = useMemo(() => loosePieces(gltf, kind), [gltf, kind]);
  useLayoutEffect(() => {
    let was = 1;
    mined.current = (left) => {
      if (left === was) return;
      was = left;
      pieces.count = Math.ceil(pieces.instanceMatrix.count * left);
      // The heap itself goes down with it.
      full.current?.scale.setY(0.7 + 0.3 * left);
      // What is hot cools as it goes, but never quite while there is any left.
      const lit = !!(pieces.material as THREE.Material).userData.lit;
      if (kind === 'ember') pieces.material = heap.current!.material = oreLook(gltf, kind, 0.4 + 0.6 * left, lit);
    };
    return () => {
      mined.current = null;
      pieces.dispose();
    };
  }, [gltf, kind, pieces, mined, full]);
  return (
    <group rotation={[0, rot, 0]} scale={scale}>
      <group ref={full}>
        <mesh ref={heap} geometry={heapOf(gltf)} material={oreLook(gltf, kind, 1)} castShadow receiveShadow />
        <primitive object={pieces} />
      </group>
      <group ref={depleted}>
        <mesh geometry={spentOf(gltf)} material={oreLook(gltf, kind, 0)} castShadow receiveShadow />
      </group>
    </group>
  );
}
/** Shows a heap with so much of its ore left (0 to 1). */
type Mined = (left: number) => void;

function NodeModel({ id }: { id: string }) {
  const node = get(id) as NodeEntity;
  const group = useRef<THREE.Group>(null);
  const full = useRef<THREE.Group>(null);
  const depleted = useRef<THREE.Group>(null);
  const mined = useRef<Mined>(null);
  const { x, z } = node.pos;
  const ore = oreIn(node.nodeType);
  const y = h(x, z);
  const rot = nodeTurn(x, z);
  /** The last blow: when, and from where. */
  const struck = useRef({ at: -1e9, dx: 0, dz: 0 });
  useEffect(
    () =>
      onGameEvent((e) => {
        if (e.type !== 'blow' || e.targetId !== id) return;
        const k = struck.current;
        const far = Math.hypot(x - controller.pos.x, z - controller.pos.z) || 1;
        Object.assign(k, { at: performance.now(), dx: (x - controller.pos.x) / far, dz: (z - controller.pos.z) / far });
        const done = gameStore.get()?.struck[id] ?? 1;
        mined.current?.(e.left / (e.left + done));
      }),
    [id, x, z],
  );
  useEffect(() => overlay.setPosition(id, x, y, z), [id, x, y, z]);
  const lit = useRef(false);
  const shaded = useRef(true);
  // It only moves when it is struck. How many times it has been put in place since: frames won't do, as none are drawn while loading.
  const settled = useRef(0);
  useLayoutEffect(() => {
    if (group.current) holdStill(group.current, () => settled.current++ > 3);
  }, []);
  useFrame(() => {
    const n = get(id);
    if (!n || n.type !== 'node') return;
    const ready = !n.readyAt;
    const k = struck.current;
    // It shudders under each blow, away from whoever is hitting it.
    const since = (performance.now() - k.at) / 1000;
    const jolt = since < 0.6 ? Math.exp(-since * 7) * Math.cos(since * 38) * (node.nodeType === 'tree' ? 0.05 : 0.03) : 0;
    group.current?.rotation.set(k.dz * jolt, 0, -k.dx * jolt);
    if (jolt) settled.current = 0;
    if (!ready) mined.current?.(1);
    if (full.current) full.current.visible = ready;
    if (depleted.current) depleted.current.visible = !ready;
    // Young pines are many, and most of their shadows fall where nobody is looking.
    const shades = Math.hypot(x - controller.pos.x, z - controller.pos.z) < SHADED && view.seesShadow(x, y + 2, z, 4);
    if (shades !== shaded.current && full.current && node.nodeType === 'tree') {
      shaded.current = shades;
      full.current.traverse((o) => void (o.castShadow = shades));
    }
    const glows = uiStore.get().hoverId === id && ready;
    if (group.current && glows !== lit.current) light(group.current, (lit.current = glows));
  });
  return (
    <group ref={group} position={[x, y, z]} {...clickable(id, 'interact')}>
      {node.nodeType === 'tree' && (
        <>
          {/* Young pines (tier 1) are the only trees you can fell: small, full, and a fresher green than the old forest. */}
          <group ref={full} rotation={[0, rot, 0]}>
            <ForestModel name="young_pine" sway={0.002} />
          </group>
          <group ref={depleted} rotation={[0, rot, 0]}>
            <ForestModel name="young_stump" />
          </group>
        </>
      )}
      {ore && (
        <OreModel
          kind={ore}
          rot={rot}
          scale={(node.nodeType === 'rock' ? 1.05 : 1.45) * (0.85 + 0.3 * Math.abs(rot / (Math.PI * 2)))}
          full={full}
          depleted={depleted}
          mined={mined}
        />
      )}
      {node.nodeType === 'herb' && (
        <>
          {/* Unseen: a small plant is fiddly to click by its leaves alone. */}
          <mesh position={[0, 0.45, 0]} visible={false}>
            <cylinderGeometry args={[0.5, 0.5, 0.9, 8]} />
          </mesh>
          <group ref={full} rotation={[0, rot, 0]} scale={0.95 + 0.25 * Math.abs(rot / (Math.PI * 2))}>
            <ForestModel name="silverleaf" sway={0.05} />
          </group>
          <group ref={depleted} rotation={[0, rot, 0]}>
            <ForestModel name="silverleaf_cut" />
          </group>
        </>
      )}
      {(node.nodeType === 'redcap' || node.nodeType === 'glowcap') && (
        <>
          <mesh position={[0, 0.3, 0]} visible={false}>
            <cylinderGeometry args={[0.55, 0.55, 0.7, 8]} />
          </mesh>
          {node.nodeType === 'glowcap' ? (
            <Glowcaps id={id} rot={rot} full={full} depleted={depleted} />
          ) : (
            <>
              <group ref={full} rotation={[0, rot, 0]}>
                <ForestModel name="redcap" />
              </group>
              <group ref={depleted} rotation={[0, rot, 0]}>
                <ForestModel name="redcap_cut" />
              </group>
            </>
          )}
        </>
      )}
    </group>
  );
}

// --------------------------------------------------------------------------
// Dropped bags

function BagModel({ id }: { id: string }) {
  const bag = get(id)!;
  const glint = useRef<THREE.Mesh>(null);
  const { x, z } = bag.pos;
  const y = h(x, z);
  useEffect(() => overlay.setPosition(id, x, y, z), [id, x, y, z]);
  useFrame(({ clock }) => {
    if (!glint.current) return;
    // A faint glint you only notice up close: the map says about where.
    const d = Math.hypot(controller.pos.x - x, controller.pos.z - z);
    const m = glint.current.material as THREE.MeshBasicMaterial;
    m.opacity = Math.max(0, 1 - d / 22) * (0.35 + 0.2 * Math.sin(clock.elapsedTime * 3));
  });
  return (
    <group position={[x, y, z]} {...clickable(id, 'interact')}>
      <mesh position={[0, 0.3, 0]} rotation={[0, 0.6, 0.15]} castShadow>
        <boxGeometry args={[0.7, 0.55, 0.45]} />
        <meshLambertMaterial color="#7a4e2a" />
      </mesh>
      <mesh position={[0, 0.6, 0]} rotation={[0, 0.6, 0.15]}>
        <boxGeometry args={[0.72, 0.12, 0.47]} />
        <meshLambertMaterial color="#5a3820" />
      </mesh>
      <mesh ref={glint} position={[0, 2.5, 0]}>
        <cylinderGeometry args={[0.08, 0.3, 5, 8, 1, true]} />
        <meshBasicMaterial color="#ffe7a0" transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} forceSinglePass />
      </mesh>
    </group>
  );
}

// --------------------------------------------------------------------------
// Target and hover rings

function TargetRing() {
  const ring = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    const s = gameStore.get();
    const p = s && (s.entities[s.playerId] as Entity | undefined);
    const r = ring.current;
    if (!r || !s || !p || p.type !== 'player') return;
    const t = p.targetId ? s.entities[p.targetId] : undefined;
    const at = t && overlay.positions.get(t.id);
    r.visible = !!at;
    if (!t || !at) return;
    const size = t.type === 'enemy' ? config.enemies.types[t.enemyType].radius + 0.4 : 1.2;
    r.position.set(at.x, at.y + 0.08, at.z);
    r.scale.setScalar(size * (1 + Math.sin(clock.elapsedTime * 4) * 0.04));
    mat.current?.color.set(t.type === 'enemy' ? '#ff4a3a' : '#ffd84a');
  });
  return (
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
      <ringGeometry args={[0.85, 1, 40]} />
      <meshBasicMaterial ref={mat} color="#ff4a3a" transparent opacity={0.85} depthWrite={false} />
    </mesh>
  );
}

export function Entities() {
  const players = useEntityIds('player');
  const enemies = useEntityIds('enemy');
  const nodes = useEntityIds('node');
  const bags = useEntityIds('bag');
  // Nobody can get to those on the volcano before the gate goes there.
  const gate = useGame((s) => s.flags.volcanoOpen);
  const me = gameStore.get()?.playerId;
  return (
    <group>
      <group name="hero">
        {players.filter((id) => id === me).map((id) => (
          <PlayerModel key={id} id={id} />
        ))}
      </group>
      {enemies.map((id) => (
        <EnemyModel key={id} id={id} />
      ))}
      {nodes.filter((id) => gate || world.zoneAt(get(id)!.pos) === 'thornwood').map((id) => (
        <NodeModel key={id} id={id} />
      ))}
      {bags.map((id) => (
        <BagModel key={id} id={id} />
      ))}
      <Arrows />
      <TargetRing />
    </group>
  );
}
