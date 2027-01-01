import { useMemo } from 'react';
import { mulberry32 } from '../../core/world';
import { config, world } from '../store';
import { Forest, OwnModel, Repeated, Undergrowth, type Spot } from './Forest';
import { Streams } from './Stream';
import { PowderStack } from './Powder';
import { GoblinCamps, MineCamp, OldPines } from './Town';

const h = (x: number, z: number) => world.heightAt(x, z);

/** What the spiders have put by, among the rocks they have taken. */
const COCOONS: Spot[] = config.zone.spiderRocks.cocoons.map(({ x, z, yaw }) => ({ position: [x, h(x, z), z], rotation: [0, yaw, 0], scale: 1 }));

/** The old digging they are in: the face that was being cut, the way in that fell down, and the cart that never got out. */
function Digging() {
  const { face, spoil } = config.zone.spiderRocks;
  return (
    <>
      <OwnModel path="outpost/digging.glb" position={[face.x, h(face.x - 4, face.z) - 0.1, face.z]} rotation={[0, face.yaw, 0]} />
      {spoil.map(({ x, z, yaw }) => (
        <OwnModel key={x} path="outpost/spoil.glb" position={[x, h(x, z) - 0.1, z]} rotation={[0, yaw, 0]} />
      ))}
    </>
  );
}

/** Loose plain stones around the ore, low enough to walk over: some flat, some not. */
function rubble(): Record<'rock_b' | 'rock_c', Spot[]> {
  const rand = mulberry32(23);
  const ore = config.zone.nodes.filter((n) => n.type === 'rock' || n.type === 'richOre');
  const out: ReturnType<typeof rubble> = { rock_b: [], rock_c: [] };
  for (const n of ore) {
    for (let i = 0; i < 5; i++) {
      const a = rand() * Math.PI * 2;
      const r = 1.7 + rand() * 1.8;
      const x = n.x + Math.sin(a) * r;
      const z = n.z + Math.cos(a) * r;
      const spot: Spot = { scale: (1.2 + rand() * 1.8) * 0.2, position: [x, h(x, z) - 0.04, z], rotation: [0, rand() * 6, 0] };
      const flat = rand() < 0.5;
      if (ore.every((o) => Math.hypot(o.x - x, o.z - z) > 1.6)) out[flat ? 'rock_c' : 'rock_b'].push(spot);
    }
  }
  return out;
}

function OreRubble() {
  const stones = useMemo(rubble, []);
  return (
    <>
      <Repeated path="forest/rock_b.glb" spots={stones.rock_b} />
      <Repeated path="forest/rock_c.glb" spots={stones.rock_c} />
    </>
  );
}

export function Environment() {
  return (
    <group>
      <Forest />
      <Undergrowth />
      <OldPines />
      <MineCamp />
      <GoblinCamps />
      <PowderStack />
      <Streams />
      <OreRubble />
      <Digging />
      <Repeated path="mine/cocoon.glb" spots={COCOONS} />
    </group>
  );
}
