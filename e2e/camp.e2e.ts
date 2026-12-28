import { expect, test } from './test';

test('the hero is called Reclaimer unless given a name', async ({ play, page }) => {
  await page.goto('/');
  await expect(page.locator('#player-name')).toHaveAttribute('placeholder', 'Reclaimer');
  await play.begin();
  await expect(page.locator('.player-name')).toHaveText('Reclaimer');
});

test('the fire is lit with wood from the young pines, and Bess comes to the smoke', async ({ play, page }) => {
  await play.start('', 'cold');
  await expect(page.locator('.zone-label')).toContainText("Harrow's Watch");
  const tracker = page.locator('.quest-tracker');
  await expect(tracker).toContainText('Chop wood');
  await play.use('campfire', 'Light');
  await expect(page.locator('.notices')).toContainText('The ashes are years old');
  await play.use('tree', 'Chop');
  await expect.poll(async () => (await play.state()).bag.join()).toMatch(/^wood/);
  await play.give([{ item: 'wood', count: 3 }]);
  await expect(tracker).toContainText('Light the campfire');
  await play.use('campfire', 'Light');
  await expect(tracker).not.toContainText('A Cold Fire');
  await expect.poll(async () => (await play.state()).bag).toEqual([]);
  await play.goAway();
  await expect(page.locator('.notices')).toContainText('There is a wagon by the fire', { timeout: 15_000 });
  const mark = page.locator('.person-plate', { hasText: 'Bess' }).locator('svg');
  await expect(mark).toHaveCount(1);
  await play.use('bess', 'Talk');
  await expect(play.modal).toContainText('That your smoke?');
  if (play.touch) await play.say('Go on');
  else await page.keyboard.press('e');
  await expect(play.modal).toContainText('I buy, I sell');
  await expect(play.modal.getByRole('button', { name: 'Buy or sell' })).toBeInViewport({ ratio: 1 });
  await play.closeModal();
  await expect(mark).toHaveCount(0);
});

test('Bess buys old gear and materials, with two presses, and never what is worn', async ({ play }) => {
  await play.start();
  await play.give([{ item: 'wornBlade', count: 1 }, { item: 'burialBuckle', count: 3 }, { item: 'ore', count: 5 }, { item: 'wood', count: 5 }], {}, 0);
  await play.use('bess', 'Talk');
  await play.say('Go on');
  await play.say('Buy or sell');
  const rows = play.modal.locator('.sell-list .stash-row');
  await expect(rows.locator('.stash-name')).toHaveText(['Worn Blade', 'Corroded Buckle ×3', 'Iron Ore ×5']);
  await play.press(rows.first().getByRole('button'));
  await expect(rows.first().getByRole('button')).toHaveText('Confirm');
  expect((await play.state()).gold).toBe(0);
  await play.press(rows.first().getByRole('button'));
  await expect(rows).toHaveCount(2);
  const { gold } = await play.state();
  expect(gold).toBeGreaterThan(0);
  await expect(play.modal.locator('.purse')).toContainText(`${gold} gold`);

  // Everything at once leaves out what can be made into something.
  await play.give([{ item: 'burialBuckle', count: 3 }, { item: 'wornBlade', count: 1 }, { item: 'ore', count: 5 }]);
  await expect(rows).toHaveCount(3);
  const all = play.modal.locator('.sell-list .chest-bar button');
  await play.press(all);
  await expect(all).toHaveText('Confirm');
  await play.press(all);
  await expect(rows).toHaveCount(1);
  expect(await play.state()).toMatchObject({ bag: ['ore 5'], mainHand: 'wornBlade' });
  await play.give([], {}, 25);
  await play.press(play.modal.getByRole('button', { name: 'Buy Roast Wolf' }));
  await expect.poll(() => play.state()).toMatchObject({ bag: ['roastMeat 1'], gold: 20 });
});

