// Builds the initial game state from the zone layout.
import { storyQuests } from './quests';
import type { GameConfig } from './config';
import type {
  EnemyEntity,
  EnemyType,
  Entity,
  GameState,
  NodeEntity,
  PlayerEntity,
  StructureEntity,
  StructureKind,
  Vec2,
} from './types';

export function createEnemy(
  cfg: GameConfig,
  id: string,
  enemyType: EnemyType,
  spawn: Vec2,
  yaw: number,
  packId: string | null,
): EnemyEntity {
  const ec = cfg.enemies.types[enemyType];
  return {
    id,
    type: 'enemy',
    enemyType,
    name: ec.name,
    pos: { ...spawn },
    yaw,
    spawn: { ...spawn },
    spawnYaw: yaw,
    hp: ec.health,
    maxHp: ec.health,
    state: 'idle',
    targetId: null,
    cast: null,
    swingReadyAt: 0,
    nextSpecialAt: {},
    staggeredUntil: 0,
    auras: [],
    respawnAt: null,
    packId,
    fledOnce: false,
    homing: null,
    fleeUntil: 0,
    wanderTarget: null,
    nextWanderAt: 0,
    moving: false,
    arrowsIn: 0,
    loot: [],
    lootOwnerId: null,
  };
}

export function createPlayer(cfg: GameConfig, id: string, now: number): PlayerEntity {
  const p = cfg.player;
  return {
    id,
    type: 'player',
    name: p.name,
    pos: { ...cfg.zone.respawnPoint },
    yaw: Math.PI,
    hp: p.maxHealth,
    maxHp: p.maxHealth,
    energy: p.maxEnergy,
    maxEnergy: p.maxEnergy,
    targetId: null,
    cast: null,
    gcdUntil: 0,
    gcdStartedAt: 0,
    cooldowns: {},
    swingReadyAt: 0,
    lastCombatAt: 0,
    lastMoveAt: now,
    sprinting: false,
    sprintWanted: false,
    bag: Array.from({ length: p.bagSlots }, () => null),
    equipment: { mainHand: 'woodenSword', offHand: null, ranged: null, head: null, chest: null, neck: null },
    quiver: 0,
    upgrades: [],
    auras: [],
    deaths: 0,
  };
}

