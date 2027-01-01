import { describe, expect, it } from 'vitest';
import { Game } from './game';
import { readSave } from './save';
import type { EnemyEntity, GameEvent, PlayerEntity } from './types';
import { direction, heading, yawTo } from './world';

function setup() {
  let t = 1_000_000;
  const game = new Game({ clock: () => t, seed: 1 });
  // With the camp up and standing by the fire, as most of what is tested here comes later
  const id = game.state.playerId;
  game.handle({ type: 'debug', entityId: id, action: { kind: 'buildShop' } });
  Object.assign(game.state.entities[id], { pos: { x: 0.3, z: -24.6 }, yaw: 0 });
  game.drainEvents();
  const advance = (ms: number) => {
    const end = t + ms;
    while (t < end) {
      t = Math.min(end, t + 100);
      game.tick();
    }
  };
  const p = () => game.state.entities[game.state.playerId] as PlayerEntity;
  const teleport = (x: number, z: number, yaw = 0) => {
    p().pos = { x, z };
    p().yaw = yaw;
  };
  const use = (targetId: string) => game.handle({ type: 'interact', entityId: p().id, targetId });
  const enemy = (id: string) => game.state.entities[id] as EnemyEntity;
  const clearLair = () => {
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy' && e.packId?.startsWith('lair')) e.state = 'dead';
  };
  /** From the shaman, and put on. */
  const takeWaystone = () => {
    clearLair();
    const w = enemy('shaman');
    Object.assign(w, { lootOwnerId: p().id, loot: [{ item: 'waystone', count: 1 }] });
    teleport(w.pos.x, w.pos.z - 1.5);
    game.handle({ type: 'takeLoot', entityId: p().id, sourceId: 'shaman', item: 'waystone' });
    game.handle({ type: 'equip', entityId: p().id, bagIndex: p().bag.findIndex((s) => s?.item === 'waystone') });
  };
  const cast = () => game.handle({ type: 'cast', entityId: p().id, ability: 'waystone' });
  /** Moves the clock without playing out the time between. */
  const skip = (ms: number) => (t += ms);
  return { game, advance, skip, p, teleport, use, enemy, clearLair, takeWaystone, cast, clock: () => t };
}

const errors = (events: GameEvent[]) => events.filter((e) => e.type === 'error').map((e) => (e as { message: string }).message);

describe('directions', () => {
  it('reads north as +z and east as -x', () => {
    const o = { x: 0, z: 0 };
    expect(direction(o, { x: 0, z: 10 })).toBe('north');
    expect(direction(o, { x: -10, z: 0 })).toBe('east');
    expect(direction(o, { x: 10, z: 0 })).toBe('west');
    expect(direction(o, { x: 10, z: -10 })).toBe('south-west');
    expect(heading(yawTo(o, { x: -10, z: 0 }))).toBeCloseTo(90);
  });

});

describe('the goblins’ lair', () => {
  it('leaves every door and spawn standing on open ground', () => {
    const { game } = setup();
    const { interior } = game.cfg.zone.lair;
    const { near, far } = game.cfg.zone.mine.interior.chasm;
    for (const s of [...interior.goblins, interior.shaman, interior.entry, near, far, { x: near.x, z: near.z - 0.8 }, { x: far.x, z: far.z + 0.8 }]) {
      const at = game.world.resolve({ x: s.x, z: s.z }, 0.5);
      expect(Math.hypot(at.x - s.x, at.z - s.z)).toBeLessThan(0.05);
    }
  });

  it('is through a hole in the side of the mine, and back out of it, but not mid-fight', () => {
    const { game, advance, p, teleport, use, enemy } = setup();
    const { door } = game.cfg.zone.lair;
    const spider = enemy('spider-2');
    teleport(door.x + 2, door.z - 0.6);
    Object.assign(spider, { state: 'chase', targetId: p().id });
    use('lair-door');
    expect(errors(game.drainEvents())).toContain("You can't do that in combat");
    Object.assign(spider, { state: 'dead', targetId: null });
    use('lair-door');
    expect(game.world.below(p().pos)).toBe('mine');
    advance(door.openSeconds * 1000 + 100);
    expect(game.world.below(p().pos)).toBe('lair');
    use('lair-exit');
    expect(game.world.below(p().pos)).toBe('mine');
    expect(Math.hypot(p().pos.x - door.x, p().pos.z - door.z)).toBeLessThan(2.6);
  });

  it('has walls that hold, and a way through to the altar', () => {
    const w = setup().game.world;
    expect(w.resolve({ x: 320, z: 17 }, 0.5).x).toBeLessThanOrEqual(307.5);
    for (let z = 5; z < 43; z += 0.2) {
      const at = w.resolve({ x: 300, z }, 0.5);
      expect(Math.hypot(at.x - 300, at.z - z)).toBeLessThan(0.01);
    }
  });

  it('dying there drops your pack there, and the map can say where', () => {
    const { game, advance, p, teleport, enemy } = setup();
    const g = enemy('lair-0');
    teleport(g.pos.x - 1.8, g.pos.z);
    p().hp = 1;
    advance(4000);
    expect(p().deaths).toBe(1);
    const bag = Object.values(game.state.entities).find((e) => e.type === 'bag')!;
    expect(game.world.below(bag.pos)).toBe('lair');
    expect(game.world.nearestAreaName(bag.pos)).toContain('goblin lair');
    expect(g.targetId).toBeNull();
  });

  it('has a seam of dark iron behind the altar that wants an Iron Pickaxe, and grows back', () => {
    const { game, advance, p, teleport, clearLair, skip } = setup();
    clearLair();
    const { altar } = game.cfg.zone.lair.interior;
    const seam = Object.values(game.state.entities).find((e) => e.type === 'node' && e.nodeType === 'darkIron' && game.world.below(e.pos) === 'lair')!;
    expect(seam.pos.z - altar.z).toBeGreaterThan(1.6);
    teleport(seam.pos.x - 2, seam.pos.z);
    const mine = () => game.handle({ type: 'interact', entityId: p().id, targetId: seam.id });
    mine();
    expect(errors(game.drainEvents())).toEqual(['You need an Iron Pickaxe to mine this']);
    p().upgrades.push('ironPickaxe');
    mine();
    advance(20_000);
    expect(p().bag.find((s) => s?.item === 'darkIron')!.count).toBeGreaterThanOrEqual(2);
    expect(seam.type === 'node' && seam.readyAt).toBeTruthy();
    skip(game.cfg.nodes.darkIron.respawnSeconds * 1000);
    advance(200);
    expect(seam.type === 'node' && seam.readyAt).toBe(0);
  });
});

