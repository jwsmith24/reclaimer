// What still runs in the foundry, drawn from where core/machines.ts says each thing is in its round.
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Rect } from '../../core/config';
import { floorOf, roomAt } from '../../core/foundry';
import { beltsAt, channelAt, fightOf, floodAt, furnaceAt, laneOf, middleOf, platesAt, pressAt, stampAt, stampOf, wayOf } from '../../core/machines';
import { config, gameStore } from '../store';
import { useGltfs } from './assets';
import { forestMaterial, geometryOf } from './Forest';
import { blastMaterial, lavaMaterial, warnMaterial } from './rock';

const { machines, rooms } = config.zone.foundry;
const HEADS = machines.lines.map((_, i) => `foundry/press_${i}.glb`);
type Way = [number, number];
const heightIn = (r: Rect) => floorOf(middleOf(r), rooms[roomAt(middleOf(r), rooms)]);

/** A piece of floor. `uv` runs the `way` it goes: `u` is meters along it and `v` across, or the `whole` of it from 0 to 1. */
function patch(r: Rect, [wx, wz]: Way, up: number, whole = false) {
  const { x, z } = middleOf(r);
  const [w, d] = [r.maxX - r.minX, r.maxZ - r.minZ];
  const [long, wide] = wx ? [w, d] : [d, w];
  const g = new THREE.PlaneGeometry(long, wide, Math.ceil(long / 0.5), 1);
  const uv = g.attributes.uv;
  if (!whole) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * long, uv.getY(i) * wide);
  // Its x turns to lie along the way.
  return g.rotateX(-Math.PI / 2).rotateY(Math.atan2(-wz, wx)).translate(x, heightIn(r) + up, z);
}

/** Iron slats, a meter of them. */
function slats() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 16;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4b4541';
  g.fillRect(0, 0, 64, 16);
  for (const x of [0, 32]) {
    g.fillStyle = '#0c0a0a';
    g.fillRect(x, 0, 7, 16);
    g.fillStyle = '#85796c';
    g.fillRect(x + 7, 0, 3, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** How far up a press waits, as its model has it. */
const LIFT = 4.4;
const heat = (mesh: THREE.Mesh, to: number) => void ((mesh.material as THREE.ShaderMaterial).uniforms.uHeat.value = to);

function build(heads: THREE.BufferGeometry[], material: THREE.Material) {
  const all = new THREE.Group();
  const add = (g: THREE.BufferGeometry, m: THREE.Material, into: THREE.Object3D = all) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.raycast = () => {};
    into.add(mesh);
    return mesh;
  };
  const groove = new THREE.MeshLambertMaterial({ color: '#2a2320' });

  const lines = machines.lines.map((l, i) => {
    const belt = slats();
    add(patch(l.belt, l.way, 0.03), new THREE.MeshLambertMaterial({ map: belt }));
    add(patch(l.press, l.way, 0), groove);
    const warning = add(patch(l.press, l.way, 0.05, true), warnMaterial());
    const at = middleOf(l.press);
    const head = new THREE.Mesh(heads[i], material);
    head.raycast = () => {};
    head.position.set(at.x, heightIn(l.press), at.z);
    // Its own x runs across the belt.
    head.rotation.y = l.way[0] ? -Math.PI / 2 : 0;
    all.add(head);
    return { ...l, belt, head, warning, at: heightIn(l.press) };
  });

  const furnaces = machines.furnaces.map((f) => {
    const ground = add(patch(f.burns, f.way, 0.04, true), warnMaterial());
    const mid = middleOf(f.burns);
    const [long, wide] = f.way[0] ? [f.burns.maxX - f.burns.minX, f.burns.maxZ - f.burns.minZ] : [f.burns.maxZ - f.burns.minZ, f.burns.maxX - f.burns.minX];
    const mouth = new THREE.Vector3(mid.x - (f.way[0] * long) / 2, heightIn(f.burns) + 1.7, mid.z - (f.way[1] * long) / 2);
    // Narrow at the mouth, and as wide as what it burns
    const cone = new THREE.CylinderGeometry(wide / 2, 1.2, long, 16, 6, true).translate(0, long / 2, 0);
    const flames = [cone, cone.clone().scale(0.6, 0.94, 0.6)].map((g, i) => {
      const fire = add(g, blastMaterial(!!i));
      fire.position.copy(mouth);
      fire.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(f.way[0], 0, f.way[1]));
      fire.renderOrder = 4;
      return fire;
    });
    // What is in the mouth, behind the grate
    const fire = new THREE.MeshBasicMaterial({ color: '#000000' });
    const back = add(new THREE.PlaneGeometry(3.3, 3.1).rotateY(Math.atan2(f.way[0], f.way[1])), fire);
    back.position.copy(mouth).addScaledVector(new THREE.Vector3(f.way[0], 0, f.way[1]), -0.5);
    return { ...f, ground, flames, fire };
  });

  const channels = machines.channels.at.map((c) => {
    add(patch(c, c.way, -0.02), groove);
    const g = patch(c, c.way, 0.05);
    // For a fall `v` is the way it runs.
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
    const metal = add(g, lavaMaterial({ flow: new THREE.Vector2(0, 1.2), crust: 0.5, falls: true }));
    // Out of the spout, and where the gallery ends, over the edge of it
    const spills: THREE.Mesh[] = [];
    {
      const [x, y, wide] = [middleOf(c).x, heightIn(c), c.maxX - c.minX - 0.5];
      for (const [top, from, to] of [[y + 2.6, c.maxZ - 1.2, y], [y - 0.1, c.minZ - 1.6, -14]] as const) {
        const fall = new THREE.PlaneGeometry(wide, top - to, 1, 6).translate(x, (top + to) / 2, from);
        const f = fall.attributes.uv;
        for (let i = 0; i < f.count; i++) f.setXY(i, f.getX(i) * wide, (1 - f.getY(i)) * (top - to));
        spills.push(add(fall, metal.material));
      }
    }
    return { metal, spills, count: g.index!.count };
  });
  return { all, lines, furnaces, channels };
}

