import { expect, test } from './test';

test('the hero is called Adventurer unless given a name', async ({ play, page }) => {
  await play.start('', 'cold');
  await expect(page.locator('.player-name')).toHaveText('Adventurer');
});

test('the first trip is for wood and pelts, to mend the workbench and make a jerkin at it', async ({ play, page }) => {
  await play.start('', 'cold');
  await expect(page.locator('.zone-label')).toContainText('The Mage’s Shop');
  const tracker = page.locator('.quest-tracker');
  await expect(page.locator('.quest-banner')).toContainText('Wood and Wolf Pelts');
  await expect(tracker).toContainText('Through the gate', { timeout: 10_000 });
  // The one thing to do is to mend the workbench, and make something to wear at it.
  await expect(tracker).toContainText('Wood 0/12');
  await expect(tracker).toContainText('Pelts 0/5');
  await expect(tracker).not.toContainText('Heartwood');
  await expect(tracker).not.toContainText('Lens');
  await play.give([{ item: 'pelt', count: 5 }], { wood: 12 });
  await expect(tracker).toContainText('Repair the workbench');
  await play.use('workbench', 'Repair');
  await play.say('Repair');
  await expect(tracker).toContainText('Make a Wolfhide Jerkin', { timeout: 10_000 });
  await play.use('workbench', 'Craft');
  await play.make('Wolfhide Jerkin');
  await expect(tracker).toContainText('Make a Tent', { timeout: 20_000 });
  await play.use('workbench', 'Craft');
  await play.make('Tent');
  // Everything begins and ends with telling him.
  const talk = page.locator('.dialogue');
  await expect(tracker).toContainText('Talk to the mage', { timeout: 20_000 });
  await expect(page.locator('.quest-banner')).toContainText('Ready to hand in', { timeout: 20_000 });
  await play.use('mage', 'Talk');
  await play.answer('Here’s the tent');
  await expect(talk).toContainText('Camp in a Vase');
  await play.answer('You put it in a vase?', 'So I go and take it?', 'What do you need?', 'And the light?', 'How many goblins?', 'I’ll see to it');
  await expect(talk).toHaveCount(0);
  await expect(page.locator('.quest-banner')).toContainText('You got an Old Pickaxe', { timeout: 15_000 });
  await expect(tracker).toContainText('Ore 0/12');
  // Until it is done he only says it again.
  await play.use('mage', 'Talk');
  await expect(talk).toContainText('A frame from the forge');
  await play.answer('I’ll be off');
  await play.give([], { ore: 12, wood: 6 });
  await play.use('forge', 'Build');
  await play.say('Build');
  await expect(tracker).toContainText('Make a Lantern Frame', { timeout: 20_000 });
  await play.use('forge', 'Craft');
  await play.make('Lantern Frame');
  // Something carried has to be something seen.
  await expect.poll(async () => (await play.state()).bag.join(), { timeout: 20_000 }).toContain('lanternFrame');
  await expect(tracker).toContainText('get the lens back', { timeout: 20_000 });
  if (play.touch) await play.press(tracker.getByRole('button', { name: 'To do' }));
  await expect(tracker).toContainText('0/12');
  await play.use('campfire', 'Cook');
  await play.closeModal();
  await play.use('stash', 'Stash');
  await expect(play.modal).toContainText('Your bag');
});

test('heartwood is chopped in the north, given to the mage, and answered with a hammer', async ({ play, page }) => {
  await play.start();
  await play.practise(300);
  await play.give([{ item: 'ironAxe', count: 1 }]);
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
  await expect.poll(async () => (await play.state()).bag, { timeout: 15_000 }).toEqual(['ironAxe 1', 'heartwood 3']);
  await play.use('mage', 'Talk');
  await play.answer('What’s on the list?');
  await play.say('Give all 3 Heartwood');
  await expect(play.modal).toContainText('3 of 12');
  await play.give([], { heartwood: 10 });
  await play.say('Give all 9 Heartwood');
  const talk = page.locator('.dialogue');
  await expect(talk).toContainText('Restless Hammer');
  await play.answer('Thank you');
  await expect(talk).toHaveCount(0);
  await play.use('forge', 'Craft');
  await expect(play.modal).toContainText('Dark Iron Blade');
  await play.closeModal();
  await play.give([], { darkIron: 8 });
  // The redcaps have gone already.
  await page.evaluate(() => void (window.__reclaimer.game.state.sent.redcap = 3));
  await play.use('mage', 'Talk');
  await play.answer('Hand over 8 Dark Iron');
  await expect(talk).toContainText('Bottomless Pack');
  await play.answer('Thank you');
  await expect(talk).toContainText('The job’s yours');
  await play.answer('Good to hear');
  await expect(talk).toHaveCount(0);
});

