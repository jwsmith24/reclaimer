import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { Game } from './game';
import { readSave, SAVE_VERSION, type Save } from './save';
import { fromCode, toCode } from './saveCode';
import type { EnemyEntity, PlayerEntity } from './types';

const START = 1_000_000;
const cfg = loadConfig();
const hero = (g: Game) => g.state.entities[g.state.playerId] as PlayerEntity;
const at = (now: number) => {
  const clock = { now };
  const game = new Game({ clock: () => clock.now, seed: 1 });
  return { game, clock };
};
/** Through text and the checks, as a real one goes. */
const reopen = (save: Save, now: number) => {
  const read = readSave(JSON.parse(JSON.stringify(save)), cfg);
  if (typeof read === 'string') throw new Error(read);
  const { game, clock } = at(now);
  game.drainEvents();
  game.load(read);
  return { game, clock };
};
const without = (s: Save) => ({ ...s, savedAt: 0, playedMs: 0 });

/** A game well under way. */
function underWay() {
  const { game, clock } = at(START);
  const p = hero(game);
  const { state } = game;
  game.handle({ type: 'setName', entityId: p.id, name: 'Ash' });
  p.upgrades = ['wolfhideSatchel'];
  p.xp.mining = 90;
  p.made = ['wornBlade'];
  state.waymark = { pos: { x: 20, z: 80 }, yaw: 1 };
  game.handle({ type: 'debug', entityId: p.id, action: { kind: 'buildShop' } });
  p.bag = [{ item: 'ore', count: 7 }, null, { item: 'burialSword', count: 2 }, null, null, null, null, null, { item: 'mineKey', count: 1 }, null, null, null];
  Object.assign(p.equipment, { mainHand: 'ironBlade', neck: 'waystone', ranged: 'huntersBow' });
  Object.assign(p, { quiver: 12, deaths: 2, hp: 140, pos: { x: 3, z: 40 }, yaw: 1, cooldowns: { waystone: START + 900_000, kick: START - 5 } });
  Object.assign(state.stash, { wood: 12, silk: 3 });
  Object.assign(state.flags, { strongboxOpened: true });
  state.map.explored[17] = 1;
  state.felledTrees[4] = START + 100_000;
  const node = Object.values(state.entities).find((e) => e.type === 'node')!;
  if (node.type === 'node') node.readyAt = START + 40_000;
  const wolf = state.entities['pack-a-wolf-0'] as EnemyEntity;
  Object.assign(wolf, { state: 'dead', hp: 0, respawnAt: START + 90_000, loot: [{ item: 'pelt', count: 1 }], lootOwnerId: p.id });
  game.tick();
  return { game, clock, node };
}

