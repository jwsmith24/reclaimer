// Shared types for the game core and its message channel.
// Everything here is plain data so it can be serialized to JSON and,
// later, sent over a WebSocket from a Go server.

export interface Vec2 {
  x: number;
  z: number;
}

export type Material = 'wood' | 'ore' | 'herb' | 'plank' | 'pelt' | 'meat' | 'silk';
export const MATERIALS: Material[] = ['wood', 'ore', 'herb', 'plank', 'pelt', 'meat', 'silk'];

export const GEAR = [
  'woodenSword',
  'ironBlade',
  'ironAxe',
  'ironShield',
  'ironHelmet',
  'ironArmor',
  'wolfhideHelmet',
  'wolfhideJerkin',
  'morvaneAmulet',
  'huntersBow',
] as const;
export type GearId = (typeof GEAR)[number];
export const EQUIP_SLOTS = ['mainHand', 'offHand', 'ranged', 'head', 'chest', 'neck'] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];
/** Things that open other things. They can't be stashed, worn, or scrapped. */
export type KeyId = 'mineKey';
/** Things buried with the dead. No use as they are: they are carried home and broken down at the stash. */
export const RELICS = ['burialBuckle', 'burialSword'] as const;
export type RelicId = (typeof RELICS)[number];
/** Cooked at the campfire, carried, and eaten for a while of extra strength. */
export const FOODS = ['roastMeat'] as const;
export type FoodId = (typeof FOODS)[number];
/** Shot from a bow. They stay in the bag: the stash does not take them. */
export type AmmoId = 'arrow';
/** Anything a bag slot can hold. Only materials, relics, food and arrows stack. */
export type ItemId = Material | GearId | RelicId | FoodId | KeyId | AmmoId;
export const isGear = (item: ItemId | UpgradeId): item is GearId => (GEAR as readonly string[]).includes(item);
export const isRelic = (item: ItemId | UpgradeId): item is RelicId => (RELICS as readonly string[]).includes(item);
export const isFood = (item: ItemId | UpgradeId): item is FoodId => (FOODS as readonly string[]).includes(item);
export const isMaterial = (item: ItemId | UpgradeId): item is Material => (MATERIALS as readonly string[]).includes(item);

/** One-time improvements to the player. They are never carried as items, so they can't be lost. */
export const UPGRADES = ['wolfhideSatchel'] as const;
export type UpgradeId = (typeof UPGRADES)[number];
export const isUpgrade = (o: WorkOutput): o is UpgradeId => (UPGRADES as readonly string[]).includes(o);
/** Anything a work order can make. */
export type WorkOutput = Material | AmmoId | GearId | UpgradeId;

export interface BagSlot {
  item: ItemId;
  count: number;
}

export const ABILITY_ORDER = ['strike', 'hamstring', 'heavySwing', 'bandage', 'kick', 'mercy', 'shoot'] as const;
export type AbilityId = (typeof ABILITY_ORDER)[number];
export type EnemySpecialId = 'crushingBlow' | 'earthshatter' | 'skullsplitter' | 'loose';

/** `oldTree` is the decor forest (world.trees); it never appears as a node entity. */
export type NodeType = 'tree' | 'rock' | 'herb' | 'richOre' | 'oldTree';
export type EnemyType = 'wolf' | 'ogre' | 'goblin' | 'goblinArcher' | 'brute' | 'zombie' | 'spider';
export type BuildingId = 'lumberYard' | 'forge' | 'study';
export type StructureKind = 'stash' | 'board' | 'campfire' | 'plot' | 'clue' | 'cryptDoor' | 'cryptExit' | 'tomb' | 'strongbox' | 'hunter' | 'mineDoor' | 'mineExit' | 'person' | 'job' | 'goods' | 'wagon';

export interface Aura {
  id: 'slow' | 'ward' | 'fed';
  name: string;
  expiresAt: number;
  /** How much slower, or the chance to block, from 0 to 1. */
  magnitude: number;
  /** What a meal adds while it lasts: most health, energy every second, and faster recovery between fights. */
  meal?: { item: FoodId; health: number; energyPerSecond: number; restMultiplier: number };
}

