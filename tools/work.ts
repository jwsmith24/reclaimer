// Pictures of work as it is done, to check swings, chips and falling trees by eye.
//   npm run work -- chop mine smith fell
import { OUT, sheet, studio } from './studio.ts';

const JOBS = ['chop', 'mine', 'smith', 'build', 'fell'] as const;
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
      Object.assign(state.stash, { ore: 50, wood: 50 });
      const { trees } = (game as unknown as { world: { trees: { x: number; z: number; heart?: boolean }[] } }).world;
      const node = Object.values(state.entities).find((e) => e.type === 'node' && e.nodeType === (job === 'chop' ? 'tree' : 'rock'))!;
      const { x, z } = job === 'fell' ? trees.find((t) => t.heart)! : job === 'smith' ? game.cfg.zone.structures.find((x) => x.id === 'forge')!.work!.stand : job === 'build' ? state.entities.stash.pos : node.pos;
      return { x, z };
    }, job);
    const near = job === 'smith' ? 0 : job === 'build' ? 1.8 : 1.5;
    await s.stand({ x: at.x - near, z: at.z, yaw: Math.PI / 2, camYaw: Math.PI / 2 + 0.9, pitch: 0.15, dist: job === 'fell' ? 11 : 4.5 });
    await s.skip(400);
    await s.page.evaluate((job) => {
      const { game } = window.__reclaimer;
      const { state } = game;
      const p = state.entities['player-1'];
      const { trees } = (game as unknown as { world: { trees: { heart?: boolean }[]; missing: Set<string> } }).world;
      const node = Object.values(state.entities).find((e) => e.type === 'node' && e.nodeType === (job === 'chop' ? 'tree' : 'rock'))!;
      const stash = state.entities.stash;
      if (job === 'build' && stash.type === 'structure') stash.unbuilt = true;
      game.handle(
        job === 'fell'
          ? { type: 'interact', entityId: p.id, treeIndex: trees.findIndex((t) => t.heart) }
          : job === 'smith'
            ? { type: 'order', entityId: p.id, shop: 'forge', output: 'ironAxe' }
            : job === 'build'
              ? { type: 'build', entityId: p.id, structureId: 'stash' }
              : { type: 'interact', entityId: p.id, targetId: node.id },
      );
    }, job);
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
