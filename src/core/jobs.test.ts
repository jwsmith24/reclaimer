import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { readSave } from './save';
import type { EnemyEntity, GameEvent, PlayerEntity, StructureEntity } from './types';

const isPerson = (g: Game, id: string) => g.cfg.people.some((who) => who.id === id);

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const thing = (id: string) => game.state.entities[id] as StructureEntity;
const go = (x: number, z: number) => (p().pos = { x, z });
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
  events.push(...game.drainEvents());
};
const use = (id: string) => {
  const { pos } = thing(id);
  go(pos.x, pos.z - 1.6);
  game.handle({ type: isPerson(game, id) ? 'chat' : 'interact', entityId: p().id, targetId: id });
  run(0.1);
};
const quiet = () => {
  for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') Object.assign(e, { state: 'dead', respawnAt: null });
};
const quest = () => game.state.quests.find((q) => q.id === 'reopen');
const JOBS = ['nest-hall', 'nest-side', 'nest-seam', 'prop-tunnel', 'prop-hall', 'prop-seam', 'ore-cart'];
/** Pell comes and says what he wants. */
const hearPell = () => {
  game.state.flags.ogreDefeated = true;
  go(0, 60);
  run(1.5);
  use('pell');
  use('pell');
  use('pell');
};
const doJobs = () => {
  p().bag[0] = { item: 'plank', count: 16 };
  p().bag[1] = { item: 'ore', count: 8 };
  for (const id of JOBS) {
    use(id);
    run(3.2);
  }
};

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
  quiet();
});

describe('reopening the mine', () => {
  it('sends Pell back from the mine in a hurry once there is a forge, with word of what is in it', () => {
    const mine = () => game.state.quests.find((q) => q.id === 'mine')?.status;
    game.state.buildings.forge.built = true;
    go(0, 60);
    run(1.5);
    use('pell');
    expect(mine()).toBe('offered');
    use('pell');
    expect(mine()).toBe('active');
    use('pell');
    expect(game.state.told).toEqual(['pell-hello', 'pell-ogre']);
    game.state.flags.ogreDefeated = true;
    use('pell');
    use('pell');
    expect(game.state.told).toEqual(['pell-hello', 'pell-ogre', 'pell-dead', 'pell-work']);
    expect(quest()?.status).toBe('active');
  });

  it('has Pell ask for the mine once the ogre is dead, and hearing him out starts the quest', () => {
    hearPell();
    expect(quest()?.status).toBe('active');
    expect(events.some((e) => e.type === 'questStarted' && e.questId === 'reopen')).toBe(true);
  });

  it('has nothing to do at the nests and props until then', () => {
    use('nest-hall');
    expect(p().cast).toBeNull();
    expect(thing('nest-hall').spent).toBe(true);
    hearPell();
    expect(thing('nest-hall').spent).toBe(false);
  });

  it('takes what a job costs from the bag, when it is done', () => {
    hearPell();
    p().bag.fill(null);
    use('prop-hall');
    expect(p().cast).toBeNull();
    expect(events.at(-1)).toMatchObject({ type: 'error', message: 'You need 4 planks in your bag' });
    p().bag[0] = { item: 'plank', count: 5 };
    use('prop-hall');
    expect(p().bag[0]).toMatchObject({ count: 5 });
    run(3.2);
    expect(p().bag[0]).toMatchObject({ item: 'plank', count: 1 });
    expect(game.state.jobs).toEqual(['prop-hall']);
    use('prop-hall');
    expect(p().cast).toBeNull();
  });

  it('keeps spiders from coming back once their nest has burnt, and only those', () => {
    hearPell();
    const [near, deep] = [game.state.entities['spider-0'], game.state.entities['spider-4']] as EnemyEntity[];
    for (const e of [near, deep]) e.respawnAt = now + 5000;
    use('nest-hall');
    run(6);
    expect(near.state).toBe('dead');
    expect(deep.state).not.toBe('dead');
  });

  it('brings the miners once Pell has been told, and they send ore until there is enough', () => {
    hearPell();
    doJobs();
    expect(game.state.jobs).toHaveLength(JOBS.length);
    expect(p().bag.some((s) => s?.item === 'plank' || s?.item === 'ore')).toBe(false);
    use('pell');
    go(0, 60);
    run(1.5);
    expect(quest()?.status).toBe('done');
    expect(game.state.entities.tam).toMatchObject({ working: true });
    expect(game.state.entities.hob).toMatchObject({ working: true });

    const { seconds, upTo } = game.cfg.supplies[0];
    expect(game.state.stash.ore).toBe(0);
    run(seconds);
    expect(game.state.stash.ore).toBe(1);
    game.state.stash.ore = upTo;
    run(seconds * 3);
    expect(game.state.stash.ore).toBe(upTo);
    // Nothing piles up behind a full stash.
    game.state.stash.ore = 0;
    run(1);
    expect(game.state.stash.ore).toBeLessThanOrEqual(1);
  });

  it('is all still so after a save, with the ore dug in the meantime', () => {
    hearPell();
    doJobs();
    use('pell');
    go(0, 60);
    run(2);
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    now += 10 * game.cfg.supplies[0].seconds * 1000;
    const later = new Game({ clock: () => now, seed: 2 });
    later.load(save);
    later.tick();
    expect(later.state.jobs).toEqual(game.state.jobs);
    expect(later.state.entities.tam).toMatchObject({ working: true });
    expect(later.state.quests.find((q) => q.id === 'reopen')?.status).toBe('done');
    expect(later.state.stash.ore).toBe(10);
  });

  it('keeps a quest that is half done, without news of it', () => {
    hearPell();
    use('nest-hall');
    run(3);
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    const later = new Game({ clock: () => now, seed: 2 });
    later.load(save);
    later.tick();
    expect(later.state.quests.find((q) => q.id === 'reopen')).toMatchObject({ status: 'active', steps: [{ have: 1 }, {}, {}, {}] });
  });
});

