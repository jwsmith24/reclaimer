// Three volcanic mines to walk around in, with the game's own hero, camp and gate. See README.md.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Rig } from '../../src/client/scene/creatures';
import { poseFace } from '../../src/client/scene/face';
import { dressHero, groundHero, heroStrides, poseHero, type HeroMotion } from '../../src/client/scene/hero';
import { weathered } from '../../src/client/scene/surfaces';
import { LANDS, lavaY, onPath, WARDED, type Kit, type Land, type Ore, type Place } from './lands';
import { boulder, lava, lavaMaterial, mergeGeometries, random, rockMaterial, sky, sparks, apart } from './rock';
import { MODELS } from './models';

const { clamp, smoothstep: smooth } = THREE.MathUtils;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** As in the game: src/config/player.json. */
const RUN = 5.5;
const SPRINT = 1.5;
const SWING = 0.8;
const REACH = 3.4;
/** The steepest that can be walked, as height over distance. */
const STEEP = 1.15;
/** Swings to empty a vein. */
const TOUGH: Record<Ore, number> = { iron: 3, darkIron: 4, ember: 5 };
const ORES: Record<Ore, { name: string; color: number; glow: number }> = {
  iron: { name: 'Iron ore', color: 0x7a4a34, glow: 0x000000 },
  darkIron: { name: 'Dark iron', color: 0x46527a, glow: 0x0a1430 },
  ember: { name: 'Ember ore', color: 0xff8a30, glow: 0xff4a08 },
};

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);
const view = new THREE.PerspectiveCamera(60, 1, 0.1, 420);
const touch = matchMedia('(pointer: coarse)').matches;
/** Pixels drawn for each on the screen. Goes down by itself where drawing is slow. */
let sharp = Math.min(devicePixelRatio, touch ? 1.5 : 2);

function fit() {
  renderer.setPixelRatio(sharp);
  renderer.setSize(innerWidth, innerHeight);
  view.aspect = innerWidth / innerHeight;
  view.fov = innerWidth < innerHeight ? 75 : 60;
  view.updateProjectionMatrix();
}
addEventListener('resize', fit);
fit();

// ---------------------------------------------------------------------------
// Loading

// Pictures inside a model load by address this way, which a page that may not fetch from itself still allows.
(globalThis as { createImageBitmap?: unknown }).createImageBitmap = undefined;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const models = new Map<string, THREE.Object3D>();
let stone: THREE.Texture;

const plain = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
plain.onBeforeCompile = weathered;

async function load() {
  const all = MODELS.filter((m) => m.endsWith('.glb'));
  let done = 0;
  await Promise.all(
    all.map(async (m) => {
      models.set(m, (await loader.loadAsync(`models/${m}`)).scene);
      $('wait').textContent = `Heating up the rock… ${++done} of ${all.length}`;
    }),
  );
  stone = await new THREE.TextureLoader().loadAsync('models/forest/stone.webp');
  stone.wrapS = stone.wrapT = THREE.RepeatWrapping;
  stone.colorSpace = THREE.SRGBColorSpace;
  stone.anisotropy = 4;
}

function model(path: string) {
  const m = models.get(path)!.clone();
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = plain;
    mesh.castShadow = mesh.receiveShadow = true;
  });
  return m;
}

// ---------------------------------------------------------------------------
// Where we are

interface Node {
  x: number;
  z: number;
  ore: Ore;
  left: number;
  full: THREE.Object3D;
}
let land: Land;
let scene: THREE.Scene;
/** What has been done on this trip: veins emptied and camps put up, land by land, what is carried, and doors opened. */
const trip = { left: new Map<Land, number[]>(), camped: new Set<Land>(), ward: false, opened: false };
/** The last place with a camp, to wake up in. */
let homeLand: Land = LANDS[0];
let prize: THREE.Object3D | null = null;
let nodes: Node[] = [];
let camp: { parts: THREE.Object3D[]; out: number | null; fire: THREE.PointLight; bottle: THREE.Object3D; at: Place } | null = null;
let sun: THREE.DirectionalLight;
/** From over the camera's shoulder, or the hero would be a black shape against the fire. */
let fill: THREE.DirectionalLight;
let near: THREE.PointLight;
let air: THREE.Points;
let rig: Rig;
const inner = new THREE.Group();
const hero = new THREE.Group().add(inner);