test('a new game starts in the mage’s shop, and the first time through his gate any key cuts short', async ({ play, page }) => {
  await page.goto('/');
  await play.wake();
  await play.press(page.getByRole('button', { name: 'New Game' }));
  await expect(page.locator('.intro.story')).toContainText('mud on his floor');
  // What brings you there goes by itself, and he looks up by himself, sooner or later.
  await expect(page.locator('.intro.ready')).toContainText('about the job', { timeout: 30_000 });
  await expect(page.locator('#player-name')).toHaveAttribute('placeholder', 'Adventurer');
  await page.locator('#player-name').fill('Ash');
  await play.press(page.locator('.intro-sign button'));
  await expect(page.locator('.intro')).toContainText('“Ash. I’ll try');
  for (const name of ['When do I start?', 'What do I have to do?', 'Where do I start?', 'Wood and pelts. With what?', 'Take the axe', 'I’ll be back']) await play.press(page.getByRole('button', { name }));
  await expect(page.locator('.intro')).toHaveCount(0);
  const place = page.locator('.zone-label');
  await expect(place).toContainText('The Mage’s Shop');
  await play.use('shop-gate', 'Go through');
  const hud = page.locator('.hud');
  await expect(hud).toHaveClass(/arriving/, { timeout: 15_000 });
  await expect(hud).not.toHaveClass(/arriving/, { timeout: 20_000 });
  await expect(place).toContainText('The Clearing');
  const off = () => page.evaluate(() => { const { game, controller } = window.__reclaimer; const p = game.state.entities['player-1']; return Math.hypot(p.pos.x - controller.pos.x, p.pos.z - controller.pos.z); });
  expect(await off()).toBeLessThan(0.1);
  await page.evaluate(() => window.__reclaimer.controller.arrive());
  await expect(hud).toHaveClass(/arriving/);
  if (play.touch) await page.evaluate(() => void (window.__reclaimer.controller.stick = { x: 0, y: 1 }));
  else await page.keyboard.press('w', { delay: 500 });
  await expect(hud).not.toHaveClass(/arriving/, { timeout: 2000 });
  // And back, which is only a step.
  await page.evaluate(() => void (window.__reclaimer.controller.stick = null));
  await play.use('gate', 'Go through');
  await expect(place).toContainText('The Mage’s Shop', { timeout: 10_000 });
  await expect(hud).not.toHaveClass(/arriving/);
});

test('skills say how good you are and what comes next', async ({ play, page }) => {
  await play.start();
  await play.practise(100);
  if (play.touch) await play.press(page.getByRole('button', { name: 'Skills', exact: true }));
  else await page.keyboard.press('k');
  await expect(play.modal.locator('.skill')).toHaveCount(8);
  await expect(play.modal.locator('.skill-level').first()).toHaveText('3');
  await play.press(play.modal.locator('.skill').first());
  await expect(play.modal.locator('.perk.got')).toHaveCount(2);
  await expect(play.modal.locator('.perk.next')).toContainText('Clean Cut');
  await play.press(play.modal.locator('.skill', { hasText: 'Smithing' }));
  // What nobody has shown you isn't given away.
  await expect(play.modal).toContainText('Secret recipe');
  await expect(play.modal).not.toContainText('Dark Iron Blade');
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
  await play.use('forge', 'Craft');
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
  // What the mage has not sent the hammer for.
  await expect(play.modal).not.toContainText('Dark Iron Blade');
});

