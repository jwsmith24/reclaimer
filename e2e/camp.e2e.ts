import { expect, test } from './test';

test('the hero is called Adventurer unless given a name', async ({ play, page }) => {
  await play.start('', 'cold');
  await expect(page.locator('.player-name')).toHaveText('Adventurer');
});

test('the first day goes from the rack to the forge, one thing at a time', async ({ play, page }) => {
  // It is most of an hour of the game, with the walking left out.
  test.slow();
  await play.start('', 'cold');
  await expect(page.locator('.zone-label')).toContainText('The Artificer’s Shop');
  const tracker = page.locator('.quest-tracker');
  const next = (what: string) => expect(tracker).toContainText(what, { timeout: 20_000 });
  await next('Take the axe and the pickaxe');
  await play.use('rack', 'Take the tools');
  await next('Go through the gate');
  await play.stand(-3.2, -23.4);
  await expect(page.locator('.zone-label')).toContainText('The Clearing');
  await expect(page.locator('.zone-label')).toContainText('Contested');
  await next('Kill the wolves in the clearing. 0/2');
  await play.clear('wolf', 1);
  await next('1/2');
  await play.clear('wolf');
  await next('Chop down the young pines, to make room for your camp. 0/3');
  await play.clear('tree', 1);
  await next('2/3');
  await play.clear('tree');
  await next('Open the jar');
  await play.use('jar', 'Open the jar');
  await expect(page.locator('.zone-label')).toContainText('Your Camp');
  // The trees were enough for this, and the wolves for half of what is next.
  await next('Make a Wooden Handle');
  await play.use('lathe', 'Craft');
  await expect(play.modal.locator('.tag')).toContainText('Wood, and sometimes a little iron');
  await play.make('Wooden Handle');
  await next('Hunt wolves. Pelts 2/4');
  await play.give([{ item: 'pelt', count: 2 }]);
  await next('Make a Wolfhide Jerkin');
  await play.use('stitcher', 'Craft');
  await play.make('Wolfhide Jerkin');
  await next('Roast your wolf meat');
  await play.use('campfire', 'Cook');
  await play.say('Roast');
  await play.closeModal();
  await next('Ore 0/16');
  await page.evaluate(() => void (window.__reclaimer.game.cfg.shops.smelter.seconds = 0.3));
  await play.give([], { ore: 16, wood: 8 });
  await next('Feed the Smelter');
  await play.use('smelter', 'Feed');
  await play.say('Feed it');
  await next('Put your ore in the Smelter');
  await play.use('smelter', 'Smelt');
  await play.say('Smelt every Iron Ingot');
  await play.say('Collect 5 Iron Ingot');
  await play.closeModal();
  await next('Feed the Auto-forge');
  await play.use('forge', 'Feed');
  await play.say('Feed it');
  await next('A Light in the Dark');
  await next('Make a Lantern Frame');
  await play.use('forge', 'Craft');
  await play.make('Lantern Frame');
  // Something carried has to be something seen.
  await expect.poll(async () => (await play.state()).bag.join(), { timeout: 20_000 }).toContain('lanternFrame');
  await next('The goblins have the artificer’s lens');
});

test('the artificer has something to say about how far you have got, and can be asked about it', async ({ play, page }) => {
  await play.start();
  const talk = page.locator('.dialogue');
  await play.use('mage', 'Talk');
  await expect(talk).toContainText('a lantern starts with a frame');
  await play.answer('Where do I find iron?');
  await expect(talk).toContainText('In the rocks west of your camp');
  await expect(talk.getByRole('button', { name: 'Where do I find iron?' })).toHaveCount(0);
  await play.answer('I should go');
  await expect(talk).toHaveCount(0);
});

