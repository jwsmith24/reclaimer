// Pictures of work as it is done, to check swings, chips and falling trees by eye.
//   npm run work -- chop mine fell smelter forge stitcher lathe flask campfire
import { OUT, sheet, studio } from './studio.ts';

const JOBS = ['chop', 'mine', 'fell', 'smelter', 'forge', 'stitcher', 'lathe', 'flask', 'campfire'] as const;
/** What each machine is given to do. */
const MAKES = { smelter: 'ironIngot', forge: 'ironAxe', stitcher: 'wolfhideJerkin', lathe: 'woodenHandle', flask: 'healthPotion', campfire: 'roastMeat' } as const;
const isMachine = (j: string): j is keyof typeof MAKES => j in MAKES;
const chosen = JOBS.filter((j) => process.argv.length < 3 || process.argv.includes(j));

await studio({}, async (s) => {
  await s.freeze();
  for (const job of chosen) {
    const at = await s.page.evaluate((job) => {
      const { game } = window.__reclaimer;
      const { state } = game;
      const p = state.entities['player-1'];
      if (p.type !== 'player') throw new Error('nobody there');
      p.bag = p.bag.map(() => null);
      p.bag[0] = { item: 'ironAxe', count: 1 };
      Object.assign(state.stash, { ore: 50, wood: 50, pelt: 50, herb: 50, redcap: 50, meat: 50, ironIngot: 50, woodenHandle: 50 });
      const { trees } = (game as unknown as { world: { trees: { x: number; z: number; heart?: boolean }[] } }).world;
      const node = Object.values(state.entities).find((e) => e.type === 'node' && e.nodeType === (job === 'chop' ? 'tree' : 'rock'))!;
      const { x, z } = job === 'fell' ? trees.find((t) => t.heart)! : (game.cfg.zone.structures.find((x) => x.id === job)?.work?.stand ?? (job === 'campfire' ? { x: state.entities.campfire.pos.x - 1.7, z: state.entities.campfire.pos.z } : node.pos));
      return { x, z };
    }, job);
    // The machines are along both sides of the clearing.
    const yaw = isMachine(job) && at.x < -3 ? -Math.PI / 2 : Math.PI / 2;
    await s.stand({ x: at.x - (isMachine(job) ? 0 : 1.5), z: at.z, yaw, camYaw: yaw + 0.9, pitch: 0.15, dist: job === 'fell' ? 11 : 4.5 });
    await s.skip(400);
    const making = isMachine(job) ? MAKES[job] : null;
    await s.page.evaluate(([job, making]) => {
      const { game } = window.__reclaimer;
      const { state } = game;
      const p = state.entities['player-1'];
      const { trees } = (game as unknown as { world: { trees: { heart?: boolean }[]; missing: Set<string> } }).world;
      const node = Object.values(state.entities).find((e) => e.type === 'node' && e.nodeType === (job === 'chop' ? 'tree' : 'rock'))!;
      game.handle(
        job === 'fell'
          ? { type: 'interact', entityId: p.id, treeIndex: trees.findIndex((t) => t.heart) }
          : job === 'smelter'
            ? { type: 'smelt', entityId: p.id, output: making, count: 5 }
            : job === 'campfire'
              ? { type: 'craft', entityId: p.id, item: making }
              : making
                ? { type: 'order', entityId: p.id, shop: job, output: making }
                : { type: 'interact', entityId: p.id, targetId: node.id },
      );
    }, [job, making] as const);
    const frames = [];
    // An old pine takes ten blows before anything happens.
    if (job === 'fell') await s.skip(7400);
    const each = job === 'fell' ? 420 : 200;
    for (let i = 1; i <= 8; i++) {
      await s.skip(each);
      frames.push({ label: `${job} ${i * each} ms`, png: await s.page.screenshot() });
    }
    await sheet(s.page, `work-${job}`, 4, frames);
    console.log(`${OUT}/work-${job}.png`);
  }
});
