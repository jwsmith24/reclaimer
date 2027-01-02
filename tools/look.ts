// Pictures of places in the game, to check models and scenery by eye.
//   npm run look                          every view
//   npm run look -- forge hero            only these
//   npm run look -- --at 12,30,1.57       anywhere: x,z and which way to face
// --gear wolfhide|iron, --hud, --phone, --bare (before anything is built), --lantern, --great (the forge with its heart in)
import { parseArgs } from 'node:util';
import type { DebugGearSet } from '../src/core/types';
import zone from '../src/config/zone-forest.json' with { type: 'json' };
import { OUT, studio, type View } from './studio.ts';

/** Add a view here for each new place. */
/** `when` waits for a moment in a round: how long one is and how far into it, in seconds. `fight` has the Foreman at his work. */
const VIEWS: Record<string, View & { when?: [number, number]; fight?: number; hp?: number }> = {
  hero: { x: 0, z: -20, camYaw: Math.PI + 0.5, pitch: 0.15, dist: 4 },
  heroBack: { x: 0, z: 14, camYaw: 0.35, pitch: 0.15, dist: 4 },
  heroFront: { x: 0, z: 14, camYaw: Math.PI - 0.5, pitch: 0.12, dist: 4 },
  arrival: { x: zone.gate.x + 2.2, z: zone.gate.z + 2.6, yaw: Math.PI + 0.7, dist: 7, pitch: 0.2 },
  heartwood: { x: 0, z: 0, dist: 8, pitch: 0.1 },
  shop: { x: 0, z: 599, pitch: 0.5, dist: 7.5 },
  counter: { x: -1.6, z: 599.8, pitch: 0.25, dist: 5 },
  hearth: { x: 2.8, z: 597.2, yaw: Math.PI / 2, pitch: 0.3, dist: 5 },
  camp: { x: 0.6, z: -15, yaw: Math.PI, pitch: 0.35, dist: 11 },
  forge: { x: 6.2, z: -22.9, yaw: Math.PI / 2, pitch: 0.3, dist: 6 },
  forgeClose: { x: 7.4, z: -21.6, yaw: 2.2, pitch: 0.3, dist: 2.6 },
  heart: { x: 7.9, z: -24.2, yaw: 1, camYaw: 1.75, pitch: 0.18, dist: 2.4 },
  latheClose: { x: -7.4, z: -22, yaw: -1.57, pitch: 0.35, dist: 2.6 },
  cookpot: { x: 0.8, z: -18.6, yaw: Math.PI + 0.3, pitch: 0.35, dist: 2.6 },
  smelter: { x: 6.4, z: -16.2, yaw: Math.PI / 2, pitch: 0.3, dist: 5 },
  machines: { x: -6.2, z: -22.2, yaw: -Math.PI / 2, pitch: 0.35, dist: 6 },
  map: { x: -3.6, z: -29.2, yaw: Math.PI, pitch: 0.45, dist: 4 },
  gate: { x: 0, z: 9, yaw: Math.PI, camYaw: Math.PI, pitch: 0.3, dist: 10 },
  clearing: { x: -52, z: 53, yaw: -0.75, dist: 9, pitch: 0.3 },
  fisher: { x: -66.6, z: 66.9, yaw: 0.6, camYaw: 0.1, pitch: 0.16, dist: 1.8 },
  note: { x: zone.note.x + 0.7, z: zone.note.z - 1.1, yaw: -1.8, dist: 2.6, pitch: 0.5 },
  raiders: { x: 50, z: 84, yaw: 0.7, dist: 9, pitch: 0.3 },
  pond: { x: -62, z: 50, yaw: -Math.PI / 2, dist: 8, pitch: 0.35 },
  beck: { x: -69, z: 82, yaw: -1.1, dist: 7, pitch: 0.2 },
  forest: { x: 0, z: 14, dist: 9 },
  ogre: { x: zone.ogre.x, z: zone.ogre.z - 9, pitch: 0.3, dist: 9 },
  foundry: { x: 2, z: -1012, pitch: 0.25, dist: 9 },
  oreCart: { x: 3.2, z: -1017.5, yaw: 0.35, pitch: 0.3, dist: 5 },
  ember: { x: -17, z: -926.6, yaw: 0, pitch: 0.25, dist: 7, when: [14, 11] },
  emberPit: { x: -32.5, z: -969.5, yaw: -2.6, pitch: 0.25, dist: 6, when: [14, 11] },
  ceiling: { x: 2, z: -1012, pitch: -0.45, dist: 6 },
  wheels: { x: -24, z: -943.5, yaw: 1.5708, pitch: -0.12, dist: 7 },
  foundryPit: { x: -44, z: -976.5, yaw: 2.2, pitch: 0.5, dist: 12 },
  foundryDoor: { x: 4, z: -1026, yaw: Math.PI, pitch: 0.25, dist: 8 },
  foundryFloor: { x: -5, z: -964, yaw: -Math.PI / 2, pitch: 0.3, dist: 10 },
  line: { x: 0, z: -981.5, yaw: -Math.PI / 2, pitch: 0.35, dist: 10 },
  press: { x: -20, z: -981.5, yaw: -Math.PI / 2, pitch: 0.3, dist: 9, when: [4.2, 2.2] },
  furnace: { x: -45.5, z: -965, yaw: 0, pitch: 0.35, dist: 10, when: [7, 6.1] },
  casting: { x: -29.5, z: -931, yaw: Math.PI / 2, pitch: 0.4, dist: 10, when: [14, 5.5] },
  foreman: { x: -14, z: -950, yaw: -Math.PI / 2, pitch: 0.45, dist: 11, fight: 7.3 },
  foremanRush: { x: -14, z: -950, yaw: -Math.PI / 2, pitch: 0.45, dist: 11, fight: 27, hp: 0.6 },
  behindOgre: { x: -302.5, z: 72.5, yaw: 0.25, pitch: 0.2, dist: 5 },
  lair: { x: 300, z: 13, pitch: 0.35, dist: 11 },
  altar: { x: 300, z: 37, pitch: 0.35, dist: 10 },
  chasm: { x: -301, z: 46, pitch: 0.4, dist: 10 },
  lairDoor: { x: -318, z: 21, yaw: -Math.PI / 2, pitch: 0.3, dist: 8 },
  rockfall: { x: -297, z: 21.5, yaw: Math.PI / 2, pitch: 0.3, dist: 8 },
  mineCamp: { x: -52, z: 112, pitch: 0.35, dist: 11 },
  insideMine: { x: -300, z: 17, pitch: 0.35, dist: 9 },
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { at: { type: 'string' }, gear: { type: 'string' }, hud: { type: 'boolean' }, phone: { type: 'boolean' }, bare: { type: 'boolean' }, lantern: { type: 'boolean' }, great: { type: 'boolean' } },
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
  // Nobody is there to draw until the way is open.
  if (chosen.some(([, v]) => v.z < -500)) {
    await s.debug({ kind: 'openFoundry' });
    await s.page.waitForTimeout(3000);
  }
  if (values.great) await s.page.evaluate(() => void (window.__reclaimer.game.state.forgeTier = 4));
  if (values.lantern) await s.debug({ kind: 'giveLantern' });
  // Wherever the first of them happens to grow
  const pine = await s.page.evaluate(() => (window.__reclaimer.game as unknown as { world: { trees: { x: number; z: number; heart?: boolean }[] } }).world.trees.find((t) => t.heart)!);
  Object.assign(VIEWS.heartwood, { x: pine.x, z: pine.z - 3 });
  for (const [name, view] of chosen) {
    await s.stand(view);
    // For the camera to arrive and what is new here to load.
    await s.page.waitForTimeout(1500);
    // So many seconds into it, with so much of his health left
    if (view.fight) {
      await s.page.evaluate(({ fight = 0, hp = 1 }) => {
        const { game } = window.__reclaimer;
        game.cfg.enemies.damageMultiplier = 0;
        game.cfg.enemies.types.magmaGolem.speed = 0;
        const him = game.state.entities['magma-golem'];
        const since = Date.now() - fight * 1000;
        if (him.type === 'enemy') Object.assign(him, { state: 'chase', targetId: 'player-1', hp: him.maxHp * hp, fight: { since, phase: hp > 0.7 ? 0 : hp > 0.4 ? 1 : 2, at: since, run: 0 } });
      }, view);
      await s.page.waitForTimeout(500);
    }
    if (view.when) await s.page.waitForFunction(([every, at]) => Math.abs(((Date.now() / 1000) % every) - at) < 0.12, view.when, { polling: 30 });
    await s.shoot(name);
    console.log(`${OUT}/${name}.png`);
  }
});