test('heartwood is chopped in the north', async ({ play, page }) => {
  await play.start();
  await play.practise(300);
  await page.evaluate(() => {
    const me = window.__reclaimer.game.state.entities['player-1'];
    if (me.type === 'player') me.upgrades.push('ironAxe');
  });
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    // No windfall, so that what is counted is always the same
    game.cfg.skills.skills.woodcutting.richFind!.each = 0;
    const { trees } = (game as unknown as { world: { trees: { x: number; z: number; heart?: boolean }[] } }).world;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
    const treeIndex = trees.findIndex((t) => t.heart);
    game.placePlayer(game.state.entities['player-1'] as Parameters<typeof game.placePlayer>[0], { x: trees[treeIndex].x + 1.8, z: trees[treeIndex].z }, -Math.PI / 2);
    game.handle({ type: 'interact', entityId: 'player-1', treeIndex });
  });
  await expect.poll(async () => (await play.state()).bag, { timeout: 15_000 }).toEqual(['heartwood 3']);
});

test('a new game starts in the artificer’s shop, where he tells you what it is about', async ({ play, page }) => {
  await page.goto('/');
  await play.wake();
  await play.press(page.getByRole('button', { name: 'New Game' }));
  const intro = page.locator('.intro');
  await expect(intro).toContainText('Don’t touch the jar', { timeout: 30_000 });
  await play.press(page.getByRole('button', { name: 'I only just walked in.' }));
  await expect(page.locator('#player-name')).toHaveAttribute('placeholder', 'Adventurer');
  await page.locator('#player-name').fill('Ash');
  await play.press(page.getByRole('button', { name: 'That’s me' }));
  await expect(intro).toContainText('“Ash. Good.');
  for (let i = 0; i < 12 && (await intro.count()); i++) {
    const said = await intro.locator('.intro-line').innerText();
    await play.press(intro.locator('.reply').first());
    await expect.poll(async () => ((await intro.count()) ? intro.locator('.intro-line').innerText() : '')).not.toBe(said);
  }
  await expect(intro).toHaveCount(0);
  await expect(page.locator('.zone-label')).toContainText('The Artificer’s Shop');
});

test('the first time through the gate you are seen to arrive, which any key cuts short', async ({ play, page }) => {
  await play.start('', 'cold');
  const place = page.locator('.zone-label');
  // Not without the tools
  await play.use('shop-gate', 'Go through');
  await expect(place).toContainText('The Artificer’s Shop');
  await play.use('rack', 'Take the tools');
  await play.use('shop-gate', 'Go through');
  const hud = page.locator('.hud');
  await expect(hud).toHaveClass(/arriving/, { timeout: 15_000 });
  await expect(hud).not.toHaveClass(/arriving/, { timeout: 20_000 });
  await expect(place).toContainText('The Clearing');
  const off = () => page.evaluate(() => { const { game, controller } = window.__reclaimer; const p = game.state.entities['player-1']; return Math.hypot(p.pos.x - controller.pos.x, p.pos.z - controller.pos.z); });
  await expect.poll(off).toBeLessThan(0.1);
  await page.evaluate(() => {
    const { controller } = window.__reclaimer;
    controller.arrive();
    // It never gets to its end by itself, so only a key can be what ends it.
    Object.defineProperty(controller, 'arrivedAt', { configurable: true, get: () => performance.now(), set: (v) => void (v === null && Object.defineProperty(controller, 'arrivedAt', { configurable: true, writable: true, value: null })) });
  });
  await expect(hud).toHaveClass(/arriving/);
  if (play.touch) await page.evaluate(() => void (window.__reclaimer.controller.stick = { x: 0, y: 1 }));
  else await page.keyboard.press('w', { delay: 500 });
  await expect(hud).not.toHaveClass(/arriving/);
  // And back, which is only a step.
  await page.evaluate(() => void (window.__reclaimer.controller.stick = null));
  await play.use('gate', 'Go through');
  await expect(place).toContainText('The Artificer’s Shop', { timeout: 10_000 });
  await expect(hud).not.toHaveClass(/arriving/);
});

test('skills say how good you are and what comes next', async ({ play, page }) => {
  await play.start();
  await play.practise(100);
  if (play.touch) await play.press(page.getByRole('button', { name: 'Skills', exact: true }));
  else await page.keyboard.press('k');
  await expect(play.modal.locator('.skill')).toHaveCount(6);
  await expect(play.modal.locator('.skill-level').first()).toHaveText('3');
  await play.press(play.modal.locator('.skill').first());
  await expect(play.modal.locator('.perk.got')).toHaveCount(2);
  await expect(play.modal.locator('.perk.next')).toContainText('Clean Cut');
});

