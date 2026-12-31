// Shared types for the game core and its message channel.
// Everything here is plain data so it can be serialized to JSON and,
// later, sent over a WebSocket from a Go server.

export interface Vec2 {
  x: number;
  z: number;
}

export type Material = 'wood' | 'ore' | 'herb' | 'redcap' | 'glowcap' | 'pelt' | 'meat' | 'silk' | 'heartwood' | 'darkIron' | 'ember' | 'mudwhisker' | 'trout' | 'moonfin' | 'cinderback';
export const MATERIALS: Material[] = ['wood', 'ore', 'herb', 'redcap', 'glowcap', 'pelt', 'meat', 'silk', 'heartwood', 'darkIron', 'ember', 'mudwhisker', 'trout', 'moonfin', 'cinderback'];

/** What the player gets better at by doing it. It goes with them wherever they go. */
export const SKILLS = ['woodcutting', 'mining', 'smithing', 'crafting', 'alchemy', 'fishing', 'blade', 'archery'] as const;
export type SkillId = (typeof SKILLS)[number];

export const GEAR = [
  'wornBlade',
  'ironBlade',
  'darkIronBlade',
  'ironAxe',
  'heartwoodAxe',
  'darkIronAxe',
  'ironShield',
  'ironHelmet',
  'ironArmor',
  'wolfhideJerkin',
  'waystone',
  'huntersBow',
  'goblinBow',
] as const;
export type GearId = (typeof GEAR)[number];
export const EQUIP_SLOTS = ['mainHand', 'offHand', 'ranged', 'head', 'chest', 'neck'] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];
/** Things that open other things. They can't be stashed, or worn. */
export type KeyId = 'mineKey';
/** Things buried with the dead. No use as they are: they are carried to camp and broken down. */
export const RELICS = ['burialBuckle', 'burialSword'] as const;
export type RelicId = (typeof RELICS)[number];
/** Cooked at the campfire, carried, and eaten for a while of extra strength. */
export const FOODS = ['roastMeat', 'mudwhiskerStew', 'grilledTrout', 'moonfinSupper', 'searedCinderback'] as const;
export type FoodId = (typeof FOODS)[number];
/** Made at the workbench or in the flask, and used up by an ability. */
export const SUPPLIES = ['bandage', 'healthPotion', 'energyPotion'] as const;
export type SupplyId = (typeof SUPPLIES)[number];
export type PotionId = 'healthPotion' | 'energyPotion';
/** What the camp chest holds. Everything else stays with you. */
export type Stored = Material | FoodId | SupplyId;
export const STORED: Stored[] = [...MATERIALS, ...FOODS, ...SUPPLIES];
/** Shot from a bow. They stay in the bag: the stash does not take them. */
export type AmmoId = 'arrow';
/** Anything a bag slot can hold. Only materials, relics, food, supplies and arrows stack. */
export type ItemId = Material | GearId | RelicId | FoodId | SupplyId | KeyId | AmmoId;
export const isGear = (item: ItemId | UpgradeId): item is GearId => (GEAR as readonly string[]).includes(item);
export const isRelic = (item: ItemId | UpgradeId): item is RelicId => (RELICS as readonly string[]).includes(item);
export const isFood = (item: ItemId | UpgradeId): item is FoodId => (FOODS as readonly string[]).includes(item);
export const isSupply = (item: ItemId | UpgradeId): item is SupplyId => (SUPPLIES as readonly string[]).includes(item);
export const isPotion = (x: string): x is PotionId => x === 'healthPotion' || x === 'energyPotion';
export const isStored = (item: ItemId | UpgradeId): item is Stored => (STORED as string[]).includes(item);
export const isMaterial = (item: ItemId | UpgradeId): item is Material => (MATERIALS as readonly string[]).includes(item);

/** One-time improvements to the player. They are never carried as items, so they can't be lost. */
export const UPGRADES = ['wolfhideSatchel', 'ironPickaxe', 'darkIronPickaxe', 'fishingRod', 'thirstyFlask', 'darkIronStopper', 'sturdyPack'] as const;
export type UpgradeId = (typeof UPGRADES)[number];
export const isUpgrade = (o: Wares): o is UpgradeId => (UPGRADES as readonly string[]).includes(o);
/** Anything that can be made. */
export type Wares = ItemId | UpgradeId;

