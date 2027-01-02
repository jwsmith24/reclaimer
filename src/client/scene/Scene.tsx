import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Inside as Roofed } from '../../core/types';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { sinceLid, UNPACK } from './Jar';
import { localPlayer, uiStore, useGame, useUi, world } from '../store';
import { Sharpness } from '../sharpness';
import { LitCharges } from './Powder';
import { LairInterior } from './Lair';
import { card } from './creatures';
import { Entities } from './Entities';
import { Environment } from './Environment';
import { SMOKE, Foundry, FOUNDRY_END } from './Foundry';
import { FINEST, holdStill, useFoundryDue, MIST_END, view } from './common';
import { contacts, layContacts } from './contacts';
import { Drizzle, HeroInView, standing } from './Forest';
import { GateOutside } from './Gate';
import { MineDoor, MineInterior } from './Mine';
import { Work } from './Work';
import { Camp } from './Camp';
import { Shop, Tunnel } from './Shop';
import { Terrain } from './Terrain';
import { loadProgress, SceneReady } from './assets';
import { Fishing } from './Fishing';

/**
 * What each kind of place looks like. `exposure` is how much light the camera lets in; mist is mixed in after that,
 * so it stays the same whatever it is. `sun` is the light from above, where there is a sky.
 */
interface Mood {
  mist: string;
  /** Where it begins, and where there is nothing to be seen for it (meters). */
  thick: [number, number];
  sky: [color: string, ground: string, strength: number];
  exposure: number;
  sun?: [color: string, strength: number];
}
/** A break in the overcast: a warm sun over cooler, weaker sky light, so that shapes turn from light to shade, and mist that eats the treeline. */
const FOREST: Mood = { mist: '#87919a', thick: [12, MIST_END], sky: ['#a9c0da', '#4a463a', 2], exposure: 1.6, sun: ['#ffe8c8', 3.6] };
/** Only firelight, and light from no lamp in particular. */
const dark = (strength: number): Mood => ({ mist: '#07080a', thick: [14, 38], sky: ['#b9c6d2', '#4a463a', strength], exposure: 1 });
const MOODS: Record<Inside, Mood> = {
  mine: dark(0.55),
  lair: { ...dark(0.4), thick: [17, 40] },
  shop: dark(1.3),
  // All the light there is comes from below, and some of it back off the vault.
  foundry: { mist: SMOKE, thick: [30, FOUNDRY_END], sky: ['#a08a7c', '#8a4a2c', 3.1], exposure: 1.2, sun: ['#ffb98a', 0.9] },
};
/** The mine or the lair for anybody without the lantern. */
const PITCH_DARK: Mood = { mist: '#010203', thick: [13, 18], sky: ['#8fa3b8', '#101010', 0.05], exposure: 1 };
/** How far past the hero anything can be made out there (meters). */
const TWO_STEPS: [number, number] = [0.8, 4.6];
/** How long the camera takes from your own eyes to behind your back, as a new game begins (seconds). */
const STEPS_BACK = 1.4;
/** Below ground the camera stays this close, or the far walls would be lost in the dark. */
const BELOW_CAM_DIST = 13;
/** And closer still in the shop, which is hardly wider than that. */
const SHOP_CAM_DIST = 7.5;

/** Anywhere but the forest: a place with a roof over it, or the foundry. */
type Inside = Roofed | 'foundry';

/** Which of them the player is in, if any. */
function useInside() {
  const look = (): Inside | null => world.inside(controller.pos) ?? (world.zoneAt(controller.pos) === 'foundry' ? 'foundry' : null);
  const [inside, setInside] = useState(look);
  useFrame(() => {
    const now = look();
    if (now !== inside) setInside(now);
  });
  return inside;
}

/** Runs input and prediction first, then places the orbit camera. */
/** How long the camera takes to come up to the counter (seconds), and where it is then. */
const LEANS_IN = 0.7;
const closer = new THREE.PerspectiveCamera();

