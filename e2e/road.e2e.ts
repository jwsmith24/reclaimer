import { expect, test } from './test';

test('a new game begins on the timber wagon, which sets you down in town', async ({ play, page }) => {
  await play.start('', true);
  await expect(page.locator('.zone-label')).toContainText('The Harrow\'s Watch Road');
  await expect(page.locator('.said')).toContainText("Don't blink");
  // Nothing you press moves you.
  const x = () => page.evaluate(() => window.__reclaimer.game.state.entities['player-1'].pos.x);
  const from = await x();
  await expect.poll(async () => Math.abs((await x()) - from)).toBeGreaterThan(1);
  await page.evaluate(() => (window.__reclaimer.game.state.road!.since -= 14_000));
  await expect(page.locator('.zone-label')).toContainText('Harrow\'s Watch');
  await expect(page.locator('.skip-ride')).toHaveCount(0);
  await expect(page.locator('.notices')).toContainText('Nobody looks up');
  await expect(page.locator('.quest-tracker')).toContainText('See Pell');
  await play.use('nessa', 'Talk');
  await expect(play.modal).toContainText('“');
});

test('the ride can be skipped, and is never seen again once saved', async ({ play, page }) => {
  await play.start('', true);
  await play.press(page.locator('.skip-ride'));
  await expect(page.locator('.skip-ride')).toHaveCount(0);
  await expect(page.locator('.zone-label')).toContainText('Sanctuary');
  await play.comeBack();
  await expect(page.locator('.skip-ride')).toHaveCount(0);
  await expect(page.locator('.zone-label')).toContainText('Sanctuary');
});
