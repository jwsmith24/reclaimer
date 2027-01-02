// Builds the initial game state from the zone layout.
import type { GameConfig } from './config';
import type {
  EnemyEntity,
  EnemyType,
  Entity,
  Far,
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
    pos: { x: cfg.zone.shop.wake.x, z: cfg.zone.shop.wake.z },
    yaw: cfg.zone.shop.wake.yaw,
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
    equipment: { mainHand: 'wornBlade', offHand: null, ranged: null, head: null, chest: null, neck: null, back: null },
    wielding: 'blade',
    quiver: 0,
    upgrades: [],
    xp: { woodcutting: 0, mining: 0, foraging: 0, fishing: 0, blade: 0, archery: 0 },
    made: [],
    auras: [],
    deaths: 0,
  };
}

/** What is in the way of the camp, until it is up: some young pines, and a couple of wolves who don't know each other. */
export const inTheWay = (cfg: GameConfig): (NodeEntity | EnemyEntity)[] => [
  ...cfg.zone.jar.trees.map((t, i): NodeEntity => ({ id: `jar-tree-${i}`, type: 'node', nodeType: 'tree', name: cfg.nodes.tree.name, pos: { x: t.x, z: t.z }, readyAt: 0 })),
  ...cfg.zone.jar.wolves.map((w, i) => createEnemy(cfg, `jar-wolf-${i}`, 'wolf', { x: w.x, z: w.z }, Math.PI + i * 0.8, null)),
];

/** Of a tree that doesn't grow back. */
export const NEVER = 1e15;

/** The mage's gate, by where each end of it is. */
export const GATES: Record<Far, string> = { shop: 'shop-gate', thornwood: 'gate', foundry: 'foundry-gate' };