function CameraRig() {
  const { camera, scene } = useThree();
  const talk = useRef(0);
  const target = useRef(new THREE.Vector3());
  const place = useRef(new THREE.Vector3());
  const eyes = useRef({ at: 0, pos: new THREE.Vector3(), turn: new THREE.Quaternion() });
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const back = Math.min(1, (performance.now() - controller.steppedBackAt) / (STEPS_BACK * 1000));
    if (back < 1 && eyes.current.at !== controller.steppedBackAt) eyes.current = { at: controller.steppedBackAt, pos: camera.position.clone(), turn: camera.quaternion.clone() };
    controller.update(dt);
    const { x, z } = controller.pos;
    const ground = world.heightAt(x, z);
    target.current.set(x, ground + 1.8, z);
    const cp = Math.cos(controller.camPitch);
    const sp = Math.sin(controller.camPitch);
    const fx = Math.sin(controller.camYaw);
    const fz = Math.cos(controller.camYaw);
    const inside = world.inside(controller.pos);
    let dist = Math.min(inside === 'shop' ? SHOP_CAM_DIST : inside ? BELOW_CAM_DIST : Infinity, controller.camDist);
    const cam = place.current;
    const floor = () => world.heightAt(cam.x, cam.z) + 0.6;
    // Pull the camera in if terrain would block it.
    for (let i = 0; i < 6; i++) {
      cam.set(x - fx * dist * cp, target.current.y + dist * sp, z - fz * dist * cp);
      if (cam.y > floor()) break;
      dist *= 0.8;
    }
    cam.y = Math.max(cam.y, floor());
    camera.position.copy(cam);
    camera.lookAt(target.current);
    if (back < 1) {
      const k = 1 - back * back * (3 - 2 * back);
      camera.position.lerp(eyes.current.pos, k);
      camera.quaternion.slerp(eyes.current.turn, k);
    }
    // Talking to him you see him over the counter, and not yourself.
    const talking = uiStore.get().panel?.kind === 'talk' && inside === 'shop';
    talk.current = THREE.MathUtils.clamp(talk.current + (talking ? dt : -dt) / LEANS_IN, 0, 1);
    if (talk.current > 0 && inside === 'shop') {
      const k = THREE.MathUtils.smoothstep(talk.current, 0, 1);
      const wide = (camera as THREE.PerspectiveCamera).aspect >= 1;
      closer.position.set(wide ? -1.3 : -1.72, 1.62, wide ? 600 : 599.95);
      closer.lookAt(wide ? -1.62 : -1.84, wide ? 1.33 : 1.24, 602.1);
      camera.position.lerp(closer.position, k);
      camera.quaternion.slerp(closer.quaternion, k);
    } else talk.current = 0;
    const me = scene.getObjectByName('hero');
    if (me) me.visible = talk.current < 0.35;
    view.update(camera);
  });
  return null;
}

/** Mist is as thick as it is far from the camera, and in the dark it is how far from the hero that counts. */
function PitchDark() {
  useFrame(({ scene, camera }) => {
    const fog = scene.fog as THREE.Fog | null;
    if (!fog) return;
    const away = Math.hypot(camera.position.x - controller.pos.x, camera.position.y - 1, camera.position.z - controller.pos.z);
    fog.near = away + TWO_STEPS[0];
    fog.far = away + TWO_STEPS[1];
  });
  return null;
}

/** Sun with a shadow frustum that follows the player. */
function Sun({ light: shines }: { light: Mood['sun'] }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const { scene } = useThree();
  useEffect(() => {
    if (light.current) scene.add(light.current.target);
  }, [scene]);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    const { x, z } = controller.pos;
    l.position.set(x + 30, 60, z - 20);
    l.target.position.set(x, 0, z);
  });
  return (
    <directionalLight
      ref={light}
      name="sun"
      visible={!!shines}
      intensity={shines?.[1] ?? 0}
      color={shines?.[0]}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-camera-left={-45}
      shadow-camera-right={45}
      shadow-camera-top={45}
      shadow-camera-bottom={-45}
      shadow-camera-near={1}
      shadow-camera-far={150}
      shadow-bias={-0.0005}
      shadow-normalBias={0.05}
    />
  );
}

/** Lets bodies send their bones to the graphics card before the drawing starts. */
function Card() {
  const { gl } = useThree();
  useLayoutEffect(() => {
    card.send = (t) => gl.initTexture(t);
    return () => void (card.send = null);
  }, [gl]);
  return null;
}

