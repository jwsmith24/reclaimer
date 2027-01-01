import { expect, test } from './test';

test('the mage gives a lantern for his lens, whose flash makes a wraith solid enough to kill for its chain', async ({ play, page }) => {
  await play.start();
  const debug = (action: object) => page.evaluate((action) => window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action }), action);
  const tracker = page.locator('.quest-tracker');
  const todo = async (text: string) => {
    if (play.touch && !(await page.locator('.tracker-button[aria-expanded=true]').count())) await play.press(page.locator('.tracker-button'));
    await expect(tracker).toContainText(text);
  };
  await todo('from the spider rocks');
  await todo('Through the gate');
  await expect(page.locator('.compass-goal')).toBeVisible();
  await expect(page.locator('.ability.flash')).toHaveCount(0);

  await debug({ kind: 'giveLens' });
  await todo('Talk to the mage');
  await play.use('mage', 'Talk');
  await play.answer('Here’s the frame, and your lens');
  await expect(page.locator('.dialogue')).toContainText('Everburning Lantern');
  await play.answer('What does it do?', 'And if that’s not enough?', 'I’ll get the chain');

  // Everything is dead after `use`, so the wraith gets up again for this.
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    const w = game.state.entities.wraith;
    if (w.type !== 'enemy') return;
    game.cfg.enemies.damageMultiplier = 0;
    Object.assign(w, { state: 'idle', hp: w.maxHp });
    game.placePlayer(game.state.entities['player-1'] as never, { x: w.pos.x, z: w.pos.z - 2.4 }, 0);
    game.handle({ type: 'target', entityId: 'player-1', targetId: 'wraith' });
  });
  await todo('Flash the lantern (R)');
  const hp = () => page.evaluate(() => (window.__reclaimer.game.state.entities.wraith as { hp: number }).hp);
  const whole = await hp();
  await expect(page.locator('.hud')).toContainText('Goes right through', { timeout: 15_000 });
  expect(await hp()).toBe(whole);
  await play.press(page.locator('.ability.flash'));
  await expect.poll(hp, { timeout: 5000 }).toBeLessThan(whole);
  await debug({ kind: 'killTarget' });
  await expect.poll(() => page.evaluate(() => (window.__reclaimer.game.state.entities.wraith as { loot: { item: string }[] }).loot.map((l) => l.item))).toEqual(['spectralChain']);
});
