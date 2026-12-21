import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { EnemyEntity, Entity, GearId, NodeEntity, PlayerEntity } from '../../core/types';
import type { EnemySpecialConfig } from '../../core/config';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { config, gameStore, onGameEvent, uiStore, world } from '../store';
import { clickable, COLORS, smoothing, useEntityIds } from './common';
import { cloneRigged, cloneStatic, Model, repaint, useGltf } from './assets';
import { TREE_SCALE } from './Environment';

const h = (x: number, z: number) => world.heightAt(x, z);
const get = (id: string): Entity | undefined => gameStore.get()?.entities[id];

/** Timestamps of recent hits and swings per entity, for simple reactive animation. */
const anim = new Map<string, { hitAt: number; swingAt: number; kicked: boolean }>();
const animOf = (id: string) => {
  let a = anim.get(id);
  if (!a) anim.set(id, (a = { hitAt: -1e9, swingAt: -1e9, kicked: false }));
  return a;
};
onGameEvent((e) => {
  if (e.type === 'damageDealt') {
    animOf(e.targetId).hitAt = performance.now();
    const src = animOf(e.sourceId);
    src.swingAt = performance.now();
    src.kicked = e.ability === config.abilities.abilities.kick.name;
  }
});

function setEmissive(group: THREE.Object3D, color: THREE.ColorRepresentation, intensity: number) {
  group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
    if (m && 'emissive' in m && !m.userData.fixed) {
      m.emissive.set(color);
      m.emissiveIntensity = intensity;
    }
  });
}

// --------------------------------------------------------------------------
// Player

/** KayKit Rogue scale: the model is ~2.4 units tall; this gives a ~1.9 m character. */
const CHAR_SCALE = 0.8;
/** The Rogue's own kit (knives, crossbows, cape) stays hidden: you arrive with only a sword. */
const CHAR_HIDDEN = ['Knife_Offhand', '1H_Crossbow', '2H_Crossbow', 'Knife', 'Throwable', 'Rogue_Cape'];
/** Body parts that take the chest armor's look. */
const TORSO = ['Rogue_Body', 'Rogue_ArmLeft', 'Rogue_ArmRight'];
const HEAD = 'Rogue_Head';
/** The palette's green cloth, and its brown leather (skin is brighter, so it stays out). */
const isCloth = (h: number, s: number) => h > 130 && h < 205 && s > 0.6;
const isLeather = (h: number, s: number, v: number) => h < 30 && s > 0.42 && v < 0.85;
/** Same grays as the wolves. */
const FUR = ['#54575c', '#a6aab0'] as const;
const STEEL = ['#66717e', '#d3dbe4'] as const;
const SWORD_TINT: Record<string, string> = { woodenSword: '#c08a52', ironBlade: '#ffffff' };
/** Combat swings play once over the base loop. The chop clip is not one of them: gathering loops it. */
const KICK = 'Unarmed_Melee_Attack_Kick';
const SWINGS = ['1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Slice_Horizontal'];
/** Offset inside the right hand slot, as the Adventurers rig carries its one-handed weapons. */
const IN_HAND = { y: 0.0333, rotY: Math.PI };

/** A low-poly pickaxe in the KayKit style (the packs have none): ash handle, iron head. */
function makePickaxe(): THREE.Object3D {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#8a5a32', flatShading: true });
  const iron = new THREE.MeshStandardMaterial({ color: '#8d949c', metalness: 0.3, roughness: 0.6, flatShading: true });
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.15, 6), wood);
  handle.position.y = 0.32;
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), iron);
  collar.position.y = 0.86;
  g.add(handle, collar);
  // Two tapered picks curving down from the collar.
  for (const side of [-1, 1]) {
    const pick = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.55, 5), iron);
    pick.position.set(side * 0.3, 0.8, 0);
    pick.rotation.z = -side * (Math.PI / 2 + 0.35);
    g.add(pick);
  }
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

