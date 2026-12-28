import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { Game } from './game';
import { readSave, SAVE_VERSION, type Save } from './save';
import { fromCode, toCode } from './saveCode';
import type { EnemyEntity, ItemId, PlayerEntity } from './types';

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
  p.bag = [{ item: 'ore', count: 7 }, null, { item: 'burialSword', count: 2 }, null, null, null, null, null, { item: 'mineKey', count: 1 }];
  Object.assign(p.equipment, { mainHand: 'ironBlade', neck: 'morvaneAmulet', ranged: 'huntersBow' });
  Object.assign(p, { quiver: 12, gold: 37, deaths: 2, hp: 140, pos: { x: 3, z: 40 }, yaw: 1, cooldowns: { mercy: START + 900_000, kick: START - 5 } });
  Object.assign(state.stash, { wood: 12, silk: 3 });
  Object.assign(state.flags, { hunterFound: true, tombUnsealed: true, amuletFound: true });
  const wolves = state.quests.find((q) => q.id === 'wolves')!;
  wolves.readyAt = START + 30_000;
  state.map.explored[17] = 1;
  state.felledTrees[4] = START + 100_000;
  const node = Object.values(state.entities).find((e) => e.type === 'node')!;
  if (node.type === 'node') node.readyAt = START + 40_000;
  const wolf = state.entities['pack-a-wolf-0'] as EnemyEntity;
  Object.assign(wolf, { state: 'dead', hp: 0, respawnAt: START + 90_000, loot: [{ item: 'pelt', count: 1 }], lootOwnerId: p.id });
  state.quests.find((q) => q.id === 'hunter')!.status = 'active';
  game.tick();
  return { game, clock, node };
}

describe('saving', () => {
  it('brings everything back as it was', () => {
    const { game } = underWay();
    const save = game.save();
    const again = reopen(save, START);
    expect(without(again.game.save())).toEqual(without(save));
    expect(hero(again.game)).toMatchObject({ name: 'Ash', hp: save.hero.hp, quiver: 12, gold: 37, pos: { x: 3, z: 40 }, yaw: 1 });
    expect(again.game.state.entities['crypt-tomb']).toMatchObject({ spent: true });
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
    expect(hero(later).cooldowns.mercy).toBeLessThan(later.now);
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

  it('keeps the ogre dead, his key on him, and the quest that far along', () => {
    const { game } = at(START);
    const ogre = game.state.entities.ogre as EnemyEntity;
    (game as unknown as { onOgreDefeated(): void }).onOgreDefeated();
    Object.assign(ogre, { state: 'dead', hp: 0, respawnAt: null, loot: [{ item: 'mineKey', count: 1 }], lootOwnerId: 'player-1' });
    game.state.quests.find((q) => q.id === 'mine')!.status = 'active';
    game.tick();
    const quests = structuredClone(game.state.quests);
    const { game: later } = reopen(game.save(), START + 86_400_000);
    later.tick();
    expect(later.state.entities.ogre).toMatchObject({ state: 'dead', loot: [{ item: 'mineKey', count: 1 }] });
    expect(later.state.quests).toEqual(quests);
    expect(later.state.map.hexes.find((h) => h.id === 'ridge')!.status).toBe('teaser');
  });

  it('lets whoever had the contract before there was an opening go on with it, and sends anybody else to the forge', () => {
    const old = (told: string[], mine: number[]) => {
      const { game } = at(START);
      const save = JSON.parse(JSON.stringify(game.save())) as Save;
      Object.assign(save, { version: 4, told, quests: [{ id: 'mine', status: 'active', have: mine, readyAt: 0 }] });
      const again = reopen(save, START).game;
      again.tick();
      return Object.fromEntries(again.state.quests.map((q) => [q.id, q]));
    };
    const met = old(['pell-hello'], [1, 1, 0, 0, 0]);
    expect(met.gear.status).toBe('done');
    expect(met.mine).toMatchObject({ status: 'active', steps: [{ have: 1 }, { have: 0 }, { have: 0 }, { have: 0 }] });
    const fresh = old([], [0, 0, 0, 0, 0]);
    expect(fresh.gear.status).toBe('active');
    expect(fresh.mine.status).toBe('offered');
  });

  it('turns a wooden sword from before into a worn one, wherever it was', () => {
    const { game } = underWay();
    const old = JSON.parse(JSON.stringify(game.save())) as Save;
    Object.assign(old, { version: 3 });
    Object.assign(old.hero.equipment, { mainHand: 'woodenSword' });
    old.hero.bag[0] = { item: 'woodenSword' as ItemId, count: 1 };
    const { hero: h } = readSave(old, cfg) as Save;
    expect(h.equipment.mainHand).toBe('wornBlade');
    expect(h.bag[0]).toEqual({ item: 'wornBlade', count: 1 });
    expect(h.gold).toBe(old.hero.gold);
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
    expect(later.state.rumors.find((r) => r.pointsTo === 'bag-1')!.text).toBe(game.state.rumors.find((r) => r.pointsTo === 'bag-1')!.text);
    hero(later).equipment.mainHand = 'wornBlade';
    die(later);
    expect(later.state.entities['bag-2']).toBeDefined();
  });

  it('starts again at the way in when saved underground, and at the fire when saved nowhere', () => {
    const { game } = at(START);
    const { interior } = cfg.zone.crypt;
    const save = game.save();
    save.hero.pos = { x: interior.tomb.x, z: interior.tomb.z };
    expect(hero(reopen(save, START).game).pos).toEqual({ x: interior.entry.x, z: interior.entry.z });
    save.hero.pos = { x: 0, z: 9999 };
    expect(hero(reopen(save, START).game).pos).toMatchObject(cfg.zone.respawnPoint);
  });

  it('does not leave you waiting when another clock was ahead', () => {
    const { game } = underWay();
    const { game: behind } = reopen(game.save(), START - 7_200_000);
    expect(behind.state.quests.find((q) => q.id === 'wolves')!.readyAt! - behind.now).toBe(30_000);
  });
});

describe('reading a save', () => {
  it('refuses what is not one, and one from a newer game', () => {
    for (const bad of [null, 'hello', [], {}, { version: 'x' }, { version: 1 }]) expect(readSave(bad, cfg)).toBe('unreadable');
    expect(readSave({ ...at(START).game.save(), version: SAVE_VERSION + 1 }, cfg)).toBe('newer');
    // From when the player owned the place
    expect(readSave({ ...at(START).game.save(), version: 2 }, cfg)).toBe('outdated');
  });

  it('makes do with a broken one', () => {
    const save = readSave(
      {
        version: SAVE_VERSION,
        hero: { name: 7, bag: [{ item: 'excalibur', count: 1 }, { item: 'wood', count: 1e9 }, 5], equipment: { mainHand: 'ironArmor', head: 'ironHelmet' }, hp: NaN, gold: 'all of it', upgrades: ['wings'] },
        stash: { wood: -4, ore: 'lots', herb: 2.7 },
        quests: [{ id: 'x' }],
        packs: [{ id: '__proto__', items: [] }],
        dead: { ogre: null },
      },
      cfg,
    ) as Save;
    expect(save.hero.bag).toEqual([null, { item: 'wood', count: cfg.player.stackSize }, null, null, null, null]);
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
