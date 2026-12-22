import { test as base, expect } from '@playwright/test';
import { Play } from './play';

/** `drawn` is for the few tests about what the 3D view looks like. The rest are far quicker without it. */
export const test = base.extend<{ drawn: boolean; play: Play }>({
  drawn: [false, { option: true }],
  play: async ({ page, hasTouch, drawn }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const play = new Play(page, !!hasTouch);
    if (!drawn) await play.skipDrawing();
    await use(play);
    expect(errors, 'errors on the page').toEqual([]);
  },
});
export { expect };
