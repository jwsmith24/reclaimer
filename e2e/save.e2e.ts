import { expect, test } from './test';
import { Play } from './play';

test('progress is there after closing the page', async ({ play, page }) => {
  await play.start('Ash');
  await play.give([{ item: 'meat', count: 2 }, { item: 'ironBlade', count: 1 }], { wood: 9 });
  await play.use('campfire', 'Cook');
  await play.press(play.modal.getByRole('button', { name: 'Roast', exact: true }));
  await play.closeModal();
  await expect.poll(async () => (await play.state()).bag).toContain('roastMeat 1');
  const before = await play.state();

  await play.comeBack();
  await expect(page.locator('.player-name')).toHaveText('Ash');
  expect(await play.state()).toEqual(before);
  // And it is still being kept.
  await play.openBag();
  await play.press(page.locator('.bag-slot[aria-label="Roast Wolf"]'));
  await expect(page.locator('.aura.fed')).toBeVisible();
  await play.comeBack();
  await expect(page.locator('.aura.fed')).toContainText('Well Fed');
});

test('a new game erases the old one only once it begins', async ({ play, page }) => {
  await play.start('Ash');
  await page.reload();
  await play.wake();
  // It is offered from the first moment.
  await expect(page.getByRole('button', { name: 'Continue' })).toContainText('Ash');
  await play.press(page.getByRole('button', { name: 'New Game' }));
  await expect(page.locator('.intro')).toContainText('erases Ash’s progress');
  await play.press(page.getByRole('button', { name: 'Go back' }));
  await expect(page.getByRole('button', { name: 'Continue' })).toContainText('Ash');

  await play.press(page.getByRole('button', { name: 'New Game' }));
  await play.press(page.getByRole('button', { name: 'Start over' }));
  await play.takeOn('Bryn');
  await play.comeBack();
  await expect(page.locator('.player-name')).toHaveText('Bryn');
});

test('only the last tab opened keeps progress', async ({ play, page, context }) => {
  await play.start('Ash');
  const second = new Play(await context.newPage(), play.touch);
  await second.skipDrawing();
  await second.page.goto('/');
  await second.wake();
  await second.press(second.page.getByRole('button', { name: 'Continue' }));
  await expect(page.locator('.intro')).toContainText('Playing elsewhere');
  await second.give([{ item: 'ore', count: 5 }]);
  await second.page.close();
  await play.press(page.getByRole('button', { name: 'Play here instead' }));
  await play.wake();
  await play.press(page.getByRole('button', { name: 'Continue' }));
  expect((await play.state()).bag).toEqual(['ore 5']);
});

test('a save code takes progress to another browser', async ({ play, page, context, browser, browserName, contextOptions }) => {
  // It opens the game five times over.
  test.slow();
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await play.start('Ash');
  await play.give([{ item: 'ore', count: 5 }], { wood: 9 });
  await play.press(page.getByRole('button', { name: 'Menu' }));
  await play.press(page.getByRole('button', { name: 'Copy save code' }));
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  const code = await page.evaluate(() => navigator.clipboard.readText());

  const elsewhere = await browser.newContext(contextOptions);
  const other = new Play(await elsewhere.newPage(), play.touch);
  await other.skipDrawing();
  await other.start('Bryn');
  await other.page.reload();
  await other.wake();
  await other.press(other.page.getByRole('button', { name: 'Load a Save Code' }));
  const box = other.page.getByRole('textbox', { name: 'Save code' });
  const load = other.page.getByRole('button', { name: 'Load this save' });
  await box.fill(code.slice(0, -5));
  await expect(other.page.locator('.intro')).toContainText('missing or changed');
  await expect(load).toBeDisabled();
  await box.fill(code);
  await expect(other.page.locator('.intro')).toContainText('erases Bryn’s progress');
  await other.press(load);
  await expect(other.page.locator('.player-name')).toHaveText('Ash');
  expect(await other.state()).toMatchObject({ bag: ['ore 5'], stash: { wood: 9 } });
  await other.comeBack();
  await expect(other.page.locator('.player-name')).toHaveText('Ash');
  await elsewhere.close();
});

test('progress from before the game changed is not carried on, and says so', async ({ play, page }) => {
  await play.start('Ash');
  await page.reload();
  await play.wake();
  await expect(page.locator('.intro')).toContainText('Ash');
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) localStorage.setItem(key, localStorage.getItem(key)!.replace(/"version":\d+/, '"version":5'));
  });
  // Nothing on this page is to write the new one back over it.
  await page.goto('about:blank');
  await page.goto('/');
  await play.wake();
  await expect(page.locator('.intro')).toContainText('too much to load your old save');
  await play.begin('Bryn');
  await expect(page.locator('.player-name')).toHaveText('Bryn');
});
