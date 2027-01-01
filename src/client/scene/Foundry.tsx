// The ancient foundry, under the mine: a hall inside its doors, and galleries stepping down round a pit with a basin of molten metal at
// the bottom. Each gallery has a machine in it that still runs (Machines.tsx). In the code the metal is called lava.
// The stonework is art/foundry.py's. Where the rooms are and how they lie is in foundry.json and core/foundry.ts.
import { useEffect, useMemo } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { config, uiStore } from '../store';
import { modelUrl } from './assets';
import { clickable, clickGround } from './common';
import { OwnModel } from './Forest';
import { Machines } from './Machines';
import { Rooms } from './Rooms';
import { beam, gear, ladle, lava, lavaMaterial, link, Many, plume, rockMaterial, runs, sparks, vault } from './rock';
import { SeeThrough } from './Town';

const { town } = config.zone;
const { shift, door, rooms, basin, machines } = config.zone.foundry;
const floor = rooms[rooms.length - 1];
/** The color of the smoke that far things are lost in. */
export const SMOKE = '#150c0a';
/** How far there is to see here, in meters. */
export const FOUNDRY_END = 120;

/** How high the crane's girders are, across the pit, and how high each ladle hangs: x, y, z, across, tip. */
const CRANE = 9.5;
const LADLES = [[-31, 0.5, 38, 4.2, 0], [-11, -2.5, 52, 5, 0], [basin.x, -4.5, basin.z - 2.6, 5.4, 0.5]] as const;
/** Wheels on the walls, as big as houses: x, y, z, which way they face, and how wide. */
const WHEELS = [[12.4, -2.5, 52, -Math.PI / 2, 11], [12.4, 4, 60.5, -Math.PI / 2, 7]] as const;
/** Where warm air comes up through the floor beside the walls, which is what there is to see by: x, z, and which way each lies. */
const VENTS = [
  [-13, -24, 1], [-13, -8, 1], [13, -28, 1], [13, -12, 1], [3, 8, 1], [7, 8, 1], [11.6, 18, 1], [-20, 12.9, 0], [-32, 12.9, 0], [-46, 12.9, 0], [-51.1, 29, 1],
  [-51.1, 64.5, 1], [-46, 75.1, 0], [-35, 75.1, 0], [3, 75.1, 0], [11.1, 68, 1], [11.1, 56, 1], [11.1, 47, 1], [11.1, 36, 1],
] as const;
const EMBERS = new THREE.Color(1.1, 0.2, 0.025);

const box = new THREE.BoxGeometry(1, 1, 1);
const bare = (g: THREE.BufferGeometry, m: THREE.Material) => {
  const mesh = new THREE.Mesh(g, m);
  // Only the ground is there to be tapped on.
  mesh.raycast = () => {};
  return mesh;
};

function build(stone: THREE.Texture) {
  const all = new THREE.Group();
  const iron = rockMaterial(stone, { flat: true, reach: 5, glow: 0.5 });
  const pool = bare(new THREE.CircleGeometry(basin.r - 0.5, 40).rotateX(-Math.PI / 2), lavaMaterial({ flow: new THREE.Vector2(0.12, 0.2), crust: 0.55 }));
  pool.position.set(basin.x, basin.level, basin.z);
  const falls = lavaMaterial({ flow: new THREE.Vector2(0, 0.8), crust: 0.4, falls: true });
  const smoke = plume(basin.r, 26);
  smoke.position.copy(pool.position);
  smoke.raycast = () => {};
  all.add(pool, smoke, vault(new THREE.Color(SMOKE)), sparks(uiStore.get().touch ? 160 : 300, 0.45));

  // The crane over the pit, with what it was carrying when everybody left
  const beams = new Many(beam(), iron);
  const links = new Many(link(), iron);
  const pots = new Many(ladle(), iron);
  const hot = new Many(new THREE.CircleGeometry(0.45, 18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 0.62, 0.09) }));
  const [midX, midZ] = [(floor.minX + floor.maxX) / 2, (floor.minZ + floor.maxZ) / 2];
  for (const z of [30, 58]) beams.add(midX, CRANE + 1, z, [68, 1.2, 1]);
  for (const [x, y, z, wide, tip] of LADLES) {
    beams.add(x, CRANE, midZ, [0.8, 0.9, 30]);
    pots.add(x, y, z, [wide, wide * 0.9, wide], 0, 1, tip);
    hot.add(x, y - wide * (tip ? 0.1 : 0.06), z, [wide * 0.98, 1, wide * (tip ? 0.8 : 0.98)], 0, 1, tip * 0.4);
    for (const side of [-1, 1]) for (let up = y + 0.3, i = 0; up < CRANE; up += 0.62, i++) links.add(x + side * wide * 0.52, up, z, [1, 1, 1], i % 2 ? Math.PI / 2 : 0);
    if (!tip) continue;
    // It has been pouring for as long as anybody has been gone.
    const lip = z + wide * 0.46;
    all.add(bare(runs(Array.from({ length: 10 }, (_, i) => new THREE.Vector3(x, THREE.MathUtils.lerp(y - 1, basin.level, i / 9), lip + 0.9 * Math.sqrt(i / 9))), 0.9), falls));
  }
  // The roof of the hall is held up where the forest has old pines.
  for (const t of town.trees) beams.add(t.x, 4.4, t.z, [1, 9.4, 1]);
  for (const many of [beams, links, pots, hot]) many.into(all, false);

  const vents = new Many(box, new THREE.MeshBasicMaterial({ color: EMBERS }));
  const bars = new Many(box, new THREE.MeshLambertMaterial({ color: '#17151a' }));
  for (const [x, z, along] of VENTS) {
    const y = heightOf(x, z);
    vents.add(x, y + 0.02, z, along ? [0.5, 0.02, 1.9] : [1.9, 0.02, 0.5]);
    for (let i = -4; i <= 4; i++) bars.add(x + (along ? 0 : i * 0.22), y + 0.05, z + (along ? i * 0.22 : 0), along ? [0.62, 0.09, 0.07] : [0.07, 0.09, 0.62]);
  }
  vents.into(all, false);
  bars.into(all, false);

  const teeth = gear(22);
  const wheels = WHEELS.map(([x, y, z, yaw, wide], i) => {
    const wheel = bare(teeth, iron);
    wheel.scale.set(wide, wide, wide * 1.3);
    wheel.position.set(x, y, z);
    wheel.rotation.set(0, yaw, 0, 'YXZ');
    wheel.userData.turns = (i % 2 ? -1 : 1) * (2 / wide);
    all.add(wheel);
    return wheel;
  });
  return { all, wheels };
}