/** A round iron-rimmed shield, built to hang on the left hand slot. */
function makeShield(): THREE.Object3D {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#6b4a2b', flatShading: true });
  const iron = new THREE.MeshStandardMaterial({ color: '#aab4c0', metalness: 0.3, roughness: 0.5, flatShading: true });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.08, 16), wood);
  disc.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 6, 16), iron);
  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 6), iron);
  boss.position.z = 0.05;
  g.add(disc, rim, boss);
  for (const r of [0, Math.PI / 2]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.09, 0.03), iron);
    band.position.z = 0.05;
    band.rotation.z = r;
    g.add(band);
  }
  // Out past the knuckles, so the fist stays behind it.
  g.position.z = 0.2;
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

/** An open-faced iron helmet, sized to sit over the hood on the head bone. */
function makeHelmet(): THREE.Object3D {
  const g = new THREE.Group();
  const iron = new THREE.MeshStandardMaterial({ color: '#b4bec9', metalness: 0.3, roughness: 0.5, flatShading: true, side: THREE.DoubleSide });
  const trim = new THREE.MeshStandardMaterial({ color: '#7d8896', metalness: 0.3, roughness: 0.6, flatShading: true });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.64, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), iron);
  // Sides and back only: the face (+z) stays open.
  const gap = 1.9;
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.6, 0.42, 14, 1, true, gap / 2, Math.PI * 2 - gap), iron);
  skirt.position.y = -0.2;
  const brow = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.05, 6, 20), trim);
  brow.rotation.x = Math.PI / 2;
  const crest = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.05, 6, 12, Math.PI), trim);
  crest.rotation.y = Math.PI / 2;
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.3, 0.06), trim);
  nose.position.set(0, -0.14, 0.64);
  g.add(dome, skirt, brow, crest, nose);
  g.position.y = 0.6;
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

/** Wolf ears for the fur hood. */
function makeEars(): THREE.Object3D {
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: '#8a8d92', flatShading: true });
  const inner = new THREE.MeshStandardMaterial({ color: '#4e5054', flatShading: true });
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 4), fur);
    const dark = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 4), inner);
    dark.position.set(0, -0.03, 0.07);
    ear.add(dark);
    ear.position.set(side * 0.33, 0.98, 0.05);
    ear.rotation.z = -side * 0.3;
    g.add(ear);
  }
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

type HandItem = 'sword' | 'axe' | 'pickaxe' | null;

/** What the right hand holds this frame: the gathering tool while gathering, else the weapon. */
function handItem(p: PlayerEntity): HandItem {
  const c = p.cast;
  if (c?.kind === 'gather') {
    if (c.treeIndex !== undefined) return 'axe';
    const n = c.targetId ? get(c.targetId) : undefined;
    if (n?.type === 'node') return n.nodeType === 'tree' ? 'axe' : n.nodeType === 'herb' ? null : 'pickaxe';
  }
  const w = p.equipment.mainHand;
  return !w ? null : config.items.gear[w].axeTier ? 'axe' : 'sword';
}

/** Picks the looping base animation for this frame. */
function characterLoop(p: PlayerEntity): string {
  const c = p.cast;
  if (c?.kind === 'gather') return c.name.startsWith('Pick') ? 'Interact' : '1H_Melee_Attack_Chop';
  if (c?.ability === 'bandage') return 'Use_Item';
  if (c?.ability === 'heavySwing') return 'Block';
  if (controller.moving) {
    if (controller.moveFwd < 0) return 'Walking_Backwards';
    if (!controller.moveFwd && controller.moveStrafe) return controller.moveStrafe > 0 ? 'Running_Strafe_Right' : 'Running_Strafe_Left';
    return 'Running_A';
  }
  return 'Idle';
}