const me = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, stride: 0, bank: 0, health: 1, heat: 0, mining: null as Node | null, since: 0, swings: 0, hitAt: -1e9, burned: 0 };
const cam = { yaw: 0, pitch: 0.35, dist: 9 };
const bag: Record<Ore, number> = { iron: 0, darkIron: 0, ember: 0 };
let now = 0;

/** Where something stands that is laid out around a place, `x` to its left and `z` ahead. */
const around = (p: Place, x: number, z: number) => ({ x: p.x + Math.cos(p.yaw) * x + Math.sin(p.yaw) * z, z: p.z - Math.sin(p.yaw) * x + Math.cos(p.yaw) * z });

function vein(kit: Kit, { x, z, ore }: { x: number; z: number; ore: Ore }, i: number, rock: THREE.Material): Node {
  const rand = random(500 + i);
  const g = new THREE.Group();
  const base = new THREE.Mesh(boulder(700 + (i % 5), 2), rock);
  base.scale.set(1.25, 1.35, 1.1);
  const { color, glow } = ORES[ore];
  const lumps = Array.from({ length: 11 }, (_, k) => {
    // Pale points for ember ore, and blunt lumps for the irons
    const shape = ore === 'ember' ? new THREE.ConeGeometry(0.12, 0.62, 5) : new THREE.IcosahedronGeometry(0.2, 0);
    const [a, up] = [(k / 11) * Math.PI * 2 + rand(), 0.25 + rand() * 1.1];
    const s = 0.7 + rand() * 0.8;
    const out = new THREE.Vector3(Math.sin(a), up * 0.8, Math.cos(a)).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), out);
    return apart(shape).applyMatrix4(new THREE.Matrix4().compose(out.multiply(new THREE.Vector3(0.95, 0.98, 0.82)), turn, new THREE.Vector3(s, s, s)));
  });
  const all = mergeGeometries(lumps)!;
  all.computeVertexNormals();
  const full = new THREE.Mesh(all, new THREE.MeshLambertMaterial({ color, emissive: glow, emissiveIntensity: ore === 'ember' ? 0.9 : 0.7, flatShading: true }));
  g.add(base, full);
  g.traverse((o) => (o.castShadow = o.receiveShadow = true));
  g.position.set(x, land.height(x, z) - 0.05, z);
  g.rotation.y = rand() * 6;
  kit.scene.add(g);
  land.solid.push({ x, z, r: 1.15 });
  const left = trip.left.get(land)?.[i] ?? TOUGH[ore];
  full.visible = left > 0;
  return { x, z, ore, left, full };
}

/** What comes out of the bottle: the model, how far left of the fire, how far behind it, and which way it is turned. */
const CAMP: [string, number, number, number, number][] = [
  ['campfire', 0, 0, 0, 0],
  ['forge', 7.2, -2.4, -Math.PI / 2, 1.9],
  ['workbench', -7, -2.2, Math.PI / 2, 1.6],
  ['chest', 1.5, -7, -0.1, 0.8],
  ['map_table', -2.6, -7.2, 0.12, 1],
  ['tent', 5.4, -7.4, -0.5, 1.8],
  ['crate', -6.2, -6.4, 0.9, 0.8],
];

/** The gate's veil, simply: the game has a better one. */
const veil = new THREE.ShaderMaterial({
  transparent: true,
  side: THREE.DoubleSide,
  uniforms: { uTime: lava.time },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `varying vec2 vUv; uniform float uTime;
    void main() {
      vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
      float a = atan(p.y, p.x) + 2.4 / (r + 0.3) + uTime * 0.6;
      float s = 0.5 + 0.5 * sin(a * 3.0 + sin(a * 5.0 - uTime) * 0.8);
      gl_FragColor = vec4(mix(vec3(0.01, 0.05, 0.12), vec3(0.15, 0.7, 0.85), s * smoothstep(0.0, 0.8, r)) + vec3(0.4, 0.9, 1.0) * smoothstep(0.82, 1.0, r), 0.95);
      #include <colorspace_fragment>
    }`,
});

