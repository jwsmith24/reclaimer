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
