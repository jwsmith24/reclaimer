// What stands in the mage's shop for you to use, and what he gives you over the counter.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { StructureConfig } from '../../core/config';
import { isPlant, type BagEntity, type GameState, type StructureEntity } from '../../core/types';
import { isExplored, useLostPacks } from '../chart';
import { config, gameStore, localPlayer, onGameEvent, useGame, world } from '../store';
import { controller } from '../controller';
import { useGltf } from './assets';
import { clickable, smoothing } from './common';
import { GIFT } from './delivery';
import { Flames } from './Fire';
import { Flask } from './Flask';
import { geometryOf, OwnModel } from './Forest';
import { toolSwing } from './hero';
import { Cutaway, hidden } from './Cutaway';
import { SeeThrough } from './Town';

const Prop = ({ name, ...props }: { name: string } & Omit<React.ComponentProps<typeof OwnModel>, 'path'>) => <OwnModel path={`outpost/${name}.glb`} {...props} />;

/** The fire in the fireplace, which is part of the room, and the pot over it. */
function Hearth({ id, x, z, yaw = 0 }: StructureConfig) {
  const light = useRef<THREE.PointLight>(null);
  const fire = useRef<THREE.Group>(null);
  useFrame(({ clock, camera }) => {
    const t = clock.elapsedTime;
    if (light.current) light.current.intensity = 9 * (1 + Math.sin(t * 13) * 0.07 + Math.sin(t * 7.3) * 0.08);
    if (fire.current) fire.current.visible = !hidden(camera.position, x);
  });
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.75, -0.1]} visible={false} {...clickable(id, 'interact')}>
        <boxGeometry args={[1.8, 1.5, 1]} />
      </mesh>
      <group ref={fire} position={[0, 0.12, -0.2]} scale={[0.68, 0.5, 0.62]}>
        <Flames />
      </group>
      <pointLight ref={light} position={[0, 0.95, 0.75]} color="#ff9440" distance={9} decay={1.5} />
    </group>
  );
}

function Stash({ id, x, z, yaw = 0 }: StructureConfig) {
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]} {...clickable(id, 'interact')}>
      <Prop name="chest" />
    </group>
  );
}

const UP = new THREE.Vector3(0, 1, 0);
const along = new THREE.Vector3();

/** Where the lump of iron is that everything gets beaten out on, in the forge's own axes. */
const ANVIL = new THREE.Vector3(-0.35, 0.95, 0.95);
/** From the end of the haft to its middle, and on to the head, in meters. */
const HAFT = { end: 0.42, head: 0.27 };

/** The mage's hammer hangs about beside the anvil until you forge something, and then comes down between your own blows. */
function RestlessHammer({ yaw = 0, work }: StructureConfig) {
  const hammer = useRef<THREE.Group>(null);
  const { idle, turn, up, away, spin } = useMemo(() => {
    // Across the anvil from whoever is working at it
    const [dx, dz] = [work!.face.x - work!.stand.x, work!.face.z - work!.stand.z];
    const away = new THREE.Vector3(dx * Math.cos(yaw) - dz * Math.sin(yaw), 0, dx * Math.sin(yaw) + dz * Math.cos(yaw)).normalize();
    return { idle: away.clone().multiplyScalar(0.55).add(ANVIL).add(new THREE.Vector3(0, 0.55, 0)), turn: UP.clone().cross(away), up: new THREE.Vector3(), away, spin: new THREE.Quaternion() };
  }, [yaw, work]);
  const [at, facing, basis] = useMemo(() => [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Matrix4()], []);
  useFrame(({ clock }, dt) => {
    const h = hammer.current;
    if (!h) return;
    h.visible = !isOnItsWay('heartwood');
    const t = clock.elapsedTime;
    const cast = localPlayer(gameStore.get()!)!.cast;
    const forging = cast?.blows?.kind === 'forge';
    if (forging) {
      // Half a beat after you. Laid flat it is on the iron, and it swings up on the end of its haft.
      const raised = (1 - toolSwing((Date.now() - cast.startedAt) / 1000 / config.player.swingSeconds + 0.5)) * 1.25;
      along.copy(away).negate().applyAxisAngle(turn, raised);
      up.copy(UP).applyAxisAngle(turn, raised);
      at.copy(away).multiplyScalar(HAFT.end + HAFT.head).add(ANVIL).addScaledVector(UP, 0.2).addScaledVector(along, HAFT.end);
      facing.setFromRotationMatrix(basis.makeBasis(up, along, new THREE.Vector3().crossVectors(up, along)));
    } else {
      at.copy(idle).addScaledVector(UP, Math.sin(t * 1.6) * 0.06);
      facing.setFromAxisAngle(UP, t * 0.5).multiply(spin.setFromAxisAngle(turn, Math.sin(t * 1.1) * 0.12));
    }
    const soon = smoothing(dt, forging ? 26 : 4);
    h.position.lerp(at, soon);
    h.quaternion.slerp(facing, soon);
  });
  return (
    <group ref={hammer} position={idle}>
      <Prop name="hammer" />
    </group>
  );
}