export interface BagSlot {
  item: ItemId;
  count: number;
}

export const ABILITY_ORDER = ['strike', 'hamstring', 'heavySwing', 'shoot', 'pinningShot', 'focusedShot', 'kick', 'bandage', 'healthPotion', 'energyPotion', 'waystone'] as const;
export type AbilityId = (typeof ABILITY_ORDER)[number];
/** What the hero fights with: what is in the main hand, or the bow. It decides which abilities there are. */
export type Wielded = 'blade' | 'bow';
export type EnemySpecialId = 'crushingBlow' | 'earthshatter' | 'skullsplitter' | 'loose' | 'moltenCleave' | 'moltenFist' | 'eruption';

/** `oldTree` is the decor forest (world.trees), and `heartPine` the best of it. Neither appears as a node entity. */
/** Picked by hand, and no obstacle. */
export const isPlant = (t: NodeType) => t === 'herb' || t === 'redcap' || t === 'glowcap';
export type NodeType = 'tree' | 'rock' | 'herb' | 'redcap' | 'glowcap' | 'richOre' | 'darkIron' | 'ember' | 'oldTree' | 'heartPine';
export type EnemyType = 'wolf' | 'ogre' | 'goblin' | 'goblinArcher' | 'brute' | 'zombie' | 'spider' | 'woodSpider' | 'flamingSkeleton' | 'magmaGolem';
export type ShopId = 'forge' | 'workbench' | 'flask';
export type StructureKind = 'stash' | 'campfire' | 'shop' | 'map' | 'cryptDoor' | 'cryptExit' | 'tomb' | 'strongbox' | 'mineDoor' | 'mineExit' | 'job' | 'tent' | 'crate' | 'parcel' | 'gate';

export interface Aura {
  id: 'slow' | 'fed';
  name: string;
  expiresAt: number;
  /** How much slower, from 0 to 1. */
  magnitude: number;
  /** What a meal adds while it lasts: most health, energy every second, and faster recovery between fights. */
  meal?: { item: FoodId; health: number; energyPerSecond: number; restMultiplier: number };
}

/** The axe, the pickaxe, or a hammer at the forge or on wood. */
export type BlowKind = 'chop' | 'mine' | 'forge' | 'build' | 'brew';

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
  /** Work done a blow at a time: what with, how many this will take, and how many have landed. */
  blows?: { kind: BlowKind; total: number; landed: number };
  /** Fishing: where the float is, when something bites, and whether it has. The bite lasts until `endsAt`. */
  fishing?: { at: Vec2; ripples: boolean; /** In the volcano's lake. */ lava: boolean; bitesAt: number; bitten: boolean };
  /** What is being made, at the forge, the workbench or in the flask, whichever `targetId` is. */
  making?: Wares;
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
  /** Only ever the bow while there is one. */
  wielding: Wielded;
  /** Arrows in the quiver. Any more than it holds go in the bag. */
  quiver: number;
  upgrades: UpgradeId[];
  /** How much has been learned of each skill. */
  xp: Record<SkillId, number>;
  /** Everything made at least once. The first of a kind teaches more. */
  made: Wares[];
  auras: Aura[];
  deaths: number;
  /** How hot it has got, from 0 to 1, which is more than anyone can take. Only the volcano does this. */
  heat: number;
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
  /** Nothing to do here, or not yet: an opened tomb or strongbox, no crate from the mage, or a job that is done. */
  spent?: boolean;
  /** A part of the camp that has yet to be put up. */
  unbuilt?: boolean;
}

export type Entity = PlayerEntity | EnemyEntity | NodeEntity | BagEntity | StructureEntity;

/** Something that depends on what has happened so far. Everything named has to hold. */
export interface When {
  flags?: (keyof GameState['flags'])[];
  /** Not once any of these has happened. */
  unless?: (keyof GameState['flags'])[];
}

/** What the mage's gate leads to. The crypt and the old mine are part of the forest. */
export type ZoneId = 'thornwood' | 'volcano';

/** The places under the ground. */
export type Below = 'crypt' | 'mine';

