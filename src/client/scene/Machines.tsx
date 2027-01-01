// What still runs in the foundry, drawn from where core/machines.ts says each thing is in its round.
import { useMemo } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { across, channelAt, furnaceAt, pressAt, roundAt, shiftOf } from '../../core/machines';
import { config, gameStore, world } from '../store';
import { modelUrl } from './assets';
import { blastMaterial, lavaMaterial, warnMaterial } from './rock';

const { shift, crater, machines } = config.zone.foundry;
const mid = { x: crater.x + shift.x, z: crater.z + shift.z };
const spot = (turn: number, r: number, up = 0) => {
  const a = turn * Math.PI * 2;
  const [x, z] = [mid.x - Math.sin(a) * r, mid.z - Math.cos(a) * r];
  return new THREE.Vector3(x, world.heightAt(x, z) + up, z);
};

/** A piece of the ramp or the floor between two places, lying on the ground. It is drawn from the wall inward, and `uv` is meters along and across, or `whole` from 0 to 1. */
function patch(from: number, to: number, up: number, whole = false) {
  const long = Math.abs(to - from) * roundAt(from);
  const [n, m] = [Math.max(2, Math.ceil(long / 0.6)), 14];
  const [at, uv, index]: number[][] = [[], [], []];
  for (let j = 0; j <= m; j++)
    for (let i = 0; i <= n; i++) {
      const turn = from + ((to - from) * i) / n;
      const [near, far] = across(turn);
      const p = spot(turn, far + ((near - far) * j) / m, up);
      at.push(p.x, p.y, p.z);
      uv.push((i / n) * (whole ? 1 : long), ((whole ? 1 : far - near) * j) / m);
      if (i && j) index.push(j * (n + 1) + i, j * (n + 1) + i - 1, (j - 1) * (n + 1) + i, j * (n + 1) + i - 1, (j - 1) * (n + 1) + i - 1, (j - 1) * (n + 1) + i);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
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

const HEAD = { tall: 2.6, up: 4.6 };
const heat = (mesh: THREE.Mesh, to: number) => void ((mesh.material as THREE.ShaderMaterial).uniforms.uHeat.value = to);

function build(picture: THREE.Texture) {
  const map = picture.clone();
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const all = new THREE.Group();
  const add = (g: THREE.BufferGeometry, m: THREE.Material, into: THREE.Object3D = all) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.raycast = () => {};
    into.add(mesh);
    return mesh;
  };
  const iron = new THREE.MeshLambertMaterial({ map, color: '#b9aca6', emissive: '#080302' });
  const worn = new THREE.MeshLambertMaterial({ map, color: '#d8a878', emissive: '#0c0502' });
  const groove = new THREE.MeshLambertMaterial({ color: '#3a302b', side: THREE.DoubleSide });

  const lines = machines.lines.map((l) => {
    const belt = slats();
    add(patch(l.belt[0], l.belt[1], 0.09), new THREE.MeshLambertMaterial({ map: belt, side: THREE.DoubleSide }));
    add(patch(l.press[0], l.press[1], 0.07), groove);
    const warning = add(patch(l.press[0], l.press[1], 0.12, true), warnMaterial());
    const turn = (l.press[0] + l.press[1]) / 2;
    const [near, far] = across(turn);
    const wide = Math.abs(l.press[1] - l.press[0]) * roundAt(turn);
    const at = spot(turn, (near + far) / 2);
    const press = new THREE.Group();
    press.position.copy(at);
    // Its own x runs out to the wall.
    press.rotation.y = Math.atan2(at.z - mid.z, -(at.x - mid.x)) + Math.PI;
    all.add(press);
    const deep = far - near;
    for (const side of [-1, 1]) add(new THREE.BoxGeometry(0.7, 9, 0.9).translate(side * (deep / 2 + 0.35), 3.6, 0), iron, press);
    add(new THREE.BoxGeometry(deep + 2.1, 1, 1.3).translate(0, 8.2, 0), iron, press);
    const head = new THREE.Group();
    press.add(head);
    add(new THREE.BoxGeometry(deep - 0.1, HEAD.tall, wide).translate(0, HEAD.tall / 2, 0), iron, head);
    for (const y of [0.3, HEAD.tall - 0.3]) add(new THREE.BoxGeometry(deep, 0.35, wide + 0.12).translate(0, y, 0), worn, head);
    for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.28, HEAD.tall - 0.1, wide + 0.08).translate(((i + 0.5) / 6 - 0.5) * deep, HEAD.tall / 2, 0), worn, head);
    for (const x of [-deep / 4, deep / 4]) add(new THREE.CylinderGeometry(0.24, 0.24, 6, 8).translate(x, HEAD.tall + 3, 0), worn, head);
    return { ...l, belt, head, warning };
  });

  const furnaces = machines.furnaces.map((f) => {
    const half = machines.furnace.wide / 2 / roundAt(f.at);
    const ground = add(patch(f.at - half, f.at + half, 0.1, true), warnMaterial());
    const [near, far] = across(f.at);
    const mouth = spot(f.at, far + 0.9, 1.3);
    const end = spot(f.at, near + 0.5, 1.5);
    const long = mouth.distanceTo(end);
    // Narrow at the mouth, and as wide as what it burns
    const cone = new THREE.CylinderGeometry(machines.furnace.wide / 2, 0.9, long, 16, 6, true).translate(0, long / 2, 0);
    const flames = [cone, cone.clone().scale(0.6, 0.94, 0.6)].map((g, i) => {
      const fire = add(g, blastMaterial(!!i));
      fire.position.copy(mouth);
      fire.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(mouth).normalize());
      fire.renderOrder = 4;
      return fire;
    });
    return { ...f, ground, flames };
  });

  const channels = machines.channels.at.map((turn) => {
    const half = machines.channels.wide / 2 / roundAt(turn);
    add(patch(turn - half * 1.15, turn + half * 1.15, 0.06), groove);
    const g = patch(turn - half, turn + half, 0.13);
    const metal = add(g, lavaMaterial({ flow: new THREE.Vector2(0, 1.2), crust: 0.15, falls: true }));
    return { metal, count: g.index!.count };
  });
  return { all, lines, furnaces, channels };
}