function PlayerModel({ id }: { id: string }) {
  const group = useRef<THREE.Group>(null);
  const gltf = useGltf('Rogue.glb');
  const swordGltf = useGltf('gear/sword_1handed.gltf');
  const axeGltf = useGltf('gear/axe_1handed.gltf');
  const rig = useMemo(() => {
    const root = cloneRigged(gltf.scene);
    const torso: THREE.MeshStandardMaterial[] = [];
    const heads: THREE.MeshStandardMaterial[] = [];
    let hand: THREE.Object3D | undefined;
    let offHand: THREE.Object3D | undefined;
    let headBone: THREE.Object3D | undefined;
    root.traverse((o) => {
      if (CHAR_HIDDEN.includes(o.name)) o.visible = false;
      // GLTFLoader drops the dot from node names: handslot.r arrives as handslotr.
      if (o.name === 'handslotr' || o.name === 'handslot.r') hand = o;
      if (o.name === 'handslotl' || o.name === 'handslot.l') offHand = o;
      if (o.name === 'head') headBone = o;
      if (o.name === HEAD) heads.push((o as THREE.Mesh).material as THREE.MeshStandardMaterial);
      if (TORSO.includes(o.name)) torso.push((o as THREE.Mesh).material as THREE.MeshStandardMaterial);
    });
    const held: Record<Exclude<HandItem, null>, THREE.Object3D> = {
      sword: cloneStatic(swordGltf.scene),
      axe: cloneStatic(axeGltf.scene),
      pickaxe: makePickaxe(),
    };
    for (const o of Object.values(held)) {
      o.position.set(0, IN_HAND.y, 0);
      o.rotation.set(0, IN_HAND.rotY, 0);
      o.visible = false;
      hand?.add(o);
    }
    // Worn pieces, shown while their gear is equipped.
    const worn: Partial<Record<GearId, THREE.Object3D>> = {
      ironShield: makeShield(),
      ironHelmet: makeHelmet(),
      wolfhideHelmet: makeEars(),
    };
    offHand?.add(worn.ironShield!);
    headBone?.add(worn.ironHelmet!, worn.wolfhideHelmet!);
    const plain = torso[0].map!;
    const looks = {
      plain,
      fur: repaint(plain, isCloth, ...FUR),
      steel: repaint(plain, isCloth, ...STEEL),
      furHood: repaint(plain, isLeather, ...FUR),
    };
    const swordMats: THREE.MeshStandardMaterial[] = [];
    held.sword.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) swordMats.push((o as THREE.Mesh).material as THREE.MeshStandardMaterial);
    });
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map(gltf.animations.map((a) => [a.name, mixer.clipAction(a)]));
    for (const name of [...SWINGS, KICK]) {
      const a = actions.get(name);
      if (a) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
    }
    return { root, held, worn, looks, swordMats, torso, heads, mixer, actions };
  }, [gltf, swordGltf, axeGltf]);
  const current = useRef<THREE.AnimationAction | null>(null);
  const swingSeen = useRef(-1e9);
  const swingUntil = useRef(0);
  const swingIdx = useRef(0);

  const play = (name: string, fade = 0.18) => {
    const next = rig.actions.get(name);
    if (!next || next === current.current) return;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    current.current?.fadeOut(fade);
    current.current = next;
  };

  useFrame((_, dt) => {
    const g = group.current;
    const p = get(id);
    if (!g || !p || p.type !== 'player') return;
    const { x, z } = controller.pos;
    const y = h(x, z);
    g.position.set(x, y, z);
    g.rotation.y = controller.yaw;
    overlay.setPosition(id, x, y, z);

    const { chest, head } = p.equipment;
    for (const m of rig.torso) m.map = chest === 'ironArmor' ? rig.looks.steel : chest === 'wolfhideJerkin' ? rig.looks.fur : rig.looks.plain;
    for (const m of rig.heads) m.map = head === 'wolfhideHelmet' ? rig.looks.furHood : rig.looks.plain;
    const wearing = Object.values(p.equipment);
    for (const [g, o] of Object.entries(rig.worn)) o.visible = wearing.includes(g as GearId);

    const w = p.equipment.mainHand;
    const item = handItem(p);
    for (const [k, o] of Object.entries(rig.held)) o.visible = k === item;
    if (w) for (const m of rig.swordMats) m.color.set(SWORD_TINT[w] ?? '#ffffff');

    // Melee swings play once over the base loop; running keeps the legs going.
    const now = performance.now();
    const swingAt = animOf(id).swingAt;
    if (swingAt > swingSeen.current) {
      swingSeen.current = swingAt;
      const name = animOf(id).kicked ? KICK : SWINGS[swingIdx.current++ % 2];
      const clip = rig.actions.get(name)?.getClip();
      swingUntil.current = now + (clip ? clip.duration * 1000 * 0.85 : 600);
      rig.actions.get(name)?.reset();
      play(name, 0.08);
    } else if (now > swingUntil.current) {
      play(characterLoop(p));
    }
    const a = current.current;
    if (a) a.timeScale = a.getClip().name === 'Running_A' && controller.sprintingNow ? 1.35 : 1;
    rig.mixer.update(Math.min(dt, 0.1));
  });
  return (
    <group ref={group}>
      <primitive object={rig.root} scale={CHAR_SCALE} />
    </group>
  );
}

