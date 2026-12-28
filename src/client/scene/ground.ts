// Where people walk in and out of camp. The ground is bare there, and little grows.
import { config } from '../store';

const { zone } = config;
/** Ways through it, each from one place to the next, and how wide it is on either side. */
const WAYS: { half: number; way: [x: number, z: number][] }[] = [
  // Out into the forest, and round to everything from the fire
  { half: 1.9, way: [[0, -20], [0, -10], [-0.4, 6], [-1.8, 14], [-1.4, 28]] },
  { half: 1.4, way: [[1, -21], [8, -23.4]] },
  { half: 1.4, way: [[-1, -21], [-8, -23.4]] },
  { half: 1.2, way: [[0, -22], [1.4, -29.6]] },
  { half: 1.1, way: [[0, -24], [-3.6, -29.6]] },
  { half: 1.1, way: [[-1, -17], [-4.4, -13.4]] },
  { half: 1.3, way: [[-1, -21], [-7.6, -29.2]] },
  { half: 1.1, way: [[-3, -18], [-9.4, -15.6]] },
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
    const r = s.structure === 'campfire' ? 5 : s.structure === 'shop' ? 3.8 : s.structure === 'map' ? 2.6 : 1.8;
    most = Math.max(most, Math.min(1, (r - Math.hypot(x - s.x, z - s.z)) / 2.2));
  }
  return most;
}
