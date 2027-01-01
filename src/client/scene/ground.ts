// Where people walk from the gate to the woods. The ground is bare there, and little grows.
import { config } from '../store';

const { zone } = config;
/** Ways through it, each from one place to the next, and how wide it is on either side. */
const WAYS: { half: number; way: [x: number, z: number][] }[] = [
  { half: 1.7, way: [[-7.6, -29.2], [-4.4, -24.6], [-1, -18], [0, -10], [-0.4, 6], [-1.8, 14], [-1.4, 28]] },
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
  // In front of the gate, where everybody comes out
  const { gate } = zone;
  const [gx, gz] = [gate.x + Math.sin(gate.yaw) * 2.5, gate.z + Math.cos(gate.yaw) * 2.5];
  most = Math.max(most, Math.min(1, (4.6 - Math.hypot(x - gx, z - gz)) / 2.2));
  return most;
}
