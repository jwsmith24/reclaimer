// Where people walk in and around town. The ground is bare there, and little grows.
import { config } from '../store';

const { zone } = config;
const { road, town } = zone;
/** Ways through it, each from one place to the next, and how wide it is on either side. */
const WAYS: { half: number; way: [x: number, z: number][] }[] = [
  { half: 3.4, way: [[-120, road.z], [120, road.z]] },
  { half: 3, way: [[2, road.z], [1.6, -44], [0, -32], [1, -20], [0, -10], [-0.4, 6], [-1.8, 14], [-1.4, 28]] },
  // To the office, the store, the forge, the sawmill and Anna's, and the well
  { half: 1.7, way: [[0, -21], [-9.5, -20]] },
  { half: 1.9, way: [[1, -24], [9.5, -23]] },
  { half: 1.9, way: [[1.5, -41], [13, -38]] },
  { half: 1.8, way: [[1.5, -45], [-10, -45], [-19, -42.5], [-27, -39]] },
  { half: 1.4, way: [[0, -32], [-10, -31]] },
  { half: 1.2, way: [[0.5, -27], [-4.2, -26.4]] },
  ...town.houses.filter((h) => h.look !== 'office').map((h) => {
    const [x, z] = [h.x + Math.sin(h.yaw) * 3, h.z + Math.cos(h.yaw) * 3];
    return { half: 1, way: [[x, z], Math.abs(h.z - road.z) < 12 ? [x, road.z] : [1, h.z + 1]] as [number, number][] };
  }),
];

/** How bare it is trodden, from 0 to 1. */
export function trod(x: number, z: number): number {
  let most = 0;
  for (const { half, way } of WAYS) {
    for (let i = 1; i < way.length; i++) {
      const [ax, az] = way[i - 1];
      const [bx, bz] = way[i];
      const reach = half * 1.3 + 1;
      if (x < Math.min(ax, bx) - reach || x > Math.max(ax, bx) + reach || z < Math.min(az, bz) - reach || z > Math.max(az, bz) + reach) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      // Its edges wander.
      const wide = half * (1 + 0.16 * Math.sin(x * 0.7 + z * 0.4) + 0.1 * Math.sin(x * 1.9 - z * 1.3));
      most = Math.max(most, Math.min(1, (wide + 0.9 - Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t)) / 1.8));
    }
  }
  // Round the fire, where everybody ends up
  for (const s of zone.structures) {
    const r = s.structure === 'campfire' ? 5.5 : s.structure === 'shop' && s.id !== 'store' ? 4.6 : s.structure === 'study' ? 3.8 : 1.8;
    most = Math.max(most, Math.min(1, (r - Math.hypot(x - s.x, z - s.z)) / 2.2));
  }
  return most;
}
