import { chromium, devices, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { Play } from '../e2e/play.ts';
import type { DebugAction } from '../src/core/types';

/** Where the hero stands (north is +z, east is -x), and where the camera looks from. Angles are in radians. */
export interface View {
  x: number;
  z: number;
  /** Which way the hero faces: 0 is north. */
  yaw?: number;
  /** Which way the camera faces, if not the same way. Add half a turn to see the hero's face. */
  camYaw?: number;
  /** How far down the camera looks. */
  pitch?: number;
  dist?: number;
}

export const OUT = 'shots';

/** Opens the game with enemies minding their own business, does the work, and closes everything again. */
export async function studio(options: { phone?: boolean; hud?: boolean; bare?: boolean }, work: (s: Studio) => Promise<void>) {
  const server = await createServer({ server: { port: 5200 }, logLevel: 'error' });
  await server.listen();
  // The full browser uses a graphics card if there is one.
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const { defaultBrowserType: _webkit, ...iPhone } = devices['iPhone 13'];
    const page = await browser.newPage({
      ...(options.phone ? { ...iPhone, deviceScaleFactor: 1 } : { viewport: { width: 1280, height: 720 } }),
      baseURL: server.resolvedUrls!.local[0],
    });
    page.on('pageerror', (e) => {
      console.error('Error on the page:', e.message);
      process.exitCode = 1;
    });
    await page.clock.install();
    const play = new Play(page, !!options.phone);
    await play.start('', options.bare ? 'cold' : 'built');
    await page.evaluate(() => void (window.__reclaimer.focus.adapts = false));
    await page.waitForFunction(() => window.__reclaimer.contacts.version > 0);
    if (!options.phone) await page.keyboard.press('h');
    if (!options.hud) await page.addStyleTag({ content: '.hud { display: none }' });
    await mkdir(OUT, { recursive: true });
    await work(new Studio(page));
  } finally {
    await browser.close();
    await server.close();
  }
}

export class Studio {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  debug(action: DebugAction) {
    return this.page.evaluate((action) => window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action }), action);
  }

  async stand({ x, z, yaw = 0, camYaw = yaw, pitch = 0.25, dist = 8 }: View) {
    await this.page.evaluate(
      ({ x, z, yaw, camYaw, pitch, dist }) => {
        const { game, controller } = window.__reclaimer;
        for (const type of Object.values(game.cfg.enemies.types)) type.aggroRadius = 0;
        const p = game.state.entities['player-1'];
        if (p.type !== 'player') return;
        game.placePlayer(p, { x, z }, yaw);
        Object.assign(controller, { closeIn: false, pos: { ...p.pos }, yaw, camYaw, camPitch: pitch, camDist: dist });
      },
      { x, z, yaw, camYaw, pitch, dist },
    );
  }

  /** Keeps the camera facing as it is, where it would otherwise swing round behind the hero. */
  async holdCamera() {
    await this.page.evaluate(() => {
      const { controller } = window.__reclaimer;
      const camYaw = (controller as { camYaw: number }).camYaw;
      Object.defineProperty(controller, 'camYaw', { get: () => camYaw, set: () => {} });
    });
  }

  /** Puts the ogre somewhere and targets it. It takes any amount of punishment, and does nothing about it. */
  async dummy(pos: { x: number; z: number }) {
    await this.page.evaluate((pos) => {
      const { game } = window.__reclaimer;
      const type = game.cfg.enemies.types.ogre;
      Object.assign(type, { speed: 0, specials: [], damageMin: 0, damageMax: 0, leashDistance: 999 });
      const ogre = game.state.entities.ogre;
      Object.assign(ogre, { pos, spawn: { ...pos }, yaw: Math.PI, hp: 1e6, maxHp: 1e6 });
      game.handle({ type: 'target', entityId: 'player-1', targetId: ogre.id });
    }, pos);
  }

  /** Stops the game's clock, so that it only moves with step(). However slow the drawing, every step is then exact. */
  async freeze() {
    // It can only stop at a time still to come, which a slow machine takes a while to agree on.
    await this.page.clock.pauseAt((await this.page.evaluate(() => Date.now())) + 5000);
  }

  async step(ms: number) {
    await this.page.clock.runFor(ms);
  }

  /** The same, drawing only the end of it, which is much quicker without a graphics card. */
  async skip(ms: number) {
    await this.page.evaluate(() => {
      const gl = WebGL2RenderingContext.prototype;
      for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) Object.defineProperty(gl, k, { value: Object.assign(() => {}, { drawn: gl[k] }), configurable: true, writable: true });
    });
    await this.step(Math.max(0, ms - 34));
    await this.page.evaluate(() => {
      const gl = WebGL2RenderingContext.prototype;
      for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) Object.defineProperty(gl, k, { value: (gl[k] as unknown as { drawn: unknown }).drawn, configurable: true, writable: true });
    });
    await this.step(Math.min(ms, 34));
  }

  shoot(name: string) {
    return this.page.screenshot({ path: `${OUT}/${name}.png` });
  }
}

/** Lays pictures out in rows on one sheet, in order, with what each one is. */
export async function sheet(page: Page, name: string, columns: number, frames: { label: string; png: Buffer }[]) {
  const blank = await page.context().browser()!.newPage();
  await blank.setContent(
    `<style>body{margin:0;display:inline-grid;grid-template-columns:repeat(${columns},auto);background:#111;color:#fff;font:14px sans-serif}figure{margin:0;position:relative}img{display:block}figcaption{position:absolute;left:6px;top:4px;text-shadow:0 0 3px #000}</style>` +
      frames.map((f) => `<figure><img src="data:image/png;base64,${f.png.toString('base64')}"><figcaption>${f.label}</figcaption></figure>`).join(''),
  );
  await blank.locator('body').screenshot({ path: `${OUT}/${name}.png` });
  await blank.close();
}