const STAMP = ['foundry/stamp.glb'];
/** How high the Foreman's presses wait: up under the roof, and then over your head, where you can see them coming. */
const [STOWED, READY] = [20, 7];

/** The Foreman's own floor, which lies still and dark until he starts it. */
function buildFloor(head: THREE.BufferGeometry, iron: THREE.Material) {
  const { floor: f } = machines;
  const all = new THREE.Group();
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.raycast = () => {};
    all.add(mesh);
    return mesh;
  };
  const low = heightIn(laneOf(0, f));
  const belts = Array.from({ length: f.lanes }, (_, i) => {
    const map = slats();
    const way: Way = [wayOf(i), 0];
    add(patch(laneOf(i, f), way, 0.03), new THREE.MeshLambertMaterial({ map }));
    return map;
  });
  // The fires at the ends, in the walls and out over the belts
  const mouth = new THREE.MeshBasicMaterial({ color: '#000000' });
  const blaze = warnMaterial();
  for (let i = 0; i < f.lanes; i++) {
    const { minZ, maxZ } = laneOf(i, f);
    for (const end of [-1, 1]) {
      const x = end < 0 ? f.minX : f.maxX;
      add(patch({ minX: end < 0 ? x : x - f.ends, maxX: end < 0 ? x + f.ends : x, minZ, maxZ }, [1, 0], 0.07, true), blaze);
      add(new THREE.PlaneGeometry(3, 2.1).rotateY((-end * Math.PI) / 2).translate(x + end * 0.55, low + 1.05, (minZ + maxZ) / 2), mouth);
    }
  }
  const count = f.lanes * f.columns;
  const heads = new THREE.InstancedMesh(head, iron, count);
  heads.raycast = () => {};
  heads.frustumCulled = false;
  all.add(heads);
  const lit = warnMaterial();
  const marks = Array.from({ length: count }, (_, i) => add(patch(stampOf(i, f), [1, 0], 0.06, true), lit));
  const heights = new Float32Array(count).fill(STOWED);
  const place = new THREE.Matrix4();
  const set = (i: number) => {
    const at = middleOf(stampOf(i, f));
    heads.setMatrixAt(i, place.makeTranslation(at.x, low + heights[i], at.z));
  };
  for (let i = 0; i < count; i++) set(i);

  const { long, wide } = f.plates;
  // Scale on it, with the heat showing through
  const hot = lavaMaterial({ flow: new THREE.Vector2(), crust: 0.75, falls: true });
  const face = new THREE.PlaneGeometry(long - 0.3, wide - 0.3).rotateX(-Math.PI / 2);
  for (let i = 0, uv = face.attributes.uv; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 5 + 3, uv.getY(i) * 9);
  const rim = new THREE.MeshLambertMaterial({ color: '#2c1d16', emissive: '#5a1204' });
  const plates = Array.from({ length: f.lanes * Math.round((f.maxX - f.minX) / f.plates.apart) }, () => {
    const plate = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.BoxGeometry(long, 0.16, wide), rim);
    const top = new THREE.Mesh(face, hot);
    slab.position.y = 0.1;
    top.position.y = 0.19;
    slab.raycast = top.raycast = () => {};
    plate.add(slab, top);
    plate.visible = false;
    all.add(plate);
    return plate;
  });

  const over = patch(f.flood, [1, 0], 0);
  const metal = add(over, lavaMaterial({ flow: new THREE.Vector2(0.5, 0.25), crust: 0.6 }));
  const rising = add(patch(f.flood, [1, 0], 0.05, true), warnMaterial());
  let level = 0;
  metal.visible = false;

  const show = (now: number, dt: number, fight: ReturnType<typeof fightOf>) => {
    if (fight) {
      const { run } = beltsAt(now, machines, fight);
      // Each was laid out the way it goes.
      for (const map of belts) map.offset.x = -run % 1;
    }
    const fire = fight ? 0.62 + 0.14 * Math.sin(now / 90) * Math.sin(now / 217) : 0.03;
    mouth.color.setRGB(fire, fire * 0.13, fire * 0.01);
    blaze.uniforms.uHeat.value = fight ? 0.85 : 0;

    const stamp = fight && stampAt(now, machines, fight);
    lit.uniforms.uHeat.value = stamp ? (stamp.down ? 0.9 : 0.25 + 0.65 * stamp.warning ** 2) : 0;
    let moved = false;
    for (let i = 0; i < count; i++) {
      const mine = !!stamp?.cells.includes(i);
      marks[i].visible = mine;
      // Down to where they can be seen, and then all at once
      const to = mine && stamp!.down ? READY * (1 - stamp!.down) : fight ? (mine ? READY : READY + 5) : STOWED;
      const was = heights[i];
      heights[i] = mine && stamp!.down ? to : was + Math.sign(to - was) * Math.min(Math.abs(to - was), dt * 14);
      if (heights[i] === was) continue;
      set(i);
      moved = true;
    }
    if (moved) heads.instanceMatrix.needsUpdate = true;

    const at = fight ? platesAt(now, machines, fight) : [];
    plates.forEach((plate, i) => {
      plate.visible = i < at.length;
      if (!at[i]) return;
      const { x, z } = middleOf(at[i]);
      plate.position.set(x, low, z);
    });

    const up = floodAt(now, machines, fight);
    // It goes down again slower than it is done with.
    level = fight ? Math.max(0, up * 2 - 1) : Math.max(0, level - dt * 0.4);
    metal.visible = level > 0;
    metal.position.y = -0.25 + 0.33 * level;
    heat(rising, fight && up < 1 ? 0.3 + 0.5 * up : 0);
  };
  return { all, show };
}