export interface Cast {
  kind: 'cast' | 'channel' | 'gather';
  name: string;
  ability: AbilityId | EnemySpecialId | null;
  startedAt: number;
  endsAt: number;
  targetId: string | null;
  /** Enemy casts only: Kick can stop this one. */
  interruptible?: boolean;
  /** Gathering a decor tree (world.trees) rather than a node entity. */
  treeIndex?: number;
  /** Channels tick periodically (bandage). */
  nextTickAt?: number;
}

interface BaseEntity {
  id: string;
  pos: Vec2;
}

export interface PlayerEntity extends BaseEntity {
  type: 'player';
  name: string;
  yaw: number;
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  targetId: string | null;
  cast: Cast | null;
  gcdUntil: number;
  gcdStartedAt: number;
  /** When each ability with its own cooldown is ready again. */
  cooldowns: Partial<Record<AbilityId, number>>;
  swingReadyAt: number;
  lastCombatAt: number;
  lastMoveAt: number;
  /** Sprinting right now (authoritative). */
  sprinting: boolean;
  /** The client's last sprint request, to detect a fresh double-tap. */
  sprintWanted: boolean;
  bag: (BagSlot | null)[];
  equipment: Record<EquipSlot, GearId | null>;
  /** Arrows in the quiver. Any more than it holds go in the bag. */
  quiver: number;
  upgrades: UpgradeId[];
  auras: Aura[];
  deaths: number;
}

export type EnemyState = 'idle' | 'chase' | 'attack' | 'flee' | 'reset' | 'dead';

export interface EnemyEntity extends BaseEntity {
  type: 'enemy';
  enemyType: EnemyType;
  name: string;
  yaw: number;
  spawn: Vec2;
  spawnYaw: number;
  hp: number;
  maxHp: number;
  state: EnemyState;
  targetId: string | null;
  cast: Cast | null;
  swingReadyAt: number;
  /** Earliest time each special may start, by special id. */
  nextSpecialAt: Partial<Record<EnemySpecialId, number>>;
  /** Reeling from an interrupt: no moves, swings, or casts until then. */
  staggeredUntil: number;
  auras: Aura[];
  respawnAt: number | null;
  packId: string | null;
  fledOnce: boolean;
  /** On the way back to its post: the closest it has come so far, when it last got closer, and whether it got stuck. */
  homing: { gap: number; at: number; stuck: boolean } | null;
  fleeUntil: number;
  wanderTarget: Vec2 | null;
  nextWanderAt: number;
  moving: boolean;
  /** Arrows that have hit it since it was last at full health. */
  arrowsIn: number;
  /** Items left on the corpse; only lootOwnerId may take them. Cleared on respawn. */
  loot: BagSlot[];
  lootOwnerId: string | null;
}

export interface NodeEntity extends BaseEntity {
  type: 'node';
  nodeType: NodeType;
  name: string;
  /** 0 when ready to gather, otherwise the timestamp it respawns. */
  readyAt: number;
}

export interface BagEntity extends BaseEntity {
  type: 'bag';
  name: string;
  items: BagSlot[];
  droppedAt: number;
  ownerId: string;
}

export interface StructureEntity extends BaseEntity {
  type: 'structure';
  structure: StructureKind;
  name: string;
  plot?: BuildingId;
  /** Nothing to do here, or not yet: an opened tomb or strongbox, a table with nothing on it, somebody too frightened to talk, a job nobody has asked for. */
  spent?: boolean;
  /** For people: which way they face, whether they are one of the outpost's now, and whether they are at their work. */
  yaw?: number;
  settled?: boolean;
  working?: boolean;
  moving?: boolean;
  /** While they are out with you: coming along or waiting, how much more they can take, and whether something has knocked them down. */
  escort?: { following: boolean; hp: number; maxHp: number; down: boolean; /** Something is too close for comfort. */ afraid: boolean; /** At work on the seal. */ busy?: boolean };
}

export type Entity = PlayerEntity | EnemyEntity | NodeEntity | BagEntity | StructureEntity;