/** How each land was before anything was built in it. */
const bare = new Map(LANDS.map((l) => [l, l.solid.length]));

/** Forgets the trip and starts another. */
function begin(next: Land) {
  trip.left.clear();
  trip.camped.clear();
  Object.assign(trip, { ward: false, opened: false });
  Object.assign(bag, { iron: 0, darkIron: 0, ember: 0 });
  Object.assign(me, { health: 1, heat: 0, hitAt: -1e9 });
  now = 0;
  nodes = [];
  homeLand = next.home ? next : LANDS[0];
  enter(next);
}

/** Goes to a land, by its gate or one of its doors, as it was left. */
function enter(next: Land, door = 0) {
  if (nodes.length) trip.left.set(land, nodes.map((n) => n.left));
  scene?.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || hero.getObjectById(o.id) || (m.material as THREE.Material) === plain) return;
    m.geometry.dispose();
  });
  land = next;
  land.solid.length = bare.get(land)!;
  lavaY.length = 0;
  scene = new THREE.Scene();
  const [haze, thick] = land.haze;
  scene.fog = new THREE.FogExp2(haze, thick);
  scene.add(sky(land.fire, new THREE.Color(haze)));
  const { above, below, belowColor } = land.light;
  // The ground lights what stands on it here, as much as the sky does.
  scene.add(new THREE.HemisphereLight(0x8a8490, belowColor, below));
  sun = new THREE.DirectionalLight(0xe2cabb, above);
  sun.castShadow = true;
  sun.shadow.mapSize.set(touch ? 1024 : 2048, touch ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 110 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  fill = new THREE.DirectionalLight(0xaab4c8, 0.75);
  near = new THREE.PointLight(0xff6a24, 0, 16, 1.6);
  air = sparks(touch ? 260 : 480, 0.45);
  scene.add(sun, sun.target, fill, fill.target, near, air, hero);

  const kit: Kit = { scene, stone, model };
  land.build(kit);
  const rock = rockMaterial(stone, { flat: true });
  nodes = land.veins.map((v, i) => vein(kit, v, i, rock));
  camp = land.home && pitch(land.home);
  prize = land.prize && !trip.ward ? ward(land.prize) : null;

  me.mining = null;
  const d = land.doors[door];
  if (land.home && !door && !arriving) {
    const { gate } = land.home;
    const start = around(gate, 0, 7);
    arrive(start.x, start.z, gate.yaw);
  } else {
    const start = around(d, 0, 3.6);
    arrive(start.x, start.z, d.yaw);
  }
  say(land.about, 7);
  for (const b of $('lands').children) b.setAttribute('aria-pressed', String(b.textContent === land.name));
  $('hot').hidden = !land.doors.length;
  if (location.hash.slice(1) !== slug(land)) history.replaceState(null, '', `#${slug(land)}`);
  count();
}
/** Coming through a door rather than the gate. */
let arriving = false;