test('things are made by hand at the forge and the workbench', async ({ play }) => {
  await play.start();
  await play.give([{ item: 'pelt', count: 3 }], { pelt: 1, ore: 10 });
  await play.use('workbench', 'Craft');
  const jerkin = play.modal.getByRole('button', { name: 'Make Wolfhide Jerkin' });
  await expect(jerkin).toBeDisabled();
  // Nobody has shown you how.
  await expect(play.modal).not.toContainText('Bow');
  await play.give([{ item: 'pelt', count: 3 }], { pelt: 2 });
  await play.press(jerkin);
  await expect.poll(() => play.state()).toMatchObject({ bag: [], stash: { pelt: 0 } });
  await expect(jerkin).toBeDisabled();
  await play.closeModal();
  await play.use('forge', 'Craft');
  await play.press(play.modal.getByRole('button', { name: 'Make Iron Blade' }));
  await expect.poll(() => play.state()).toMatchObject({ bag: ['ironBlade 1'], stash: { ore: 0 } });
});

test('a dead ranger shows how a bow is made', async ({ play }) => {
  await play.start('', 'cold');
  await play.use('hunter', 'Search');
  await expect(play.modal).toContainText('You learn');
  await play.closeModal();
  await play.give([], { wood: 9, silk: 9 });
  await play.use('workbench', 'Craft');
  await play.press(play.modal.getByRole('button', { name: /^Make Hunter/ }));
  await expect.poll(() => play.state()).toMatchObject({ stash: { wood: 5, silk: 5 } });
});

test('word of a lost pack is on the board, and is a quest if you take it up', async ({ play, page }) => {
  await play.start('', 'cold');
  await play.use('board', 'Read');
  await expect(play.modal).toContainText('nothing on them');
  await play.closeModal();
  await play.stand(5, 50);
  await page.evaluate(() => {
    const game = window.__reclaimer.game as unknown as { killPlayer(p: object): void };
    game.killPlayer(window.__reclaimer.game.state.entities['player-1']);
  });
  await play.use('board', 'Read');
  await play.press(play.modal.getByRole('button', { name: 'Go after it' }));
  await expect(play.modal).toContainText('In your quest log');
  await play.closeModal();
  await expect(page.locator('.quest-banner')).toContainText('New quest');
  await play.press(page.getByRole('button', { name: /^Quests/ }));
  await expect(play.modal.locator('.quest')).toHaveCount(1);
});

test('the goblin totem can be burnt', async ({ play, page }) => {
  await play.start('', 'cold');
  await play.use('goblin-totem', 'Set on fire');
  await expect.poll(() => page.evaluate(() => window.__reclaimer.game.state.jobs)).toEqual(['goblin-totem']);
});

test('wolf meat is roasted at the campfire and eaten from the bag', async ({ play, page }) => {
  await play.start();
  await play.give([{ item: 'meat', count: 1 }], { meat: 1 });
  await play.use('campfire', 'Cook');
  const roast = play.modal.getByRole('button', { name: 'Roast' });
  await play.press(roast);
  await play.press(roast);
  await expect(roast).toBeDisabled();
  await play.closeModal();

  await play.openBag();
  const meal = page.locator('.bag-slot[aria-label="Roast Wolf"]');
  if (!play.touch) {
    await meal.hover();
    await expect(page.locator('.tooltip')).toContainText('Click to eat');
  }
  const before = await play.state();
  expect(before).toMatchObject({ bag: ['roastMeat 2'], stash: { meat: 0 } });
  await play.press(meal);
  await expect(page.locator('.aura.fed')).toContainText('Well Fed');
  const after = await play.state();
  expect(after.bag).toEqual(['roastMeat 1']);
  expect(after.maxHp).toBeGreaterThan(before.maxHp);
  expect(after.hp).toBe(after.maxHp);
});

test('gathering is not cut short by the press that started it', async ({ play, page }) => {
  await play.start();
  if (play.touch) {
    // As anyone would have, tap the ground to walk a little. The 3D view ignores stray clicks until then.
    await page.touchscreen.tap(300, 420);
    await page.waitForTimeout(1500);
  }
  // The button goes as soon as it is pressed. If the press also reached the ground behind, the hero would walk off.
  await play.use('herb', 'Harvest');
  await expect.poll(async () => (await play.state()).bag.join()).toMatch(/^herb/);
});