export interface BuildingState {
  built: boolean;
  /** While it is going up: when work began and when it will be done. */
  construction: { startedAt: number; endsAt: number } | null;
  /** Queued work orders and when each finishes, oldest first. They run one at a time. */
  queue: { output: WorkOutput; endsAt: number }[];
  /** Completed outputs waiting to be collected (non-auto-collect orders). */
  ready: WorkOutput[];
}

/** Word on the board: for now, only of packs that somebody has seen lying about. */
export interface Rumor {
  id: string;
  text: string;
  /** World entity id. It comes down once that is gone. */
  pointsTo: string;
  createdAt: number;
}

/** Something that depends on what has happened so far. Everything named has to hold. */
export interface When {
  flags?: (keyof GameState['flags'])[];
  clues?: string[];
  told?: string[];
  /** Quests that have been picked up. */
  quests?: string[];
  /** Buildings that stand. */
  built?: BuildingId[];
  /** Buildings that don't stand yet. */
  notBuilt?: BuildingId[];
  /** In the bag and the stash together. */
  have?: Partial<Record<Material, number>>;
  /** People who live at the outpost. */
  here?: string[];
  /** Jobs that are done, in jobs.json. */
  jobs?: string[];
  /** People who don't live here yet. */
  notHere?: string[];
  /** People who have gone to where their work is, and people who have not yet. */
  working?: string[];
  idle?: string[];
  /** Not once any of these has happened. */
  unless?: (keyof GameState['flags'])[];
  /** And at least one of these. */
  any?: When[];
}

/** What finishes a quest step. */
export type QuestGoal =
  | { type: 'flag'; flag: keyof GameState['flags'] }
  | { type: 'clues'; ids: string[] }
  /** In the bag, or for materials in the stash too. */
  | { type: 'carrying'; item: ItemId; count?: number }
  | { type: 'near'; place: 'camp' | 'ridge'; range: number }
  | { type: 'inside'; place: Below }
  /** With somebody along: as far as the crypt's door, or down inside. */
  | { type: 'escorted'; who: string; to: 'door' | 'inside' }
  /** Once somebody has been told, by the id of the talk. */
  | { type: 'told'; talk: string }
  /** Once these are done, in jobs.json. */
  | { type: 'jobs'; ids: string[] }
  | { type: 'built'; building: BuildingId }
  | { type: 'recovered'; entityId: string };

/** How the ride to the outpost is going. */
export interface RoadState {
  phase: 'riding' | 'fight' | 'after';
  /** When that began, and when the last of the raiders to come did. */
  since: number;
  waveAt: number;
  /** How many waves of them have come, and how many of this part's lines have been said. */
  waves: number;
  said: number;
  /** How many of the waves are out of the trees. Each is heard first. */
  out: number;
  /** When they came for the smith's cart, and whether they are out of sight with it. */
  haulAt: number | null;
  cartGone: boolean;
}

/** The places under the ground. */
export type Below = 'crypt' | 'mine';

export interface QuestStep {
  text: string;
  goal: QuestGoal;
  /** Progress so far. It never goes down. */
  have: number;
  need: number;
}

export interface Quest {
  id: string;
  name: string;
  /** What it is about. */
  lead: string;
  /** The rumor it is picked up from, for those that are. */
  leadId?: string;
  /** Do the steps in turn, even if a later one is already done. */
  inOrder?: boolean;
  /** Offered until the player has heard somebody out, or picks it up at the board. Steps count even before that. */
  status: 'offered' | 'active' | 'done';
  steps: QuestStep[];
}

export interface HexState {
  id: 'outpost' | 'forest' | 'ridge';
  name: string;
  /** Axial hex coordinates on the overworld map. */
  q: number;
  r: number;
  status: 'revealed' | 'fogged' | 'teaser';
}

export interface MapState {
  hexes: HexState[];
  cellSize: number;
  cols: number;
  rows: number;
  /** One entry per cell of the forest zone, row-major from minZ. 1 = explored. */
  explored: number[];
}

export interface Stats {
  autoAttackDamage: number;
  abilityDamage: number;
  enemiesKilled: number;
  bagsRecovered: number;
}