// --------------------------------------------------------------------------
// Enemies

function WolfBody() {
  return (
    <group>
      <mesh position={[0, 0.75, 0]} castShadow>
        <boxGeometry args={[0.6, 0.6, 1.4]} />
        <meshLambertMaterial color={COLORS.wolf} />
      </mesh>
      <mesh position={[0, 0.95, 0.85]} castShadow>
        <boxGeometry args={[0.45, 0.42, 0.5]} />
        <meshLambertMaterial color="#7c7f84" />
      </mesh>
      <mesh position={[0, 0.85, 1.2]}>
        <boxGeometry args={[0.25, 0.2, 0.3]} />
        <meshLambertMaterial color="#5e6064" />
      </mesh>
      {[-0.13, 0.13].map((x) => (
        <mesh key={x} position={[x, 1.25, 0.8]}>
          <coneGeometry args={[0.08, 0.22, 4]} />
          <meshLambertMaterial color="#6a6d72" />
        </mesh>
      ))}
      {[
        [-0.2, 0.45],
        [0.2, 0.45],
        [-0.2, -0.45],
        [0.2, -0.45],
      ].map(([x, z]) => (
        <mesh key={`${x},${z}`} position={[x, 0.25, z]} castShadow>
          <boxGeometry args={[0.15, 0.5, 0.15]} />
          <meshLambertMaterial color="#6a6d72" />
        </mesh>
      ))}
      <mesh position={[0, 0.85, -0.85]} rotation={[-0.7, 0, 0]}>
        <boxGeometry args={[0.14, 0.14, 0.6]} />
        <meshLambertMaterial color={COLORS.wolf} />
      </mesh>
    </group>
  );
}

type GroupRef = React.RefObject<THREE.Group | null>;

function OgreBody({ arm, offArm }: { arm: GroupRef; offArm: GroupRef }) {
  return (
    <group>
      <mesh position={[0, 1.9, 0]} castShadow>
        <capsuleGeometry args={[1.05, 1.5, 4, 12]} />
        <meshLambertMaterial color={COLORS.ogre} />
      </mesh>
      <mesh position={[0, 3.55, 0.25]} castShadow>
        <sphereGeometry args={[0.55, 12, 10]} />
        <meshLambertMaterial color="#7b8752" />
      </mesh>
      <mesh position={[0, 3.45, 0.72]}>
        <boxGeometry args={[0.5, 0.18, 0.1]} />
        <meshLambertMaterial color="#e8e0c0" />
      </mesh>
      <mesh position={[0, 1.3, 0.1]}>
        <cylinderGeometry args={[1.12, 1.12, 0.5, 12]} />
        <meshLambertMaterial color="#5a4128" />
      </mesh>
      {[-0.5, 0.5].map((x) => (
        <mesh key={x} position={[x, 0.45, 0]} castShadow>
          <cylinderGeometry args={[0.35, 0.4, 0.9, 8]} />
          <meshLambertMaterial color="#5f6a3e" />
        </mesh>
      ))}
      {/* Off arm, raised with the club for Earthshatter */}
      <group ref={offArm} position={[1.25, 2.9, 0]}>
        <mesh position={[0, -0.5, 0]} castShadow>
          <capsuleGeometry args={[0.3, 1, 4, 8]} />
          <meshLambertMaterial color={COLORS.ogre} />
        </mesh>
      </group>
      {/* Club arm, raised during both specials */}
      <group ref={arm} position={[-1.25, 2.9, 0]}>
        <mesh position={[0, -0.6, 0]} castShadow>
          <capsuleGeometry args={[0.3, 1, 4, 8]} />
          <meshLambertMaterial color={COLORS.ogre} />
        </mesh>
        <mesh position={[0, -1.5, 0.7]} rotation={[Math.PI / 2.3, 0, 0]} castShadow>
          <cylinderGeometry args={[0.32, 0.18, 2, 8]} />
          <meshLambertMaterial color="#4f3a24" />
        </mesh>
      </group>
    </group>
  );
}