describe('the shaman', () => {
  const facing = (away: number) => {
    const s = setup();
    const shaman = s.enemy('shaman');
    for (const id of ['lair-2', 'lair-3']) s.enemy(id).state = 'dead';
    s.teleport(shaman.pos.x, shaman.pos.z - away);
    s.p().hp = s.p().maxHp = 1e6;
    s.game.handle({ type: 'target', entityId: s.p().id, targetId: 'shaman' });
    const until = (ability: string) => {
      for (let i = 0; i < 300 && shaman.cast?.ability !== ability; i++) s.advance(100);
      expect(shaman.cast?.ability).toBe(ability);
    };
    return { ...s, shaman, until };
  };

  it('keeps off and throws hexes, which can be walked out of', () => {
    const { game, advance, p, until, shaman } = facing(8);
    until('hex');
    game.drainEvents();
    advance(1600);
    const shot = game.drainEvents().find((e) => e.type === 'shot');
    expect(shot).toMatchObject({ sourceId: 'shaman', at: p().pos });
    expect(Math.hypot(shaman.pos.x - p().pos.x, shaman.pos.z - p().pos.z)).toBeGreaterThan(4);
  });

  it('can have every one of its spells kicked', () => {
    const { game, p, until, shaman } = facing(3);
    expect(game.cfg.enemies.types.shaman.specials!.every((s) => s.interruptible)).toBe(true);
    for (const spell of ['hex', 'blackFire']) {
      until(spell);
      p().cooldowns = {};
      p().gcdUntil = 0;
      Object.assign(p(), { pos: { x: shaman.pos.x, z: shaman.pos.z - 1.8 }, yaw: 0, energy: p().maxEnergy });
      game.handle({ type: 'cast', entityId: p().id, ability: 'kick' });
      expect(shaman.cast, spell).toBeNull();
    }
  });
});

describe('the chasm', () => {
  const at = () => {
    const s = setup();
    for (const e of Object.values(s.game.state.entities)) if (e.type === 'enemy' && e.enemyType === 'spider') e.state = 'dead';
    const { chasm } = s.game.cfg.zone.mine.interior;
    s.teleport(chasm.near.x, chasm.near.z - 1);
    return { ...s, chasm };
  };

  it('can’t be walked or shot across', () => {
    const { game, chasm } = at();
    const w = game.world;
    const mid = { x: chasm.near.x, z: (chasm.minZ + chasm.maxZ) / 2 };
    expect(w.canWalk(mid)).toBe(false);
    expect(w.clearShot(chasm.near, chasm.far)).toBe(false);
  });

  it('is crossed with a grappling hook, and back again', () => {
    const { game, advance, p, use, chasm } = at();
    use('chasm-near');
    expect(errors(game.drainEvents())).toEqual([chasm.lockedMessage]);
    p().upgrades.push('grapplingHook');
    use('chasm-near');
    advance(chasm.crossSeconds * 1000 + 100);
    expect(p().pos.z).toBeGreaterThan(chasm.maxZ);
    // The ogre is over there, and hasn't noticed yet.
    advance(3000);
    expect((game.state.entities.ogre as EnemyEntity).targetId).toBeNull();
    use('chasm-far');
    advance(chasm.crossSeconds * 1000 + 100);
    expect(p().pos.z).toBeLessThan(chasm.minZ);
  });
});

