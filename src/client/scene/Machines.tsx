// What still runs in the foundry, drawn from where core/machines.ts says each thing is in its round.
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Rect } from '../../core/config';
import { floorOf, roomAt } from '../../core/foundry';
import { channelAt, furnaceAt, middleOf, pressAt, pressGoes, shiftOf } from '../../core/machines';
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
    if (!c.foreman) {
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

export function Machines({ shown }: { shown: boolean }) {
  const heads = useGltfs(HEADS);
  const it = useMemo(() => build(heads.map(geometryOf), forestMaterial(0, true, 0, 0, true)), heads);
  useFrame(() => {
    const state = gameStore.get();
    if (!shown || !state) return;
    const now = Date.now();
    const going = shiftOf(state);
    for (const l of it.lines) {
      const on = !l.foreman || going.on;
      const goes = pressGoes(now, l, machines.press, going);
      const down = goes ? pressAt(now, machines.press) : 0;
      l.head.position.y = l.at + LIFT * (1 - down);
      // Along the belt is the way it was laid out.
      if (on) l.belt.offset.x = -((now / 1000) * machines.beltSpeed) % 1;
      const left = machines.press.every - machines.press.lies - 0.9 - ((now / 1000) % machines.press.every);
      heat(l.warning, goes && left > -machines.press.lies ? 0.8 * Math.max(0, 1 - Math.max(0, left) / 1.4) : 0);
    }
    it.furnaces.forEach((f, i) => {
      const { glow, blasting } = furnaceAt(now, i, machines.furnace);
      const on = !f.foreman || going.on;
      const lit = on ? (blasting ? 1.5 : 0.25 + glow * 0.9) : 0.06;
      f.fire.color.setRGB(lit, lit * 0.17, lit * 0.02);
      heat(f.ground, on ? (blasting ? 0.9 : glow * 0.5) : 0);
      for (const fire of f.flames) fire.visible = on && blasting;
    });
    it.channels.forEach(({ metal, spills, count }, i) => {
      const full = channelAt(now, i, machines.channels, going);
      metal.visible = full > 0;
      metal.geometry.setDrawRange(0, Math.floor((count * full) / 6) * 6);
      spills.forEach((s, k) => (s.visible = k ? full === 1 : full > 0));
    });
  });
  return <primitive object={it.all} />;
}
