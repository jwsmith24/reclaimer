import { expect, it } from 'vitest';
import { Trail } from './trail';

it('turns uneven updates into even movement, with no frame standing still', () => {
  const trail = new Trail();
  const late = [0, 9, 3, 14, 0, 22, 6, 1, 18, 4];
  const ticks = Array.from({ length: 40 }, (_, i) => i * 105 + late[i % late.length]);
  const speed = 0.0019; // meters per millisecond
  let next = 0;
  let last: number | null = null;
  for (let now = 0; now < 4000; now += 1000 / 60) {
    while (ticks[next] <= now) trail.add(ticks[next], ticks[next++] * speed, 0);
    const { x } = trail.at(now);
    if (last !== null && now > 300) expect((x - last) / (1000 / 60)).toBeCloseTo(speed, 6);
    last = x;
  }
});