test('swapping weapons changes the abilities, and the heavy ones are locked until level 3', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => void ((window.__reclaimer.game.state.entities['player-1'] as { equipment: { ranged: string } }).equipment.ranged = 'huntersBow'));
  const lock = page.locator('.ability-lock');
  const swap = page.locator('.ability.swap');
  await expect(page.locator('.ability.heavySwing .ability-lock')).toBeVisible();
  await expect(page.locator('.ability.shoot')).toHaveCount(0);
  await play.press(swap);
  await expect(page.locator('.ability.focusedShot .ability-lock')).toBeVisible();
  await expect(page.locator('.ability.strike')).toHaveCount(0);
  await play.practise(80);
  await expect(lock).toHaveCount(0);
  await expect(page.locator('.ability.focusedShot')).toBeInViewport({ ratio: 1 });
  if (play.touch) await play.press(swap);
  else await page.keyboard.press('q');
  await expect(page.locator('.ability.heavySwing')).toBeVisible();
});

test('old gear and grave goods are broken down, with two presses, and never what is worn', async ({ play }) => {
  await play.start();
  await play.give([{ item: 'wornBlade', count: 1 }, { item: 'burialBuckle', count: 3 }, { item: 'wolfhideJerkin', count: 1 }, { item: 'ore', count: 5 }]);
  await play.use('smelter', 'Smelt');
  const rows = play.modal.locator('.salvage-list .stash-row');
  await expect(rows.locator('.stash-name')).toHaveText(['Worn Blade', 'Corroded Buckle ×3']);
  await expect(rows.last()).toContainText('3 iron ore');
  const button = rows.last().getByRole('button');
  await play.press(button);
  await expect(button).toHaveText('Confirm');
  expect((await play.state()).stash.ore).toBe(0);
  await play.press(button);
  await expect(rows).toHaveCount(1);
  expect(await play.state()).toMatchObject({ bag: ['wornBlade 1', 'wolfhideJerkin 1', 'ore 5'], mainHand: 'wornBlade', stash: { ore: 3 } });
});

test('things are made at the forge and the Stitcher', async ({ play }) => {
  await play.start();
  await play.use('forge', 'Craft');
  await play.press(play.ware('Iron Helmet'));
  await expect(play.modal).toContainText('Needs tier 2');
  await play.closeModal();
  await play.practise(200);
  await play.give([{ item: 'pelt', count: 2 }], { pelt: 1, ironIngot: 5, woodenHandle: 1 });
  await play.use('stitcher', 'Craft');
  await play.press(play.ware('Wolfhide Jerkin'));
  const jerkin = play.modal.getByRole('button', { name: 'Make Wolfhide Jerkin' });
  await expect(jerkin).toBeDisabled();
  await play.give([{ item: 'pelt', count: 2 }], { pelt: 2 });
  await play.press(jerkin);
  // It gets out of the way, and takes a few blows.
  await expect(play.modal).toHaveCount(0);
  await expect.poll(() => play.state()).toMatchObject({ bag: [], stash: { pelt: 0 }, chest: 'wolfhideJerkin' });
  await play.use('forge', 'Craft');
  const blade = play.ware('Iron Blade');
  await expect(blade).not.toContainText('✓');
  await play.make('Iron Blade');
  await expect.poll(() => play.state()).toMatchObject({ bag: ['ironBlade 1'], stash: { ironIngot: 0, woodenHandle: 0 } });
  await play.use('forge', 'Craft');
  await expect(blade).toContainText('✓');
});

test('the Auto-forge is brought up a tier, and makes better things', async ({ play }) => {
  await play.start();
  await play.give([], { ironIngot: 14, heartwood: 3, pelt: 2 });
  await play.use('forge', 'Craft');
  await expect(play.modal).toContainText('Upgrade to tier 2');
  await play.say('Upgrade');
  await expect(play.modal).toContainText('Upgrade to tier 3');
  await expect(play.modal).toContainText('Dark Iron Axe');
  await play.make('Iron Helmet');
  await expect.poll(async () => (await play.state()).stash).toMatchObject({ ironIngot: 0, heartwood: 0, pelt: 0 });
});