export function Machines({ shown }: { shown: boolean }) {
  const heads = useGltfs(HEADS);
  const it = useMemo(() => build(heads.map(geometryOf), forestMaterial(0, true, 0, 0, true)), heads);
  const [stamp] = useGltfs(STAMP);
  const floor = useMemo(() => buildFloor(geometryOf(stamp), forestMaterial(0, true, 0, 0, true)), [stamp]);
  useFrame((_, dt) => {
    const state = gameStore.get();
    if (!shown || !state) return;
    const now = Date.now();
    const fight = fightOf(state);
    floor.show(now, dt, fight);
    for (const l of it.lines) {
      const down = pressAt(now, machines.press);
      l.head.position.y = l.at + LIFT * (1 - down);
      // Along the belt is the way it was laid out.
      l.belt.offset.x = -((now / 1000) * machines.beltSpeed) % 1;
      const left = machines.press.every - machines.press.lies - 0.9 - ((now / 1000) % machines.press.every);
      heat(l.warning, left > -machines.press.lies ? 0.8 * Math.max(0, 1 - Math.max(0, left) / 1.4) : 0);
    }
    it.furnaces.forEach((f, i) => {
      const { glow, blasting } = furnaceAt(now, i, machines.furnace);
      const lit = blasting ? 1.5 : 0.25 + glow * 0.9;
      f.fire.color.setRGB(lit, lit * 0.17, lit * 0.02);
      heat(f.ground, blasting ? 0.9 : glow * 0.5);
      for (const fire of f.flames) fire.visible = blasting;
    });
    it.channels.forEach(({ metal, spills, count }, i) => {
      const full = channelAt(now, i, machines.channels);
      metal.visible = full > 0;
      metal.geometry.setDrawRange(0, Math.floor((count * full) / 6) * 6);
      spills.forEach((s, k) => (s.visible = k ? full === 1 : full > 0));
    });
  });
  return (
    <>
      <primitive object={it.all} />
      <primitive object={floor.all} />
    </>
  );
}