const TELEGRAPH_LIFT = 0.1;
const tv = new THREE.Vector3();

/**
 * Crushing Blow's danger area: a cone in front of the ogre with the same
 * range and angle the core uses for the hit. It is built from rings so it
 * can drape over the terrain instead of sinking into rises.
 */
function Telegraph({ sp, radius }: { sp: EnemySpecialConfig; radius: number }) {
  const cfgRange = sp.range;
  const mesh = useRef<THREE.Mesh>(null);
  const geo = useMemo(
    () =>
      // Centered on -Y: laid flat by rotateX(-PI/2), -Y becomes +Z, the way the ogre faces.
      // Radius matches the hit check: range from the ogre's edge plus the player's radius.
      new THREE.RingGeometry(
        0.05,
        cfgRange + radius + config.player.radius,
        32,
        8,
        -Math.PI / 2 - (sp.coneDegrees * Math.PI) / 360,
        (sp.coneDegrees * Math.PI) / 180,
      ),
    [cfgRange, radius, sp.coneDegrees],
  );
  useFrame(() => {
    const m = mesh.current;
    if (!m || !m.visible) return;
    // Lift each vertex to the ground under it. Local z is world up after the flat rotation.
    m.updateWorldMatrix(true, false);
    const originY = m.matrixWorld.elements[13];
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      tv.set(pos.getX(i), pos.getY(i), 0).applyMatrix4(m.matrixWorld);
      pos.setZ(i, world.heightAt(tv.x, tv.z) + TELEGRAPH_LIFT - originY);
    }
    pos.needsUpdate = true;
    geo.computeBoundingSphere();
  });
  return (
    <mesh ref={mesh} geometry={geo} rotation={[-Math.PI / 2, 0, 0]} name="telegraph" visible={false} renderOrder={2}>
      <meshBasicMaterial
        color="#ff3a20"
        transparent
        opacity={0.35}
        depthWrite={false}
        side={THREE.DoubleSide}
        polygonOffset
        polygonOffsetFactor={-2}
        userData={{ fixed: true }}
      />
    </mesh>
  );
}

