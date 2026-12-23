import { expect, test } from './test';

test.use({ drawn: true });

test('the 3D view is drawn', async ({ play, page }) => {
  test.slow();
  await play.start();
  await page.addStyleTag({ content: '.hud { display: none }' });
  const shot = await page.screenshot();
  // How many different colors there are, and how much of the view the commonest one fills.
  const { colors, commonest } = await page.evaluate(async (png) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    canvas.drawImage(image, 0, 0);
    const { data } = canvas.getImageData(0, 0, image.width, image.height);
    const seen = new Map<number, number>();
    for (let i = 0; i < data.length; i += 4) {
      const color = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      seen.set(color, (seen.get(color) ?? 0) + 1);
    }
    return { colors: seen.size, commonest: Math.max(...seen.values()) / (data.length / 4) };
  }, shot.toString('base64'));
  expect(colors).toBeGreaterThan(200);
  expect(commonest).toBeLessThan(0.5);
});

test.describe('graphics', () => {
  test.use({ drawn: false });

  test('detailed lighting starts on with a mouse and off with fingers, and the choice is kept', async ({ play, page, hasTouch }) => {
    await play.start();
    const button = () => page.getByRole('button', { name: 'Detailed lighting' });
    const menu = () => play.press(page.getByRole('button', { name: 'Menu' }));
    await menu();
    await expect(button()).toHaveAttribute('aria-pressed', String(!hasTouch));
    await play.press(button());
    await expect(button()).toHaveAttribute('aria-pressed', String(!!hasTouch));
    await play.comeBack();
    await menu();
    await expect(button()).toHaveAttribute('aria-pressed', String(!!hasTouch));
  });
});
