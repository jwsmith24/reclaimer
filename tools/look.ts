// Pictures of places in the game, to check models and scenery by eye.
//   npm run look                          every view
//   npm run look -- crypt hero            only these
//   npm run look -- --at 12,30,1.57       anywhere: x,z and which way to face
// --gear wolfhide|iron, --hud, --phone
import { parseArgs } from 'node:util';
import type { DebugGearSet } from '../src/core/types';
import zone from '../src/config/zone-forest.json' with { type: 'json' };
import { OUT, studio, type View } from './studio.ts';

/** Add a view here for each new place. */
const VIEWS: Record<string, View> = {
  hero: { x: 0, z: -30, camYaw: Math.PI + 0.5, pitch: 0.15, dist: 4 },
  town: { x: 1, z: -34, yaw: 0, pitch: 0.4, dist: 14 },
  road: { x: 20, z: -46.5, yaw: -1.4, dist: 9 },
  office: { x: -6.8, z: -19.2, yaw: -1.6, dist: 7 },
  store: { x: 6.6, z: -21.5, yaw: 1.6, dist: 7 },
  forge: { x: 10.5, z: -36.5, yaw: 1.57, dist: 7 },
  sawmill: { x: -17.5, z: -47, yaw: -0.4, dist: 8 },
  bridge: { x: -27, z: -53, yaw: -1.4, dist: 9 },
  wheel: { x: -30.8, z: -44.6, yaw: -0.7, dist: 5, pitch: 0.2 },
  board: { x: 6.6, z: -41.6, yaw: -0.5, dist: 4 },
  study: { x: -9.4, z: -31.5, yaw: -1.57, pitch: 0.4, dist: 4 },
  pell: { x: -6.6, z: -20.4, yaw: -1.7, camYaw: -1.9, pitch: 0.1, dist: 2.6 },
  wick: { x: 3.1, z: -15.6, yaw: 0.2, dist: 3 },
  bess: { x: 7.4, z: -28.3, yaw: -0.7, camYaw: -0.6, pitch: 0.2, dist: 3.5 },
  edda: { x: -17.8, z: -39.2, yaw: 3.7, camYaw: 3.7, pitch: 0.15, dist: 3 },
  joss: { x: 12.6, z: -35.4, yaw: 2.4, camYaw: 2.3, pitch: 0.15, dist: 3 },
  anna: { x: -10.6, z: -29.4, yaw: 4, camYaw: 4.1, pitch: 0.15, dist: 3 },
  garrick: { x: -23.6, z: -18.6, yaw: 4, camYaw: 4.1, pitch: 0.15, dist: 3 },
  nessa: { x: 13.2, z: -45.2, yaw: 2.5, camYaw: 2.7, pitch: 0.15, dist: 3 },
  miners: { x: -45.6, z: 139.4, yaw: -1.8, camYaw: -1, pitch: 0.2, dist: 3.2 },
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
  options: { at: { type: 'string' }, gear: { type: 'string' }, hud: { type: 'boolean' }, phone: { type: 'boolean' } },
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
  for (const [name, view] of chosen) {
    await s.stand(view);
    // For the camera to arrive and what is new here to load.
    await s.page.waitForTimeout(1500);
    await s.shoot(name);
    console.log(`${OUT}/${name}.png`);
  }
});
