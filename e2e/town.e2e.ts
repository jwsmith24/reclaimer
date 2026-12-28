import { expect, test } from './test';

test('the hero is called Reclaimer unless given a name', async ({ play, page }) => {
  await page.goto('/');
  await expect(page.locator('#player-name')).toHaveAttribute('placeholder', 'Reclaimer');
  await play.begin();
  await expect(page.locator('.player-name')).toHaveText('Reclaimer');
});

test('old gear is sold at the store, with two presses, and never what is worn', async ({ play, page }) => {
  await play.start();
  await play.give([{ item: 'ironBlade', count: 1 }], {}, 0);
  await play.openBag();
  // Worn in place of the old sword, which goes to the bag.
  await play.press(page.locator('.bag-grid .gear'));
  await expect.poll(async () => (await play.state()).mainHand).toBe('ironBlade');
  await play.openBag();
  await play.give([{ item: 'wornBlade', count: 1 }, { item: 'burialBuckle', count: 3 }, { item: 'ore', count: 5 }]);
  await play.use('bess', 'Talk');
  await play.say('Go on');
  await play.say('Buy or sell');

  const rows = play.modal.locator('.sell-list .stash-row');
  // Nobody buys ore off you, unless there is a notice up for it.
  await expect(rows.locator('.stash-name')).toHaveText(['Worn Blade', 'Corroded Buckle ×3']);
  await play.press(rows.first().getByRole('button'));
  await expect(rows.first().getByRole('button')).toHaveText('Confirm');
  expect((await play.state()).gold).toBe(0);
  await play.press(rows.first().getByRole('button'));
  await expect(rows).toHaveCount(1);
  const { gold } = await play.state();
  expect(gold).toBeGreaterThan(0);
  await expect(play.modal.locator('.purse')).toContainText(`${gold} gold`);

  await play.give([{ item: 'burialBuckle', count: 3 }, { item: 'wornBlade', count: 1 }]);
  await expect(rows).toHaveCount(2);
  const all = play.modal.locator('.sell-list .chest-bar button');
  await play.press(all);
  await expect(all).toHaveText('Confirm');
  await expect(rows).toHaveCount(2);
  await play.press(all);
  await expect(rows).toHaveCount(0);
  expect(await play.state()).toMatchObject({ bag: [], mainHand: 'ironBlade' });
});

test('things are made for materials and a fee, and bought for gold', async ({ play }) => {
  await play.start();
  await play.give([{ item: 'pelt', count: 3 }], { pelt: 2 }, 9);
  // Going up to the forge is going up to Joss.
  await play.use('joss', 'Talk');
  await play.say('Go on');
  await play.say('Have something made');
  const jerkin = play.modal.getByRole('button', { name: 'Order Wolfhide Jerkin' });
  // A gold short
  await expect(jerkin).toBeDisabled();
  await play.give([{ item: 'pelt', count: 3 }], {}, 25);
  await play.press(jerkin);
  // Straight on, since there was nothing in its place.
  await expect.poll(() => play.state()).toMatchObject({ bag: [], gold: 15, stash: { pelt: 0 } });
  await expect(jerkin).toBeDisabled();
  await play.press(play.modal.getByRole('button', { name: 'Buy Worn Blade' }));
  await expect.poll(() => play.state()).toMatchObject({ bag: ['wornBlade 1'], gold: 10 });
  await play.closeModal();

  await play.use('bess', 'Talk');
  await play.say('Go on');
  await play.say('Buy or sell');
  await play.press(play.modal.getByRole('button', { name: 'Buy Roast Wolf' }));
  await expect.poll(() => play.state()).toMatchObject({ bag: ['wornBlade 1', 'roastMeat 1'], gold: 5 });
});

