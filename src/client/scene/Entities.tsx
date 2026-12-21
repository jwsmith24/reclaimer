import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { EnemyEntity, Entity, NodeEntity, PlayerEntity } from '../../core/types';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { config, gameStore, onGameEvent, uiStore, world } from '../store';
import { clickable, COLORS, smoothing, useEntityIds } from './common';
import { cloneRigged, Model, useGltf } from './assets';
import { TREE_SCALE } from './Environment';

const h = (x: number, z: number) => world.heightAt(x, z);
const get = (id: string): Entity | undefined => gameStore.get()?.entities[id];

/** Timestamps of recent hits and swings per entity, for simple reactive animation. */
const anim = new Map<string, { hitAt: number; swingAt: number }>();
const animOf = (id: string) => {
  let a = anim.get(id);
  if (!a) anim.set(id, (a = { hitAt: -1e9, swingAt: -1e9 }));
  return a;
};
onGameEvent((e) => {
  if (e.type === 'damageDealt') {
    animOf(e.targetId).hitAt = performance.now();
    animOf(e.sourceId).swingAt = performance.now();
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

/** KayKit Knight scale: the model is ~2.4 units tall; this gives a ~1.9 m character. */
const KNIGHT_SCALE = 0.8;
/** Props baked into the Knight rig that this game never shows. The helmet and cape go too: you start with no armor. */
const KNIGHT_HIDDEN = [
  '1H_Sword_Offhand',
  'Badge_Shield',
  'Rectangle_Shield',
  'Round_Shield',
  'Spike_Shield',
  '2H_Sword',
  'Knight_Helmet',
  'Knight_Cape',
];
/** Body parts that take the chest armor tint. */
const TORSO = ['Knight_Body', 'Knight_ArmLeft', 'Knight_ArmRight'];
const JERKIN_TINT = '#9a9ea6';

/**
 * The Knight's texture is a palette of 128x256 colour cells. Plate steel, the red
 * tabard and gold trim are repainted as undyed linen and leather so the
 * character reads as a settler, not a knight. Each cell keeps its own shading.
 */
const SETTLER_CELLS: { col: number; row: number; to: [number, number, number] }[] = [
  { col: 3, row: 0, to: [196, 172, 132] }, // steel -> linen
  { col: 7, row: 0, to: [190, 166, 126] },
  { col: 2, row: 1, to: [176, 150, 110] },
  { col: 3, row: 1, to: [176, 150, 110] },
  { col: 4, row: 0, to: [112, 82, 54] }, // dark steel -> leather
  { col: 7, row: 1, to: [100, 74, 50] },
  { col: 0, row: 1, to: [120, 112, 70] }, // red -> moss wool
  { col: 2, row: 2, to: [120, 112, 70] },
  { col: 4, row: 1, to: [128, 98, 60] }, // gold trim -> buckles of plain leather
];
let settlerTexture: THREE.Texture | null = null;
function settlerSkin(src: THREE.Texture): THREE.Texture {
  if (settlerTexture) return settlerTexture;
  const img = src.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;
  ctx.drawImage(img, 0, 0);
  const cw = img.width / 8;
  const ch = img.height / 4;
  for (const c of SETTLER_CELLS) {
    const data = ctx.getImageData(c.col * cw, c.row * ch, cw, ch);
    const px = data.data;
    let avg = 0;
    for (let i = 0; i < px.length; i += 4) avg += px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
    avg /= px.length / 4 || 1;
    for (let i = 0; i < px.length; i += 4) {
      const lum = px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
      const k = Math.min(1.5, Math.max(0.45, 0.55 + (0.45 * lum) / (avg || 1)));
      px[i] = Math.min(255, c.to[0] * k);
      px[i + 1] = Math.min(255, c.to[1] * k);
      px[i + 2] = Math.min(255, c.to[2] * k);
    }
    ctx.putImageData(data, c.col * cw, c.row * ch);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = src.flipY;
  t.colorSpace = src.colorSpace;
  t.magFilter = src.magFilter;
  t.minFilter = src.minFilter;
  t.needsUpdate = true;
  settlerTexture = t;
  return t;
}
const SWORD_TINT: Record<string, string> = { woodenSword: '#c08a52', ironBlade: '#ffffff' };
const SWINGS = ['1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Slice_Horizontal', '1H_Melee_Attack_Chop'];

/** Picks the looping base animation for this frame. */
function knightLoop(p: PlayerEntity): string {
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
  const gltf = useGltf('Knight.glb');
  const rig = useMemo(() => {
    const root = cloneRigged(gltf.scene);
    let sword: THREE.Mesh | undefined;
    const torso: THREE.MeshStandardMaterial[] = [];
    root.traverse((o) => {
      if (KNIGHT_HIDDEN.includes(o.name)) o.visible = false;
      if (o.name === '1H_Sword') sword = o as THREE.Mesh;
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!(o as THREE.Mesh).isMesh || !m || o.name === '1H_Sword') return;
      if (m.map) m.map = settlerSkin(m.map);
      if (TORSO.includes(o.name)) torso.push(m);
    });
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map(gltf.animations.map((a) => [a.name, mixer.clipAction(a)]));
    for (const name of SWINGS) {
      const a = actions.get(name);
      if (a) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
    }
    return { root, sword, torso, mixer, actions };
  }, [gltf]);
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

    const tint = p.equipment.chest ? JERKIN_TINT : '#ffffff';
    for (const m of rig.torso) m.color.set(tint);

    const w = p.equipment.mainHand;
    if (rig.sword) {
      rig.sword.visible = !!w;
      if (w) ((rig.sword.material as THREE.MeshStandardMaterial).color as THREE.Color).set(SWORD_TINT[w] ?? '#ffffff');
    }

    // Melee swings play once over the base loop; running keeps the legs going.
    const now = performance.now();
    const swingAt = animOf(id).swingAt;
    if (swingAt > swingSeen.current) {
      swingSeen.current = swingAt;
      const name = SWINGS[swingIdx.current++ % 2];
      const clip = rig.actions.get(name)?.getClip();
      swingUntil.current = now + (clip ? clip.duration * 1000 * 0.85 : 600);
      rig.actions.get(name)?.reset();
      play(name, 0.08);
    } else if (now > swingUntil.current) {
      play(knightLoop(p));
    }
    const a = current.current;
    if (a) a.timeScale = a.getClip().name === 'Running_A' && controller.sprintingNow ? 1.35 : 1;
    rig.mixer.update(Math.min(dt, 0.1));
  });
  return (
    <group ref={group}>
      <primitive object={rig.root} scale={KNIGHT_SCALE} />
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

function OgreBody({ arm }: { arm: React.RefObject<THREE.Group | null> }) {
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
      <mesh position={[1.25, 2.4, 0]} castShadow>
        <capsuleGeometry args={[0.3, 1, 4, 8]} />
        <meshLambertMaterial color={COLORS.ogre} />
      </mesh>
      {/* Club arm, raised during Crushing Blow */}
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
function Telegraph({ cfgRange, radius }: { cfgRange: number; radius: number }) {
  const sp = config.enemies.types.ogre.special!;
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
      inner.current.rotation.z = dead ? Math.PI / 2 : 0;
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
      if (c && !dead) {
        const t = Math.min(1, Math.max(0, (Date.now() - c.startedAt) / (c.endsAt - c.startedAt)));
        if (arm.current) arm.current.rotation.x = -2.6 * t;
        if (tele) {
          tele.visible = true;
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
      <group ref={inner}>{isOgre ? <OgreBody arm={arm} /> : <WolfBody />}</group>
      <mesh name="sparkle" visible={false} raycast={() => null}>
        <octahedronGeometry args={[0.18, 0]} />
        <meshBasicMaterial color="#ffd54a" toneMapped={false} />
        <mesh raycast={() => null}>
          <sphereGeometry args={[0.38, 12, 8]} />
          <meshBasicMaterial color="#ffcf3a" transparent opacity={0.25} depthWrite={false} toneMapped={false} />
        </mesh>
      </mesh>
      {isOgre && <Telegraph cfgRange={config.enemies.types.ogre.special!.range} radius={radius} />}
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
          <group ref={full} scale={node.nodeType === 'richOre' ? 1.4 : 1}>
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