test('news shows one piece at a time, in order', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    // Every notice that is ever on the screen, and the most there were at once.
    const seen: string[] = [];
    Object.assign(window, { seen, most: 0 });
    new MutationObserver(() => {
      const now = [...document.querySelectorAll('.notice')].map((n) => n.textContent!);
      const w = window as unknown as { most: number };
      w.most = Math.max(w.most, now.length);
      for (const n of now) if (seen.at(-1) !== n) seen.push(n);
    }).observe(document.querySelector('.notices')!, { childList: true, subtree: true });
    const game = window.__reclaimer.game as unknown as { emit(e: object): void };
    for (const message of ['First news.', 'Second news.', 'Third news.']) game.emit({ type: 'notice', message });
  });
  await expect(page.locator('.notices')).toHaveText('Third news.', { timeout: 15_000 });
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen.slice(-3))).toEqual(['First news.', 'Second news.', 'Third news.']);
  expect(await page.evaluate(() => (window as unknown as { most: number }).most)).toBe(1);
});

test('the seal is cut by hand, the dead come to see about it, and the lid gives up the amulet', async ({ play, page }) => {
  await play.start('', 'cold');
  await play.use('tomb', 'Cut');
  await expect(page.locator('.notices')).toContainText('sealed with lead');
  const late = () => page.evaluate(() => Object.keys(window.__reclaimer.game.state.entities).filter((id) => id.startsWith('seal-zombie')).length);
  await expect.poll(late).toBeGreaterThan(0);
  await page.evaluate(() => {
    const { state } = window.__reclaimer.game;
    for (const e of Object.values(state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', targetId: null, respawnAt: null });
    Object.assign(state.seal!, { done: 24, came: 3 });
    const p = state.entities['player-1'];
    if (p.type === 'player') p.cast = null;
  });
  await play.use('tomb', 'Cut');
  await play.use('tomb', 'Push');
  await expect.poll(async () => (await play.state()).bag).toContain('morvaneAmulet 1');
});

test('the map is filled in by walking, and lies on the table at camp too', async ({ play, page }) => {
  await play.start('', 'cold');
  await page.keyboard.press('m');
  await expect(play.modal).toContainText('as far as you know it');
  await expect(play.modal.locator('.area-label', { hasText: 'Morvane crypt' })).toHaveCount(0);
  await play.closeModal();
  await page.evaluate(() => void window.__reclaimer.game.state.map.explored.fill(1));
  await play.use('map', 'Map');
  await expect(play.modal).toContainText('100% of the Thornwood drawn');
  await play.say('Open the map');
  await expect(play.modal.locator('.area-label', { hasText: 'Morvane crypt' })).toHaveCount(1);
  await expect(play.modal.locator('.map-key')).toContainText('Wolves');
});

test('stacks are tapped across to and from the chest, and dragged to where they should be', async ({ play, page }) => {
  await play.start();
  await play.give([{ item: 'ore', count: 7 }], { wood: 25 });
  await play.use('stash', 'Stash');
  const stored = play.modal.getByRole('button', { name: 'Wood in the chest' });
  const slot = (i: number) => play.modal.locator(`[data-slot="${i}"]`);
  await play.press(stored);
  expect(await play.state()).toMatchObject({ bag: ['ore 7', 'wood 10'], stash: { wood: 15 } });
  await play.press(play.modal.getByRole('button', { name: 'One' }));
  await play.press(play.modal.getByRole('button', { name: 'Iron Ore in the bag' }));
  expect(await play.state()).toMatchObject({ bag: ['ore 6', 'wood 10'], stash: { ore: 1 } });

  await play.press(play.modal.getByRole('button', { name: 'Half' }));
  await play.drag(slot(1), slot(4));
  const at = () => page.evaluate(() => {
    const p = window.__reclaimer.game.state.entities['player-1'];
    return p.type === 'player' ? p.bag.map((s) => (s ? `${s.item} ${s.count}` : '')) : [];
  });
  expect(await at()).toEqual(['ore 6', 'wood 5', '', '', 'wood 5', '']);
  await play.press(play.modal.getByRole('button', { name: 'Stack' }));
  await play.drag(slot(4), slot(1));
  await play.drag(slot(0), stored);
  expect(await at()).toEqual(['', 'wood 10', '', '', '', '']);
  expect((await play.state()).stash).toMatchObject({ ore: 7, wood: 15 });
  if (play.touch) return;
  await stored.click({ button: 'right' });
  expect(await at()).toEqual(['wood 5', 'wood 10', '', '', '', '']);
});