/** The gate, and the camp in its bottle or out of it. */
function pitch({ gate: at, camp: fireAt }: { gate: Place; camp: Place }) {
  const gate = model('outpost/gate.glb');
  gate.position.set(at.x, land.height(at.x, at.z), at.z);
  gate.rotation.y = at.yaw;
  const swirl = new THREE.Mesh(new THREE.CircleGeometry(1.86, 40), veil);
  swirl.position.y = 1.5;
  gate.add(swirl);
  const shine = new THREE.PointLight(0x58c8e0, 14, 12, 1.5);
  shine.position.set(0, 1.6, 1.2);
  gate.add(shine);
  scene.add(gate);
  for (const s of [-2.3, 2.3]) land.solid.push({ ...around(at, s, 0), r: 0.9 });

  const parts = CAMP.map(([name, x, z, yaw]) => {
    const m = model(`outpost/${name}.glb`);
    const p = around(fireAt, x, z);
    m.position.set(p.x, land.height(p.x, p.z), p.z);
    m.rotation.y = fireAt.yaw + yaw;
    m.scale.setScalar(0.001);
    m.visible = false;
    scene.add(m);
    return m;
  });
  const fire = new THREE.PointLight(0xffa04a, 0, 20, 1.5);
  fire.position.set(fireAt.x, land.height(fireAt.x, fireAt.z) + 1.3, fireAt.z);
  const coals = new THREE.Mesh(new THREE.CircleGeometry(0.42, 12).rotateX(-Math.PI / 2), lavaMaterial({ crust: 0.1 }));
  coals.position.y = 0.16;
  parts[0].add(coals);
  // A corked bottle where the fire will be
  const bottle = model('shop/bottle.glb');
  bottle.position.copy(fire.position);
  bottle.position.y -= 1.28;
  bottle.scale.setScalar(1.6);
  scene.add(bottle, fire);
  packed = -1e9;
  return { at: fireAt, parts, out: trip.camped.has(land) ? now - 60 : null, fire, bottle };
}

/** The only cold thing in here: a shard of ice that never melts. */
function ward(p: Place) {
  const g = new THREE.Group();
  const ice = new THREE.MeshLambertMaterial({ color: 0x9fdcf0, emissive: 0x2a8fb8, emissiveIntensity: 0.9, flatShading: true });
  for (const [x, y, s, lean] of [[0, 0.42, 1, 0.08], [0.16, 0.22, 0.55, -0.5], [-0.15, 0.2, 0.5, 0.55]]) {
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.2 * s, 0).scale(0.8, 2.2, 0.8), ice);
    shard.position.set(x, y, 0);
    shard.rotation.z = lean;
    g.add(shard);
  }
  const light = new THREE.PointLight(0x6cc8f0, 26, 16, 1.6);
  light.position.y = 0.9;
  g.add(light);
  g.position.set(p.x, land.height(p.x, p.z) + 1.25, p.z);
  scene.add(g);
  return g;
}

/** The screen goes dark, `then` happens behind it, and it comes back. */
let dark = 0;
function through(then: () => void) {
  if (dark) return;
  dark = 1;
  $('dark').style.opacity = '1';
  const go = () => {
    then();
    dark = 0;
    $('dark').style.opacity = '0';
  };
  if (stepping) go();
  else setTimeout(go, 380);
}
/** Run by a script, a moment at a time. */
const stepping = import.meta.env.DEV && location.search === '?still';

function wake() {
  through(() => {
    if (land !== homeLand) enter(homeLand);
    const { camp } = homeLand.home!;
    const at = around(camp, 0, 3.4);
    Object.assign(me, { health: 1, heat: 0, hitAt: -1e9 });
    arrive(at.x, at.z, camp.yaw);
    say('You wake by the fire. In the game, this is where a trip goes wrong.', 6);
  });
}
const slug = (l: Land) => l.name.toLowerCase().replaceAll(' ', '-');

function arrive(x: number, z: number, yaw: number) {
  Object.assign(me, { x, z, y: land.height(x, z), yaw, speed: 0, mining: null });
  Object.assign(cam, { yaw, pitch: 0.24, dist: 6 });
}

// ---------------------------------------------------------------------------
// What it says on the screen

let sayUntil = 0;
function say(text: string, seconds = 4) {
  $('say').textContent = text;
  $('say').style.opacity = '1';
  sayUntil = performance.now() + seconds * 1000;
}
function count() {
  $('bag').textContent = (Object.keys(bag) as Ore[]).filter((o) => bag[o]).map((o) => `${ORES[o].name} ${bag[o]}`).concat(trip.ward ? ['Frost Ward'] : []).join('\n');
}

// ---------------------------------------------------------------------------
// Keys, mouse and fingers

const keys = new Set<string>();
let wantsAct = false;
addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey) return;
  keys.add(e.code);
  if (e.code === 'KeyE') wantsAct = true;
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
$('act').addEventListener('click', () => (wantsAct = true));