const heightOf = (x: number, z: number) => {
  const r = rooms.find((o) => x >= o.minX && x <= o.maxX && z >= o.minZ && z <= o.maxZ)!;
  const t = r.along === 'x' ? (x - r.minX) / (r.maxX - r.minX) : r.along ? (z - r.minZ) / (r.maxZ - r.minZ) : 0;
  return r.y[0] + (r.y[1] - r.y[0]) * t;
};

/** What a click on the floor of each room lands on. */
function Floors() {
  const planes = useMemo(
    () =>
      rooms.map((r) => {
        const g = new THREE.PlaneGeometry(r.maxX - r.minX + 1, r.maxZ - r.minZ + 1).rotateX(-Math.PI / 2).translate((r.minX + r.maxX) / 2, 0, (r.minZ + r.maxZ) / 2);
        const at = g.attributes.position;
        for (let i = 0; i < at.count; i++) at.setY(i, r.along === 'x' ? r.y[at.getX(i) < (r.minX + r.maxX) / 2 ? 0 : 1] : r.y[at.getZ(i) < (r.minZ + r.maxZ) / 2 ? 0 : 1]);
        return g;
      }),
    [],
  );
  return planes.map((g, i) => <mesh key={i} geometry={g} visible={false} onClick={clickGround} />);
}

export function Foundry({ shown }: { shown: boolean }) {
  const picture = useLoader(THREE.TextureLoader, modelUrl('forest/stone.webp'));
  const place = useMemo(() => {
    const stone = picture.clone();
    stone.wrapS = stone.wrapT = THREE.RepeatWrapping;
    stone.colorSpace = THREE.SRGBColorSpace;
    stone.needsUpdate = true;
    return build(stone);
  }, [picture]);
  useEffect(
    () => () =>
      place.all.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry !== box) m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      }),
    [place],
  );
  useFrame(({ clock }) => {
    if (!shown) return;
    lava.time.value = clock.elapsedTime;
    for (const wheel of place.wheels) wheel.rotation.z = clock.elapsedTime * wheel.userData.turns;
  });
  return (
    <>
      <Rooms path="foundry/halls.glb" x={shift.x} z={shift.z} />
      <group position={[shift.x, 0, shift.z]}>
        <Floors />
        <primitive object={place.all} />
        <Machines shown={shown} />
        {/* The basin, which lights the pit and the underside of everything over it */}
        <pointLight position={[basin.x, basin.level + 4, basin.z]} color="#ff6a22" intensity={260} distance={46} decay={1.5} />
        <pointLight position={[(machines.channels.at[0].minX + machines.channels.at[3].maxX) / 2, -4.5, 71]} color="#ff7a30" intensity={60} distance={26} decay={1.5} />
      </group>
      <Doors x={door.x + shift.x} z={door.z + shift.z - 0.6} yaw={0} id="foundry-exit" />
    </>
  );
}

/** How deep they go into the rock. */
const DEEP = 3;

/** The iron doors, the same from either side. `z` is where the front stands, and it looks along `yaw`. On the cold side, what `glows` behind them shows through the gaps. */
export const Doors = ({ x, z, yaw, id, glows }: { x: number; z: number; yaw: number; id: string; glows?: boolean }) => (
  <group {...clickable(id, 'interact')}>
    <SeeThrough size={[8.4, 5.5, DEEP]} position={[x - (Math.sin(yaw) * DEEP) / 2, 0, z - (Math.cos(yaw) * DEEP) / 2]} rotation={[0, yaw, 0]}>
      <group position={[0, 0, DEEP / 2]}>
        <OwnModel path="foundry/doors.glb" />
        <mesh position={[0, 2, -0.9]}>
          <planeGeometry args={[5, 4.1]} />
          <meshBasicMaterial color={glows ? EMBERS : '#090504'} />
        </mesh>
      </group>
    </SeeThrough>
  </group>
);