test('work comes from the notice board, and is paid for by whoever put it up', async ({ play, page }) => {
  await play.start();
  await play.use('board', 'Read');
  const card = play.modal.locator('.notice-card', { hasText: 'Wolf Pelts' });
  await expect(card).toContainText('Joss Hadley');
  await expect(card).toContainText('12 gold');
  await play.press(card.getByRole('button'));
  await expect(card).toHaveCount(0);
  await play.closeModal();
  await expect(page.locator('.quest-banner')).toContainText('Wolf Pelts');
  await expect(page.locator('.quest-tracker')).toContainText('Get 5 wolf pelts');

  await play.give([{ item: 'pelt', count: 5 }], {}, 0);
  await play.use('joss', 'Turn in');
  await expect(play.modal).toContainText('This one fought');
  await play.closeModal();
  await expect.poll(() => play.state()).toMatchObject({ bag: [], gold: 12 });
  // Not wanted again for a while
  await play.use('board', 'Read');
  await expect(play.modal.locator('.notice-card').first()).toBeVisible();
  await expect(card).toHaveCount(0);
});

test('only a few quests are tracked at once, the latest first', async ({ play, page }) => {
  await play.start();
  await play.use('board', 'Read');
  const room = play.touch ? 2 : 4;
  for (const name of ['Escort Wanted', 'Wolves', 'Timber', 'Iron Ore', 'Silverleaf']) await play.press(play.modal.locator('.notice-card', { hasText: name }).getByRole('button'));
  await play.closeModal();
  const tracked = page.locator('.tracked-name');
  await expect(tracked).toHaveText([/Escort/, /Wolves/, /Timber/, /Iron Ore/, /Silverleaf/].slice(-room));
  // When one is done, another moves up.
  await play.give([{ item: 'herb', count: 6 }]);
  await play.use('bess', 'Turn in');
  await play.closeModal();
  await expect(tracked).toHaveText([/Escort/, /Wolves/, /Timber/, /Iron Ore/].slice(-room));
  await page.evaluate(() => (window.__reclaimer.game.state.quests.find((q) => q.id === 'herbs')!.readyAt = 0));
  await play.use('board', 'Read');
  await play.press(play.modal.locator('.notice-card', { hasText: 'Silverleaf' }).getByRole('button'));
  await play.closeModal();

  await play.press(page.getByRole('button', { name: /^Quests/ }));
  const box = (name: string) => play.modal.locator('.quest', { hasText: name }).getByRole('checkbox');
  await expect(play.modal.getByRole('checkbox', { checked: true })).toHaveCount(room);
  // Another takes the place of the one there longest.
  await play.press(box('Clear the Mine'));
  await expect(tracked).toHaveText([/Clear the Mine/, /Wolves/, /Timber/, /Iron Ore/, /Silverleaf/].filter((_, i) => !i || i > 5 - room));
  // One fewer stays one fewer.
  await play.press(box('Silverleaf'));
  await expect(tracked).toHaveCount(room - 1);
  await play.press(box('Escort Wanted'));
  await play.press(box('Silverleaf'));
  await expect(tracked).toHaveCount(room);
});

test('the goblins in the clearing are dealt with, totem and all', async ({ play, page }) => {
  await play.start();
  await play.use('board', 'Read');
  await play.press(play.modal.locator('.notice-card', { hasText: 'Smoke in the Clearing' }).getByRole('button'));
  await play.closeModal();
  await page.evaluate(() => {
    for (const e of Object.values(window.__reclaimer.game.state.entities)) if (e.type === 'enemy' && e.packId === 'clearing') Object.assign(e, { state: 'dead', respawnAt: null });
  });
  await play.use('goblin-totem', 'Set on fire');
  await expect.poll(() => page.evaluate(() => window.__reclaimer.game.state.jobs)).toEqual(['goblin-totem']);
  await page.evaluate(() => {
    const step = window.__reclaimer.game.state.quests.find((q) => q.id === 'clearing')!.steps[0];
    step.have = step.need;
  });
  await play.use('wick', 'Turn in');
  await expect(play.modal).toContainText('I thought it was Bess');
  await expect.poll(async () => (await play.state()).gold).toBe(35);
});

