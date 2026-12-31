import { expect, test } from './test';

test('the debug panel is only there with ?debug in the address', async ({ play, page }) => {
  const panel = page.locator('.debug-panel');
  await play.start();
  await expect(page.locator('.player-name')).toBeVisible();
  await page.keyboard.press('`');
  await expect(panel).toHaveCount(0);

  await page.goto('/?debug');
  await play.wake();
  await play.press(page.getByRole('button', { name: 'Continue' }));
  await play.press(panel.locator('.debug-head'));
  await expect(panel.getByRole('button', { name: 'Goblin clearing' })).toBeVisible();
  await page.keyboard.press('`');
  await expect(panel).toHaveClass(/collapsed/);
});

test('the frame counter shows with ?fps, or from the debug panel, and covers nothing', async ({ play, page }) => {
  const fps = page.locator('.fps');
  await play.start();
  await expect(page.locator('.player-name')).toBeVisible();
  await expect(fps).toHaveCount(0);

  await page.goto('/?fps');
  await play.wake();
  await play.press(page.getByRole('button', { name: 'Continue' }));
  await expect(page.locator('.intro')).toHaveCount(0);
  await expect(fps).toHaveCSS('opacity', '1');
  await expect(fps).toHaveText(/^\d+ fps, \d+ lateworst \d+ ms$/, { timeout: 30_000 });
  const { width, height } = page.viewportSize()!;
  for (const size of [{ width, height }, { width: height, height: width }]) {
    await page.setViewportSize(size);
    // The longest it gets.
    const covers = await fps.evaluate((el) => {
      el.children[0].textContent = '120 fps, 90 late';
      el.children[1].textContent = 'worst 1000 ms';
      const a = el.getBoundingClientRect();
      const inside = a.left >= 0 && a.top >= 0 && a.right <= innerWidth && a.bottom <= innerHeight;
      const others = document.querySelectorAll('.unit-frame, .quest-tracker, .combat-log, .stance-bar, .xp-bar, .ability, .ability-name, .compass, .stick, .stick-hint, .thumb-row, .use-button, .menu, .touch-menu, .inventory, .help-panel');
      const hit = [...others].filter((o) => {
        const b = o.getBoundingClientRect();
        return b.width && b.height && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      });
      return [...(inside ? [] : ['the edge']), ...hit.map((o) => o.className)];
    });
    expect(covers).toEqual([]);
    await page.screenshot({ path: `shots/fps-${size.width}x${size.height}.png` });
  }

  await page.setViewportSize({ width, height });
  await page.goto('/?debug');
  await play.wake();
  await play.press(page.getByRole('button', { name: 'Continue' }));
  await expect(fps).toHaveCount(0);
  await play.press(page.locator('.debug-head'));
  await play.press(page.getByLabel('Frame counter'));
  await expect(fps).toBeVisible();
});
