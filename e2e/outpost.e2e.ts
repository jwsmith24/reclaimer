import { expect, test } from './test';

test('the hero is called Reclaimer unless given a name', async ({ play, page }) => {
  await page.goto('/');
  await expect(page.locator('#player-name')).toHaveAttribute('placeholder', 'Reclaimer');
  await play.begin();
  await expect(page.locator('.player-name')).toHaveText('Reclaimer');
});

test('scrapping takes two presses, and offers only what is in the bag', async ({ play, page }) => {
  await play.start();
  await play.give([{ item: 'ironBlade', count: 1 }]);
  await play.openBag();
  // Worn in place of the wooden sword, which goes to the bag.
  await play.press(page.locator('.bag-grid .gear'));
  await expect.poll(async () => (await play.state()).mainHand).toBe('ironBlade');
  await play.openBag();
  await play.give([{ item: 'woodenSword', count: 1 }, { item: 'burialBuckle', count: 3 }]);
  await play.use('stash', 'Stash');

  const rows = play.modal.locator('.scrap-list .stash-row');
  await expect(rows.locator('.stash-name')).toHaveText(['Wooden Sword', 'Corroded Buckle ×3']);
  // In sight without scrolling.
  await expect(rows.last()).toBeInViewport({ ratio: 1 });

  await play.press(rows.first().getByRole('button'));
  await expect(rows.first().getByRole('button')).toHaveText('Confirm');
  expect((await play.state()).stash.wood).toBe(0);
  await play.press(rows.first().getByRole('button'));
  await expect(rows).toHaveCount(1);
  await play.give([{ item: 'burialBuckle', count: 3 }, { item: 'woodenSword', count: 1 }]);
  await expect(rows).toHaveCount(2);
  const all = play.modal.locator('.scrap-list .chest-bar button');
  await play.press(all);
  await expect(all).toHaveText('Confirm');
  await expect(rows).toHaveCount(2);
  await play.press(all);
  await expect(rows).toHaveCount(0);
  expect(await play.state()).toMatchObject({ bag: [], mainHand: 'ironBlade', stash: { wood: 4, ore: 3 } });
});

test('wolf meat is roasted at the campfire and eaten from the bag', async ({ play, page }) => {
  await play.start();
  await play.give([{ item: 'meat', count: 1 }], { meat: 1 });
  // The fire is Bess's, once you know her.
  await play.use('campfire', 'Talk');
  await expect(play.modal).toContainText('One pot, ten mouths');
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Cook something' }));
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

test('the first quest is handed over by the corporal who brought you', async ({ play, page }) => {
  await play.start();
  await expect(page.locator('.tracked')).toHaveCount(0);
  await play.use('wick', 'Talk');
  await expect(play.modal).toContainText('They told me it was ruined');
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  // Not until he has finished.
  await expect(page.locator('.quest-banner')).toHaveCount(0);
  await play.press(play.modal.getByRole('button', { name: 'Take the charter' }));
  await expect(page.locator('.quest-banner')).toContainText('The Charter');
  await expect(page.locator('.quest-banner')).toContainText('Talk to Edda Rusk');
  // Once is enough, even if you go straight on talking.
  await play.use('wick', 'Talk');
  await expect(play.modal).toContainText('“');
  await play.press(play.modal.getByRole('button', { name: 'Leave' }));
  await expect(play.modal).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(page.locator('.quest-banner')).toHaveCount(0, { timeout: 1 });
});

test('Anna asks to be taken to the crypt, comes along, and waits when told to', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'settle' } });
    window.__reclaimer.game.state.buildings.lumberYard.built = true;
  });
  const say = (name: string) => play.press(play.modal.getByRole('button', { name, exact: true }));
  const mark = page.locator('.person-plate', { hasText: 'Anna Tiller' }).locator('svg');
  await expect(mark).toHaveCount(1);
  await play.use('anna', 'Talk');
  await expect(play.modal).toContainText("I've made you shorter");
  if (play.touch) await say('Go on');
  else await page.keyboard.press('e');
  await expect(play.modal).toContainText('I write about noble houses');
  await say('Go on');
  await say('Go on');
  await expect(play.modal).toContainText('north-west of your gate');
  await say('Go on');
  const done = play.modal.getByRole('button', { name: "I'll say when" });
  await expect(done).toBeInViewport({ ratio: 1 });
  await play.press(done);
  await expect(play.modal).toHaveCount(0);
  await expect(mark).toHaveCount(0);

  await play.use('anna', 'Talk');
  await say('Set out for the crypt');
  const frame = page.locator('.companion-frame');
  await expect(frame).toContainText('Anna Tiller');
  await expect(frame).toBeInViewport({ ratio: 1 });
  // At your heels, she is not in the way of anything else.
  await play.use('stash', 'Stash');
  await play.closeModal();
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    const p = game.state.entities['player-1'];
    if (p.type === 'player') game.placePlayer(p, { x: 30, z: 32 }, 0.8);
  });
  await expect(page.locator('.said')).toContainText("right behind you");
  await play.press(frame.getByRole('button', { name: 'Wait here' }));
  await expect(frame).toContainText('Waiting');
  await play.use('anna', 'Talk');
  await say('Come along');
  await expect(frame).not.toContainText('Waiting');
});

