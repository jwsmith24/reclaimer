// What each place costs to draw: how many separate drawings a frame takes, how many triangles, and how long the page works on it.
//   npm run cost            as a phone, with the processor slowed to about a phone's
//   npm run cost -- --desktop
//   npm run cost -- camp floor   only these
import { chromium, devices } from '@playwright/test';
import { createServer } from 'vite';
import { Play } from '../e2e/play.ts';

const SPOTS = { shop: [0, 599, 0], camp: [0.6, -15, Math.PI], forest: [0, 30, 0], scouts: [-52, 53, -0.75], raiders: [50, 84, 0.7], minecamp: [-52, 112, 0], mine: [-300, 17, 0], chasm: [-301, 46, 0], lair: [300, 13, 0], altar: [300, 37, 0], foundry: [0, -986, 0], line: [0, -981.5, -Math.PI / 2], floor: [-5, -964, -Math.PI / 2] } as Record<string, [number, number, number]>;
const desktop = process.argv.includes('--desktop');
const server = await createServer({ server: { port: 5200 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const { defaultBrowserType: _webkit, ...iPhone } = devices['iPhone 13'];
  const page = await browser.newPage({ ...(desktop ? { viewport: { width: 1280, height: 720 } } : iPhone), baseURL: server.resolvedUrls!.local[0] });
  await page.addInitScript(() => {
    const c = { draws: 0, tris: 0, work: 0, frames: 0, worst: 0 };
    (window as unknown as { cost: typeof c }).cost = c;
    const gl = WebGL2RenderingContext.prototype;
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) {
      const was = gl[k] as (...a: number[]) => void;
      (gl as unknown as Record<string, unknown>)[k] = function (this: WebGL2RenderingContext, ...a: number[]) {
        c.draws++;
        const many = k.endsWith('Instanced') ? a[a.length - 1] : 1;
        if (a[0] === 4) c.tris += ((k.startsWith('drawElements') ? a[1] : a[2]) / 3) * many;
        return was.apply(this, a);
      };
    }
    const raf = window.requestAnimationFrame.bind(window);
    let last = -1;
    window.requestAnimationFrame = (f) =>
      raf((t) => {
        const s = performance.now();
        f(t);
        const took = performance.now() - s;
        c.work += took;
        c.worst = Math.max(c.worst, took);
        if (t !== last) c.frames++;
        last = t;
      });
  });
  const play = new Play(page, !desktop);
  await play.start();
  await page.evaluate(() => {
    const { game, focus } = window.__reclaimer;
    focus.adapts = false;
    game.cfg.enemies.damageMultiplier = 0;
    for (const t of Object.values(game.cfg.enemies.types)) t.aggroRadius = 0;
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'giveLantern' } });
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'openFoundry' } });
  });
  if (!desktop) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
  console.log('place        draws  triangles  ms a frame  worst  frames/s');
  const asked = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  for (const [name, [x, z, yaw]] of Object.entries(SPOTS).filter(([n]) => !asked.length || asked.includes(n))) {
    await page.evaluate(({ x, z, yaw }) => {
      const { game, controller } = window.__reclaimer;
      const p = game.state.entities['player-1'];
      if (p.type !== 'player') return;
      game.placePlayer(p, { x, z }, yaw);
      Object.assign(controller, { pos: { ...p.pos }, yaw, camYaw: yaw, camPitch: 0.3, camDist: 8 });
    }, { x, z, yaw });
    await page.waitForTimeout(3000);
    const c = await page.evaluate(async () => {
      const { cost } = window as unknown as { cost: Record<string, number> };
      for (const k in cost) cost[k] = 0;
      await new Promise((done) => setTimeout(done, 4000));
      return { ...cost };
    });
    const per = (v: number) => v / c.frames;
    console.log(name.padEnd(10), per(c.draws).toFixed(0).padStart(7), per(c.tris).toFixed(0).padStart(10), per(c.work).toFixed(1).padStart(11), c.worst.toFixed(0).padStart(6), (c.frames / 4).toFixed(0).padStart(9));
  }
} finally {
  await browser.close();
  await server.close();
}