function EnemyModel({ id }: { id: string }) {
  const group = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const arm = useRef<THREE.Group>(null);
  const offArm = useRef<THREE.Group>(null);
  const initial = get(id) as EnemyEntity;
  const isOgre = initial.enemyType === 'ogre';
  const radius = config.enemies.types[initial.enemyType].radius;
  const pos = useRef(new THREE.Vector3(initial.pos.x, h(initial.pos.x, initial.pos.z), initial.pos.z));
  const yaw = useRef(initial.yaw);
  useFrame((_, dt) => {
    const g = group.current;
    const e = get(id);
    if (!g || !e || e.type !== 'enemy') return;
    const k = smoothing(dt, e.state === 'dead' ? 30 : 10);
    // Snap after respawns or big jumps instead of sliding across the map.
    if (Math.hypot(pos.current.x - e.pos.x, pos.current.z - e.pos.z) > 8) pos.current.set(e.pos.x, 0, e.pos.z);
    pos.current.x += (e.pos.x - pos.current.x) * k;
    pos.current.z += (e.pos.z - pos.current.z) * k;
    pos.current.y = h(pos.current.x, pos.current.z);
    let d = e.yaw - yaw.current;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    yaw.current += d * smoothing(dt, 10);
    g.position.copy(pos.current);
    g.rotation.y = yaw.current;
    overlay.setPosition(id, pos.current.x, pos.current.y, pos.current.z);

    const a = animOf(id);
    const now = performance.now();
    const dead = e.state === 'dead';
    if (inner.current) {
      // Interrupted enemies sway while they reel.
      const reeling = gameStore.get()!.now < e.staggeredUntil;
      inner.current.rotation.z = dead ? Math.PI / 2 : reeling ? Math.sin(now / 110) * 0.12 : 0;
      inner.current.position.y = dead ? (isOgre ? 1 : 0.3) : e.moving ? Math.abs(Math.sin(now / 90)) * 0.08 : 0;
      const lunge = now - a.swingAt < 250 && !dead ? Math.sin(((now - a.swingAt) / 250) * Math.PI) * 0.4 : 0;
      inner.current.position.z = lunge;
    }
    const hover = uiStore.get().hoverId === id;
    if (now - a.hitAt < 120 && !dead) setEmissive(g, '#ff2a1a', 0.5);
    else if (hover && !dead) setEmissive(g, '#ffffff', 0.18);
    else setEmissive(g, '#000000', 0);

    const sparkle = g.getObjectByName('sparkle');
    if (sparkle) {
      const s = gameStore.get();
      sparkle.visible = dead && e.loot.length > 0 && e.lootOwnerId === s?.playerId;
      if (sparkle.visible) {
        sparkle.rotation.y = now / 400;
        sparkle.position.y = (isOgre ? 2.4 : 1.1) + Math.sin(now / 300) * 0.12;
      }
    }

    if (isOgre) {
      const tele = g.getObjectByName('telegraph') as THREE.Mesh | undefined;
      const c = e.cast;
      const quake = c?.ability === 'earthshatter';
      if (offArm.current) offArm.current.rotation.x = 0;
      if (c && !dead) {
        const t = Math.min(1, Math.max(0, (Date.now() - c.startedAt) / (c.endsAt - c.startedAt)));
        if (arm.current) arm.current.rotation.x = -2.6 * t;
        if (quake) {
          // Both arms go up and the ogre glows gold, like the cast bar: there is no safe ground, so Kick it.
          if (offArm.current) offArm.current.rotation.x = -2.6 * t;
          if (now - a.hitAt >= 120) setEmissive(g, '#ffb020', 0.15 + 0.5 * t + 0.12 * Math.sin(now / 70));
        }
        if (tele) {
          tele.visible = !quake;
          (tele.material as THREE.MeshBasicMaterial).opacity = 0.15 + 0.45 * t;
        }
      } else {
        if (arm.current) {
          const since = now - a.swingAt;
          arm.current.rotation.x = since < 400 ? -Math.sin((since / 400) * Math.PI) * 1.6 : 0;
        }
        if (tele) tele.visible = false;
      }
    }
  });
  return (
    <group ref={group} {...clickable(id, 'target')}>
      <group ref={inner}>{isOgre ? <OgreBody arm={arm} offArm={offArm} /> : <WolfBody />}</group>
      <mesh name="sparkle" visible={false} raycast={() => null}>
        <octahedronGeometry args={[0.18, 0]} />
        <meshBasicMaterial color="#ffd54a" toneMapped={false} />
        <mesh raycast={() => null}>
          <sphereGeometry args={[0.38, 12, 8]} />
          <meshBasicMaterial color="#ffcf3a" transparent opacity={0.25} depthWrite={false} toneMapped={false} />
        </mesh>
      </mesh>
      {isOgre && <Telegraph sp={config.enemies.types.ogre.specials!.find((s) => s.id === 'crushingBlow')!} radius={radius} />}
    </group>
  );
}

// --------------------------------------------------------------------------
// Gathering nodes

