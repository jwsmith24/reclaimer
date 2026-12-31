import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './game';
import { readSave, SAVE_VERSION } from './save';
import type { EnemyEntity, GameEvent, PlayerEntity, StructureEntity, Vec2 } from './types';
import { dist } from './world';

let game: Game;
let events: GameEvent[];
let now: number;
const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
const thing = (id: string) => game.state.entities[id] as StructureEntity;
const run = (seconds = 0.1) => {
  for (let i = 0; i < seconds * 10; i++) {
    now += 100;
    game.tick();
  }
  events.push(...game.drainEvents());
};
const does = (action: object) => game.handle({ type: 'debug', entityId: p().id, action } as never);
const use = (targetId: string) => {
  const { pos } = thing(targetId);
  p().pos = game.world.resolve({ x: pos.x + 1, z: pos.z + 2 }, 0.5);
  game.handle({ type: 'interact', entityId: p().id, targetId });
};
const errors = () => events.flatMap((e) => (e.type === 'error' ? [e.message] : []));
const pack = () => {
  p().pos = game.world.resolve({ x: thing('campfire').pos.x, z: thing('campfire').pos.z + 2 }, 0.5);
  game.handle({ type: 'packUp', entityId: p().id });
  run(1.5);
};
const uncork = () => {
  game.handle({ type: 'interact', entityId: p().id });
  run(1.5);
};
const through = () => {
  use('gate');
  run(2);
};
const { shift } = new Game().cfg.zone.volcano;
const moved = (at: Vec2) => ({ x: at.x + shift.x, z: at.z + shift.z });

beforeEach(() => {
  now = 1_000_000;
  game = new Game({ clock: () => now, seed: 1 });
  events = [];
});

