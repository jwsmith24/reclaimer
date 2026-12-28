// Pictures of places in the game, to check models and scenery by eye.
//   npm run look                          every view
//   npm run look -- crypt hero            only these
//   npm run look -- --at 12,30,1.57       anywhere: x,z and which way to face
// --gear wolfhide|iron, --hud, --phone, --bare (before anything is built), --filled (after the order)
import { parseArgs } from 'node:util';
import type { DebugGearSet } from '../src/core/types';
import zone from '../src/config/zone-forest.json' with { type: 'json' };
import { OUT, studio, type View } from './studio.ts';

/** Add a view here for each new place. */
const VIEWS: Record<string, View> = {
  hero: { x: 0, z: -25, camYaw: Math.PI + 0.5, pitch: 0.15, dist: 4 },
  arrival: { x: zone.gate.x + 2.2, z: zone.gate.z + 2.6, yaw: Math.PI + 0.7, dist: 7, pitch: 0.2 },
  crate: { x: -8.6, z: -26, yaw: Math.PI + 0.9, pitch: 0.35, dist: 4 },
  heartwood: { x: 0, z: 0, dist: 8, pitch: 0.1 },
  camp: { x: 0.6, z: -26, yaw: 0, pitch: 0.4, dist: 12 },
  fire: { x: 0.6, z: -23.6, yaw: -0.2, pitch: 0.25, dist: 5 },
  forge: { x: 5.4, z: -23.6, yaw: 1.57, dist: 6 },
  // From the side, to see the anvil and what is under the cloth
  anvil: { x: 8.3, z: -22.9, yaw: 1.57, camYaw: 0.5, pitch: 0.3, dist: 4.5 },
  workbench: { x: -6.6, z: -23.4, yaw: -1.57, dist: 5 },
  map: { x: -2.6, z: -29, yaw: -2.6, pitch: 0.45, dist: 4 },
  well: { x: -8.4, z: -13.4, yaw: -2.3, camYaw: -1.5, dist: 5, pitch: 0.2 },
  board: { x: -2.7, z: -13.2, yaw: -1, camYaw: -0.45, dist: 4.5 },
  gate: { x: 0, z: 9, yaw: Math.PI, camYaw: Math.PI, pitch: 0.3, dist: 10 },
  clearing: { x: -52, z: 53, yaw: -0.75, dist: 9, pitch: 0.3 },
  raiders: { x: 50, z: 84, yaw: 0.7, dist: 9, pitch: 0.3 },
  pond: { x: -62, z: 50, yaw: -Math.PI / 2, dist: 8, pitch: 0.35 },
  beck: { x: -69, z: 82, yaw: -1.1, dist: 7, pitch: 0.2 },
  forest: { x: 0, z: 14, dist: 9 },
  hunter: { x: zone.hunter.x - 2.2, z: zone.hunter.z + 2.8, yaw: 2.4, camYaw: 3, pitch: 0.4, dist: 4.5 },
  ogre: { x: zone.ogre.x, z: zone.ogre.z - 9, dist: 9 },
  crypt: { x: 55, z: 66, yaw: Math.PI / 2, dist: 9 },
  insideCrypt: { x: 300, z: 13, pitch: 0.35, dist: 11 },
  insideMine: { x: -300, z: 17, pitch: 0.35, dist: 9 },
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { at: { type: 'string' }, gear: { type: 'string' }, hud: { type: 'boolean' }, phone: { type: 'boolean' }, bare: { type: 'boolean' }, filled: { type: 'boolean' } },
});
const chosen = Object.entries(VIEWS).filter(([name]) => (positionals.length ? positionals.includes(name) : !values.at));
const unknown = positionals.filter((name) => !VIEWS[name]);
if (unknown.length) throw new Error(`No view called ${unknown.join(', ')}. There are ${Object.keys(VIEWS).join(', ')}.`);
if (values.at) {
  const [x, z, yaw = 0] = values.at.split(',').map(Number);
  chosen.push(['at', { x, z, yaw }]);
}

await studio(values, async (s) => {
  if (values.gear) await s.debug({ kind: 'equipSet', set: values.gear as DebugGearSet });
  // Wherever the first of them happens to grow
  const pine = await s.page.evaluate(() => (window.__reclaimer.game as unknown as { world: { trees: { x: number; z: number; heart?: boolean }[] } }).world.trees.find((t) => t.heart)!);
  Object.assign(VIEWS.heartwood, { x: pine.x, z: pine.z - 3 });
  if (values.filled) await s.page.evaluate(() => void (window.__reclaimer.game.state.flags.orderFilled = true));
  for (const [name, view] of chosen) {
    await s.stand(view);
    // For the camera to arrive and what is new here to load.
    await s.page.waitForTimeout(1500);
    await s.shoot(name);
    console.log(`${OUT}/${name}.png`);
  }
});