test('the tomb takes two, and the amulet gets Anna a place to draw her map', async ({ play, page }) => {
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
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'settle' } });
    game.state.told.push('anna-intro', 'anna-crypt');
    game.state.quests.find((q) => q.id === 'escort')!.status = 'active';
    const p = game.state.entities['player-1'];
    if (p.type === 'player') game.placePlayer(p, { x: -4.4, z: -8.4 }, 0);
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

  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    const p = game.state.entities['player-1'];
    if (p.type === 'player') game.placePlayer(p, { x: 0, z: -8 }, 0);
  });
  // She walks to her own spot, and is no longer in your care.
  await expect(page.locator('.companion-frame')).toHaveCount(0, { timeout: 12_000 });
  // What she is owed comes before anything else, and there is a mark over her to say so.
  await expect(page.locator('.person-plate', { hasText: 'Anna Tiller' }).locator('svg')).toHaveCount(1);
  await play.use('anna', 'Turn in');
  await expect(play.modal).toContainText('Fever, my arse');
  await play.closeModal();

  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    game.state.buildings.study.built = true;
    game.state.told.push('anna-station');
    game.state.map.explored.fill(1);
  });
  await play.use('anna', 'Talk');
  await play.press(play.modal.getByRole('button', { name: 'See the map' }));
  await expect(play.modal).toContainText('100% of the Thornwood drawn');
  await play.press(play.modal.getByRole('button', { name: 'Open the map' }));
  await expect(play.modal).toContainText('by A. Tiller');
  await expect(play.modal.locator('.area-label', { hasText: 'Morvane crypt' })).toHaveCount(1);
  await expect(play.modal.locator('.map-key')).toContainText('Wolves');
});

test('Joss will have wolf pelts, and makes the first jerkin of them', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'settle' } });
    game.state.told.push('joss-saved', 'joss-forge');
    game.state.buildings.forge.built = true;
  });
  const talk = async () => {
    await play.use('joss', 'Talk');
    await play.press(play.modal.getByRole('button', { name: 'Talk (something new)' }));
  };
  await talk();
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await expect(play.modal).toContainText('Five wolf pelts');
  await play.closeModal();
  await expect(page.locator('.quest-tracker')).toContainText('Get 5 wolf pelts');
  await play.give([{ item: 'pelt', count: 5 }]);
  await play.use('joss', 'Turn in');
  await expect(play.modal).toContainText('This one fought');
  await play.closeModal();
  expect((await play.state()).bag).toEqual([]);
  await play.use('joss', 'Talk');
  await play.press(play.modal.getByRole('button', { name: 'Forge something' }));
  await expect(play.modal.locator('.craft-row', { hasText: 'Wolfhide Satchel' }).getByRole('button', { name: 'Stitch' })).toHaveCount(1);
});