/** Over its anvil, the hammer, once the mage has given it to you. The coals are lit by the hearth beside it: every lamp costs something. */
function Forge() {
  const helped = useGame((s) => s.flags.orderFilled);
  const coals = useRef<THREE.Mesh>(null);
  useFrame(({ clock, camera }) => {
    const m = coals.current;
    if (!m) return;
    const t = clock.elapsedTime;
    m.visible = !hidden(camera.position, config.zone.structures.find((s) => s.id === 'forge')!.x);
    (m.material as THREE.MeshBasicMaterial).opacity = 0.34 + 0.1 * Math.sin(t * 2.1) * Math.sin(t * 0.9);
  });
  return (
    <>
      <Cutaway path="shop/forge.glb" />
      {helped && <RestlessHammer {...config.zone.structures.find((s) => s.id === 'forge')!} />}
      {/* The glow in the bed of it */}
      <mesh ref={coals} position={[0, 0.88, -0.5]} rotation={[-Math.PI / 2, 0, 0]} scale={[1, 0.62, 1]} raycast={() => {}}>
        <circleGeometry args={[0.5, 18]} />
        <meshBasicMaterial color="#ff5a1c" transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </>
  );
}

/** Hides on one side of it, and the bench itself. */
function Workbench() {
  return (
    <>
      <Prop name="workbench" />
      <group position={[-2.6, 0, 0.5]} rotation={[0, 0.5, 0]}>
        <Prop name="tan_frame" />
        <Prop name="hide_scraped" position={[0, 1.29, 0]} />
      </group>
    </>
  );
}

/** The same bench before it is mended, with two legs gone from under one end. */
function BrokenBench({ id, x, z, yaw = 0 }: StructureConfig) {
  return (
    <group position={[x, 0, z]} {...clickable(id, 'interact')}>
      <BuildMark x={x} z={z} />
      <group rotation={[0, yaw, 0]}>
        <group position={[0, -0.3, 0]} rotation={[0.03, 0, 0.24]}>
          <Prop name="workbench" />
        </group>
      </group>
    </group>
  );
}

/** Bright enough to read as gold by lamplight. */
const GOLD = new THREE.MeshLambertMaterial({ color: '#f0b440', emissive: '#c07a14', emissiveIntensity: 0.6 });

/** A golden hammer over what can be built, always broadside to you, so that it shows from across the room. */
function BuildMark({ x, z }: { x: number; z: number }) {
  const mark = useRef<THREE.Mesh>(null);
  const geometry = geometryOf(useGltf('outpost/hammer.glb'));
  useFrame(({ clock, camera }) => {
    if (!mark.current) return;
    mark.current.position.y = 1.75 + Math.abs(Math.sin(clock.elapsedTime * 2.2)) * 0.16;
    mark.current.rotation.y = Math.atan2(camera.position.x - x, camera.position.z - z);
  });
  return <mesh ref={mark} geometry={geometry} material={GOLD} rotation={[0, 0, -0.45, 'YXZ']} scale={0.8} raycast={() => {}} />;
}

