import { useMemo } from 'react';
import { mulberry32 } from '../../core/world';
import { config, world } from '../store';
import { Forest, Repeated, Undergrowth, type Spot } from './Forest';
import { Fishing } from './Fishing';
import { Streams } from './Stream';
import { GoblinCamps, MineCamp, Town } from './Town';

const h = (x: number, z: number) => world.heightAt(x, z);

/** What the spiders have put by, among the rocks they have taken. */
const COCOONS: Spot[] = config.zone.spiderRocks.cocoons.map(({ x, z, yaw }) => ({ position: [x, h(x, z), z], rotation: [0, yaw, 0], scale: 1 }));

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
      <Town />
      <MineCamp />
      <GoblinCamps />
      <Streams />
      <Fishing />
      <OreRubble />
      <Repeated path="mine/cocoon.glb" spots={COCOONS} />
    </group>
  );
}