export interface HexState {
  id: 'town' | 'forest' | 'ridge';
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
  stash: Record<Stored, number>;
  /** Felled decor trees: index into world.trees -> the timestamp it regrows. */
  felledTrees: Record<number, number>;
  map: MapState;
  flags: { ogreDefeated: boolean; strongboxOpened: boolean; tombUnsealed: boolean; waystoneFound: boolean; campUp: boolean; orderFilled: boolean; /** The mage's gate goes on to the volcano. */ volcanoOpen: boolean; /** Has been there. */ volcanoSeen: boolean };
  /** Where the camp is, or would be if the bottle were opened. It goes wherever the player does. */
  zone: ZoneId;
  /** What had been built, by id, while the camp is back in its bottle. */
  packed: string[];
  /** How much of each thing the mage asked for has gone. */
  sent: Partial<Record<Material, number>>;
  /** Crates from the mage still to be opened, by what each was sent in return for. */
  parcels: Material[];
  /** Where the waystone took you from, until it takes you back. */
  waymark: { pos: Vec2; yaw: number } | null;
  /** Blows already landed on what is still standing, by a node's id or `treeKey`. */
  struck: Record<string, number>;
  /** Ids of the jobs that are done, in jobs.json. */
  jobs: string[];
  /** Once the tomb's seal has been cut into: how many seconds of it are done, and how many of the dead have come. */
  seal: { done: number; came: number } | null;
  stats: Stats;
  /** Live tuning values the debug panel can edit. */
  tuning: Record<DebugKey, number>;
}

// ---------------------------------------------------------------------------
// Intents: client -> core

/** Where a stack can be: a slot of the bag, by its number, or its own place in the stash. */
export type StackPlace = number | Stored;

export type Intent =
  | { type: 'move'; entityId: string; pos: Vec2; yaw: number; sprint?: boolean }
  | { type: 'target'; entityId: string; targetId: string | null }
  | { type: 'tabTarget'; entityId: string }
  | { type: 'cast'; entityId: string; ability: AbilityId }
  /** From the blade to the bow, or back. */
  | { type: 'swapWeapon'; entityId: string }
  /**
   * Interact with a target, or the nearest thing in reach. Looting always gathers
   * every corpse nearby; `lootAll` takes everything straight into the bag.
   * `treeIndex` is a decor tree (world.trees), which takes an Iron Axe to chop.
   */
  | { type: 'interact'; entityId: string; targetId?: string; lootAll?: boolean; treeIndex?: number }
  | { type: 'takeLoot'; entityId: string; sourceId: string; item: ItemId }
  | { type: 'equip'; entityId: string; bagIndex: number }
  /** Taking off the quiver tips its arrows into the bag. */
  | { type: 'unequip'; entityId: string; slot: EquipSlot | 'quiver' }
  | { type: 'craft'; entityId: string; item: ItemId }
  /** Blank names are ignored, keeping the current one. */
  | { type: 'setName'; entityId: string; name: string }
  | { type: 'cancel'; entityId: string }
  | { type: 'deposit'; entityId: string }
  | { type: 'eat'; entityId: string; bagIndex: number }
  /** Puts some of a stack somewhere else: on more of the same, in an empty slot, or in place of what is there. */
  | { type: 'moveStack'; entityId: string; from: StackPlace; to: StackPlace; count: number }
  | { type: 'withdraw'; entityId: string; item: Stored; count: number }
  /** Make something at the forge or the workbench, of the bag and the stash together. */
  | { type: 'order'; entityId: string; shop: ShopId; output: Wares }
  /** Puts up a part of the camp, of the bag and the stash together. */
  | { type: 'build'; entityId: string; structureId: string }
  /** Puts the camp back in its bottle, from the fire. */
  | { type: 'packUp'; entityId: string }
  /** Sends the mage some of what he ordered, out of the bag and the stash together. */
  | { type: 'send'; entityId: string; material: Material; count: number }
  /** Breaks down what is in a bag slot, all of it, for the materials in it. `item` guards against the slot having changed since the click. */
  | { type: 'salvage'; entityId: string; shop: ShopId; bagIndex: number; item: ItemId }
  | { type: 'debug'; entityId: string; action: DebugAction };

