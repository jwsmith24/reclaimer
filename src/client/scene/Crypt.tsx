// The Morvane crypt: a house in the woods with its goblins' litter, half under a hillside
// (art/crypt.py). Where everything stands is in crypt.json.
import type { ThreeElements } from '@react-three/fiber';
import { config, world } from '../store';
import { ForestModel, OwnModel, groups, Repeated, type Spot } from './Forest';
import { SeeThrough } from './Town';

const h = (x: number, z: number) => world.heightAt(x, z);
const { crypt } = config.zone;

export const Prop = ({ name, ...props }: { name: string; scale?: number } & Omit<ThreeElements['mesh'], 'scale'>) => (
  <OwnModel path={`crypt/${name}.glb`} {...props} />
);

const Placed = ({ x, z, yaw = 0, sink = 0, ...props }: { name: string; x: number; z: number; yaw?: number; scale?: number; sink?: number }) => (
  <Prop position={[x, h(x, z) - sink, z]} rotation={[0, yaw, 0]} {...props} />
);

const ROCKS = [
  [71.4, 61, 1.3, 0.4], [70.6, 58.8, 0.9, 2.1], [73.4, 60.4, 1.7, 3.3], [71.2, 71.2, 1.1, 1.2],
  [73, 72.4, 1.8, 4.1], [70.8, 73.6, 0.8, 5.2],
] as const;
/** Pines that have rooted on top of it. */
const TREES = [
  ['old_pine_b', 76.6, 66.4, 0.8, -0.05], ['dead_pine', 73.6, 61.6, 0.7, 0.16], ['old_pine_a', 74.8, 70.6, 0.85, 0.07],
  ['old_pine_c', 78, 61.4, 1, -0.04], ['young_pine', 73.8, 63.2, 0.8, 0.1], ['old_pine_c', 80, 70, 1.1, 0.03],
  ['young_pine', 74.6, 68.4, 0.65, -0.12], ['old_pine_a', 74, 57, 1, -0.06], ['old_pine_b', 73.6, 75.4, 0.95, 0.05],
] as const;

/** What shows of the old path to the door. */
const PAVING = [
  ['paving_a', 69.2, 66.4, 1.6], ['paving_b', 69, 65.5, 1.4], ['paving_c', 68.2, 66.9, 0.2], ['paving_b', 68.1, 65.9, 1.8],
  ['paving_a', 67.2, 66.5, 3.1], ['paving_c', 67.1, 65.4, 1], ['paving_b', 66.1, 66.1, 4.6], ['paving_a', 65.1, 65.4, 4.9],
  ['paving_c', 65, 66.5, 2.4], ['paving_c', 63.9, 65.7, 5.6], ['paving_b', 62.7, 65.1, 0.5], ['paving_c', 61.3, 65.4, 3.7],
] as const;

const HEADSTONES = [
  ['headstone_a', 66, 75, -1.2], ['headstone_b', 69, 74, -1.8], ['headstone_c', 62.6, 73.6, -1.5], ['headstone_b', 63, 56.5, -2],
  ['headstone_a', 70, 56.6, -1.4], ['headstone_c', 66.4, 57.4, -1.1],
] as const;

/** Those by name, and where each of them is. */
const LYING = groups([...PAVING, ...HEADSTONES], ([name]) => name).map(
  ([name, all]) => [name, all.map(([, x, z, yaw]): Spot => ({ position: [x, h(x, z), z], rotation: [0, yaw, 0], scale: 1 }))] as const,
);

/** Everything above ground. */
export function CryptGrounds() {
  const { building: b, door } = crypt;
  return (
    <group>
      {/* Sunk a little and leaning, as the hill has left it. */}
      <SeeThrough size={[8, 5.4, 10]} position={[b.x, h(door.x - 2, door.z) - 0.12, b.z]} rotation={[0.025, -Math.PI / 2, 0.03, 'YXZ']}>
        <Prop name="crypt" />
      </SeeThrough>
      {/* What came down with the hillside */}
      {ROCKS.map(([x, z, scale, yaw], i) => (
        <Placed key={i} name={i % 2 ? 'rock_mossy_a' : 'rock_mossy_b'} x={x} z={z} yaw={yaw} scale={scale} sink={0.32 * scale} />
      ))}
      {TREES.map(([name, x, z, scale, lean], i) => (
        <ForestModel key={i} name={name} scale={scale} position={[x, h(x, z) - 0.3, z]} rotation={[lean, i * 2, lean * 0.6]} sway={0.0006} />
      ))}
      {LYING.map(([name, spots]) => (
        <Repeated key={name} path={`crypt/${name}.glb`} spots={spots} />
      ))}
      <Placed name="totem" x={66.4} z={63.4} yaw={-1.7} />
      <Placed name="totem" x={60.6} z={69.5} yaw={-1.2} scale={0.85} />
    </group>
  );
}