/** Where the forge is to go: chalked out on the boards, with the hammer over it. */
function Plot({ id, x, z, yaw = 0 }: StructureConfig) {
  const [w, d] = [1.9, 2.1];
  return (
    <group position={[x, 0, z]} {...clickable(id, 'interact')}>
      <BuildMark x={x} z={z} />
      <group rotation={[0, yaw, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0.1]} visible={false}>
          <planeGeometry args={[w, d]} />
        </mesh>
        {[[0, -1, w, 0], [0, 1, w, 0], [-1, 0, d, 1], [1, 0, d, 1]].map(([a, b, long, turned], i) => (
          <mesh key={i} position={[(a * w) / 2, 0.012, 0.1 + (b * d) / 2]} rotation={[-Math.PI / 2, 0, turned ? Math.PI / 2 + 0.012 : 0.008]} raycast={() => {}}>
            <planeGeometry args={[long + 0.12, 0.045]} />
            <meshLambertMaterial color="#cfc8b8" transparent opacity={0.75} depthWrite={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** What you have walked so far, drawn as it lies on the table: north to the back. */
function chartTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, texture };
}

function drawChart(canvas: HTMLCanvasElement, map: GameState['map'], packs: BagEntity[]) {
  const g = canvas.getContext('2d')!;
  const { forest: f, areas, nodes } = config.zone;
  const pad = 14;
  const size = canvas.width - 2 * pad;
  const at = (x: number, z: number) => [pad + (1 - (x - f.minX) / (f.maxX - f.minX)) * size, pad + (1 - (z - f.minZ) / (f.maxZ - f.minZ)) * size] as const;
  const known = (p: { x: number; z: number }) => isExplored(map, p.x, p.z);
  g.fillStyle = '#cdb988';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = '#8b7448';
  g.lineWidth = 2;
  g.strokeRect(pad - 5, pad - 5, size + 10, size + 10);
  const [w, d] = [size / map.cols, size / map.rows];
  map.explored.forEach((v, i) => {
    if (!v) return;
    const c = map.cols - 1 - (i % map.cols);
    const r = map.rows - 1 - Math.floor(i / map.cols);
    g.fillStyle = (c + r) % 2 ? '#8f9a5e' : '#96a165';
    g.fillRect(pad + c * w, pad + r * d, w + 0.5, d + 0.5);
  });
  g.fillStyle = '#3d4a22';
  for (const t of world.trees) if (!t.border && known(t)) g.fillRect(at(t.x, t.z)[0] - 1, at(t.x, t.z)[1] - 1, 2, 2);
  g.fillStyle = '#5b5148';
  for (const n of nodes) if (n.type !== 'tree' && !isPlant(n.type) && known(n)) g.fillRect(at(n.x, n.z)[0] - 1.5, at(n.x, n.z)[1] - 1.5, 3, 3);
  g.strokeStyle = '#8d2b1f';
  g.lineWidth = 2.5;
  for (const a of areas.filter(known)) {
    const [x, y] = at(a.x, a.z);
    g.beginPath();
    g.arc(x, y, 4, 0, Math.PI * 2);
    g.stroke();
  }
  // A cross where you fell. Under the ground, that is at its door.
  g.strokeStyle = '#c8321c';
  g.lineWidth = 5;
  for (const { pos } of packs) {
    if (world.zoneAt(pos) !== 'thornwood') continue;
    const below = world.below(pos);
    const on = below ? config.zone[below].door : pos;
    const [x, y] = at(on.x, Math.max(on.z, f.minZ));
    g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(x - 7, y - 7 * s);
      g.lineTo(x + 7, y + 7 * s);
    }
    g.stroke();
  }
}

/** The map of the Reach, which grows as you walk it. */
function MapTable() {
  const known = useGame((s) => s.map.explored.reduce((n, v) => n + v, 0));
  const packs = useLostPacks();
  const { canvas, texture } = useMemo(chartTexture, []);
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => {
    drawChart(canvas, gameStore.get()!.map, packs);
    texture.needsUpdate = true;
    // A new `map` comes with every tick, but only these change it.
  }, [canvas, texture, known, packs]);
  return (
    <>
      <Prop name="map_table" />
      <mesh position={[0, 0.902, 0]} rotation={[-Math.PI / 2, 0, 0.03]} receiveShadow>
        <planeGeometry args={[1.75, 1.4]} />
        <meshLambertMaterial map={texture} />
      </mesh>
    </>
  );
}

/** Each with the box to test for clicks. */
const WORKPLACES: Record<string, { what: () => React.JSX.Element; size: [number, number, number] }> = {
  forge: { what: Forge, size: [1.9, 2.6, 2.1] },
  workbench: { what: Workbench, size: [3.2, 1.2, 1.1] },
  map: { what: MapTable, size: [2.2, 1.2, 1.8] },
};

function Workplace({ id, x, z, yaw = 0 }: StructureConfig) {
  const { what: What, size } = WORKPLACES[id];
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]} {...clickable(id, 'interact')}>
      <SeeThrough size={size}>
        {/* Unseen, but it makes the whole place clickable */}
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
          <planeGeometry args={[size[0], size[2]]} />
        </mesh>
        <What />
      </SeeThrough>
    </group>
  );
}