test('the foundry’s heart makes a great forge of it, for ember', async ({ play, page }) => {
  await play.start();
  await play.give([], { darkIronIngot: 8, emberIngot: 12, pelt: 7, ember: 6, silk: 6 });
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    game.state.forgeTier = 3;
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'giveHeart' } });
  });
  await expect(page.locator('.quest-tracker')).toContainText('Put the foundry’s heart in the Auto-forge');
  await play.use('forge', 'Craft');
  await play.say('Upgrade');
  await expect(play.modal).toContainText('Great Forge');
  await play.make('Ember Armor');
  await expect.poll(async () => (await play.state()).stash).toMatchObject({ darkIronIngot: 0, emberIngot: 0, pelt: 3 });
  await play.use('stitcher', 'Craft');
  await play.make('Emberward Cloak');
  const worn = () => page.evaluate(() => (window.__reclaimer.game.state.entities['player-1'] as { equipment: { chest: string; back: string } }).equipment);
  await expect.poll(worn, { timeout: 20_000 }).toMatchObject({ chest: 'emberArmor', back: 'emberwardCloak' });
});

test('a bow is made at the Auto-lathe', async ({ play }) => {
  await play.start();
  await play.practise(200);
  await play.give([], { wood: 9, silk: 9 });
  await play.use('lathe', 'Craft');
  await play.make('Hunter\'s Bow');
  await expect.poll(() => play.state()).toMatchObject({ stash: { wood: 5, silk: 5 } });
});

test('a lost pack is marked on the map until you have it back', async ({ play, page }) => {
  await play.start();
  await play.give([{ item: 'ore', count: 4 }]);
  await play.stand(5, 50);
  await page.evaluate(() => {
    const game = window.__reclaimer.game as unknown as { killPlayer(p: object): void };
    game.killPlayer(window.__reclaimer.game.state.entities['player-1']);
  });
  const tracker = page.locator('.quest-tracker');
  if (play.touch) await play.press(tracker.getByRole('button', { name: 'To do' }));
  await expect(tracker).toContainText('Your Lost Pack');
  await play.use('map', 'Map');
  await expect(play.modal).toContainText('Your lost pack is by');
  await play.say('Open the map');
  await expect(play.modal.locator('.pack-mark')).toHaveCount(1);
  await expect(play.modal.locator('.map-key')).toContainText('Your lost pack');
  await play.closeModal();
  await play.use('bag-1', 'Recover');
  await expect(tracker).not.toContainText('Your Lost Pack');
});

test('a spider nest can be burnt', async ({ play, page }) => {
  await play.start('', 'cold');
  await play.use('nest-hall', 'Burn');
  await expect.poll(() => page.evaluate(() => window.__reclaimer.game.state.jobs)).toEqual(['nest-hall']);
});

test('wolf meat is roasted at the hearth and eaten from the bag', async ({ play, page }) => {
  await play.start();
  await play.give([{ item: 'meat', count: 1 }], { meat: 1 });
  await play.use('campfire', 'Cook');
  const roast = play.modal.getByRole('button', { name: 'Roast', exact: true });
  await play.press(roast);
  await play.press(roast);
  await expect(play.modal.getByRole('button', { name: 'Need more ingredients' })).toBeDisabled();
  await play.closeModal();

  await play.openBag();
  const meal = page.locator('.bag-slot[aria-label="Roast Wolf"]');
  if (!play.touch) {
    await meal.hover();
    await expect(page.locator('.tooltip')).toContainText('Click to eat');
  }
  await expect.poll(() => play.state()).toMatchObject({ bag: ['roastMeat 2'], stash: { meat: 0 } });
  const before = await play.state();
  await play.press(meal);
  await expect(page.locator('.aura.fed')).toContainText('Well Fed');
  await expect.poll(async () => (await play.state()).bag).toEqual(['roastMeat 1']);
  const after = await play.state();
  expect(after.maxHp).toBeGreaterThan(before.maxHp);
  expect(after.hp).toBe(after.maxHp);
});