export function createInitialState(cfg: GameConfig, now: number): GameState {
  const entities: Record<string, Entity> = {};
  const add = (e: Entity) => (entities[e.id] = e);

  const zone = cfg.zone;
  const player = createPlayer(cfg, 'player-1', now);
  add(player);

  for (const s of zone.structures) {
    const st: StructureEntity = {
      id: s.id,
      type: 'structure',
      structure: s.structure,
      name: s.name,
      pos: { x: s.x, z: s.z },
    };
    if (s.build) st.unbuilt = true;
    add(st);
  }

  const { lair, mine } = zone;
  const place = (id: string, structure: StructureKind, at: { x: number; z: number; name: string }) =>
    add({ id, type: 'structure', structure, name: at.name, pos: { x: at.x, z: at.z } }) as StructureEntity;
  place('strongbox', 'strongbox', zone.strongbox);
  place('note', 'note', zone.note);
  place('powder', 'powder', zone.powder);
  place('mine-door', 'mineDoor', mine.door);
  place('mine-exit', 'mineExit', mine.interior.exit);
  place('lair-door', 'lairDoor', lair.door);
  place('lair-exit', 'lairExit', lair.interior.exit);
  const { chasm, rockfall } = mine.interior;
  place('chasm-near', 'chasm', { ...chasm.near, name: chasm.name });
  place('chasm-far', 'chasm', { ...chasm.far, name: chasm.name });
  place('rockfall', 'rockfall', rockfall);
  place('mage', 'mage', zone.shop.mage);
  place('rack', 'rack', zone.shop.rack).spent = true;
  place('jar', 'jar', zone.jar).spent = true;
  const { shift, door, nodes: veins, skeletons, golem } = zone.foundry;
  place('foundry-door', 'foundryDoor', mine.interior.foundryDoor);
  place('foundry-exit', 'foundryExit', { ...door, x: door.x + shift.x, z: door.z + shift.z });
  const { name } = zone.gate;
  place(GATES.shop, 'gate', { ...zone.shop.gate, name });
  place(GATES.thornwood, 'gate', zone.gate);
  place(GATES.foundry, 'gate', { name, x: zone.gate.x + shift.x, z: zone.gate.z + shift.z });
  for (const j of cfg.jobs) place(j.id, 'job', j);

  // In this order for good: a node goes by its number.
  [...zone.nodes, ...mine.interior.nodes, ...veins.map((n) => ({ ...n, x: n.x + shift.x, z: n.z + shift.z }))].forEach((n, i) => {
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
  zone.spiderRocks.spiders.forEach((s, i) => add(createEnemy(cfg, `wood-spider-${i}`, 'woodSpider', { x: s.x, z: s.z }, s.yaw, null)));
  add(createEnemy(cfg, zone.ogre.id, 'ogre', zone.ogre, zone.ogre.yaw, null));

  for (const c of zone.camps) for (const g of c.goblins) add(createEnemy(cfg, g.id, g.type ?? 'goblin', { x: g.x, z: g.z }, g.yaw, c.id));
  for (const g of lair.interior.goblins) add(createEnemy(cfg, g.id, g.type ?? 'goblin', { x: g.x, z: g.z }, g.yaw, g.pack));
  const { shaman } = lair.interior;
  add(createEnemy(cfg, shaman.id, 'shaman', { x: shaman.x, z: shaman.z }, shaman.yaw, shaman.pack));
  mine.interior.spiders.forEach((s, i) => add(createEnemy(cfg, `spider-${i}`, 'spider', { x: s.x, z: s.z }, s.yaw, null)));

  skeletons.forEach((s, i) => add(createEnemy(cfg, `flaming-skeleton-${i}`, 'flamingSkeleton', { x: s.x + shift.x, z: s.z + shift.z }, s.yaw, null)));
  add(createEnemy(cfg, 'magma-golem', 'magmaGolem', { x: golem.x + shift.x, z: golem.z + shift.z }, golem.yaw, null));

  const cellSize = zone.fog.cellSize;
  const cols = Math.ceil((zone.forest.maxX - zone.forest.minX) / cellSize);
  const rows = Math.ceil((zone.forest.maxZ - zone.forest.minZ) / cellSize);

  return {
    now,
    tick: 0,
    startedAt: now,
    playerId: player.id,
    entities,
    stash: { wood: 0, ore: 0, herb: 0, redcap: 0, glowcap: 0, pelt: 0, meat: 0, silk: 0, heartwood: 0, darkIron: 0, ember: 0, mudwhisker: 0, trout: 0, moonfin: 0, cinderback: 0, ironIngot: 0, darkIronIngot: 0, emberIngot: 0, woodenHandle: 0, heartwoodHandle: 0, silkRope: 0, blastingPowder: 0, roastMeat: 0, mudwhiskerStew: 0, grilledTrout: 0, moonfinSupper: 0, searedCinderback: 0, bandage: 0, healthPotion: 0, energyPotion: 0 },
    felledTrees: {},
    map: {
      hexes: [
        { id: 'town', name: zone.town.name, q: 0, r: 1, status: 'revealed' },
        { id: 'forest', name: zone.name, q: 0, r: 0, status: 'revealed' },
        { id: 'ridge', name: 'The Ridge', q: 1, r: -1, status: 'fogged' },
      ],
      cellSize,
      cols,
      rows,
      explored: Array.from({ length: cols * rows }, () => 0),
    },
    flags: { ogreDefeated: false, strongboxOpened: false, foundryOpen: false, foundrySeen: false, powderTaken: false, tunnelOpen: false, scoutNote: false, drawing: false, barred: false, edge: false, tools: true, campUp: true, cooked: true, taught: true },
    lit: [],
    smelter: { queue: { ironIngot: 0, darkIronIngot: 0, emberIngot: 0 }, ready: { ironIngot: 0, darkIronIngot: 0, emberIngot: 0 }, nextAt: 0 },
    forgeTier: 1,
    waymark: null,
    struck: {},
    jobs: [],
    stats: { autoAttackDamage: 0, abilityDamage: 0, enemiesKilled: 0, bagsRecovered: 0 },
    tuning: {
      energyRegen: cfg.player.energyRegenPerSecond,
      autoAttackMultiplier: cfg.player.autoAttackMultiplier,
      enemyDamageMultiplier: cfg.enemies.damageMultiplier,
      shieldBlockChance: cfg.items.gear.ironShield.blockChance ?? 0,
    },
  };
}
