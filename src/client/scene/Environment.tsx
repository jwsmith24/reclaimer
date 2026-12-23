import { useMemo } from 'react';
import { mulberry32 } from '../../core/world';
import { config, world } from '../store';
import { Forest, ForestModel, Undergrowth } from './Forest';
import { Streams } from './Stream';
import { GoblinCamps, MineCamp, Town } from './Town';

const h = (x: number, z: number) => world.heightAt(x, z);

/** Loose plain stones around the ore, low enough to walk over. */
function OreRubble() {
  const stones = useMemo(() => {
    const rand = mulberry32(23);
    const ore = config.zone.nodes.filter((n) => n.type === 'rock' || n.type === 'richOre');
    return ore.flatMap((n) =>
      Array.from({ length: 5 }, () => {
        const a = rand() * Math.PI * 2;
        const r = 1.7 + rand() * 1.8;
        return { x: n.x + Math.sin(a) * r, z: n.z + Math.cos(a) * r, scale: 1.2 + rand() * 1.8, rot: rand() * 6, flat: rand() < 0.5 };
      }).filter((s) => ore.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > 1.6)),
    );
  }, []);
  return (
    <group>
      {stones.map((s, i) => (
        <ForestModel
          key={i}
          name={s.flat ? 'rock_c' : 'rock_b'}
          scale={s.scale * 0.2}
          position={[s.x, h(s.x, s.z) - 0.04, s.z]}
          rotation={[0, s.rot, 0]}
        />
      ))}
    </group>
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
      <OreRubble />
    </group>
  );
}