test('gathering is not cut short by the press that started it', async ({ play, page }) => {
  await play.start();
  if (play.touch) {
    // As anyone would have, tap the ground to walk a little. The 3D view ignores stray clicks until then.
    const at = () => page.evaluate(() => ({ ...window.__reclaimer.controller.pos }));
    const from = await at();
    await page.touchscreen.tap(300, 420);
    await expect.poll(async () => { const to = await at(); return Math.hypot(to.x - from.x, to.z - from.z); }).toBeGreaterThan(0.3);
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

test('the waystone goes to the camp and back', async ({ play, page }) => {
  await play.start();
  const debug = (action: object) => page.evaluate((action) => window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action }), action);
  await debug({ kind: 'giveWaystone' });
  await debug({ kind: 'teleport', to: 'insideLair' });
  await expect.poll(() => page.evaluate(() => window.__reclaimer.controller.pos.x)).toBeGreaterThan(290);
  const z = () => page.evaluate(() => window.__reclaimer.controller.pos.z);
  const stone = page.locator('.waystone-button');
  const from = await z();
  await play.press(stone);
  await expect.poll(z, { timeout: 15_000 }).toBeLessThan(-20);
  await expect(stone).toHaveClass(/proc/);
  await play.press(stone);
  await expect.poll(z, { timeout: 15_000 }).toBeCloseTo(from, 0);
});

test('the map is filled in by walking, and lies on the table in the camp too', async ({ play, page }) => {
  await play.start();
  await page.keyboard.press('m');
  await expect(play.modal).toContainText('Gray areas');
  await expect(play.modal.locator('.area-label', { hasText: 'stony rise' })).toHaveCount(0);
  await play.closeModal();
  await page.evaluate(() => void window.__reclaimer.game.state.map.explored.fill(1));
  await play.use('map', 'Map');
  await expect(play.modal).toContainText('100% of the Thornwood explored');
  await play.say('Open the map');
  await expect(play.modal.locator('.area-label', { hasText: 'stony rise' })).toHaveCount(1);
  await expect(play.modal.locator('.map-key')).toContainText('Wolves');
});

test('stacks are tapped across to and from the chest, and dragged to where they should be', async ({ play, page }) => {
  await play.start();
  await play.give([{ item: 'ore', count: 7 }], { wood: 25 });
  await play.use('stash', 'Stash');
  const stored = play.modal.getByRole('button', { name: 'Wood in the chest', exact: true });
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
  expect(await at()).toEqual(['ore 6', 'wood 5', '', '', 'wood 5', '', '', '', '']);
  await play.press(play.modal.getByRole('button', { name: 'Stack' }));
  await play.drag(slot(4), slot(1));
  await play.drag(slot(0), stored);
  expect(await at()).toEqual(['', 'wood 10', '', '', '', '', '', '', '']);
  expect((await play.state()).stash).toMatchObject({ ore: 7, wood: 15 });
  if (play.touch) return;
  await stored.click({ button: 'right' });
  expect(await at()).toEqual(['wood 5', 'wood 10', '', '', '', '', '', '', '']);
});

test('the tools in use are named under what you wear, and are the best you have', async ({ play, page }) => {
  await play.start();
  if (play.touch) await play.press(page.getByRole('button', { name: 'Bag', exact: true }));
  const tools = page.locator('.tools');
  await expect(tools).toContainText('Old Axe');
  await expect(tools).toContainText('Old Pickaxe');
  await page.evaluate(() => {
    const me = window.__reclaimer.game.state.entities['player-1'];
    if (me.type === 'player') me.upgrades.push('ironAxe');
  });
  await expect(tools).toContainText('Iron Axe');
});

test('cooked food goes in the chest and comes back out', async ({ play }) => {
  await play.start();
  await play.give([{ item: 'roastMeat', count: 2 }]);
  await play.use('stash', 'Stash');
  await play.press(play.modal.getByRole('button', { name: 'Roast Wolf in the bag' }));
  await expect.poll(async () => (await play.state()).stash).toMatchObject({ roastMeat: 2 });
  await play.press(play.modal.getByRole('button', { name: 'Roast Wolf in the chest' }));
  await expect.poll(async () => (await play.state()).bag).toEqual(['roastMeat 2']);
});

test('bandages are made at the Stitcher and used from the bag, and a potion from the bar', async ({ play, page }) => {
  await play.start();
  await play.give([], { herb: 2, pelt: 1 });
  await play.use('stitcher', 'Craft');
  await play.make('Bandages');
  await expect.poll(async () => (await play.state()).bag).toEqual(['bandage 3']);
  await expect(page.locator('.ability.bandage .ability-count')).toHaveText('3');
  // Away from the camp, where nothing else heals
  await play.stand(0, 25);
  const hurt = () => page.evaluate(() => void ((window.__reclaimer.game.state.entities['player-1'] as { hp: number }).hp = 60));
  await expect(page.locator('.ability.healthPotion')).toHaveCount(0);
  await play.give([{ item: 'bandage', count: 3 }, { item: 'healthPotion', count: 2 }]);
  await hurt();
  await play.press(page.locator('.ability.healthPotion'));
  await expect.poll(async () => (await play.state()).bag).toEqual(['bandage 3', 'healthPotion 1']);
  expect((await play.state()).hp).toBeGreaterThan(120);
  await hurt();
  await play.openBag();
  await play.press(page.locator('.bag-slot[aria-label="Bandages"]'));
  await expect.poll(async () => (await play.state()).bag).toEqual(['bandage 2', 'healthPotion 1']);
});

test('glowcaps are picked in the mine and go into an energy potion', async ({ play, page }) => {
  await play.start();
  await play.give([], { herb: 1 });
  await page.evaluate(() => {
    for (const e of Object.values(window.__reclaimer.game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', targetId: null, respawnAt: null });
  });
  await play.use('glowcap', 'Pick');
  await expect.poll(async () => (await play.state()).bag.join()).toMatch(/^glowcap [23]$/);
  await play.use('flask', 'Brew');
  await play.make('Energy Potion');
  await expect.poll(async () => (await play.state()).bag.join()).toMatch(/energyPotion 2/);
});

test('a rod is made at the Auto-lathe, and a press as the float goes under brings in a catch', async ({ play, page }) => {
  await play.start();
  await play.give([], { wood: 5, ironIngot: 1 });
  await play.use('lathe', 'Craft');
  await play.make('Fishing Rod');
  await expect.poll(() => page.evaluate(() => (window.__reclaimer.game.state.entities['player-1'] as { upgrades: string[] }).upgrades)).toContain('fishingRod');
  await page.evaluate(() => {
    for (const e of Object.values(window.__reclaimer.game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', targetId: null, respawnAt: null });
  });
  // However slow the machine, there is time to press.
  await page.evaluate(() => void (window.__reclaimer.game.cfg.fishing.biteSeconds = 15));
  await play.stand(-69.5, 45);
  const prompt = page.locator(play.touch ? '.use-button' : '.action-prompt');
  const use = () => (play.touch ? play.press(prompt) : page.keyboard.press('e'));
  await expect(prompt).toContainText('Fish');
  await use();
  await expect(prompt).toContainText('Wait');
  // Too soon, and the line stays out
  await use();
  await expect(prompt).toContainText('Wait');
  await expect(prompt).toContainText('Reel in', { timeout: 20_000 });
  await use();
  await expect.poll(async () => (await play.state()).bag.length).toBe(1);
  // And again
  await expect(prompt).toContainText('Fish');
});

test('once it goes to the foundry the gate asks where to, and comes back to the shop from either', async ({ play, page }) => {
  await play.start();
  const place = page.locator('.zone-label');
  await page.evaluate(() => window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'openFoundry' } }));
  await play.use('shop-gate', 'Go through');
  await expect(play.modal).toContainText('The Thornwood');
  await play.say('Go to The Foundry');
  await expect(play.modal).toHaveCount(0);
  await expect(place).toContainText('The Foundry', { timeout: 15_000 });
  // It is still there after coming back to the game.
  await play.comeBack();
  await expect(place).toContainText('The Foundry');
  await play.use('foundry-gate', 'Go through');
  await expect(place).toContainText('The Artificer’s Shop', { timeout: 15_000 });
  await play.use('shop-gate', 'Go through');
  await play.say('Go to The Thornwood');
  await expect(place).toContainText('Your Camp', { timeout: 15_000 });
});

test('there is ore to be had at the bottom of the foundry', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'giveTools', metal: 'darkIron' } });
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'teleport', to: 'foundryFloor' } });
  });
  await expect(page.locator('.zone-label')).toContainText('The Foundry');
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    const me = game.state.entities['player-1'];
    const vein = Object.values(game.state.entities)
      .filter((e) => e.type === 'node' && e.nodeType === 'ember')
      .sort((a, b) => Math.hypot(a.pos.x - me.pos.x, a.pos.z - me.pos.z) - Math.hypot(b.pos.x - me.pos.x, b.pos.z - me.pos.z))[0];
    game.placePlayer(me as Parameters<typeof game.placePlayer>[0], { x: vein.pos.x - 2, z: vein.pos.z }, Math.PI / 2);
    game.handle({ type: 'interact', entityId: 'player-1', targetId: vein.id });
  });
  await expect.poll(async () => (await play.state()).bag.join(), { timeout: 20_000 }).toContain('ember');
});