test('the forge waits for a smith, who has to be got out of trouble first', async ({ play, page }) => {
  await play.start();
  await play.give([], { plank: 20, ore: 40 });
  await play.use('plot-forge', 'Look');
  await expect(play.modal).toContainText('no use without a smith');
  await expect(play.modal.getByRole('button', { name: 'Repair Forge' })).toHaveCount(0);
  await play.closeModal();

  const stand = (x: number, z: number) =>
    page.evaluate(
      ({ x, z }) => {
        const { game } = window.__reclaimer;
        const p = game.state.entities['player-1'];
        if (p.type === 'player') game.placePlayer(p, { x, z }, 0);
      },
      { x, z },
    );
  // The way there starts at his camp.
  await play.use('cart-camp', 'Search');
  await expect(play.modal).toContainText('one mouthful of it');
  await play.closeModal();
  await play.press(page.getByRole('button', { name: /^Quests/ }));
  await expect(play.modal).toContainText('1 of 3 clues');
  await play.closeModal();

  await stand(51, 86.6);
  await expect(page.locator('.notices')).toContainText('picks up a hammer');
  // As soon as they are dead, which use() sees to.
  await play.use('joss', 'Talk');
  await expect(play.modal).toContainText('I was only getting warm');
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Leave' }));

  await stand(0, -11);
  await expect(page.locator('.notices')).toContainText('The smith is here');
  await play.give([{ item: 'wood', count: 8 }]);
  await play.use('edda', 'Talk');
  await expect(play.modal).toContainText("I've built for three charters");
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Leave' }));
  // A ruin is seen to at the ruin.
  await play.use('plot-forge', 'Repair');
  await play.press(play.modal.getByRole('button', { name: 'Repair Forge' }));
  await expect(play.modal).toContainText('Finished in');
});

test('Pell wants the mine put right, and the miners then keep the stash in ore', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    game.state.flags.ogreDefeated = true;
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'teleport', to: 'base' } });
  });
  await play.give([{ item: 'plank', count: 4 }]);
  await play.use('pell', 'Talk');
  await expect(play.modal).toContainText('I keep the accounts');
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await expect(play.modal).toContainText('People have been certain before');
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Ask what the mine needs' }));
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Leave' }));
  const done = () => page.evaluate(() => window.__reclaimer.game.state.jobs);
  await play.use('nest-hall', 'Burn');
  await expect.poll(done).toEqual(['nest-hall']);
  await play.use('prop-hall', 'Shore up');
  await expect.poll(done).toEqual(['nest-hall', 'prop-hall']);
  expect((await play.state()).bag).toEqual([]);

  await page.evaluate(() => {
    const { state, cfg } = window.__reclaimer.game;
    state.jobs = cfg.jobs.map((j) => j.id);
  });
  await play.use('pell', 'Turn in');
  await expect(play.modal).toContainText('Nests. Timbers. Cart.');
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Leave' }));
  await page.evaluate(() => window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'teleport', to: 'base' } }));
  await play.use('stash', 'Stash');
  await expect(play.modal).toContainText('The miners send down ore');
});

