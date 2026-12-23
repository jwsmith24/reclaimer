import { test as base, expect } from '@playwright/test';
import { Play } from './play';

/** `drawn` is for the few tests about what the 3D view looks like. The rest are far quicker without it. */
export const test = base.extend<{ drawn: boolean; play: Play }>({
  drawn: [false, { option: true }],
  play: async ({ page, hasTouch, drawn }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // three.js goes on without what it can't draw, and only says so here.
    page.on('console', (m) => m.text().includes('Shader Error') && errors.push(m.text().slice(0, 600)));
    const play = new Play(page, !!hasTouch);
    if (!drawn) await play.skipDrawing();
    await use(play);
    expect(errors, 'errors on the page').toEqual([]);
  },
});
export { expect };