test('the opening goes from Pell to the forge, to the wolves, and back to Pell for the contract', async ({ play, page }) => {
  await play.start('', 'pell');
  const tracker = page.locator('.quest-tracker');
  await expect(tracker).toContainText('See Pell');
  await play.use('board', 'Read');
  await expect(play.modal).toContainText('See J. Pell first');
  await play.closeModal();
  await play.use('pell', 'Turn in');
  await expect(play.modal).toContainText('The last one was taller');
  await play.say('Go on');
  await play.say("I'll see to it");
  await expect.poll(async () => (await play.state()).gold).toBe(15);
  await expect(tracker).toContainText('See Joss Hadley at the forge');
  // The mine can wait.
  await expect(tracker).not.toContainText('Clear the Mine');
  await play.use('joss', 'Turn in');
  await play.say('Go on');
  await play.say('Leave');
  await expect(tracker).toContainText('Kill wolves in the meadow');
  await play.give([{ item: 'pelt', count: 5 }]);
  await expect(tracker).toContainText('have a Wolfhide Jerkin made');
  await play.use('joss', 'Talk');
  await play.say('Have something made');
  await play.press(play.modal.getByRole('button', { name: 'Order Wolfhide Jerkin' }));
  await play.closeModal();
  await expect(tracker).toContainText('Show Pell');
  await play.use('pell', 'Turn in');
  await play.say('Go on');
  await expect(play.modal).toContainText('more work on the board');
  await play.say("I'll see to it");
  await expect(page.locator('.quest-banner')).toContainText('Dressed for the Work');
  await expect(page.locator('.quest-banner')).toContainText('Clear the Mine', { timeout: 15_000 });
  await expect(tracker).toContainText('Take work from the notice board');
  await play.use('board', 'Read');
  await expect(play.modal.locator('.notice-card').first()).toBeVisible();
});

test('the mine is cleared for Pell, who pays for it once', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    const { state } = window.__reclaimer.game;
    state.flags.ogreDefeated = true;
    for (const s of state.quests.find((q) => q.id === 'mine')!.steps.slice(0, 2)) s.have = s.need;
  });
  await play.use('nest-hall', 'Burn');
  await expect.poll(() => page.evaluate(() => window.__reclaimer.game.state.jobs)).toEqual(['nest-hall']);
  await page.evaluate(() => {
    const { state, cfg } = window.__reclaimer.game;
    state.jobs = cfg.jobs.map((j) => j.id);
    const burnt = state.quests.find((q) => q.id === 'mine')!.steps[2];
    burnt.have = burnt.need;
  });
  await play.stand(0, -30);
  await play.use('pell', 'Turn in');
  await expect(play.modal).toContainText('writing their names in pencil');
  await play.say('Go on');
  await play.say('Leave');
  await expect.poll(async () => (await play.state()).gold).toBe(125);
  await play.use('pell', 'Talk');
  await play.closeModal();
  expect((await play.state()).gold).toBe(125);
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

test('Anna asks to be taken to the crypt, comes along, and waits when told to', async ({ play, page }) => {
  await play.start();
  await play.use('board', 'Read');
  await play.press(play.modal.locator('.notice-card', { hasText: 'Escort Wanted' }).getByRole('button'));
  await play.closeModal();
  await expect(page.locator('.quest-banner')).toContainText('Escort Wanted');
  const mark = page.locator('.person-plate', { hasText: 'Anna Tiller' }).locator('svg');
  await expect(mark).toHaveCount(1);
  await play.use('anna', 'Talk');
  await expect(play.modal).toContainText("I've made you shorter");
  if (play.touch) await play.say('Go on');
  else await page.keyboard.press('e');
  await expect(play.modal).toContainText('I write about noble houses');
  await play.say('Go on');
  await play.say('Go on');
  await expect(play.modal).toContainText('the woods to the north-west');
  await play.say('Go on');
  const done = play.modal.getByRole('button', { name: "I'll say when" });
  await expect(done).toBeInViewport({ ratio: 1 });
  await play.press(done);
  await expect(play.modal).toHaveCount(0);
  await expect(mark).toHaveCount(0);

  await play.use('anna', 'Talk');
  await play.say('Set out for the crypt');
  const frame = page.locator('.companion-frame');
  await expect(frame).toContainText('Anna Tiller');
  await expect(frame).toBeInViewport({ ratio: 1 });
  // At your heels, she is not in the way of anything else.
  await play.use('stash', 'Stash');
  await play.closeModal();
  await play.stand(30, 32);
  await expect(page.locator('.said')).toContainText("right behind you");
  await play.press(frame.getByRole('button', { name: 'Wait here' }));
  await expect(frame).toContainText('Waiting');
  await play.use('anna', 'Talk');
  await play.say('Come along');
  await expect(frame).not.toContainText('Waiting');
});