describe('the ogre', () => {
  it('goes round and round his side of the chasm, and never near enough to notice somebody fresh off the rope', () => {
    const { game, advance, p, teleport } = setup();
    const ogre = game.state.entities.ogre as EnemyEntity;
    const { march } = game.cfg.zone.ogre;
    const { far } = game.cfg.zone.mine.interior.chasm;
    teleport(far.x, far.z);
    const been = new Set<number>();
    for (let i = 0; i < 900; i++) {
      advance(100);
      march.round.forEach((c, k) => Math.hypot(c.x - ogre.pos.x, c.z - ogre.pos.z) < 0.6 && been.add(k));
    }
    expect([...been].sort()).toEqual(march.round.map((_, k) => k));
    expect(ogre.state).toBe('idle');
    // Going up to him is another matter.
    teleport(ogre.pos.x, ogre.pos.z - 5);
    advance(200);
    expect(ogre.targetId).toBe(p().id);
  });
});

describe('what the goblins think of the ogre', () => {
  const told = (events: GameEvent[], what: string) => events.filter((e) => e.type === 'notice' && e.message === what).length;

  it('shows in their lair and at the edge of the chasm, and is said once', () => {
    const { game, advance, p, teleport } = setup();
    const { clues, mine, lair } = game.cfg.zone;
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
    const { near } = mine.interior.chasm;
    teleport(near.x, near.z - 2);
    advance(200);
    // There is nothing to be seen down there without a light.
    expect(told(game.drainEvents(), clues.edge)).toBe(0);
    p().upgrades.push('lantern');
    advance(200);
    expect(told(game.drainEvents(), clues.edge)).toBe(1);
    advance(500);
    for (const again of [0, 1]) {
      teleport(lair.door.x + 2, lair.door.z - 0.6);
      game.handle({ type: 'interact', entityId: p().id, targetId: 'lair-door' });
      advance(2000);
      expect(game.world.below(p().pos)).toBe('lair');
      const events = game.drainEvents();
      expect(told(events, clues.barred)).toBe(again ? 0 : 1);
      expect(told(events, clues.edge)).toBe(0);
    }
  });
});

describe('the doors behind the ogre', () => {
  it('open once he is dead, onto the foundry, and back again', () => {
    const { game, advance, p, teleport, use } = setup();
    const { foundryDoor } = game.cfg.zone.mine.interior;
    teleport(foundryDoor.x, foundryDoor.z - 1.2);
    use('foundry-door');
    expect(errors(game.drainEvents())).toEqual([foundryDoor.lockedMessage]);
    game.handle({ type: 'debug', entityId: p().id, action: { kind: 'openMine' } });
    (game.state.entities.ogre as EnemyEntity).state = 'dead';
    use('foundry-door');
    advance(foundryDoor.openSeconds * 1000 + 100);
    expect(game.world.zoneAt(p().pos)).toBe('foundry');
    expect(game.world.inTown(p().pos)).toBe(true);
    expect(game.state.flags.foundrySeen).toBe(true);
    use('foundry-exit');
    expect(game.world.below(p().pos)).toBe('mine');
    expect(Math.hypot(p().pos.x - foundryDoor.x, p().pos.z - foundryDoor.z)).toBeLessThan(2.6);
  });
});

describe('the side tunnel', () => {
  it('is behind a rockfall until a charge goes off beside it, and stays open', () => {
    const { game, advance, p, teleport, use } = setup();
    for (const e of Object.values(game.state.entities)) if (e.type === 'enemy') e.state = 'dead';
    const { rockfall } = game.cfg.zone.mine.interior;
    const blocked = () => Math.hypot(game.world.resolve({ x: -291.2, z: 21.5 }, 0.5).x + 291.2) > 0.05;
    teleport(rockfall.x - 2, rockfall.z, Math.PI / 2);
    expect(blocked()).toBe(true);
    use('rockfall');
    expect(errors(game.drainEvents())).toEqual([rockfall.lockedMessage]);
    p().bag[9] = { item: 'powderCharge', count: 1 };
    use('rockfall');
    teleport(-304, 21.5);
    advance(3200);
    expect(blocked()).toBe(false);
    const again = new Game({ clock: () => 5_000_000 });
    again.load(readSave(JSON.parse(JSON.stringify(game.save())), game.cfg) as never);
    expect(again.world.missing.has('rockfall')).toBe(true);
  });
});