export function createInitialState(cfg: GameConfig, now: number): GameState {
  const entities: Record<string, Entity> = {};
  const add = (e: Entity) => (entities[e.id] = e);

  const zone = cfg.zone;
  // The player faces the gate (north, +z) at spawn.
  const player = createPlayer(cfg, 'player-1', now);
  player.yaw = 0;
  add(player);

  for (const s of zone.structures) {
    const st: StructureEntity = {
      id: s.id,
      type: 'structure',
      structure: s.structure,
      name: s.name,
      pos: { x: s.x, z: s.z },
      ...(s.plot ? { plot: s.plot } : {}),
    };
    add(st);
    if (s.plot && s.goods) add({ id: `goods-${s.plot}`, type: 'structure', structure: 'goods', plot: s.plot, name: `Ready at the ${s.name}`, pos: { x: s.goods.x, z: s.goods.z }, spent: true });
  }

  const { crypt, mine } = zone;
  const place = (id: string, structure: StructureKind, at: { x: number; z: number; name: string }) =>
    add({ id, type: 'structure', structure, name: at.name, pos: { x: at.x, z: at.z } });
  place('strongbox', 'strongbox', zone.strongbox);
  place('hunter', 'hunter', zone.hunter);
  place('mine-door', 'mineDoor', mine.door);
  place('mine-exit', 'mineExit', mine.interior.exit);
  place('crypt-door', 'cryptDoor', crypt.door);
  place('crypt-exit', 'cryptExit', crypt.interior.exit);
  place('crypt-tomb', 'tomb', crypt.interior.tomb);
  for (const { id, name, met } of cfg.people) if (met) add({ id, type: 'structure', structure: 'person', name, pos: { x: met.x, z: met.z }, yaw: met.yaw, spent: true });
  for (const j of cfg.jobs) add({ id: j.id, type: 'structure', structure: 'job', name: j.name, pos: { x: j.x, z: j.z }, spent: true });
  for (const c of zone.cart.clues) place(c.id, 'clue', c);

  [...zone.nodes, ...mine.interior.nodes].forEach((n, i) => {
    const node: NodeEntity = {
      id: `node-${n.type}-${i}`,
      type: 'node',
      nodeType: n.type,
      name: cfg.nodes[n.type].name,
      pos: { x: n.x, z: n.z },
      readyAt: 0,
    };
    add(node);
  });

  for (const pack of zone.packs) {
    pack.wolves.forEach((w, i) => {
      add(createEnemy(cfg, `${pack.id}-wolf-${i}`, 'wolf', w, (i * 2.1) % (Math.PI * 2), pack.id));
    });
  }
  add(createEnemy(cfg, zone.ogre.id, 'ogre', zone.ogre, zone.ogre.yaw, null));

  for (const g of crypt.goblins) add(createEnemy(cfg, g.id, g.type ?? 'goblin', { x: g.x, z: g.z }, g.yaw, g.pack));
  for (const g of zone.mill.goblins) add(createEnemy(cfg, g.id, 'goblin', { x: g.x, z: g.z }, g.yaw, 'mill'));
  crypt.interior.zombies.forEach((z, i) => add(createEnemy(cfg, `zombie-${i}`, 'zombie', { x: z.x, z: z.z }, z.yaw, null)));
  mine.interior.spiders.forEach((s, i) => add(createEnemy(cfg, `spider-${i}`, 'spider', { x: s.x, z: s.z }, s.yaw, null)));

  const cellSize = zone.fog.cellSize;
  const cols = Math.ceil((zone.forest.maxX - zone.forest.minX) / cellSize);
  const rows = Math.ceil((zone.forest.maxZ - zone.forest.minZ) / cellSize);

  return {
    now,
    tick: 0,
    startedAt: now,
    playerId: player.id,
    entities,
    stash: { wood: 0, ore: 0, herb: 0, plank: 0, pelt: 0, meat: 0, silk: 0 },
    buildings: {
      lumberYard: { built: false, construction: null, queue: [], ready: [] },
      forge: { built: false, construction: null, queue: [], ready: [] },
      study: { built: false, construction: null, queue: [], ready: [] },
    },
    felledTrees: {},
    rumors: [],
    quests: storyQuests(cfg),
    map: {
      hexes: [
        { id: 'outpost', name: zone.outpost.name, q: 0, r: 1, status: 'revealed' },
        { id: 'forest', name: zone.name, q: 0, r: 0, status: 'revealed' },
        { id: 'ridge', name: 'The Ridge', q: 1, r: -1, status: 'fogged' },
      ],
      cellSize,
      cols,
      rows,
      explored: Array.from({ length: cols * rows }, () => 0),
    },
    flags: { ogreDefeated: false, recipesFound: false, notesRead: false, ironBladeCrafted: false, tombUnsealed: false, amuletFound: false, hunterFound: false, bowMended: false, cartAmbushed: false, smithSaved: false, leatherwork: false },
    cluesFound: [],
    told: [],
    jobs: [],
    supplies: {},
    seal: null,
    road: null,
    stats: { autoAttackDamage: 0, abilityDamage: 0, enemiesKilled: 0, bagsRecovered: 0 },
    tuning: {
      energyRegen: cfg.player.energyRegenPerSecond,
      autoAttackMultiplier: cfg.player.autoAttackMultiplier,
      enemyDamageMultiplier: cfg.enemies.damageMultiplier,
      workOrderSpeed: cfg.buildings.workOrderSpeed,
      shieldBlockChance: cfg.items.gear.ironShield.blockChance ?? 0,
      wardBlockChance: cfg.abilities.abilities.mercy.wardBlockChance ?? 1,
      wardSeconds: cfg.abilities.abilities.mercy.wardSeconds ?? 0,
      wardCooldown: cfg.abilities.abilities.mercy.cooldown ?? 0,
    },
  };
}