/** The eye opens up under the gray sky. Below, the dark stays dark. */
function Exposure({ much }: { much: number }) {
  const { gl } = useThree();
  useLayoutEffect(() => {
    gl.toneMappingExposure = much;
  }, [gl, much]);
  return null;
}

/** A ring on the ground where a tap has sent the hero. */
function GoalRing() {
  const ring = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const g = controller.goal;
    if (!ring.current) return;
    ring.current.visible = !!g && 'at' in g;
    if (!g || !('at' in g)) return;
    ring.current.position.set(g.at.x, world.heightAt(g.at.x, g.at.z) + 0.08, g.at.z);
    ring.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 6) * 0.12);
  });
  return (
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
      <ringGeometry args={[0.32, 0.42, 32]} />
      <meshBasicMaterial color="#f0d08a" transparent opacity={0.8} depthWrite={false} />
    </mesh>
  );
}

/** Held upright a phone sees very little to the sides, so its view is opened up. */
function Lens() {
  const { camera, size } = useThree();
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    camera.fov = size.width < size.height ? 75 : 60;
    camera.updateProjectionMatrix();
  }, [camera, size]);
  return null;
}

/** Keeps the picture as sharp as this machine can manage. */
function Focus() {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  const sharpness = useMemo(() => new Sharpness(FINEST), []);
  useFrame(({ viewport, setDpr }, dt) => {
    // Loading is slow for reasons of its own, and a page in the background gets no frames at all.
    if (done && focus.adapts && dt < 1) sharpness.frame(dt * 1000);
    // The canvas goes back to where it began whenever its size changes.
    if (viewport.dpr !== sharpness.ratio) setDpr(sharpness.ratio);
  });
  return null;
}
/** Pictures of the game are taken as sharp as can be, however long that takes (tools/studio.ts). */
export const focus = { adapts: true };
if (import.meta.env.DEV) Object.assign((window as unknown as { __reclaimer: object }).__reclaimer, { focus, contacts });

function OverlaySync() {
  const { camera, size } = useThree();
  useFrame(() => overlay.update(camera, size.width, size.height));
  return null;
}

/** Darkens the ground under everything that stands on it, once it is all in place. */
function Contacts() {
  const { scene } = useThree();
  // A game can begin anywhere, and the foundry's ground doesn't show them.
  const due = useGame((s) => s.flags.campUp && world.zoneAt(localPlayer(s)!.pos) !== 'foundry');
  useEffect(() => {
    if (!due || contacts.version) return;
    const wait = setTimeout(() => {
      const trees = world.trees.map((t) => ({ x: t.x, z: t.z, r: 0.75 * t.scale }));
      const nodes = world.zone.nodes.map((n) => ({ x: n.x, z: n.z, r: { tree: 0.3, oldTree: 0.75, heartPine: 0.75, herb: 0.2, redcap: 0.2, glowcap: 0.2, rock: 1.1, richOre: 1.5, oreCart: 1, darkIron: 1.5, ember: 1.5 }[n.type] }));
      const above = scene.getObjectByName('above')!;
      // Out of sight of it, nobody has put anything in its place yet.
      above.updateWorldMatrix(true, true);
      void layContacts(standing(above, ['work']), [...trees, ...nodes], (x, z) => world.heightAt(x, z));
      // Once the last of the camp has come down
    }, Math.max(0, (UNPACK.last + UNPACK.flies - sinceLid()) * 1000 + 100));
    return () => clearTimeout(wait);
  }, [scene, due]);
  return null;
}

/** The scene's groups, by name, for `Prepare`. */
const PARTS = ['sun', 'above', 'camp', 'fishing', 'gate', 'rain', 'lair', 'mine', 'foundry', 'shop', 'entities'];

/**
 * Compiles what a place indoors needs, lit as it will be there. Shaders depend on how many
 * lights there are, so without this the first step inside would stall while they are built.
 */