export interface GameState {
  now: number;
  tick: number;
  startedAt: number;
  playerId: string;
  entities: Record<string, Entity>;
  stash: Record<Material, number>;
  buildings: Record<BuildingId, BuildingState>;
  /** Felled decor trees: index into world.trees -> the timestamp it regrows. */
  felledTrees: Record<number, number>;
  rumors: Rumor[];
  quests: Quest[];
  map: MapState;
  flags: { ogreDefeated: boolean; recipesFound: boolean; notesRead: boolean; ironBladeCrafted: boolean; tombUnsealed: boolean; amuletFound: boolean; hunterFound: boolean; bowMended: boolean; cartAmbushed: boolean; cartFound: boolean; leatherwork: boolean };
  /** Ids of the clues read so far, in the order they were found. */
  cluesFound: string[];
  /** Ids of the talks had so far, in people.json. Those who have come to the outpost are among the entities. */
  told: string[];
  /** Ids of the jobs that are done, in jobs.json. */
  jobs: string[];
  /** When each supply next brings something in. Those that have not begun are left out. */
  supplies: Record<string, number>;
  /** While the tomb is being unsealed: how many seconds of it are done, and how many of the dead have come. */
  seal: { done: number; came: number } | null;
  /** While the party is still on its way to the outpost. */
  road: RoadState | null;
  stats: Stats;
  /** Live tuning values the debug panel can edit. */
  tuning: Record<DebugKey, number>;
}

// ---------------------------------------------------------------------------
// Intents: client -> core

/** Where a stack can be: a slot of the bag, by its number, or a material's place in the stash. */
export type StackPlace = number | Material;

export type Intent =
  | { type: 'move'; entityId: string; pos: Vec2; yaw: number; sprint?: boolean }
  | { type: 'target'; entityId: string; targetId: string | null }
  | { type: 'tabTarget'; entityId: string }
  | { type: 'cast'; entityId: string; ability: AbilityId }
  /**
   * Interact with a target, or the nearest thing in reach. Looting always gathers
   * every corpse nearby; `lootAll` takes everything straight into the bag.
   * `treeIndex` is a decor tree (world.trees), which takes an Iron Axe to chop.
   */
  | { type: 'interact'; entityId: string; targetId?: string; lootAll?: boolean; treeIndex?: number }
  /** Hear what somebody has to say. Interacting with one who has a trade only asks what you came for. */
  | { type: 'chat'; entityId: string; targetId: string }
  /** Has somebody come along who has asked to, or wait where they are. */
  | { type: 'escort'; entityId: string; who: string; come: boolean }
  /** Leaves the road behind, and whatever is on it. */
  | { type: 'skipRoad'; entityId: string }
  | { type: 'takeLoot'; entityId: string; sourceId: string; item: ItemId }
  | { type: 'equip'; entityId: string; bagIndex: number }
  /** Taking off the quiver tips its arrows into the bag. */
  | { type: 'unequip'; entityId: string; slot: EquipSlot | 'quiver' }
  | { type: 'craft'; entityId: string; item: ItemId }
  /** Blank names are ignored, keeping the current one. */
  | { type: 'setName'; entityId: string; name: string }
  | { type: 'cancel'; entityId: string }
  | { type: 'deposit'; entityId: string }
  /** Pick up a quest from the rumor board. */
  | { type: 'acceptQuest'; entityId: string; questId: string }
  /** Break down gear in the bag. `item` guards against the slot having changed since the click. */
  | { type: 'eat'; entityId: string; bagIndex: number }
  | { type: 'scrap'; entityId: string; bagIndex: number; item: GearId | RelicId }
  /** Puts some of a stack somewhere else: on more of the same, in an empty slot, or in place of what is there. */
  | { type: 'moveStack'; entityId: string; from: StackPlace; to: StackPlace; count: number }
  | { type: 'withdraw'; entityId: string; material: Material; count: number }
  | { type: 'build'; entityId: string; building: BuildingId }
  | { type: 'workOrder'; entityId: string; building: BuildingId; output: WorkOutput; count: number }
  | { type: 'collect'; entityId: string; building: BuildingId; output: WorkOutput }
  | { type: 'debug'; entityId: string; action: DebugAction };