test('things are made by hand at the forge and the workbench', async ({ play, page }) => {
  await play.start();
  // Practice brings a chance to use no materials, which is no good for counting them.
  await page.evaluate(() => void (window.__reclaimer.game.cfg.skills.skills.crafting.thrift!.each = 0));
  await play.use('forge', 'Craft');
  await play.press(play.modal.locator('.ware', { hasText: 'Iron Blade' }));
  await expect(play.modal).toContainText('Requires Smithing 2');
  await play.closeModal();
  await play.practise(200);
  await play.give([{ item: 'pelt', count: 2 }], { pelt: 1, ore: 10 });
  await play.use('workbench', 'Craft');
  await play.press(play.modal.locator('.ware', { hasText: 'Wolfhide Jerkin' }));
  const jerkin = play.modal.getByRole('button', { name: 'Make Wolfhide Jerkin' });
  await expect(jerkin).toBeDisabled();
  await play.give([{ item: 'pelt', count: 2 }], { pelt: 2 });
  await play.press(jerkin);
  // It gets out of the way, and takes a few blows.
  await expect(play.modal).toHaveCount(0);
  await expect.poll(() => play.state()).toMatchObject({ bag: [], stash: { pelt: 0 }, chest: 'wolfhideJerkin' });
  await play.use('forge', 'Craft');
  const blade = play.modal.locator('.ware', { hasText: 'Iron Blade' });
  await expect(blade).not.toContainText('✓');
  await play.make('Iron Blade');
  await expect.poll(() => play.state()).toMatchObject({ bag: ['ironBlade 1'], stash: { ore: 0 } });
  await play.use('forge', 'Craft');
  await expect(blade).toContainText('✓');
});

test('a bow is made at the workbench', async ({ play, page }) => {
  await play.start();
  // At this level it may use no materials at all.
  await page.evaluate(() => void (window.__reclaimer.game.cfg.skills.skills.crafting.thrift!.each = 0));
  await play.practise(200);
  await play.give([], { wood: 9, silk: 9 });
  await play.use('workbench', 'Craft');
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

test('the mage gives a waystone for the chain, and it goes to the shop and back', async ({ play, page }) => {
  await play.start();
  const debug = (action: object) => page.evaluate((action) => window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action }), action);
  await debug({ kind: 'giveChain' });
  await play.use('mage', 'Talk');
  await play.answer('Here’s the chain');
  await expect(page.locator('.dialogue')).toContainText('Waystone');
  await play.answer('Thank you');
  await debug({ kind: 'teleport', to: 'insideCrypt' });
  await expect.poll(() => page.evaluate(() => window.__reclaimer.controller.pos.x)).toBeGreaterThan(290);
  const z = () => page.evaluate(() => window.__reclaimer.controller.pos.z);
  const stone = page.locator('.waystone-button');
  const from = await z();
  await play.press(stone);
  await expect.poll(z, { timeout: 15_000 }).toBeGreaterThan(590);
  await expect(stone).toHaveClass(/proc/);
  await play.press(stone);
  await expect.poll(z, { timeout: 15_000 }).toBeCloseTo(from, 0);
});

