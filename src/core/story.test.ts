import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { readSave } from './save';
import { stageOf } from './story';
import type { EnemyEntity, PlayerEntity, StructureEntity, Wares } from './types';

let game: Game;
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const stage = () => stageOf(game.state, p());
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
};
const carries = (item: string) => p().bag.filter((s) => s?.item === item).length;
const forge = (output: Wares) => {
  p().pos = { ...game.cfg.zone.structures.find((s) => s.id === 'forge')!.work!.stand };
  game.handle({ type: 'order', entityId: p().id, shop: 'forge', output });
  run(8);
};

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  for (const id of ['smelter', 'forge']) (game.state.entities[id] as StructureEntity).unbuilt = false;
});

describe('how far the story has got', () => {
  it('goes by what you have, with nobody to ask or tell', () => {
    game.state.stash.ironIngot = 10;
    expect(stage()).toBe('frame');
    forge('lanternFrame');
    expect(stage()).toBe('lens');
    p().bag[5] = { item: 'lens', count: 1 };
    expect(stage()).toBe('lantern');
    forge('lantern');
    expect(stage()).toBe('lair');
    p().bag[0] = { item: 'darkIron', count: 2 };
    expect(stage()).toBe('hook');
    game.state.stash.darkIronIngot = 2;
    game.state.stash.silkRope = 1;
    forge('grapplingHook');
    expect(p().upgrades).toContain('grapplingHook');
    expect(stage()).toBe('chasm');
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'openMine' } });
    expect(stage()).toBe('beyond');
  });

  it('has something for the mage to say about each part of it', () => {
    const { says } = game.cfg.zone.shop.mage;
    expect(Object.keys(says).sort()).toEqual(['beyond', 'chasm', 'frame', 'hook', 'lair', 'lantern', 'lens']);
  });
});

describe('the lantern', () => {
  it('is made at the Auto-forge of the frame and the lens, which are used up', () => {
    forge('lantern');
    expect(p().upgrades).toEqual([]);
    p().bag[0] = { item: 'lens', count: 1 };
    forge('lantern');
    expect(carries('lens')).toBe(1);
    p().bag[1] = { item: 'lanternFrame', count: 1 };
    // However lucky you are, there is only the one lens.
    game.cfg.skills.skills.smithing.thrift = { levels: [1], each: 1 };
    forge('lantern');
    expect(p().upgrades).toEqual(['lantern']);
    expect(carries('lens') + carries('lanternFrame')).toBe(0);
  });

  it('takes one frame, and wants no other once it is made', () => {
    game.state.stash.ironIngot = 10;
    forge('lanternFrame');
    forge('lanternFrame');
    expect(carries('lanternFrame')).toBe(1);
    expect(game.state.stash.ironIngot).toBe(8);
    p().bag = p().bag.map(() => null);
    p().upgrades = ['lantern'];
    forge('lanternFrame');
    expect(carries('lanternFrame')).toBe(0);
  });
});

describe('what used to come from errands', () => {
  it('is a pickaxe from the start', () => {
    const rock = Object.values(game.state.entities).find((e) => e.type === 'node' && e.nodeType === 'rock')!;
    p().pos = { x: rock.pos.x + 1.6, z: rock.pos.z };
    game.handle({ type: 'interact', entityId: p().id, targetId: rock.id });
    expect(p().cast).not.toBeNull();
  });

  it('is a flask for bringing mushrooms home, and not before', () => {
    p().bag[0] = { item: 'redcap', count: 1 };
    p().pos = { x: 0, z: 40 };
    run(0.2);
    expect(p().upgrades).toEqual([]);
    p().pos = { x: 0.6, z: -24.6 };
    run(0.2);
    expect(p().upgrades).toEqual(['thirstyFlask']);
    expect(carries('redcap')).toBe(1);
  });

  it('is a bigger pack in the miners’ strongbox, with the lens', () => {
    const box = game.state.entities.strongbox ?? Object.values(game.state.entities).find((e) => e.type === 'structure' && e.structure === 'strongbox')!;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') (e as EnemyEntity).state = 'dead';
    p().pos = { x: box.pos.x + 1.5, z: box.pos.z };
    p().bag[0] = { item: 'mineKey', count: 1 };
    const room = p().bag.length;
    game.handle({ type: 'interact', entityId: p().id, targetId: box.id });
    run(3);
    expect(p().upgrades).toContain('sturdyPack');
    expect(p().bag).toHaveLength(room + 3);
    expect(carries('lens')).toBe(1);
  });
});

describe('a save from when there were errands', () => {
  const load = (flags: object, hero: object = {}, more: object = {}) => {
    const raw = JSON.parse(JSON.stringify(game.save()));
    const save = readSave({ ...raw, version: 17, quests: { lens: 'active' }, sent: {}, ...more, flags: { ...raw.flags, ...flags }, hero: { ...raw.hero, ...hero } }, game.cfg);
    if (typeof save === 'string') throw new Error(save);
    game.load(save);
  };

  it('keeps what they brought, and turns the chain into the waystone it was for', () => {
    load({ orderFilled: true }, { bag: [{ item: 'spectralChain', count: 1 }], upgrades: ['thirstyFlask', 'sturdyPack', 'lantern'] });
    expect(p().upgrades).toEqual(['thirstyFlask', 'sturdyPack', 'lantern']);
    expect(p().bag[0]).toEqual({ item: 'waystone', count: 1 });
    expect(game.state.flags.foundryOpen).toBe(true);
  });

  it('gives the pack to whoever has emptied the strongbox, and opens the way on for whoever has killed the ogre', () => {
    load({ ogreDefeated: true, strongboxOpened: true });
    expect(p().upgrades).toEqual(['sturdyPack']);
    expect(p().bag).toHaveLength(game.cfg.player.bagSlots + 3);
    expect(game.state.flags.foundryOpen).toBe(true);
    load({ ogreDefeated: false, foundryOpen: false });
    expect(game.state.flags.foundryOpen).toBe(false);
  });
});