const stick = { id: -1, x: 0, y: 0, fromX: 0, fromY: 0 };
const fingers = new Map<number, { x: number; y: number }>();
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  if (e.pointerType !== 'mouse' && stick.id < 0 && e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.4) {
    Object.assign(stick, { id: e.pointerId, x: 0, y: 0, fromX: e.clientX, fromY: e.clientY });
  } else fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId === stick.id) {
    const [dx, dy] = [(e.clientX - stick.fromX) / 48, (e.clientY - stick.fromY) / 48];
    const k = Math.max(1, Math.hypot(dx, dy));
    Object.assign(stick, { x: dx / k, y: dy / k });
    ($('stick').firstElementChild as HTMLElement).style.transform = `translate(${stick.x * 34}px, ${stick.y * 34}px)`;
    return;
  }
  const f = fingers.get(e.pointerId);
  if (!f) return;
  if (fingers.size === 2) {
    const other = [...fingers].find(([id]) => id !== e.pointerId)![1];
    const [was, is] = [Math.hypot(f.x - other.x, f.y - other.y), Math.hypot(e.clientX - other.x, e.clientY - other.y)];
    zoom(was / Math.max(1, is));
  } else {
    const k = e.pointerType === 'mouse' ? 0.005 : 0.007;
    cam.yaw -= (e.clientX - f.x) * k;
    cam.pitch = clamp(cam.pitch + (e.clientY - f.y) * k, -0.3, 1.3);
  }
  Object.assign(f, { x: e.clientX, y: e.clientY });
});
const up = (e: PointerEvent) => {
  fingers.delete(e.pointerId);
  if (e.pointerId !== stick.id) return;
  Object.assign(stick, { id: -1, x: 0, y: 0 });
  ($('stick').firstElementChild as HTMLElement).style.transform = '';
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
const zoom = (k: number) => (cam.dist = clamp(cam.dist * k, 3, 24));
canvas.addEventListener('wheel', (e) => (e.preventDefault(), zoom(1 + Math.sign(e.deltaY) * 0.1)), { passive: false });

// ---------------------------------------------------------------------------
// Each moment

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Moves as far as the ground allows, along a wall or an edge if not straight on. */
function step(dx: number, dz: number) {
  const free = (x: number, z: number) => {
    const y = land.height(x, z);
    const far = Math.hypot(x - me.x, z - me.z);
    if (Math.abs(y - me.y) > Math.max(0.35, far * STEEP)) return false;
    // A step further on as well, or one could stand halfway into a wall
    const [ax, az] = [x + ((x - me.x) / (far || 1)) * 0.45, z + ((z - me.z) / (far || 1)) * 0.45];
    const ahead = land.height(ax, az) - y;
    if (ahead > 0.95 || ahead < -2.2) return false;
    return !land.solid.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 0.4 && Math.hypot(s.x - x, s.z - z) < Math.hypot(s.x - me.x, s.z - me.z));
  };
  const long = Math.hypot(dx, dz);
  const a = Math.atan2(dx, dz);
  for (const aside of [0, 0.35, -0.35, 0.75, -0.75, 1.2, -1.2]) {
    const k = Math.cos(aside) * long;
    const [x, z] = [me.x + Math.sin(a + aside) * k, me.z + Math.cos(a + aside) * k];
    if (!free(x, z)) continue;
    me.x = x;
    me.z = z;
    return k;
  }
  return 0;
}

const close = (x: number, z: number, d = REACH) => Math.hypot(me.x - x, me.z - z) < d;

