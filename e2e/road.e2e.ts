import { expect, test } from './test';

test('a new game begins on the road, where goblins fall on the wagon and make off with the smith’s cart', async ({ play, page }) => {
  await play.start('', true);
  await expect(page.locator('.zone-label')).toContainText('The South Road');
  await expect(page.locator('.said')).toContainText("That's it?");
  // Nobody stands about talking to be helped, and nothing you press moves you.
  const z = () => page.evaluate(() => window.__reclaimer.game.state.entities['player-1'].pos.z);
  const from = await z();
  await expect.poll(z).toBeGreaterThan(from + 1);
  // On to where it happens
  await page.evaluate(() => (window.__reclaimer.game.state.road!.since -= 12_000));
  await expect(page.locator('.said', { hasText: 'Goblins!' })).toBeVisible();
  await expect(page.locator('.skip-ride')).toHaveCount(0);
  await expect(page.locator('.nameplate', { hasText: 'Thornwood Archer' }).first()).toBeAttached();
  const kill = () =>
    page.evaluate(() => {
      const { state } = window.__reclaimer.game;
      for (const e of Object.values(state.entities)) if (e.type === 'enemy' && e.packId === 'road') Object.assign(e, { state: 'dead', targetId: null });
      if (state.road?.haulAt) state.road.haulAt -= 15_000;
      return state.road?.phase;
    });
  await expect.poll(kill, { timeout: 15_000 }).toBe('after');
  await page.evaluate(() => (window.__reclaimer.game.state.road!.since -= 11_000));
  await expect(page.locator('.notices, .messages').first()).toContainText('Climb back on the wagon');
  await play.use('wagon', 'Climb up');
  await expect(page.locator('.zone-label')).toContainText('Ruined Outpost');
  await play.use('wick', 'Talk');
  await expect(play.modal).toContainText('There it is');
});

test('somebody who has been up the road before can skip it, and never sees it again once saved', async ({ play, page }) => {
  await play.start('', true);
  await play.press(page.locator('.skip-ride'));
  await expect(page.locator('.zone-label')).toContainText('Ruined Outpost');
  await play.comeBack();
  await expect(page.locator('.zone-label')).toContainText('Ruined Outpost');
  await expect(page.locator('.skip-ride')).toHaveCount(0);
});
