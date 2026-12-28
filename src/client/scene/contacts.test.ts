import * as THREE from 'three';
import { expect, it } from 'vitest';
import { contacts, layContacts, MAP } from './contacts';

/** How dark the ground is at a spot, from 0 to 255, found the way the ground's own shader does. */
function darkAt(x: number, z: number) {
  const { data, width, height } = contacts.image as { data: Uint8Array; width: number; height: number };
  const u = (x + MAP.width / 2) / MAP.width;
  const v = 1 - (z - MAP.middle + MAP.depth / 2) / MAP.depth;
  return data[Math.floor(v * height) * width + Math.floor(u * width)];
}

it('darkens the ground at the foot of what stands on it, and nowhere else', async () => {
  const [x, z] = [30, 60];
  const y = 1.7;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.3));
  wall.position.set(x, y + 1.5, z);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(4, 0.2, 4));
  roof.position.set(x, y + 3, z + 10);
  await layContacts([wall, roof], [{ x: -20, z: 100, r: 0.8 }], () => y);
  expect(contacts.version).toBe(1);
  expect(darkAt(x, z)).toBeGreaterThan(60);
  expect(darkAt(-20, 100)).toBeGreaterThan(120);
  // Not further off, nor under what is well over the ground, nor where the map would be the wrong way up
  expect(darkAt(x, z + 2)).toBe(0);
  expect(darkAt(x + 2, z + 10)).toBe(0);
  expect(darkAt(x, 2 * MAP.middle - z)).toBe(0);
});