function act(): [string, () => void] | null {
  if (me.mining) return null;
  if (dark) return null;
  if (camp && camp.out === null && close(camp.at.x, camp.at.z, 9)) return ['Pull the cork', () => ((camp!.out = now), trip.camped.add(land), say('Your camp is up. The fire cools and heals you.'))];
  if (prize && close(prize.position.x, prize.position.z, 3.6)) {
    return ['Take the Frost Ward', () => {
      prize!.removeFromParent();
      prize = null;
      trip.ward = true;
      count();
      say('The Frost Ward. Now the heat of the deep barely touches you. A boss would guard this.', 8);
    }];
  }
  const door = land.doors.findIndex((d) => close(d.x, d.z, 4));
  if (door >= 0) {
    const d = land.doors[door];
    if (d.barred && !trip.opened) return ['Try the door', () => say('Barred from the inside.')];
    const back = land.home === null && door === 1;
    return [back && trip.opened ? 'Out to the deep path' : d.verb, () => {
      if (back) trip.opened = true;
      through(() => {
        arriving = true;
        enter(d.to(), d.as);
        arriving = false;
      });
    }];
  }
  const n = nodes.filter((n) => n.left > 0 && close(n.x, n.z)).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
  if (n) return ['Mine', () => Object.assign(me, { mining: n, since: 0, swings: 0 })];
  if (camp && camp.out !== null && now - camp.out > 2.4 && close(camp.at.x, camp.at.z, 5)) return ['Pack up camp', () => ((camp!.out = null), trip.camped.delete(land), (packed = now), say('Back in the bottle.'))];
  return null;
}
let packed = -1e9;

function move(dt: number) {
  const on = (...codes: string[]) => +codes.some((c) => keys.has(c));
  const ahead = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') - stick.y;
  const left = on('KeyA', 'ArrowLeft') - on('KeyD', 'ArrowRight') - stick.x;
  const push = Math.min(1, Math.hypot(ahead, left));
  const going = push > 0.15;
  // On a phone, pushing the stick all the way sprints.
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || (stick.id >= 0 && push > 0.97);
  if (going) me.mining = null;
  const goal = going ? RUN * push * (sprint ? SPRINT : 1) : 0;
  me.speed += (goal - me.speed) * (1 - Math.exp(-dt * 11));
  if (going) {
    const off = wrap(cam.yaw + Math.atan2(left, ahead) - me.yaw);
    me.yaw += off * (1 - Math.exp(-dt * 11));
    me.bank += (clamp(off, -1, 1) * 0.12 - me.bank) * (1 - Math.exp(-dt * 6));
  } else me.bank *= Math.exp(-dt * 8);
  if (me.speed > 0.05) {
    const went = step(Math.sin(me.yaw) * me.speed * dt, Math.cos(me.yaw) * me.speed * dt);
    me.stride += heroStrides(went, me.speed / RUN, 0, 0);
    if (went < me.speed * dt * 0.2) me.speed *= Math.exp(-dt * 12);
  }
  me.y += (land.height(me.x, me.z) - me.y) * (1 - Math.exp(-dt * 18));
}

function suffer(dt: number) {
  const inLava = me.y < land.level(now) - 0.05;
  const burning = inLava || land.burns?.(me.x, me.z, now);
  const atCamp = !!camp && camp.out !== null && close(camp.at.x, camp.at.z, 9);
  const warm = land.heat(me.x, me.y, me.z, now);
  me.heat = clamp(me.heat + (atCamp ? -0.35 : warm > 0 && trip.ward ? warm * WARDED : warm) * dt, 0, 1);
  if (burning || me.heat >= 1) {
    me.health -= dt * (burning ? 0.6 : 0.12);
    if (now - me.hitAt > 0.8) {
      me.hitAt = now;
      say(burning ? 'You’re burning! Get out of it!' : 'Too hot. Get back up!', 2);
    }
  } else if (atCamp || now - me.hitAt > 5) me.health = Math.min(1, me.health + dt * (atCamp ? 0.2 : 0.03));
  if (me.health <= 0) wake();
}

function dig(dt: number) {
  const n = me.mining;
  if (!n) return;
  me.yaw += wrap(Math.atan2(n.x - me.x, n.z - me.z) - me.yaw) * (1 - Math.exp(-dt * 10));
  me.since += dt;
  if (Math.floor(me.since / SWING) <= me.swings) return;
  me.swings++;
  n.left--;
  if (n.left > 0) return;
  n.full.visible = false;
  bag[n.ore] += n.ore === 'iron' ? 3 : 2;
  count();
  say(`${ORES[n.ore].name} +${n.ore === 'iron' ? 3 : 2}`, 2);
  me.mining = null;
}