describe('the waystone', () => {
  const wear = (g: ReturnType<typeof setup>) => {
    g.takeWaystone();
    const { altar } = g.game.cfg.zone.lair.interior;
    g.teleport(altar.x, altar.z - 4);
  };
  const atHome = (g: ReturnType<typeof setup>) => g.game.world.inCamp(g.p().pos);

  it('is on the shaman, and goes round your neck', () => {
    const g = setup();
    expect(g.game.cfg.enemies.types.shaman.loot).toEqual([{ item: 'waystone', chance: 1, min: 1, max: 1 }]);
    g.takeWaystone();
    expect(g.p().equipment.neck).toBe('waystone');
  });

  it('takes you home from under the ground, and back to where you were', () => {
    const g = setup();
    wear(g);
    const from = { ...g.p().pos };
    g.cast();
    g.advance(1000);
    expect(g.p().pos).toEqual(from);
    g.advance(2500);
    expect(atHome(g)).toBe(true);
    // It goes back however lately it brought you.
    g.cast();
    g.advance(3500);
    expect(g.p().pos).toEqual(from);
    g.game.drainEvents();
    g.cast();
    expect(errors(g.game.drainEvents())).toContain('Ability is not ready yet');
    g.skip(180_000);
    g.advance(100);
    g.cast();
    g.advance(3500);
    expect(atHome(g)).toBe(true);
  });

  it('is only for whoever wears it, out of a fight, and away from home', () => {
    const g = setup();
    wear(g);
    g.p().equipment.neck = null;
    g.cast();
    expect(g.p().cast).toBeNull();
    g.p().equipment.neck = 'waystone';
    const goblin = g.enemy('lair-0');
    Object.assign(goblin, { state: 'chase', targetId: g.p().id });
    g.cast();
    expect(errors(g.game.drainEvents())).toContain("You can't do that in combat");
    goblin.state = 'dead';
    g.teleport(0.6, -24.6);
    g.cast();
    expect(errors(g.game.drainEvents())).toContain('You are already home');
  });

  it('remembers the way back in a save, and forgets it when you die', () => {
    const g = setup();
    wear(g);
    g.cast();
    g.advance(3500);
    const mark = g.game.state.waymark!;
    const save = readSave(JSON.parse(JSON.stringify(g.game.save())), g.game.cfg);
    expect(save).toMatchObject({ waymark: mark });
    (g.game as unknown as { killPlayer(p: PlayerEntity): void }).killPlayer(g.p());
    expect(g.game.state.waymark).toBeNull();
  });

  it('can not be broken down', () => {
    const g = setup();
    wear(g);
    g.game.handle({ type: 'unequip', entityId: g.p().id, slot: 'neck' });
    const i = g.p().bag.findIndex((s) => s?.item === 'waystone');
    for (const shop of ['smelter', 'forge', 'stitcher', 'lathe'] as const) {
      const { pos } = g.game.state.entities[shop];
      g.teleport(pos.x, pos.z + 2);
      g.game.handle({ type: 'salvage', entityId: g.p().id, shop, bagIndex: i, item: 'waystone' });
    }
    expect(g.p().bag[i]?.item).toBe('waystone');
  });
});

describe('grave goods', () => {
  it('from an older save are still good for melting down', () => {
    const { game, p, teleport } = setup();
    const send = (i: object) => game.handle({ entityId: p().id, ...i } as Parameters<typeof game.handle>[0]);
    p().bag[0] = { item: 'burialBuckle', count: 3 };
    p().bag[1] = { item: 'burialSword', count: 1 };
    const { smelter } = game.state.entities;
    teleport(smelter.pos.x - 2, smelter.pos.z);
    const { ore } = game.state.stash;
    send({ type: 'salvage', shop: 'smelter', bagIndex: 0, item: 'burialBuckle' });
    send({ type: 'salvage', shop: 'smelter', bagIndex: 1, item: 'burialSword' });
    const { relics } = game.cfg.items;
    expect(game.state.stash.ore - ore).toBe(3 * relics.burialBuckle.salvage.ore! + relics.burialSword.salvage.ore!);
    expect(p().bag.every((x) => !x)).toBe(true);
  });
});

describe('an archer under the ground', () => {
  it('neither notices nor shoots anybody through a wall', () => {
    const { game, advance, teleport, enemy } = setup();
    for (const id of ['shaman', 'lair-2', 'lair-3']) enemy(id).state = 'dead';
    const archer = enemy('lair-archer');
    teleport(300, 35.6);
    advance(3000);
    expect(archer.targetId).toBeNull();
    teleport(300, 20);
    advance(300);
    expect(archer.targetId).not.toBeNull();
    teleport(305, 36.5);
    game.drainEvents();
    advance(200);
    expect(archer.cast).toBeNull();
  });
});
