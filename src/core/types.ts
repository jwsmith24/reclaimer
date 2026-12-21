// Shared types for the game core and its message channel.
// Everything here is plain data so it can be serialized to JSON and,
// later, sent over a WebSocket from a Go server.

export interface Vec2 {
  x: number;
  z: number;
}

export type Material = 'wood' | 'ore' | 'herb' | 'plank' | 'pelt' | 'meat';
export const MATERIALS: Material[] = ['wood', 'ore', 'herb', 'plank', 'pelt', 'meat'];

export type GearId = 'woodenSword' | 'ironBlade' | 'wolfhideJerkin';
export const GEAR: GearId[] = ['woodenSword', 'ironBlade', 'wolfhideJerkin'];
export type EquipSlot = 'mainHand' | 'chest';
export const EQUIP_SLOTS: EquipSlot[] = ['mainHand', 'chest'];
/** Anything a bag slot can hold. Gear never stacks. */
export type ItemId = Material | GearId;
export const isGear = (item: ItemId): item is GearId => (GEAR as string[]).includes(item);

export interface BagSlot {
  item: ItemId;
  count: number;
}

export type AbilityId = 'strike' | 'hamstring' | 'heavySwing' | 'bandage';
export const ABILITY_ORDER: AbilityId[] = ['strike', 'hamstring', 'heavySwing', 'bandage'];

export type NodeType = 'tree' | 'rock' | 'herb' | 'richOre';
export type EnemyType = 'wolf' | 'ogre';
export type BuildingId = 'lumberYard' | 'forge' | 'tannery';
export type StructureKind = 'stash' | 'board' | 'campfire' | 'plot';

export interface Aura {
  id: 'slow';
  name: string;
  expiresAt: number;
  magnitude: number;
}

export interface Cast {
  kind: 'cast' | 'channel' | 'gather';
  name: string;
  ability: AbilityId | 'crushingBlow' | null;
  startedAt: number;
  endsAt: number;
  targetId: string | null;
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
  swingReadyAt: number;
  lastCombatAt: number;
  lastMoveAt: number;
  /** Sprinting right now (authoritative). */
  sprinting: boolean;
  /** The client's last sprint request, to detect a fresh double-tap. */
  sprintWanted: boolean;
  bag: (BagSlot | null)[];
  equipment: Record<EquipSlot, GearId | null>;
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
  nextSpecialAt: number;
  auras: Aura[];
  respawnAt: number | null;
  packId: string | null;
  fledOnce: boolean;
  fleeUntil: number;
  wanderTarget: Vec2 | null;
  nextWanderAt: number;
  moving: boolean;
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
}

export type Entity = PlayerEntity | EnemyEntity | NodeEntity | BagEntity | StructureEntity;

export interface BuildingState {
  built: boolean;
  /** Finish timestamps of queued work orders, oldest first. */
  queue: number[];
  /** Completed outputs waiting to be collected (non-auto-collect orders). */
  ready: number;
}

export type RumorClear =
  | { type: 'entityDead'; entityId: string }
  | { type: 'entityRemoved'; entityId: string }
  | { type: 'never' };

export interface Rumor {
  id: string;
  text: string;
  /** World entity id, or a pseudo-id such as "hex:ridge". */
  pointsTo: string;
  clearWhen: RumorClear;
  source: 'scripted' | 'death';
  createdAt: number;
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
  rumors: Rumor[];
  map: MapState;
  flags: { ogreDefeated: boolean; ironBladeCrafted: boolean };
  stats: Stats;
  /** Live tuning values the debug panel can edit. */
  tuning: Record<DebugKey, number>;
}

// ---------------------------------------------------------------------------
// Intents: client -> core

export type Intent =
  | { type: 'move'; entityId: string; pos: Vec2; yaw: number; sprint?: boolean }
  | { type: 'target'; entityId: string; targetId: string | null }
  | { type: 'tabTarget'; entityId: string }
  | { type: 'cast'; entityId: string; ability: AbilityId }
  /**
   * Interact with a target, or the nearest thing in reach. Looting always gathers
   * every corpse nearby; `lootAll` takes everything straight into the bag.
   * `treeIndex` is a decor tree (world.trees), which is too tough to chop for now.
   */
  | { type: 'interact'; entityId: string; targetId?: string; lootAll?: boolean; treeIndex?: number }
  | { type: 'takeLoot'; entityId: string; sourceId: string; item: ItemId }
  | { type: 'equip'; entityId: string; bagIndex: number }
  | { type: 'unequip'; entityId: string; slot: EquipSlot }
  | { type: 'craft'; entityId: string; item: GearId }
  | { type: 'cancel'; entityId: string }
  | { type: 'deposit'; entityId: string }
  | { type: 'withdraw'; entityId: string; material: Material; count: number }
  | { type: 'build'; entityId: string; building: BuildingId }
  | { type: 'workOrder'; entityId: string; building: BuildingId; count: number }
  | { type: 'collect'; entityId: string; building: BuildingId }
  | { type: 'debug'; entityId: string; action: DebugAction };

export type DebugAction =
  | { kind: 'set'; key: DebugKey; value: number }
  | { kind: 'giveMaterials' }
  | { kind: 'killTarget' }
  | { kind: 'fullHeal' };

export type DebugKey =
  | 'energyRegen'
  | 'autoAttackMultiplier'
  | 'enemyDamageMultiplier'
  | 'workOrderSpeed';

// ---------------------------------------------------------------------------
// Events: core -> client

export type PanelId = 'stash' | 'board' | 'plot' | 'loot' | 'campfire';

export type GameEvent =
  | {
      type: 'damageDealt';
      sourceId: string;
      targetId: string;
      amount: number;
      ability: string | null;
      auto: boolean;
    }
  | { type: 'healed'; targetId: string; amount: number }
  | { type: 'missed'; sourceId: string; targetId: string; text: string }
  | { type: 'itemAdded'; entityId: string; item: ItemId; count: number }
  | { type: 'equipped'; entityId: string; slot: EquipSlot; item: GearId | null }
  | { type: 'error'; entityId: string; message: string }
  | { type: 'notice'; message: string; tone?: 'good' | 'info' | 'warn' }
  | { type: 'died'; entityId: string }
  | { type: 'howl'; entityId: string }
  | { type: 'castStarted'; entityId: string; name: string }
  | {
      type: 'openPanel';
      entityId: string;
      panel: PanelId;
      structureId: string;
      /** For loot: every corpse whose items the window shows. */
      sourceIds?: string[];
    }
  | { type: 'correction'; entityId: string; pos: Vec2; yaw: number }
  | { type: 'rumorAdded'; rumorId: string }
  | { type: 'rumorCleared'; rumorId: string };

// ---------------------------------------------------------------------------
// Channel messages: the shape a WebSocket would carry later.

export type ServerMessage =
  | { type: 'state'; state: GameState }
  | { type: 'events'; events: GameEvent[] };

export type ClientMessage = { type: 'intent'; intent: Intent };