const USES: Partial<Record<StructureConfig['structure'], (s: StructureConfig) => React.JSX.Element>> = { campfire: Hearth, stash: Stash, shop: Workplace, map: Workplace };

/** Comes up off the floor when it is built, and is simply there from then on. */
function Raised({ s }: { s: StructureConfig }) {
  const unbuilt = useGame((g) => !!(g.entities[s.id] as StructureEntity).unbuilt);
  const group = useRef<THREE.Group>(null);
  const up = useRef(unbuilt ? 0 : 1);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    up.current = unbuilt ? 0 : Math.min(1, up.current + dt * 1.6);
    const t = up.current;
    g.scale.y = t === 1 ? 1 : Math.max(0.001, 1 + 0.12 * Math.sin(t * Math.PI) - (1 - t) ** 3);
  });
  const Use = USES[s.structure]!;
  // It is there all along, unseen, so that nothing stops for new shaders when it goes up.
  return (
    <>
      {unbuilt && (s.build?.repair ? <BrokenBench {...s} /> : <Plot {...s} />)}
      <group ref={group} visible={!unbuilt}>
        <Use {...s} />
      </group>
    </>
  );
}

// --------------------------------------------------------------------------
// What the mage gives you

type Present = 'heartwood' | 'darkIron' | 'redcap' | 'lantern';
let given: { at: number; what: Present } = { at: -1e9, what: 'heartwood' };
onGameEvent((e) => {
  const at = performance.now();
  if (e.type === 'orderFilled') given = { at, what: e.material as Present };
  if (e.type === 'questDone' && e.quest === 'lens') given = { at, what: 'lantern' };
});
/** Whether what he gave for that is still in the air. */
const isOnItsWay = (what: Present) => given.what === what && performance.now() - given.at < GIFT.lands;
const ease = (t: number) => t * t * (3 - 2 * t);

/** One of the hero's own tools (art/hero.py), out of his hands. */
export function Lent({ tool, long }: { tool: 'axe' | 'pickaxe'; long: number }) {
  const hero = useGltf('hero.glb').scene;
  const made = useMemo(() => {
    const from = hero.getObjectByName(tool) as THREE.Mesh;
    const g = from.geometry;
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new THREE.Vector3());
    return { g, material: from.material, middle: g.boundingBox!.getCenter(new THREE.Vector3()).negate(), scale: long / Math.max(size.x, size.y, size.z) };
  }, [hero, tool, long]);
  return (
    <group scale={made.scale}>
      <mesh geometry={made.g} material={made.material} position={made.middle} raycast={() => {}} />
    </group>
  );
}