test('Edda wants the old mill put right, and the Holts then keep the stash in wood', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    const { state } = window.__reclaimer.game;
    state.stash.wood = 8;
    state.told.push('edda-intro', 'edda-hello');
    state.buildings.lumberYard.built = state.buildings.forge.built = state.flags.smithSaved = true;
    window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'teleport', to: 'base' } });
  });
  await expect.poll(() => page.evaluate(() => 'edda' in window.__reclaimer.game.state.entities)).toBe(true);
  await play.give([{ item: 'plank', count: 8 }]);
  await play.use('edda', 'Talk');
  await expect(play.modal.getByRole('button', { name: 'Order woodwork' })).toBeVisible();
  await play.press(play.modal.getByRole('button', { name: /^Talk/ }));
  await expect(play.modal).toContainText('A mule would have learned');
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Leave' }));
  await page.evaluate(() => {
    for (const e of Object.values(window.__reclaimer.game.state.entities)) if (e.type === 'enemy' && e.packId === 'mill') Object.assign(e, { state: 'dead', respawnAt: null });
  });
  const done = () => page.evaluate(() => window.__reclaimer.game.state.jobs);
  await play.use('mill-totem', 'Set on fire');
  await expect.poll(done).toEqual(['mill-totem']);
  await play.use('mill-roof', 'Patch');
  await expect.poll(done).toEqual(['mill-totem', 'mill-roof']);
  expect((await play.state()).bag).toEqual([]);

  await page.evaluate(() => {
    const { state, cfg } = window.__reclaimer.game;
    state.jobs = cfg.jobs.map((j) => j.id);
  });
  await play.use('edda', 'Turn in');
  await expect(play.modal).toContainText('You mended the saw');
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Leave' }));
  await page.evaluate(() => window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'teleport', to: 'base' } }));
  await expect.poll(() => page.evaluate(() => { const g = window.__reclaimer.game.state.entities.garrick; return g.type === 'structure' && g.working; })).toBe(true);
  await play.use('garrick', 'Talk');
  await expect(play.modal).toContainText('It goes up and down');
  await play.press(play.modal.getByRole('button', { name: 'Go on' }));
  await play.press(play.modal.getByRole('button', { name: 'Leave' }));
  await play.use('stash', 'Stash');
  await expect(play.modal).toContainText('The mill sends down wood');
});

test('stacks are tapped across to and from the stash, and dragged to where they should be', async ({ play, page }) => {
  await play.start();
  await play.give([{ item: 'ore', count: 7 }], { wood: 25 });
  await play.use('stash', 'Stash');
  const stored = play.modal.getByRole('button', { name: 'Wood in the stash' });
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

test('the smithing notes from the ore camp are for Joss, who then makes what is in them', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    const { state } = game;
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'settle' } });
    state.told.push('joss-saved');
    state.buildings.forge.built = true;
    Object.assign(state.flags, { ogreDefeated: true, recipesFound: true });
    const mine = state.quests.find((q) => q.id === 'mine')!;
    mine.status = 'active';
    mine.steps.slice(0, -1).forEach((s) => (s.have = s.need));
  });
  await play.press(page.getByRole('button', { name: /^Quests/ }));
  await expect(play.modal).toContainText("Take the miners' smithing notes to Joss");
  await play.closeModal();
  // Nothing else until he has had them, wherever in the forge you come up to him.
  await play.use('plot-forge', 'Turn in');
  await expect(play.modal).toContainText('locks it in a box');
  await play.closeModal();
  await expect(page.locator('.notices')).toContainText('Joss can now make: Iron Axe');
  await play.use('plot-forge', 'Talk');
  await play.press(play.modal.getByRole('button', { name: 'Forge something' }));
  await expect(play.modal).toContainText('Iron Axe');
});

test('what is finished waits on a table outside, and is taken from there', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    const { state } = window.__reclaimer.game;
    state.buildings.forge.built = true;
    state.buildings.forge.ready = ['ironHelmet', 'ironShield'];
  });
  await play.use('goods-forge', 'Take');
  await expect.poll(() => page.evaluate(() => window.__reclaimer.game.state.buildings.forge.ready)).toEqual([]);
  // Or one thing, by itself
  await page.evaluate(() => (window.__reclaimer.game.state.buildings.forge.ready = ['ironArmor', 'ironAxe']));
  await play.press(page.getByRole('button', { name: 'Take Iron Armor' }));
  await expect.poll(() => page.evaluate(() => window.__reclaimer.game.state.buildings.forge.ready)).toEqual(play.touch ? [] : ['ironAxe']);
});

test('a dead ranger has the weathered bow, and the quest begins with taking it', async ({ play }) => {
  await play.start();
  await play.use('hunter', 'Search');
  await expect(play.modal).toContainText('Weathered Bow');
  await expect(play.modal).toContainText('Arrows');
  await play.closeModal();
  await play.press(play.page.getByRole('button', { name: /^Quests/ }));
  await expect(play.modal).toContainText('Show the bow to Edda');
});
