import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { fillable, hasFound, nextTalk, QUESTS } from './quests';
import { readSave } from './save';
import { levelOf } from './skills';
import type { GameEvent, PlayerEntity, QuestId, StructureEntity } from './types';

let game: Game;
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const talk = () => nextTalk(game.state, p(), game.cfg);
const says = (quest: QuestId) => {
  game.handle({ type: 'quest', entityId: p().id, quest });
  return game.drainEvents();
};
const told = (events: GameEvent[]) => events.filter((e) => e.type === 'questStarted' || e.type === 'questDone');
const build = (id: string) => void ((game.state.entities[id] as StructureEntity).unbuilt = false);
const has = (...items: ('tent' | 'lens' | 'lanternFrame' | 'spectralChain')[]) => items.forEach((item, i) => (p().bag[i] = { item, count: 1 }));

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  p().pos = { x: -1.7, z: 600.4 };
  game.drainEvents();
});

describe('what the mage wants done', () => {
  it('goes one thing after another, and each begins and ends with telling him', () => {
    expect(game.state.quests).toEqual({ bench: 'active' });
    expect(talk()).toBeNull();
    build('workbench');
    expect(talk()).toBeNull();
    p().made.push('wolfhideJerkin');
    expect(talk()).toBeNull();
    has('tent');
    expect(talk()).toEqual({ quest: 'bench', what: 'handIn' });
    expect(told(says('bench'))).toEqual([{ type: 'questDone', quest: 'bench' }]);
    expect(p().bag.filter(Boolean)).toEqual([]);
    expect(p().upgrades).toEqual(['vase']);

    expect(talk()).toEqual({ quest: 'lens', what: 'offer' });
    expect(told(says('lens'))).toEqual([{ type: 'questStarted', quest: 'lens' }]);
    expect(game.state.quests).toEqual({ bench: 'done', lens: 'active' });
    // His lens is no use without something to put it in.
    has('lens');
    expect(talk()).toBeNull();
    has('lens', 'lanternFrame');
    says('lens');
    expect(p().upgrades).toContain('lantern');
    expect(p().bag.slice(0, 2)).toEqual([null, null]);
    says('crypt');
    has('spectralChain');
    says('crypt');
    expect(p().equipment.neck).toBe('waystone');
    expect(talk()).toBeNull();
    for (const q of QUESTS) expect(game.state.quests[q], q).toBe('done');
  });

  it('can not be hurried, skipped, or done from across the room', () => {
    for (const q of QUESTS) expect(told(says(q)), q).toEqual([]);
    build('workbench');
    p().made.push('wolfhideJerkin');
    has('tent');
    p().pos = { x: 0, z: 40 };
    expect(told(says('bench'))).toEqual([]);
    expect(game.state.quests).toEqual({ bench: 'active' });
  });

  it('can have been done before he asks', () => {
    game.state.quests = { bench: 'done' };
    expect(hasFound(p(), game.cfg, 'lens')).toBe(false);
    has('lens');
    expect(hasFound(p(), game.cfg, 'lens')).toBe(true);
  });

  it('has you forge the frame yourself, once it is wanted, and only the one', () => {
    build('forge');
    game.state.stash.ore = 20;
    p().pos = { ...game.cfg.zone.structures.find((s) => s.id === 'forge')!.work!.stand };
    const forge = () => {
      game.handle({ type: 'order', entityId: p().id, shop: 'forge', output: 'lanternFrame' });
      for (let i = 0; i < 120; i++) {
        now += 100;
        game.tick();
      }
      return p().bag.filter((s) => s?.item === 'lanternFrame').length;
    };
    expect(forge()).toBe(0);
    game.state.quests = { bench: 'done', lens: 'active' };
    expect(forge()).toBe(1);
    expect(forge()).toBe(1);
    expect(game.state.stash.ore).toBe(16);
    // And it teaches enough for there to be a choice of what to face the goblins with.
    const level = levelOf(p(), 'smithing', game.cfg);
    for (const w of game.cfg.shops.forge.makes) if (['ironBlade', 'ironShield', 'ironHelmet'].includes(w.output)) expect(level, w.output).toBeGreaterThanOrEqual(w.level ?? 1);
  });

  it('comes with a pickaxe when there is rock to break, and not before', () => {
    const rock = Object.values(game.state.entities).find((e) => e.type === 'node' && e.nodeType === 'rock')!;
    const mine = () => {
      p().pos = { x: rock.pos.x + 1.6, z: rock.pos.z };
      game.handle({ type: 'interact', entityId: p().id, targetId: rock.id });
      return !!p().cast;
    };
    expect(mine()).toBe(false);
    expect(game.drainEvents()).toContainEqual(expect.objectContaining({ type: 'error', message: 'You have nothing to break rock with yet' }));
    game.state.quests = { bench: 'done', lens: 'active' };
    expect(mine()).toBe(true);
  });

  it('opens his list with the lens', () => {
    game.state.stash.redcap = 3;
    const give = () => game.handle({ type: 'send', entityId: p().id, material: 'redcap', count: 3 });
    expect(fillable(game.state, p(), game.cfg)).toEqual([]);
    give();
    expect(game.state.sent.redcap ?? 0).toBe(0);
    game.state.quests = { bench: 'done', lens: 'active' };
    expect(fillable(game.state, p(), game.cfg)).toEqual([{ material: 'redcap', count: 3 }]);
    give();
    expect(game.state.sent.redcap).toBe(3);
  });

  it('is kept in a save, and made out from an older one', () => {
    const load = (more: object = {}, hero: object = {}) => {
      const raw = JSON.parse(JSON.stringify(game.save()));
      const save = readSave({ ...raw, ...more, hero: { ...raw.hero, ...hero } }, game.cfg);
      if (typeof save === 'string') throw new Error(save);
      const g = new Game({ clock: () => now, seed: 1 });
      g.load(save);
      return g.state.quests;
    };
    game.state.quests = { bench: 'done', lens: 'active' };
    expect(load()).toEqual({ bench: 'done', lens: 'active' });
    const old = { version: 14, quests: undefined };
    expect(load(old)).toEqual({ bench: 'active' });
    expect(load({ ...old, built: ['workbench'] }, { made: ['wolfhideJerkin'] })).toEqual({ bench: 'active' });
    expect(load({ ...old, built: ['workbench', 'forge'] })).toEqual({ bench: 'done', lens: 'active' });
    expect(load(old, { upgrades: ['lantern'] })).toEqual({ bench: 'done', lens: 'done', crypt: 'active' });
  });
});