describe('the old mill', () => {
  const MILL = ['mill-totem', 'trunk-bend', 'trunk-road', 'mill-roof', 'mill-saw'];
  const goblin = () => game.state.entities['mill-goblin-0'] as EnemyEntity;
  /** Edda has two roofs up, and says where there is more wood. */
  const hearEdda = () => {
    game.state.told.push('edda-intro', 'edda-hello');
    game.state.buildings.lumberYard.built = game.state.buildings.forge.built = game.state.flags.smithSaved = true;
    run(1.5);
    use('edda');
  };

  it('is asked for once the lumber yard and the forge stand', () => {
    p().bag[0] = { item: 'wood', count: 8 };
    go(0, 60);
    run(1.5);
    use('edda');
    use('edda');
    expect(game.state.told).toEqual(['edda-intro', 'edda-hello']);
    expect(thing('mill-roof').spent).toBe(true);
    game.state.buildings.lumberYard.built = game.state.buildings.forge.built = game.state.flags.smithSaved = true;
    use('edda');
    run(0.2);
    expect(game.state.told).toContain('edda-mill');
    expect(game.state.quests.find((q) => q.id === 'mill')?.status).toBe('active');
    expect(thing('mill-roof').spent).toBe(false);
  });

  it('has goblins until their totem burns', () => {
    hearEdda();
    goblin().respawnAt = now + 1000;
    run(2);
    expect(goblin().state).not.toBe('dead');
    Object.assign(goblin(), { state: 'dead', respawnAt: now + 9000 });
    // Nothing else there is to be done first, or to be mistaken for it.
    expect(thing('trunk-bend').spent).toBe(true);
    use('mill-totem');
    run(10);
    expect(thing('trunk-bend').spent).toBe(false);
    expect(game.state.jobs).toEqual(['mill-totem']);
    expect(goblin().state).toBe('dead');
  });

  it('is run by the Holts once it is mended, and they send wood', () => {
    hearEdda();
    p().bag.fill(null);
    p().bag[0] = { item: 'plank', count: 12 };
    p().bag[1] = { item: 'ore', count: 8 };
    for (const id of MILL) {
      use(id);
      run(4.2);
    }
    expect(game.state.jobs).toEqual(MILL);
    expect(p().bag.every((s) => !s)).toBe(true);
    go(0, -8);
    run(0.2);
    use('edda');
    go(0, 40);
    run(1.5);
    expect(game.state.quests.find((q) => q.id === 'mill')?.status).toBe('done');
    expect(game.state.entities.garrick).toMatchObject({ working: true });
    expect(game.state.entities.nessa).toMatchObject({ working: true });
    const { wood } = game.state.stash;
    run(31);
    expect(game.state.stash.wood).toBe(wood + 1);
  });

  it('can be reached from the gate, and everything in it', () => {
    // Nothing that has to be used stands where it cannot be walked up to.
    for (const id of MILL) {
      const { pos } = thing(id);
      const free = Array.from({ length: 24 }, (_, i) => ({ x: pos.x + Math.sin(i / 3.82) * 1.9, z: pos.z + Math.cos(i / 3.82) * 1.9 })).filter((q) => {
        const at = game.world.resolve(q, 0.4);
        return Math.hypot(at.x - q.x, at.z - q.z) < 0.05;
      });
      expect(free.length, id).toBeGreaterThan(3);
    }
  });
});