/** It comes up off the counter, hangs there to be looked at, and goes where it belongs: the hammer to the anvil, and the rest to you. */
function Presents() {
  const { mage } = config.zone.shop;
  const all = useRef<Partial<Record<Present, THREE.Group | null>>>({});
  const lantern = useGltf('gear/lantern.glb').scene;
  const own = useMemo(() => lantern.clone(), [lantern]);
  const anvil = config.zone.structures.find((s) => s.id === 'forge')!.work!.face;
  useFrame(() => {
    const t = performance.now() - given.at;
    for (const [what, g] of Object.entries(all.current)) {
      if (!g) continue;
      g.visible = what === given.what && t < GIFT.lands;
      if (!g.visible) continue;
      const hammer = what === 'heartwood';
      // To one side of him, or it would be in your face
      const from = { x: mage.x - 0.5, z: mage.z - 0.65 };
      const to = hammer ? anvil : controller.pos;
      const up = ease(Math.min(1, t / GIFT.up));
      const going = Math.max(0, (t - GIFT.goes) / (GIFT.lands - GIFT.goes));
      const rise = 1.15 + up * 0.3 + Math.sin(t / 260) * 0.04 * (1 - going);
      const end = hammer ? 1.5 : 1.1;
      g.position.set(from.x + (to.x - from.x) * going, rise + (end - rise) * going * going + Math.sin(going * Math.PI) * (hammer ? 0.9 : 0.3), from.z + (to.z - from.z) * going);
      // Round once to be looked at. The hammer can't wait, and goes end over end.
      g.rotation.y = -Math.PI / 2 + (1 - Math.min(1, t / GIFT.goes)) * -Math.PI * 2;
      g.rotation.x = hammer ? going * Math.PI * 4 : 0;
      g.scale.setScalar((0.3 + 0.4 * up) * (hammer ? 1 + going * 0.3 : 1 - going * 0.8));
    }
  });
  const as = (what: Present) => ({ visible: false, ref: (g: THREE.Group | null) => void (all.current[what] = g) });
  return (
    <>
      <group {...as('heartwood')}>
        <Prop name="hammer" raycast={() => {}} />
      </group>
      <group {...as('redcap')}>
        <Flask scale={2} />
      </group>
      <group {...as('darkIron')}>
        <Prop name="pack" raycast={() => {}} />
      </group>
      <group {...as('lantern')}>
        <primitive object={own} scale={2} />
      </group>
    </>
  );
}

/** The dark under what stands on the boards, which no lamp here throws: how big it is, and where. The last is the hero's. */
const UNDER: [id: string | null, w: number, d: number, side: number, out: number][] = [
  ['stash', 1.5, 1.05, 0, 0],
  ['map', 2.3, 1.8, 0, 0],
  ['workbench', 3.3, 1.2, 0, 0],
  ['forge', 0.95, 0.95, -0.35, 0.95],
  [null, 0.95, 0.95, 0, 0],
];
const DARK = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  vertexShader: `
    varying vec2 vAt;
    void main() {
      vAt = uv * 2.0 - 1.0;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying vec2 vAt;
    void main() {
      vec2 edge = smoothstep(1.0, 0.35, abs(vAt));
      gl_FragColor = vec4(0.0, 0.0, 0.0, 0.55 * edge.x * edge.y * smoothstep(1.3, 0.6, length(vAt)));
    }`,
});
function Under() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const flat = useMemo(() => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  const { at, q, size } = useMemo(() => ({ at: new THREE.Matrix4(), q: new THREE.Quaternion(), size: new THREE.Vector3() }), []);
  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    UNDER.forEach(([id, w, d, side, out], i) => {
      const s = id && config.zone.structures.find((b) => b.id === id)!;
      const { x, z, yaw = 0 } = s || { ...controller.pos, yaw: 0 };
      const gone = id === 'forge' && !!(gameStore.get()!.entities.forge as StructureEntity).unbuilt;
      q.setFromAxisAngle(UP, yaw);
      const pos = new THREE.Vector3(side, 0.014 + i * 0.001, out).applyQuaternion(q);
      m.setMatrixAt(i, at.compose(pos.set(pos.x + x, pos.y, pos.z + z), q, size.set(gone ? 0 : w, 1, d)));
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={mesh} args={[flat, DARK, UNDER.length]} frustumCulled={false} raycast={() => {}} />;
}

export function Furniture() {
  return (
    <>
      <Under />
      {config.zone.structures.map((s) => (
        <Raised key={s.id} s={s} />
      ))}
      <Presents />
    </>
  );
}