function Prepare({ place }: { place: Inside }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    const named = (n: string) => scene.getObjectByName(n)!;
    const parts = PARTS.map(named);
    const shows = place === 'foundry' ? ['sun', 'gate', 'fishing', 'foundry', 'entities'] : [place, 'entities'];
    const compile = (things: THREE.Object3D[]) => {
      const was = parts.map((o) => o.visible);
      for (const o of parts) o.visible = shows.includes(o.name);
      // The lights are counted with the rest of the scene's; compile() would count them twice.
      gl.compile(Object.create(scene, { traverseVisible: { value: () => {} }, traverse: { value: (see: (o: THREE.Object3D) => void) => things.forEach(see) } }), camera, scene);
      parts.forEach((o, i) => (o.visible = was[i]));
    };
    const things: THREE.Object3D[] = [];
    for (const o of shows.map(named)) o.traverse((x) => void ((x as THREE.Mesh).material && things.push(x)));
    // The rest are made ready behind the title. This one is while you play, so it takes its time: a few at once, and no more until those are done.
    if (place !== 'foundry') return compile(things);
    let next = 0;
    let frame = 0;
    const some = () => {
      const made = gl.info.programs!;
      if (made.every((p) => (p as unknown as { isReady(): boolean }).isReady())) {
        const before = made.length;
        const until = performance.now() + 3;
        while (next < things.length && made.length < before + 2 && performance.now() < until) compile(things.slice(next, (next += 4)));
      }
      if (next < things.length) frame = requestAnimationFrame(some);
    };
    some();
    return () => cancelAnimationFrame(frame);
  }, [gl, scene, camera, place]);
  return null;
}

/** A part of the world. While it is out of sight nobody works out where the things in it are. */
function Place({ name, visible, children }: { name: string; visible: boolean; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    const g = group.current!;
    holdStill(g, () => !g.visible);
  }, []);
  return (
    <group ref={group} name={name} visible={visible}>
      {children}
    </group>
  );
}

/** Places away from the forest load once everything else has, since getting to them takes a while. */
function Elsewhere({ below }: { below: Inside | null }) {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  const gate = useFoundryDue();
  return PLACES.map(([place, Rooms]) => (
    <Place key={place} name={place} visible={below === place}>
      {done && (gate || place !== 'foundry') && (
        <Suspense fallback={null}>
          <Rooms shown={below === place} />
          <Prepare place={place} />
        </Suspense>
      )}
    </Place>
  ));
}
const PLACES = [
  ['lair', LairInterior],
  ['mine', MineInterior],
  ['foundry', Foundry],
] as const;

export function Scene() {
  const below = useInside();
  // Until you have been taken on, you are looking out of your own eyes.
  const opening = useUi((u) => u.opening !== null);
  const lantern = useGame((s) => !!localPlayer(s)?.upgrades.includes('lantern'));
  const pitch = (below === 'lair' || below === 'mine') && !lantern;
  const { mist, thick, sky, exposure, sun } = pitch ? PITCH_DARK : below ? MOODS[below] : FOREST;
  return (
    <>
      <color attach="background" args={[mist]} />
      <fog attach="fog" args={[mist, ...thick]} />
      <hemisphereLight color={sky[0]} groundColor={sky[1]} intensity={sky[2]} />
      <Exposure much={exposure} />
      <Sun light={sun} />
      <Card />
      <Lens />
      <CameraRig />
      {pitch && <PitchDark />}
      <Focus />
      <GoalRing />
      <Suspense fallback={null}>
        <Place name="above" visible={!below}>
          <Terrain />
          <Environment />
          <MineDoor />
          <group name="work">
            <Work />
          </group>
        </Place>
        <HeroInView />
        <group name="gate" visible={!below || below === 'foundry'}>
          <GateOutside />
        </group>
        <Place name="shop" visible={below === 'shop'}>
          <Shop shown={below === 'shop'} />
          <Prepare place="shop" />
        </Place>
        <group name="camp" visible={!below}>
          <Camp />
        </group>
        {/* There is water in the forest, and lava in the foundry. */}
        <group name="fishing" visible={!below || below === 'foundry'}>
          <Fishing />
        </group>
        <Contacts />
        <Elsewhere below={below} />
        <group name="entities" visible={!(below === 'shop' && opening)}>
          <Entities />
          <LitCharges />
        </group>
        <SceneReady />
      </Suspense>
      <Tunnel />
      <group name="rain" visible={!below}>
        <Drizzle />
      </group>
      <OverlaySync />
    </>
  );
}
