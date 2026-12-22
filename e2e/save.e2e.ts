import { expect, test } from './test';
import { Play } from './play';

test('progress is there after closing the page', async ({ play, page }) => {
  await play.start('Ash');
  await play.give([{ item: 'meat', count: 2 }, { item: 'ironBlade', count: 1 }], { wood: 9 });
  await play.use('campfire', 'Craft');
  await play.press(play.modal.getByRole('button', { name: 'Roast' }));
  await play.closeModal();
  await expect.poll(async () => (await play.state()).bag).toContain('roastMeat 1');
  const before = await play.state();

  await play.comeBack();
  await expect(page.locator('.player-name')).toHaveText('Ash');
  expect(await play.state()).toEqual(before);
  // And it is still being kept.
  await play.openBag();
  await play.press(page.locator('.bag-slot', { hasText: '🍖' }));
  await expect(page.locator('.aura.fed')).toBeVisible();
  await play.comeBack();
  await expect(page.locator('.aura.fed')).toContainText('Well Fed');
});

test('a new game erases the old one only once it begins', async ({ play, page }) => {
  await play.start('Ash');
  await page.reload();
  await play.press(page.getByRole('button', { name: 'New game' }));
  await expect(page.locator('.intro')).toContainText('erases Ash’s progress');
  await play.press(page.getByRole('button', { name: 'Go back' }));
  await expect(page.locator('.intro')).toContainText('Welcome back, Ash');

  await play.press(page.getByRole('button', { name: 'New game' }));
  await play.begin('Bryn');
  await play.comeBack();
  await expect(page.locator('.player-name')).toHaveText('Bryn');
});

test('only the last tab opened keeps progress', async ({ play, page, context }) => {
  await play.start('Ash');
  const second = new Play(await context.newPage(), play.touch);
  await second.skipDrawing();
  await second.page.goto('/');
  await second.press(second.page.getByRole('button', { name: 'Continue' }));
  await expect(page.locator('.intro')).toContainText('Playing elsewhere');
  await second.give([{ item: 'ore', count: 5 }]);
  await second.page.close();
  await play.press(page.getByRole('button', { name: 'Play here instead' }));
  await play.press(page.getByRole('button', { name: 'Continue' }));
  expect((await play.state()).bag).toEqual(['ore 5']);
});
