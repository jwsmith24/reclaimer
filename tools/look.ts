// Pictures of places in the game, to check models and scenery by eye.
//   npm run look                          every view
//   npm run look -- crypt hero            only these
//   npm run look -- --at 12,30,1.57       anywhere: x,z and which way to face
// --gear wolfhide|iron, --built (every building repaired), --graphics high|low, --hud, --phone
import { parseArgs } from 'node:util';
import type { DebugGearSet } from '../src/core/types';
import zone from '../src/config/zone-forest.json' with { type: 'json' };
import { OUT, studio, type View } from './studio.ts';

/** Add a view here for each new place. */
const VIEWS: Record<string, View> = {
  hero: { x: 0, z: -14, camYaw: Math.PI + 0.5, pitch: 0.15, dist: 4 },
  outpost: { x: 0, z: -18, pitch: 0.35, dist: 10 },
  wick: { x: 0, z: -11.5, yaw: 0, dist: 6 },
  edda: { x: 1.4, z: -9.9, yaw: 0.75, camYaw: 1.1, pitch: 0.15, dist: 3 },
  bess: { x: 1.2, z: -13.4, yaw: 3.7, camYaw: 3.9, pitch: 0.2, dist: 3.5 },
  anna: { x: -4.2, z: -7.8, yaw: 3.8, camYaw: 3.75, pitch: 0.15, dist: 3 },
  cart: { x: 50, z: 86, yaw: 0.7, dist: 7 },
  wreck: { x: 53.6, z: 90.6, yaw: 0.95, dist: 3.5, pitch: 0.3 },
  roadCamp: { x: 21, z: 42, yaw: 0.6, dist: 6 },
  study: { x: -11, z: -9.6, yaw: Math.PI, pitch: 0.5, dist: 3.6 },
  pell: { x: 3.4, z: -3, yaw: 2.4, camYaw: 1.9, pitch: 0.1, dist: 2.6 },
  miners: { x: -45.6, z: 139.4, yaw: -1.8, camYaw: -1, pitch: 0.2, dist: 3.2 },
  mill: { x: -56.8, z: 56.6, yaw: -0.75, dist: 6, pitch: 0.25 },
  pond: { x: -62, z: 50, yaw: -Math.PI / 2, dist: 8, pitch: 0.35 },
  beck: { x: -69, z: 82, yaw: -1.1, dist: 7, pitch: 0.2 },
  wheel: { x: -69.6, z: 71.6, yaw: 2.16, dist: 5, pitch: 0.15 },
  garrick: { x: -62.5, z: 53.6, yaw: -1.1, camYaw: -1, pitch: 0.15, dist: 3 },
  nessa: { x: -53.2, z: 65, yaw: -0.6, camYaw: -0.3, pitch: 0.15, dist: 3 },
  forest: { x: 0, z: 14, dist: 9 },
  hunter: { x: zone.hunter.x - 2.2, z: zone.hunter.z + 2.8, yaw: 2.4, camYaw: 3, pitch: 0.4, dist: 4.5 },
  ogre: { x: zone.ogre.x, z: zone.ogre.z - 9, dist: 9 },
  crypt: { x: 55, z: 66, yaw: Math.PI / 2, dist: 9 },
  insideCrypt: { x: 300, z: 13, pitch: 0.35, dist: 11 },
  insideMine: { x: -300, z: 17, pitch: 0.35, dist: 9 },
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { at: { type: 'string' }, gear: { type: 'string' }, hud: { type: 'boolean' }, phone: { type: 'boolean' }, built: { type: 'boolean' }, graphics: { type: 'string' } },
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
  await s.debug({ kind: 'settle' });
  if (values.built) await s.repair();
  for (const [name, view] of chosen) {
    await s.stand(view);
    // For the camera to arrive and what is new here to load.
    await s.page.waitForTimeout(1500);
    const as = [name, values.built && 'built', values.graphics, values.phone && 'phone'].filter(Boolean).join('-');
    await s.shoot(as);
    console.log(`${OUT}/${as}.png`);
  }
});