test('a belt in the foundry carries you along, and you can walk back off it', async ({ play, page }) => {
  const at = () =>
    page.evaluate(() => {
      const { game, controller } = window.__reclaimer;
      return { shown: controller.pos.x, held: game.state.entities['player-1'].pos.x };
    });
  await play.start();
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    game.cfg.enemies.damageMultiplier = 0;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', respawnAt: null });
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'openFoundry' } });
    const p = game.state.entities['player-1'];
    // On the long belt, looking the way it came from
    const { belt } = game.cfg.zone.foundry.machines.lines[2];
    if (p.type === 'player') game.placePlayer(p, { x: belt.minX + 2, z: -982 }, -Math.PI / 2);
  });
  await expect.poll(async () => (await at()).shown).toBeLessThan(-30);
  const from = await at();
  await expect.poll(async () => (await at()).held).toBeGreaterThan(from.held + 1);
  // What is drawn and what the game goes by stay together.
  const now = await at();
  expect(Math.abs(now.shown - now.held)).toBeLessThan(0.6);
  await page.keyboard.down('w');
  await expect.poll(async () => (await at()).held).toBeLessThan(-39.5);
  await page.keyboard.up('w');
});

test('the scouts’ scrap of paper is picked up, looked at, and put away, and can be looked at again', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    for (const e of Object.values(window.__reclaimer.game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', targetId: null, respawnAt: null });
  });
  await play.give([{ item: 'lanternFrame', count: 1 }]);
  const scrap = page.getByRole('dialog', { name: 'Scrap of paper' });
  await play.use('note', 'Pick up');
  await expect(scrap).toBeVisible();
  // Nobody says what it means.
  await expect(scrap).toHaveText('×');
  await play.press(scrap.getByRole('button', { name: 'Close' }));
  await expect(scrap).toHaveCount(0);
  const tracker = page.locator('.quest-tracker');
  await expect(tracker.locator('.goal')).not.toContainText('mine');
  await expect(tracker.locator('.goal-way')).toHaveCount(0);
  await play.press(tracker.getByRole('button', { name: 'Scrap of paper' }));
  await expect(scrap).toBeVisible();
});

test('the strongbox has a drawing in it, which is held up to look at, and can be looked at again', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    for (const e of Object.values(window.__reclaimer.game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', targetId: null, respawnAt: null });
  });
  await play.give([{ item: 'mineKey', count: 1 }, { item: 'lanternFrame', count: 1 }]);
  const drawing = page.getByRole('dialog', { name: 'Goblin drawing' });
  await play.use('strongbox', 'Unlock');
  await expect(drawing).toBeVisible();
  await expect(drawing).toHaveText('×');
  await play.press(drawing.getByRole('button', { name: 'Close' }));
  await expect(drawing).toHaveCount(0);
  await play.press(page.locator('.quest-tracker').getByRole('button', { name: 'Goblin drawing' }));
  await expect(drawing).toBeVisible();
});