describe('saving', () => {
  it('brings everything back as it was', () => {
    const { game } = underWay();
    const save = game.save();
    const again = reopen(save, START);
    expect(without(again.game.save())).toEqual(without(save));
    expect(hero(again.game)).toMatchObject({ name: 'Ash', hp: save.hero.hp, quiver: 12, pos: { x: 3, z: 40 }, yaw: 1 });
    expect(again.game.state.entities.strongbox).toMatchObject({ spent: true });
    // The client only hears where the hero is, not a list of old news.
    expect(new Set(again.game.drainEvents().map((e) => e.type))).toEqual(new Set(['correction', 'travelled']));
  });

  it('is a copy that playing on does not change', () => {
    const { game } = underWay();
    const save = game.save();
    const before = JSON.stringify(save);
    hero(game).bag[0]!.count = 1;
    game.state.stash.wood = 0;
    const again = reopen(save, START);
    hero(again.game).bag[0]!.count = 2;
    expect(JSON.stringify(save)).toBe(before);
  });

  it('lets time go on while the game is closed', () => {
    const { game } = underWay();
    const { game: later } = reopen(game.save(), START + 3_600_000);
    later.tick();
    expect(hero(later).cooldowns.waystone).toBeLessThan(later.now);
    expect(later.state.entities['pack-a-wolf-0']).toMatchObject({ state: 'idle' });
  });

  it('does not bring back what was dead or gathered any sooner', () => {
    const { game, node } = underWay();
    const { game: later, clock } = reopen(game.save(), START + 20_000);
    later.tick();
    expect(later.state.entities['pack-a-wolf-0']).toMatchObject({ state: 'dead', loot: [{ item: 'pelt', count: 1 }] });
    expect(later.state.entities[node.id]).toMatchObject({ readyAt: START + 40_000 });
    clock.now = START + 41_000;
    later.tick();
    expect(later.state.entities[node.id]).toMatchObject({ readyAt: 0 });
  });

  it('keeps the ogre dead, and his key on him', () => {
    const { game } = at(START);
    const ogre = game.state.entities.ogre as EnemyEntity;
    (game as unknown as { onOgreDefeated(): void }).onOgreDefeated();
    Object.assign(ogre, { state: 'dead', hp: 0, respawnAt: null, loot: [{ item: 'mineKey', count: 1 }], lootOwnerId: 'player-1' });
    game.tick();
    const { game: later } = reopen(game.save(), START + 86_400_000);
    later.tick();
    expect(later.state.entities.ogre).toMatchObject({ state: 'dead', loot: [{ item: 'mineKey', count: 1 }] });
    expect(later.state.map.hexes.find((h) => h.id === 'ridge')!.status).toBe('teaser');
  });

  it('holds a meal for as long as the game is closed', () => {
    const { game, clock } = at(START);
    const p = hero(game);
    p.bag[0] = { item: 'roastMeat', count: 1 };
    game.handle({ type: 'eat', entityId: p.id, bagIndex: 0 });
    clock.now += 60_000;
    game.tick();
    const { game: later } = reopen(game.save(), START + 86_400_000);
    const food = cfg.items.food.roastMeat;
    expect(hero(later).maxHp).toBe(cfg.player.maxHealth + food.health);
    expect(hero(later).auras[0].expiresAt - later.now).toBe(food.seconds * 1000 - 60_000);
  });

  it('keeps a dropped pack where it fell, and numbers the next one after it', () => {
    const { game } = at(START);
    const die = (g: Game) => (g as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(hero(g));
    hero(game).pos = { x: 5, z: 50 };
    die(game);
    game.tick();
    const { game: later } = reopen(game.save(), START + 1000);
    later.tick();
    expect(later.state.entities['bag-1']).toEqual(game.state.entities['bag-1']);
    hero(later).equipment.mainHand = 'wornBlade';
    die(later);
    expect(later.state.entities['bag-2']).toBeDefined();
  });

  it('starts again at the way in when saved underground, and in the camp when saved nowhere', () => {
    const { game } = at(START);
    const { interior } = cfg.zone.lair;
    const save = game.save();
    save.hero.pos = { x: interior.altar.x, z: interior.altar.z };
    expect(hero(reopen(save, START).game).pos).toEqual({ x: interior.entry.x, z: interior.entry.z });
    save.hero.pos = { x: 0, z: 9999 };
    expect(hero(reopen(save, START).game).pos).toEqual({ x: cfg.zone.town.wake.x, z: cfg.zone.town.wake.z });
  });

  it('does not leave you waiting when another clock was ahead', () => {
    const { game } = underWay();
    const { game: behind } = reopen(game.save(), START - 7_200_000);
    expect((behind.state.entities['pack-a-wolf-0'] as EnemyEntity).respawnAt! - behind.now).toBe(90_000);
  });
});

describe('reading a save', () => {
  it('refuses what is not one, and one from a newer game', () => {
    for (const bad of [null, 'hello', [], {}, { version: 'x' }, { version: 1 }]) expect(readSave(bad, cfg)).toBe('unreadable');
    expect(readSave({ ...at(START).game.save(), version: SAVE_VERSION + 1 }, cfg)).toBe('newer');
    // From when the camp was a town, and from when it was already built
    for (const version of [2, 5, 6]) expect(readSave({ ...at(START).game.save(), version }, cfg)).toBe('outdated');
  });

  it('brings one from before dark iron up to date', () => {
    const { xp } = hero(at(START).game);
    const now = at(START).game.save();
    const old = { ...now, version: 7, hero: { ...now.hero, xp: { ...xp, mining: 40, leatherworking: 90 }, equipment: { neck: 'morvaneAmulet' } }, flags: { amuletFound: true }, sent: 5 };
    expect(readSave(old, cfg)).toMatchObject({ version: SAVE_VERSION, hero: { xp: { mining: 40, foraging: 0 }, equipment: { neck: 'waystone' } } });
  });

  it('turns a Broad Blade into a Dark Iron Blade, wherever it is', () => {
    const now = at(START).game.save();
    const old = { ...now, version: 8, hero: { ...now.hero, bag: [{ item: 'broadBlade', count: 1 }], equipment: { mainHand: 'broadBlade' }, made: ['broadBlade'] } };
    const save = readSave(old, cfg) as Save;
    expect(save.hero).toMatchObject({ equipment: { mainHand: 'darkIronBlade' }, made: ['darkIronBlade'] });
    expect(save.hero.bag[0]).toEqual({ item: 'darkIronBlade', count: 1 });
  });

  it('turns tonics into potions, and brings back the goblins whose totem was burnt', () => {
    const now = at(START).game.save();
    const gone = { pos: { x: 0, z: 0 }, respawnAt: null, loot: [] };
    const old = { ...now, version: 9, jobs: ['goblin-totem', 'nest-hall'], dead: { 'clearing-0': gone, 'spider-0': gone }, hero: { ...now.hero, bag: [{ item: 'healthTonic', count: 2 }], made: ['healthTonic'] }, stash: { energyTonic: 3 } };
    const save = readSave(old, cfg) as Save;
    expect(save).toMatchObject({ jobs: ['nest-hall'], stash: { energyPotion: 3 }, hero: { made: ['healthPotion'] } });
    expect(save.hero.bag[0]).toEqual({ item: 'healthPotion', count: 2 });
    expect(Object.keys(save.dead)).toEqual(['spider-0']);
  });

  it('keeps the forge from when there was a cauldron, and turns what was made for it into a stopper', () => {
    const now = at(START).game.save();
    const old = { ...now, version: 10, flags: { fireLit: true }, built: ['forge', 'cauldron'], sent: { heartwood: 3 }, hero: { ...now.hero, upgrades: ['darkIronCauldron'], made: ['darkIronCauldron'] } };
    expect(readSave(old, cfg)).toMatchObject({ built: ['smelter', 'forge'], forgeTier: 3, hero: { upgrades: ['darkIronStopper'], made: ['darkIronStopper'] } });
    expect(readSave({ ...old, built: ['forge'], hero: now.hero }, cfg)).toMatchObject({ hero: { upgrades: [] } });
  });

  it('turns every Heartwood Axe into an iron one for the belt, and gives back the handles and whatever is left over', () => {
    const now = at(START).game.save();
    const axe = { item: 'heartwoodAxe', count: 1 };
    const pack = { id: 'bag-1', pos: { x: 0, z: 0 }, items: [axe], droppedAt: 0 };
    const old = { ...now, version: 20, flags: {}, stash: { heartwoodHandle: 1 }, packs: [pack], hero: { ...now.hero, xp: { ...now.hero.xp, smithing: 90 }, bag: [axe], equipment: { mainHand: 'heartwoodAxe' }, made: ['ironAxe', 'heartwoodAxe'] } };
    const save = readSave(old, cfg) as Save;
    expect(save).toMatchObject({ stash: { heartwoodHandle: 4, ironIngot: 4, wood: 2 }, flags: { tools: true, campUp: true, taught: true }, hero: { equipment: { mainHand: 'wornBlade' }, upgrades: ['ironAxe'], made: ['ironAxe'] } });
    expect(save.hero.bag.every((s) => !s)).toBe(true);
    expect(save.packs).toEqual([]);
    expect(Object.keys(save.hero.xp)).not.toContain('smithing');
  });

  it('hangs axes from the belt, and has whoever fought with one draw the best blade they have', () => {
    const now = at(START).game.save();
    const old = { ...now, version: 21, hero: { ...now.hero, bag: [{ item: 'wornBlade', count: 1 }, { item: 'ironBlade', count: 1 }], equipment: { mainHand: 'darkIronAxe' } } };
    const { hero } = readSave(old, cfg) as Save;
    expect(hero).toMatchObject({ equipment: { mainHand: 'ironBlade' }, upgrades: ['darkIronAxe'] });
    expect(hero.bag.filter(Boolean)).toEqual([{ item: 'wornBlade', count: 1 }]);
  });

  it('gives back the pelts of every Wolfhide Helmet', () => {
    const now = at(START).game.save();
    const helmet = { item: 'wolfhideHelmet', count: 1 };
    const pack = (n: number, items: object[]) => ({ id: `bag-${n}`, pos: { x: 0, z: 0 }, items, droppedAt: 0 });
    const old = { ...now, version: 12, stash: { pelt: 2 }, packs: [pack(1, [helmet, { item: 'ore', count: 2 }]), pack(2, [helmet])], hero: { ...now.hero, bag: [helmet, { item: 'wood', count: 4 }], equipment: { head: 'wolfhideHelmet', chest: 'wolfhideJerkin' }, made: ['wolfhideHelmet', 'wolfhideJerkin'] } };
    const save = readSave(old, cfg) as Save;
    expect(save).toMatchObject({ version: SAVE_VERSION, stash: { pelt: 14 }, hero: { equipment: { head: null, chest: 'wolfhideJerkin' }, made: ['wolfhideJerkin'] } });
    expect(save.hero.bag.slice(0, 2)).toEqual([null, { item: 'wood', count: 4 }]);
    expect(save.packs.map((p) => p.items)).toEqual([[{ item: 'ore', count: 2 }]]);
  });

  it('makes do with a broken one', () => {
    const save = readSave(
      {
        version: SAVE_VERSION,
        hero: { name: 7, bag: [{ item: 'excalibur', count: 1 }, { item: 'wood', count: 1e9 }, 5], equipment: { mainHand: 'ironArmor', head: 'ironHelmet' }, hp: NaN, upgrades: ['wings'] },
        stash: { wood: -4, ore: 'lots', herb: 2.7 },
        packs: [{ id: '__proto__', items: [] }],
        dead: { ogre: null },
      },
      cfg,
    ) as Save;
    expect(save.hero.bag).toEqual([null, { item: 'wood', count: cfg.player.stackSize }, ...Array(cfg.player.bagSlots - 2).fill(null)]);
    expect(save.hero.equipment).toMatchObject({ mainHand: null, head: 'ironHelmet' });
    expect(save.stash).toMatchObject({ wood: 0, ore: 0, herb: 2 });
    const { game } = at(START);
    game.load(save);
    game.tick();
    expect(hero(game).name).toBe(cfg.player.name);
    expect(hero(game).hp).toBe(cfg.player.maxHealth);
    expect(game.state.entities.ogre).toMatchObject({ state: 'idle' });
  });
});

it('reads one from before there was ember to smelt or a cloak to wear', () => {
  const old = JSON.parse(JSON.stringify(underWay().game.save()));
  delete old.hero.equipment.back;
  delete old.stash.emberIngot;
  delete old.smelter.queue.emberIngot;
  delete old.smelter.ready.emberIngot;
  const save = readSave(old, cfg) as Save;
  expect(save.hero.equipment).toMatchObject({ mainHand: 'ironBlade', back: null });
  expect(save.stash.emberIngot).toBe(0);
  const { game } = reopen(save, START);
  game.handle({ type: 'debug', entityId: hero(game).id, action: { kind: 'equipSet', set: 'ember' } });
  game.tick();
  expect((reopen(game.save(), START).game.state.entities[game.state.playerId] as PlayerEntity).equipment).toMatchObject({ back: 'emberwardCloak', chest: 'emberArmor' });
});

describe('save codes', () => {
  it('carry a whole save, in letters that can be pasted anywhere', async () => {
    const save = underWay().game.save();
    const code = await toCode(save);
    expect(code).toMatch(/^RCL1-[0-9a-f]{8}-[\w-]+$/);
    expect(await fromCode(code, cfg)).toEqual(readSave(JSON.parse(JSON.stringify(save)), cfg));
    // As a message might pass it on.
    const wrapped = `my save:\n${code.replace(/(.{40})/g, '$1\n')}\u200b `;
    expect(await fromCode(wrapped, cfg)).toMatchObject({ hero: { name: 'Ash' } });
  });

  it('are turned away when they are not whole', async () => {
    const code = await toCode(underWay().game.save());
    expect(await fromCode('hello', cfg)).toBe('not-a-code');
    expect(await fromCode(code.slice(10), cfg)).toBe('not-a-code');
    expect(await fromCode(code.slice(0, -3), cfg)).toBe('damaged');
    const middle = code[60] === 'a' ? 'b' : 'a';
    expect(await fromCode(code.slice(0, 60) + middle + code.slice(61), cfg)).toBe('damaged');
    expect(await fromCode(code.replace('RCL1', 'RCL2'), cfg)).toBe('newer');
  });

  it('do not unpack without end', async () => {
    const huge = { ...underWay().game.save(), explored: '0'.repeat(5_000_000) };
    expect(await fromCode(await toCode(huge), cfg)).toBe('damaged');
  });
});