export function Machines({ shown }: { shown: boolean }) {
  const picture = useLoader(THREE.TextureLoader, modelUrl('forest/stone.webp'));
  const it = useMemo(() => build(picture), [picture]);
  useFrame(() => {
    const state = gameStore.get();
    if (!shown || !state) return;
    const now = Date.now();
    const going = shiftOf(state);
    for (const l of it.lines) {
      const on = !l.foreman || going.on;
      const down = on ? pressAt(now, machines.press) : 0;
      l.head.position.y = HEAD.up * (1 - down);
      // Along the belt is the way it was laid out.
      if (on) l.belt.offset.x = -((now / 1000) * machines.beltSpeed) % 1;
      const left = machines.press.every - machines.press.lies - 0.9 - ((now / 1000) % machines.press.every);
      heat(l.warning, on && left > -machines.press.lies ? 0.8 * Math.max(0, 1 - Math.max(0, left) / 1.4) : 0);
    }
    const { glow, blasting } = furnaceAt(now, machines.furnace);
    for (const f of it.furnaces) {
      const on = !f.foreman || going.on;
      heat(f.ground, on ? (blasting ? 0.9 : glow * 0.5) : 0);
      for (const fire of f.flames) fire.visible = on && blasting;
    }
    it.channels.forEach(({ metal, count }, i) => {
      const full = channelAt(now, i, machines.channels, going.hard);
      metal.visible = full > 0;
      metal.geometry.setDrawRange(0, Math.floor((count * full) / 6) * 6);
    });
  });
  return <primitive object={it.all} />;
}