export type DebugAction =
  | { kind: 'set'; key: DebugKey; value: number }
  | { kind: 'giveMaterials' }
  | { kind: 'killTarget' }
  | { kind: 'fullHeal' }
  | { kind: 'equipSet'; set: DebugGearSet }
  /** A Hunter's Bow and a full quiver. */
  | { kind: 'giveBow' }
  | { kind: 'giveWaystone' }
  /** The best axe and pickaxe of that metal. */
  | { kind: 'giveTools'; metal: 'iron' | 'darkIron' }
  /** As if the ogre were dead. */
  | { kind: 'openMine' }
  /** The gate goes on to the volcano. */
  | { kind: 'openVolcano' }
  /** The fire lit and everything put up. */
  | { kind: 'buildCamp' }
  | { kind: 'giveXp' }
  | { kind: 'teleport'; to: 'ogre' | 'base' | 'crypt' | 'insideCrypt' | 'insideMine' | 'raiders' | 'clearing' | 'heartPine' | 'veins' | 'tomb' | 'spiderRocks' | 'craterFloor' | 'skeletons' | 'golem' };

/** Ready-made outfits for testing fights at a given point of progress. */
export type DebugGearSet = 'wolfhide' | 'iron';

export type DebugKey =
  | 'energyRegen'
  | 'autoAttackMultiplier'
  | 'enemyDamageMultiplier'
  /** From 0 to 1. */
  | 'shieldBlockChance';

// ---------------------------------------------------------------------------
// Events: core -> client

export type PanelId = 'stash' | 'shop' | 'map' | 'loot' | 'campfire' | 'site' | 'crate';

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
  | { type: 'energized'; targetId: string; amount: number; ability: string }
  /** A blow caught on the shield. It did nothing. */
  | { type: 'blocked'; sourceId: string; targetId: string }
  | { type: 'ate'; entityId: string; item: FoodId }
  /** The waystone took someone to camp, or back to where they were. */
  | { type: 'waystone'; entityId: string; toCamp: boolean }
  | { type: 'missed'; sourceId: string; targetId: string; text: string }
  | { type: 'itemAdded'; entityId: string; item: ItemId; count: number }
  | { type: 'equipped'; entityId: string; slot: EquipSlot; item: GearId | null }
  | { type: 'swapped'; entityId: string; to: Wielded }
  | { type: 'error'; entityId: string; message: string }
  | { type: 'notice'; message: string; tone?: 'good' | 'info' | 'warn' }
  | { type: 'died'; entityId: string }
  /** The campfire has been lit, once and for all. */
  | { type: 'campUp' }
  /** It has all gone back in its bottle. */
  | { type: 'campPacked' }
  /** The player has gone through the mage's gate, and is in front of it on the far side. */
  | { type: 'throughGate'; entityId: string; to: ZoneId }
  /** An axe, a pickaxe or a hammer comes down. `left` is how many more it takes. */
  | { type: 'blow'; entityId: string; kind: BlowKind; at: Vec2; targetId: string | null; treeIndex?: number; left: number; lucky: boolean }
  /** A tree comes down, away from whoever felled it, or a rock breaks up. */
  | { type: 'felled'; targetId: string | null; treeIndex?: number; at: Vec2; from: Vec2; wood: boolean }
  | { type: 'xp'; entityId: string; skill: SkillId; amount: number }
  | { type: 'skillUp'; entityId: string; skill: SkillId; level: number }
  | { type: 'built'; structureId: string }
  | { type: 'sent'; material: Material; count: number }
  /** All of one thing on the order has gone. `all` is when that was the last. */
  | { type: 'lineCast'; at: Vec2 }
  | { type: 'fishBit'; at: Vec2 }
  | { type: 'reeledIn'; at: Vec2; item: ItemId | 'chest' }
  | { type: 'orderFilled'; material: Material }
  | { type: 'parcelOpened'; material: Material; all: boolean }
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
    }
  | { type: 'correction'; entityId: string; pos: Vec2; yaw: number }
  | { type: 'jobDone'; jobId: string }
  | { type: 'made'; shop: ShopId; item: Wares }
  /** Something was broken down, and what was left of it is in the chest. */
  | { type: 'salvaged'; shop: ShopId; item: ItemId; into: Partial<Record<Material, number>> };

// ---------------------------------------------------------------------------
// Channel messages: the shape a WebSocket would carry later.

export type ServerMessage =
  | { type: 'state'; state: GameState }
  | { type: 'events'; events: GameEvent[] };

export type ClientMessage = { type: 'intent'; intent: Intent };