function NodeModel({ id }: { id: string }) {
  const node = get(id) as NodeEntity;
  const group = useRef<THREE.Group>(null);
  const full = useRef<THREE.Group>(null);
  const depleted = useRef<THREE.Group>(null);
  const rocks = useRef<THREE.Group>(null);
  const { x, z } = node.pos;
  const y = h(x, z);
  // Stable per-node variety from the position.
  const rot = ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * Math.PI * 2;
  useEffect(() => overlay.setPosition(id, x, y, z), [id, x, y, z]);
  useLayoutEffect(() => {
    // Drop each ore crystal straight down onto the rock so none float.
    const r = rocks.current;
    const parent = full.current;
    if (!r || !parent) return;
    parent.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    for (const c of parent.children.filter((o) => o.name === 'crystal')) {
      const from = parent.localToWorld(new THREE.Vector3(c.position.x, 10, c.position.z));
      ray.set(from, new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObject(r, true)[0];
      c.position.y = hit ? parent.worldToLocal(hit.point.clone()).y + 0.06 : 0.25;
    }
  }, []);
  useFrame(() => {
    const n = get(id);
    if (!n || n.type !== 'node') return;
    const ready = !n.readyAt;
    if (full.current) full.current.visible = ready;
    if (depleted.current) depleted.current.visible = !ready;
    if (group.current) setEmissive(group.current, '#ffe9a0', uiStore.get().hoverId === id && ready ? 0.1 : 0);
  });
  return (
    <group ref={group} position={[x, y, z]} {...clickable(id, 'interact')}>
      {node.nodeType === 'tree' && (
        <>
          {/* Young pines (tier 1) are the only trees you can fell: smaller and spikier than the old forest. */}
          <group ref={full} rotation={[0, rot, 0]}>
            <Model path="env/tree_single_A.gltf" scale={TREE_SCALE * 0.7} />
          </group>
          <group ref={depleted} rotation={[0, rot, 0]}>
            <Model path="env/tree_single_A_cut.gltf" scale={TREE_SCALE * 0.7} />
          </group>
        </>
      )}
      {(node.nodeType === 'rock' || node.nodeType === 'richOre') && (
        <>
          <group ref={full} scale={(node.nodeType === 'richOre' ? 1.4 : 1) * (0.85 + 0.3 * Math.abs(rot / (Math.PI * 2)))}>
            <group ref={rocks}>
              <Model path="env/rock_single_E.gltf" scale={6.5} rotation={[0, rot, 0]} />
              <Model path="env/rock_single_C.gltf" scale={4.5} position={[0.7, 0, -0.8]} rotation={[0, rot + 1, 0]} />
            </group>
            {/* Ore crystals; their height is snapped onto the rock surface after load. */}
            {/* Bright, chunky ore so a deposit reads apart from plain rock at a distance. */}
            {Array.from({ length: node.nodeType === 'richOre' ? 12 : 9 }, (_, i) => (
              <mesh
                key={i}
                name="crystal"
                position={[Math.sin(i * 2.4 + rot) * (0.3 + (i % 3) * 0.32), 0, Math.cos(i * 2.4 + rot) * (0.3 + (i % 3) * 0.32)]}
                rotation={[i, i * 0.5, 0.4]}
                scale={[1, 1.6, 1]}
                castShadow
              >
                <octahedronGeometry args={[0.3 + (i % 2) * 0.08]} />
                <meshLambertMaterial
                  color={node.nodeType === 'richOre' ? '#ffd65a' : '#f0a050'}
                  emissive={node.nodeType === 'richOre' ? '#a07010' : '#7a3a10'}
                  emissiveIntensity={0.9}
                  userData={{ fixed: true }}
                />
              </mesh>
            ))}
          </group>
          <group ref={depleted}>
            <Model path="env/rock_single_D.gltf" scale={3.4} rotation={[0, rot, 0]} />
          </group>
        </>
      )}
      {node.nodeType === 'herb' && (
        <>
          <group ref={full}>
            {[0, 1, 2, 3, 4].map((i) => (
              <mesh key={i} position={[Math.sin(i * 1.3) * 0.2, 0.3, Math.cos(i * 1.3) * 0.2]} rotation={[0.3 * Math.sin(i), i, 0.3]}>
                <coneGeometry args={[0.12, 0.7, 4]} />
                <meshLambertMaterial color="#7fae6a" />
              </mesh>
            ))}
            {[0, 1, 2].map((i) => (
              <mesh key={i} position={[Math.sin(i * 2.1) * 0.18, 0.7, Math.cos(i * 2.1) * 0.18]}>
                <sphereGeometry args={[0.09, 6, 5]} />
                <meshLambertMaterial color="#e6e8ff" emissive="#6a70a0" userData={{ fixed: true }} />
              </mesh>
            ))}
          </group>
          <group ref={depleted}>
            <mesh position={[0, 0.08, 0]}>
              <coneGeometry args={[0.2, 0.18, 5]} />
              <meshLambertMaterial color="#6a5a3a" />
            </mesh>
          </group>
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
    // A faint glint you only notice up close: rumors stay vague.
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
        <meshBasicMaterial color="#ffe7a0" transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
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
  const me = gameStore.get()?.playerId;
  return (
    <group>
      {players.filter((id) => id === me).map((id) => (
        <PlayerModel key={id} id={id} />
      ))}
      {enemies.map((id) => (
        <EnemyModel key={id} id={id} />
      ))}
      {nodes.map((id) => (
        <NodeModel key={id} id={id} />
      ))}
      {bags.map((id) => (
        <BagModel key={id} id={id} />
      ))}
      <TargetRing />
    </group>
  );
}
