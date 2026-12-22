/** Far enough behind the core that the next position has nearly always arrived, even when a tick is late. */
const BEHIND_MS = 130;

/**
 * Plays back positions that arrive ten times a second as steady movement: shows where something was
 * a moment ago, between the two updates on either side of that moment.
 */
export class Trail {
  private points: { t: number; x: number; z: number }[] = [];

  /** `t` is the core's clock when it was there. */
  add(t: number, x: number, z: number) {
    const last = this.points.at(-1);
    if (last && t <= last.t) return;
    this.points.push({ t, x, z });
  }

  clear() {
    this.points.length = 0;
  }

  at(now: number): { x: number; z: number } {
    const t = now - BEHIND_MS;
    while (this.points.length > 2 && this.points[1].t <= t) this.points.shift();
    const [a, b] = this.points;
    if (!b) return a;
    const u = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
  }
}