const EQUIPMENT: Parameters<typeof dressHero>[1]['equipment'] = { mainHand: 'ironBlade', chest: 'ironArmor', head: null, offHand: null, ranged: null, neck: null };
const seen = new THREE.Vector3();

function draw(dt: number) {
  hero.position.set(me.x, me.y, me.z);
  hero.rotation.y = me.yaw;
  const motion: HeroMotion = {
    time: now, pace: me.speed / RUN > 1 ? 1 + (me.speed / RUN - 1) / (SPRINT - 1) : me.speed / RUN, walk: 0, stride: me.stride, heading: 0, bank: me.bank, armed: true, drawn: false, draw: 0, atHip: false, hasShield: false, shield: false,
    gather: me.mining ? 'mine' : null, swings: me.since / SWING, line: null, bandaging: false, windUp: null, settingOff: false, sinceStop: 1e9, sinceKnelt: 1e9, leftAhead: false, opening: null, bow: 0, bowComing: false, aim: null, sinceShot: 1e9, bearing: 0,
    swing: null, sinceSwing: 1e9, sinceHit: (now - me.hitAt) * 1000,
  };
  dressHero(rig, { equipment: EQUIPMENT, arrows: false, upgrades: [], draw: 0, bow: 0, pulled: false, holding: me.mining ? 'pickaxe' : undefined } as Parameters<typeof dressHero>[1]);
  const float = poseHero(rig, motion, inner);
  poseFace(rig, { time: now, dt, pace: motion.pace, drawn: false, busy: !!me.mining, bearing: null, windUp: null, aim: null, special: false, sinceSwing: 1e9, sinceHit: motion.sinceHit });
  rig.settle(1 - Math.exp(-dt * (26 + 50 * Math.min(1, motion.pace))));
  groundHero(rig, inner, float);

  // The camera swings in behind, and stays out of the rock.
  if (me.speed > 1 && !fingers.size) cam.yaw += wrap(me.yaw - cam.yaw) * (1 - Math.exp(-dt * (touch ? 0.9 : 0.5)));
  const eye = me.y + 1.55;
  const [s, c] = [Math.sin(cam.yaw), Math.cos(cam.yaw)];
  let dist = cam.dist;
  for (let d = 1; d <= cam.dist; d += 0.5) {
    const flat = Math.cos(cam.pitch) * d;
    const y = land.height(me.x - s * flat, me.z - c * flat);
    const [x, z, high] = [me.x - s * flat, me.z - c * flat, eye + Math.sin(cam.pitch) * d];
    if (y > high - 0.35 || land.solid.some((o) => o.tall && high < land.height(o.x, o.z) + o.tall + 0.8 && Math.hypot(o.x - x, o.z - z) < o.r + 0.5)) {
      dist = Math.max(1.5, d - 0.6);
      break;
    }
  }
  seen.set(me.x - s * Math.cos(cam.pitch) * dist, eye + Math.sin(cam.pitch) * dist, me.z - c * Math.cos(cam.pitch) * dist);
  view.position.lerp(seen, view.position.distanceTo(seen) > 20 ? 1 : 1 - Math.exp(-dt * 14));
  view.lookAt(me.x, eye + 0.2, me.z);

  fill.target.position.set(me.x, me.y + 1, me.z);
  fill.position.copy(view.position).y += 4;
  sun.target.position.set(me.x, me.y, me.z);
  sun.position.set(me.x + 22, me.y + 40, me.z + 18);
  // The glow of whatever lava is closest to the hero
  const down = me.y - land.level(now);
  near.position.set(me.x, me.y + 0.3, me.z);
  near.intensity = 0;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    for (const r of [3, 6]) if (land.height(me.x + Math.sin(a) * r, me.z + Math.cos(a) * r) < land.level(now)) {
      near.position.x += (Math.sin(a) * r) / 8;
      near.position.z += (Math.cos(a) * r) / 8;
      near.intensity += 1.5 * smooth(9 - down, 0, 7);
    }
  }
  near.intensity *= 0.85 + 0.15 * Math.sin(now * 5) * Math.sin(now * 3.1);

  if (prize) prize.rotation.y = now * 0.4;
  if (!camp) return;
  // Out of the bottle one after the other, and back into it all at once
  const since = camp.out === null ? -1 : now - camp.out;
  camp.parts.forEach((m, i) => {
    const t = since < 0 ? 1 - clamp((now - packed) / 0.6, 0, 1) : clamp((since - i * 0.22) / 0.7, 0, 1);
    const k = since < 0 ? t * t : 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
    m.visible = t > 0.01 && (since >= 0 || packed > 0);
    m.scale.setScalar(Math.max(0.001, k));
  });
  camp.bottle.visible = since < 0;
  camp.fire.intensity = since > 0.3 ? 22 * (0.85 + 0.15 * Math.sin(now * 11) * Math.sin(now * 7.3)) : 0;
}