test('the map is filled in by walking, and lies on the table in the shop too', async ({ play, page }) => {
  await play.start();
  await page.keyboard.press('m');
  await expect(play.modal).toContainText('Gray areas');
  await expect(play.modal.locator('.area-label', { hasText: 'Morvane crypt' })).toHaveCount(0);
  await play.closeModal();
  await page.evaluate(() => void window.__reclaimer.game.state.map.explored.fill(1));
  await play.use('map', 'Map');
  await expect(play.modal).toContainText('100% of the Thornwood explored');
  await play.say('Open the map');
  await expect(play.modal.locator('.area-label', { hasText: 'Morvane crypt' })).toHaveCount(1);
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
  await play.give([{ item: 'ironAxe', count: 1 }]);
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

test('bandages are made at the workbench and used from the bag, and a potion from the bar', async ({ play, page }) => {
  await play.start();
  await play.give([], { herb: 2, pelt: 1 });
  await play.use('workbench', 'Craft');
  await play.make('Bandages');
  await expect.poll(async () => (await play.state()).bag).toEqual(['bandage 3']);
  await expect(page.locator('.ability.bandage .ability-count')).toHaveText('3');
  // Out of the shop, where nothing else heals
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
  // The flask comes from the mage, for a few redcaps, and works down here too.
  await play.give([{ item: 'glowcap', count: 2 }, { item: 'herb', count: 1 }], { redcap: 3 });
  await play.use('mage', 'Talk');
  await play.answer('Hand over 3 Redcap');
  await expect(page.locator('.dialogue')).toContainText('Thirsty Flask');
  await play.answer('Thank you');
  await play.stand(0, 25);
  if (play.touch) await play.press(page.getByRole('button', { name: 'Bag', exact: true }));
  await play.press(page.getByRole('button', { name: 'Thirsty Flask' }));
  await play.make('Energy Potion');
  await expect.poll(async () => (await play.state()).bag.join()).toMatch(/energyPotion 2/);
});

test('a rod is made at the workbench, and a press as the float goes under brings in a catch', async ({ play, page }) => {
  await play.start();
  await play.give([], { wood: 5, ore: 1 });
  await play.use('workbench', 'Craft');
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

test('once it goes to the volcano the gate asks where to, and comes back to the shop from either', async ({ play, page }) => {
  await play.start();
  const place = page.locator('.zone-label');
  await page.evaluate(() => window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'openVolcano' } }));
  await play.use('shop-gate', 'Go through');
  await expect(play.modal).toContainText('The Thornwood');
  await play.say('Go to The Volcano');
  await expect(play.modal).toHaveCount(0);
  await expect(place).toContainText('The Volcano', { timeout: 15_000 });
  // It is still there after coming back to the game.
  await play.comeBack();
  await expect(place).toContainText('The Volcano');
  await play.use('volcano-gate', 'Go through');
  await expect(place).toContainText('The Mage’s Shop', { timeout: 15_000 });
  await play.use('shop-gate', 'Go through');
  await play.say('Go to The Thornwood');
  await expect(place).toContainText('The Clearing', { timeout: 15_000 });
});

test('it is hot on the floor of the crater, and there is ore to be had there', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    // Time enough, whenever the lava last rose
    game.cfg.zone.volcano.swell.by = 0;
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'giveTools', metal: 'darkIron' } });
    game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'teleport', to: 'craterFloor' } });
  });
  await expect(page.locator('.zone-label')).toContainText('The Volcano');
  await expect(page.locator('.bar.heat')).toBeVisible();
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    const all = Object.values(game.state.entities);
    const vein = all.find((e) => e.type === 'node' && e.nodeType === 'ember' && e.pos.z < -500 && Math.hypot(e.pos.x - 23, e.pos.z + 936) < 1)!;
    game.placePlayer(game.state.entities['player-1'] as Parameters<typeof game.placePlayer>[0], { x: vein.pos.x - 2, z: vein.pos.z }, Math.PI / 2);
    game.handle({ type: 'interact', entityId: 'player-1', targetId: vein.id });
  });
  await expect.poll(async () => (await play.state()).bag.join(), { timeout: 20_000 }).toContain('ember');
});

test('the camp comes out of its vase in the woods, with a fire and your chest, and goes back in', async ({ play, page }) => {
  await play.start();
  await page.evaluate(() => {
    const { game } = window.__reclaimer;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
  });
  const button = page.locator('.camp-button');
  // There is no use for it indoors.
  await expect(button).toHaveCount(0);
  await play.stand(0, 30);
  await expect(button).toBeVisible();
  const camp = () => page.evaluate(() => window.__reclaimer.game.state.camp);
  await play.press(button);
  await expect.poll(camp, { timeout: 10_000 }).not.toBeNull();
  await expect(button).toHaveAttribute('aria-label', 'Pack up the camp');
  await play.give([], { ore: 3 });
  const at = await page.evaluate(() => window.__reclaimer.game.state.entities['camp-chest'].pos);
  await play.stand(at.x + 1.2, at.z);
  const prompt = page.locator(play.touch ? '.use-button' : '.action-prompt', { hasText: 'Stash' });
  await expect(prompt).toBeVisible();
  if (play.touch) await play.press(prompt);
  else await page.keyboard.press('e');
  await expect(play.modal).toContainText('Your bag');
  await play.closeModal();
  if (play.touch) await play.press(button);
  else await page.keyboard.press('c');
  await expect.poll(camp, { timeout: 10_000 }).toBeNull();
});
