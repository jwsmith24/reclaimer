import { expect, test } from './test';

test('the lens and the frame go into a lantern, and a grappling hook goes over the chasm', async ({ play, page }) => {
  await play.start();
  const debug = (action: object) => page.evaluate((action) => window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action }), action);
  const upgrades = () => page.evaluate(() => (window.__reclaimer.game.state.entities['player-1'] as { upgrades: string[] }).upgrades);
  const goal = page.locator('.quest-tracker .goal');
  await expect(goal).toContainText('from the spider rocks');
  await expect(goal).toContainText('Through the gate');
  await expect(page.locator('.compass-goal')).toBeVisible();
  // And the way home, whenever that is somewhere else
  await expect(page.locator('.compass-home')).toBeHidden();
  await play.stand(0, 20);
  await expect(page.locator('.compass-home')).toBeVisible();

  await debug({ kind: 'giveLens' });
  await expect(goal).toContainText('Make the Everburning Lantern');
  await play.use('forge', 'Craft');
  await play.make('Everburning Lantern');
  await expect.poll(upgrades, { timeout: 20_000 }).toContain('lantern');
  await expect(goal).toContainText('Go down into the dark');

  await page.evaluate(() => void Object.assign(window.__reclaimer.game.state.stash, { darkIronIngot: 2, silkRope: 1 }));
  await play.use('forge', 'Craft');
  await play.make('Grappling Hook');
  await expect.poll(upgrades, { timeout: 20_000 }).toContain('grapplingHook');
  await expect(goal).toContainText('Cross the chasm');

  const z = () => page.evaluate(() => window.__reclaimer.game.state.entities['player-1'].pos.z);
  await play.use('chasm', 'Cross');
  const { maxZ } = await page.evaluate(() => window.__reclaimer.game.cfg.zone.mine.interior.chasm);
  await expect.poll(z, { timeout: 10_000 }).toBeGreaterThan(maxZ);
});
