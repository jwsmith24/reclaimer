// Pictures of the opening, one of each thing that is said, to check by eye how it is staged.
//   npm run opening           (--phone, --other for the last of the answers, --brief for none of the talk)
import { chromium, devices } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';

const phone = process.argv.includes('--phone');
/** A click would have the game take it for a computer. */
const press = phone ? 'tap' : 'click';
const server = await createServer({ server: { port: 5201 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium' });
try {
  await mkdir('shots', { recursive: true });
  const { defaultBrowserType: _webkit, ...iPhone } = devices['iPhone 13'];
  const page = await browser.newPage({ ...(phone ? { ...iPhone, deviceScaleFactor: 1 } : { viewport: { width: 1280, height: 720 } }), baseURL: server.resolvedUrls!.local[0] });
  page.on('pageerror', (e) => console.error('Error on the page:', e.message));
  await page.goto('/');
  await page.locator('.intro-start').waitFor({ timeout: 30_000 });
  await page.waitForTimeout(2500);
  await page.locator('.intro-start')[press]();
  await page.getByRole('button', { name: 'New Game' })[press]();
  const shoot = async (name: string, wait: number) => {
    await page.waitForTimeout(wait);
    await page.screenshot({ path: `shots/opening-${name}.png` });
  };
  await shoot('00-door', 1500);
  const second = process.argv.includes('--other');
  if (process.argv.includes('--brief')) {
    await page.getByRole('button', { name: 'Skip' })[press]();
    await page.locator('.intro').waitFor({ state: 'detached' });
  }
  for (let i = 1; i < 20 && (await page.locator('.intro').count()); i++) {
    await shoot(String(i).padStart(2, '0'), i === 1 ? 2000 : 2600);
    console.log(i, (await page.locator('.intro').innerText()).replace(/\n+/g, ' | '));
    const name = page.locator('#player-name');
    const replies = page.locator('.reply');
    if (await name.isVisible()) {
      await name.fill('Jake');
      await name.press('Enter');
    } else await (second ? replies.last() : replies.first())[press]();
    await page.waitForTimeout(700);
  }
  // On your own two feet: the rack, the gate, the way through, and the jar.
  const stand = (x: number, z: number, yaw: number) => page.evaluate(([x, z, yaw]) => {
    const { game, controller } = window.__reclaimer;
    game.placePlayer(game.state.entities['player-1'] as never, { x, z }, yaw);
    Object.assign(controller, { ready: false });
  }, [x, z, yaw]);
  await shoot('20-shop', 1500);
  console.log('flags', JSON.stringify(await page.evaluate(() => window.__reclaimer.game.state.flags)));
  await stand(3.9, 599.1, Math.PI / 2);
  await shoot('21-rack', 1500);
  await page.keyboard.press('e');
  await shoot('22-taken', 600);
  await stand(2.6, 601.6, 0);
  await page.waitForTimeout(600);
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.__reclaimer.game.state.entities['player-1'].pos.z < 300);
  await page.keyboard.down('w');
  await shoot('23-through', 1500);
  await page.keyboard.up('w');
  await shoot('24-arrive', 5000);
  await shoot('25-clearing', 6500);
  await stand(1.5, -17, 0.9);
  await shoot('25b-wolf', 1200);
  await page.evaluate(() => {
    const game = window.__reclaimer.game as never as { state: { entities: Record<string, { state: string }> }; finishGather(p: unknown, id: string): void; makeRoom(): void };
    for (const id of ['jar-wolf-0', 'jar-wolf-1']) game.state.entities[id].state = 'dead';
    for (const id of ['jar-tree-0', 'jar-tree-1', 'jar-tree-2']) game.finishGather(game.state.entities['player-1'], id);
  });
  const jar = await page.evaluate(() => window.__reclaimer.game.state.entities.jar.pos);
  await stand(jar.x - 1.3, jar.z - 1.5, 0.7);
  await shoot('26-spot', 1500);
  await page.keyboard.press('e');
  await shoot('27-opening', 1500);
  await shoot('28-bursts', 1000);
  await shoot('29-up', 400);
  await shoot('30-camp', 2600);
} finally {
  await browser.close();
  await server.close();
}