test('the tomb takes two, and the amulet gets you names on your map', async ({ play, page }) => {
  await play.start();
  await play.press(page.getByRole('button', { name: play.touch ? 'Map' : /^Quests/ }));
  if (!play.touch) await page.keyboard.press('m');
  await expect(play.modal).toContainText('a rough sketch');
  await expect(play.modal.locator('.area-label')).toHaveCount(0);
  await play.closeModal();
  const unread = page.locator('.errors', { hasText: 'Anna might' });
  await play.use('tomb', 'Unseal');
  await expect(unread).toBeVisible();

  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    game.state.told.push('anna-hello', 'anna-crypt');
    game.state.quests.find((q) => q.id === 'escort')!.status = 'active';
    const p = game.state.entities['player-1'];
    if (p.type === 'player') game.placePlayer(p, { x: -10.5, z: -30.6 }, 0);
    game.handle({ type: 'escort', entityId: 'player-1', who: 'anna', come: true });
  });
  // Knocked down on the way, she wants a hand first.
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    const { anna, 'player-1': p } = game.state.entities;
    if (p.type === 'player') game.placePlayer(p, { x: 30, z: 32 }, 0.8);
    if (anna.type === 'structure' && anna.escort) Object.assign(anna.escort, { down: true, hp: 0, following: false });
  });
  await expect(page.locator('.companion-frame')).toContainText('Down!');
  await play.use('anna', 'Help up');
  await expect(page.locator('.companion-frame')).not.toContainText('Down!');
  await play.use('tomb', 'Unseal');
  await expect(page.locator('.companion-frame')).toContainText('The seal: ');
  await expect(page.locator('.said')).toContainText('Keep them off me');
  // More of the dead come to see about it, until she is through.
  const late = () => page.evaluate(() => Object.keys(window.__reclaimer.game.state.entities).filter((id) => id.startsWith('seal-zombie')).length);
  await expect.poll(late).toBeGreaterThan(0);
  await page.evaluate(() => {
    const { state } = window.__reclaimer.game;
    for (const e of Object.values(state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', respawnAt: null });
    Object.assign(state.seal!, { done: 24, came: 3 });
  });
  await play.use('tomb', 'Push');
  await expect.poll(async () => (await play.state()).bag).toContain('morvaneAmulet 1');

  await play.stand(0, -30);
  // She walks to her own spot, and is no longer in your care.
  await expect(page.locator('.companion-frame')).toHaveCount(0, { timeout: 12_000 });
  // What she is owed comes before anything else, and there is a mark over her to say so.
  await expect(page.locator('.person-plate', { hasText: 'Anna Tiller' }).locator('svg')).toHaveCount(1);
  await play.use('anna', 'Turn in');
  await expect(play.modal).toContainText('Fever, my arse');
  await play.say('Go on');
  await expect(play.modal).toContainText('Forty, as agreed');
  expect((await play.state()).gold).toBe(45);
  await play.closeModal();

  await page.evaluate(() => void window.__reclaimer.game.state.map.explored.fill(1));
  await play.use('anna', 'Talk');
  await play.say('See the map');
  await expect(play.modal).toContainText('100% of the Thornwood drawn');
  await play.say('Open your map');
  await expect(play.modal).toContainText('by A. Tiller');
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

test('a dead ranger has the weathered bow, and the quest begins with taking it', async ({ play }) => {
  await play.start();
  await play.use('hunter', 'Search');
  await expect(play.modal).toContainText('Weathered Bow');
  await play.closeModal();
  await play.press(play.page.getByRole('button', { name: /^Quests/ }));
  await expect(play.modal).toContainText('Show the bow to Edda');
});