let last = 0;
const pace = { frames: 0, since: 0, slow: 0 };
let heard: string | null = null;

/** One moment of the game, and a picture of it. */
function tick(dt: number, picture = true) {
  now += dt;
  if (!dark) {
    move(dt);
    dig(dt);
    suffer(dt);
  }
  lava.time.value = now;
  lava.level.value = land.level(now);
  for (const o of lavaY) o.position.y = land.level(now);
  land.frame?.(now);
  const news = land.news?.(now, me.y) ?? null;
  if (news && news !== heard) say(news, 3);
  heard = news;
  const can = act();
  $('act').hidden = !can;
  if (can) {
    if ($('act').textContent !== can[0]) $('act').textContent = can[0];
    if (wantsAct) can[1]();
  }
  wantsAct = false;
  ($('health').firstElementChild as HTMLElement).style.width = `${me.health * 100}%`;
  ($('heat').firstElementChild as HTMLElement).style.width = `${me.heat * 100}%`;
  if (performance.now() > sayUntil) $('say').style.opacity = '0';
  draw(dt);
  (air.material as THREE.ShaderMaterial).uniforms.uSize.value = (innerHeight * sharp) / 640;
  if (picture) renderer.render(scene, view);
}

function loop(ms: number) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (ms - last) / 1000);
  pace.frames++;
  pace.since += (ms - last) / 1000;
  last = ms;
  if (pace.since > 1) {
    const fps = pace.frames / pace.since;
    $('fps').textContent = `${Math.round(fps)} fps, ${Math.round(renderer.info.render.triangles / 1000)}k triangles`;
    // Two slow seconds in a row, and it draws fewer pixels.
    pace.slow = fps < 42 ? pace.slow + 1 : 0;
    if (pace.slow > 1 && sharp > 0.8) {
      sharp = Math.max(0.8, sharp * 0.85);
      pace.slow = 0;
      fit();
    }
    Object.assign(pace, { frames: 0, since: 0 });
  }
  if (dt > 0) tick(dt);
}

async function start() {
  await load();
  rig = new Rig(models.get('hero.glb')!);
  inner.add(rig.root);
  for (const l of LANDS) {
    const b = document.createElement('button');
    b.textContent = l.name;
    b.onclick = () => (begin(l), b.blur());
    $('lands').append(b);
  }
  const wanted = () => LANDS.find((l) => slug(l) === location.hash.slice(1)) ?? LANDS[0];
  addEventListener('hashchange', () => wanted() !== land && begin(wanted()));
  begin(wanted());
  $('wait').hidden = true;
  if (import.meta.env.DEV) Object.assign(window, { mines: { me, cam, keys, trip, begin, act, bag, onPath, nodes: () => nodes, now: () => now, land: () => land, tick, enter, LANDS, camp: () => camp, renderer } });
  if (!(import.meta.env.DEV && location.search === '?still')) requestAnimationFrame((ms) => ((last = ms), loop(ms)));
}
start().catch((e) => ($('wait').textContent = `It didn’t load: ${e.message}`));