describe('the gate', () => {
  it('leads nowhere until the way to the volcano is open', () => {
    expect(thing('gate').spent).toBe(true);
    through();
    expect(game.state.zone).toBe('thornwood');
    does({ kind: 'openVolcano' });
    expect(thing('gate').spent).toBe(false);
  });

  it('goes on to the volcano once the mage has his heartwood, in an old save too', () => {
    does({ kind: 'buildCamp' });
    game.state.stash.heartwood = 12;
    p().pos = game.world.resolve({ x: thing('crate').pos.x + 1.5, z: thing('crate').pos.z }, 0.5);
    game.handle({ type: 'send', entityId: p().id, material: 'heartwood', count: 11 });
    expect(game.state.flags.volcanoOpen).toBe(false);
    game.handle({ type: 'send', entityId: p().id, material: 'heartwood', count: 1 });
    expect(game.state.flags.volcanoOpen).toBe(true);
    expect(thing('gate').spent).toBe(false);
    const old = JSON.parse(JSON.stringify(game.save()));
    delete old.flags.volcanoOpen;
    const save = readSave({ ...old, version: 11 }, game.cfg);
    if (typeof save === 'string') throw new Error(save);
    game = new Game({ clock: () => now, seed: 1 });
    game.load(save);
    expect(game.state.flags.volcanoOpen).toBe(true);
    expect(thing('gate').spent).toBe(false);
  });

  it('will not have you leave your camp behind', () => {
    does({ kind: 'openVolcano' });
    does({ kind: 'buildCamp' });
    through();
    expect(game.state.zone).toBe('thornwood');
    expect(errors()).toContain(game.cfg.zone.gate.campFirst);
  });

  it('takes you and the camp to the volcano, and back', () => {
    const wood = { fire: { ...thing('campfire').pos }, forge: { ...thing('forge').pos } };
    does({ kind: 'openVolcano' });
    does({ kind: 'buildCamp' });
    game.state.stash.ore = 7;
    pack();
    expect(game.state.flags.campUp).toBe(false);
    expect(thing('forge').unbuilt).toBe(true);
    through();
    expect(game.state.zone).toBe('volcano');
    expect(game.world.zoneAt(p().pos)).toBe('volcano');
    expect(events).toContainEqual({ type: 'throughGate', entityId: p().id, to: 'volcano' });
    uncork();
    expect(game.state.flags.campUp).toBe(true);
    expect(thing('forge')).toMatchObject({ unbuilt: false, pos: moved(wood.forge) });
    expect(thing('campfire').pos).toEqual(moved(wood.fire));
    expect(game.state.stash.ore).toBe(7);
    // It works there as it does at home.
    p().pos = game.world.resolve(moved({ x: 8, z: -21 }), 0.5);
    game.state.stash.wood = 20;
    game.state.stash.ore = 40;
    game.handle({ type: 'order', entityId: p().id, shop: 'forge', output: 'ironAxe' });
    run(6);
    expect(events).toContainEqual({ type: 'made', shop: 'forge', item: 'ironAxe' });

    pack();
    through();
    uncork();
    expect(game.state.zone).toBe('thornwood');
    expect(thing('forge')).toMatchObject({ unbuilt: false, pos: wood.forge });
  });

  it('wakes you where the camp is', () => {
    does({ kind: 'openVolcano' });
    does({ kind: 'buildCamp' });
    pack();
    through();
    uncork();
    p().hp = 0;
    (game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(p());
    expect(dist(p().pos, moved(game.cfg.zone.respawnPoint))).toBeLessThan(1);
  });
});

describe('packing up', () => {
  beforeEach(() => does({ kind: 'buildCamp' }));

  it('waits for the crate from the mage to be opened', () => {
    game.state.parcels = ['heartwood'];
    pack();
    expect(game.state.flags.campUp).toBe(true);
    expect(errors()).toContain('Open the crate from the mage first');
  });

  it('is done at the fire', () => {
    p().pos = { x: 0, z: 0 };
    game.handle({ type: 'packUp', entityId: p().id });
    run(1.5);
    expect(game.state.flags.campUp).toBe(true);
  });

  it('is called off by walking away', () => {
    p().pos = game.world.resolve({ x: 0, z: -18 }, 0.5);
    game.handle({ type: 'packUp', entityId: p().id });
    run(0.3);
    game.handle({ type: 'move', entityId: p().id, pos: { x: 0, z: p().pos.z + 0.6 }, yaw: 0 });
    run(2);
    expect(game.state.flags.campUp).toBe(true);
  });

  it('only puts back what had been built', () => {
    thing('workbench').unbuilt = true;
    pack();
    uncork();
    expect(thing('forge').unbuilt).toBe(false);
    expect(thing('workbench').unbuilt).toBe(true);
  });
});

describe('the volcano', () => {
  it('is level where the camp goes, and falls away in front of it', () => {
    const { world, cfg } = game;
    for (const s of cfg.zone.structures) expect(world.heightAt(s.x + shift.x, s.z + shift.z)).toBe(0);
    const { crater } = cfg.zone.volcano;
    expect(world.heightAt(crater.x + shift.x, crater.z + shift.z)).toBeLessThan(-30);
  });

  it('is nowhere near anything in the forest', () => {
    for (const e of Object.values(game.state.entities)) if (e.type !== 'node') expect(game.world.zoneAt(e.pos), e.id).toBe(e.type === 'enemy' && ['flamingSkeleton', 'magmaGolem'].includes(e.enemyType) ? 'volcano' : 'thornwood');
    expect(game.world.inTown(moved({ x: 0, z: 2 }))).toBe(false);
    expect(game.world.inTown(moved({ x: 0, z: -20 }))).toBe(true);
    const wolf = Object.values(game.state.entities).find((e) => e.type === 'enemy') as EnemyEntity;
    expect(dist(wolf.pos, shift)).toBeGreaterThan(500);
  });
});

describe('saving', () => {
  const again = () => {
    const save = readSave(JSON.parse(JSON.stringify(game.save())), game.cfg);
    if (typeof save === 'string') throw new Error(save);
    game = new Game({ clock: () => now, seed: 1 });
    game.load(save);
    return save;
  };

  it('keeps the camp on the far side of the gate', () => {
    does({ kind: 'openVolcano' });
    does({ kind: 'buildCamp' });
    pack();
    through();
    uncork();
    const at = { ...p().pos };
    again();
    expect(game.state).toMatchObject({ zone: 'volcano', flags: { campUp: true, volcanoOpen: true } });
    expect(thing('forge').unbuilt).toBe(false);
    expect(game.world.zoneAt(thing('forge').pos)).toBe('volcano');
    expect(thing('gate').spent).toBe(false);
    expect(dist(p().pos, at)).toBeLessThan(0.1);
  });

  it('keeps what is in the bottle', () => {
    does({ kind: 'openVolcano' });
    does({ kind: 'buildCamp' });
    pack();
    again();
    expect(game.state.flags.campUp).toBe(false);
    expect(thing('forge').unbuilt).toBe(true);
    p().pos = game.world.resolve({ x: 0, z: -16 }, 0.5);
    uncork();
    expect(thing('forge').unbuilt).toBe(false);
    expect(thing('workbench').unbuilt).toBe(false);
  });

  it('never leaves you on one side and the camp on the other', () => {
    const save = structuredClone(game.save());
    save.hero.pos = moved({ x: 0, z: -15 });
    game.load(save);
    expect(game.world.zoneAt(p().pos)).toBe('thornwood');
  });

  it('reads one from before there was a volcano', () => {
    does({ kind: 'buildCamp' });
    const { zone: _, ...old } = JSON.parse(JSON.stringify(game.save()));
    expect(readSave({ ...old, version: 11 }, game.cfg)).toMatchObject({ version: SAVE_VERSION, zone: 'thornwood', flags: { campUp: true, volcanoOpen: false }, built: ['forge', 'workbench'] });
  });
});