export type DebugAction =
  | { kind: 'set'; key: DebugKey; value: number }
  | { kind: 'giveMaterials' }
  | { kind: 'killTarget' }
  | { kind: 'fullHeal' }
  | { kind: 'equipSet'; set: DebugGearSet }
  /** The mended bow and a full quiver. */
  | { kind: 'giveBow' }
  /** Everyone who might come to live at the outpost does. */
  | { kind: 'settle' }
  | { kind: 'giveAmulet' }
  | { kind: 'teleport'; to: 'ogre' | 'base' | 'crypt' | 'insideCrypt' | 'hunter' | 'insideMine' | 'cart' };

/** Ready-made outfits for testing fights at a given point of progress. */
export type DebugGearSet = 'wolfhide' | 'iron';

export type DebugKey =
  | 'energyRegen'
  | 'autoAttackMultiplier'
  | 'enemyDamageMultiplier'
  | 'workOrderSpeed'
  /** The rest are chances from 0 to 1, or seconds. */
  | 'shieldBlockChance'
  | 'wardBlockChance'
  | 'wardSeconds'
  | 'wardCooldown';

// ---------------------------------------------------------------------------
// Events: core -> client

export type PanelId = 'stash' | 'board' | 'plot' | 'loot' | 'campfire' | 'clue' | 'hunter' | 'person';

export type GameEvent =
  | {
      type: 'damageDealt';
      sourceId: string;
      targetId: string;
      amount: number;
      ability: string | null;
      auto: boolean;
    }
  | { type: 'healed'; targetId: string; amount: number; ability: string }
  /** A blow caught on the shield, or turned aside by a ward. It did nothing. */
  | { type: 'blocked'; sourceId: string; targetId: string; ward: boolean }
  | { type: 'ate'; entityId: string; item: FoodId }
  | { type: 'warded'; entityId: string; ability: string }
  | { type: 'missed'; sourceId: string; targetId: string; text: string }
  | { type: 'itemAdded'; entityId: string; item: ItemId; count: number }
  | { type: 'equipped'; entityId: string; slot: EquipSlot; item: GearId | null }
  | { type: 'error'; entityId: string; message: string }
  | { type: 'notice'; message: string; tone?: 'good' | 'info' | 'warn' }
  | { type: 'died'; entityId: string }
  /** Said out loud, on the way somewhere. */
  | { type: 'said'; entityId: string; text: string }
  | { type: 'howl'; entityId: string }
  /** An arrow leaves the bow. It lands, and does its damage, `flightMs` later. */
  | { type: 'shot'; sourceId: string; targetId: string; flightMs: number; /** Where it comes down, if it was aimed at a spot. */ at?: Vec2 }
  /** The player went into the crypt or the mine, or came out again. */
  | { type: 'travelled'; entityId: string }
  | { type: 'castStarted'; entityId: string; name: string; interruptible: boolean }
  | { type: 'interrupted'; sourceId: string; targetId: string; name: string }
  | {
      type: 'openPanel';
      entityId: string;
      panel: PanelId;
      structureId: string;
      /** For loot: every corpse whose items the window shows. */
      sourceIds?: string[];
      /** For people: which talk of theirs this is, or which piece of small talk. */
      talk?: string;
    }
  | { type: 'correction'; entityId: string; pos: Vec2; yaw: number }
  | { type: 'rumorAdded'; rumorId: string }
  | { type: 'rumorCleared'; rumorId: string }
  | { type: 'jobDone'; jobId: string }
  | { type: 'questStarted' | 'questCompleted'; questId: string; name: string }
  /** Somebody was brought what they had asked for, whether or not that is the end of it. */
  | { type: 'turnedIn'; personId: string }
  | { type: 'built'; building: BuildingId }
  /** Goblins, out of the trees. */
  | { type: 'ambushed' };

// ---------------------------------------------------------------------------
// Channel messages: the shape a WebSocket would carry later.

export type ServerMessage =
  | { type: 'state'; state: GameState }
  | { type: 'events'; events: GameEvent[] };

export type ClientMessage = { type: 'intent'; intent: Intent };
