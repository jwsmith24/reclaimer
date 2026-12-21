// Tuning config. Every number lives in src/config/*.json; the core loads a
// copy at start so the debug panel can edit values live.
import abilitiesJson from '../config/abilities.json';
import playerJson from '../config/player.json';
import enemiesJson from '../config/enemies.json';
import nodesJson from '../config/nodes.json';
import buildingsJson from '../config/buildings.json';
import zoneJson from '../config/zone-forest.json';
import rumorsJson from '../config/rumors.json';
import itemsJson from '../config/items.json';
import type { AbilityId, BuildingId, EnemySpecialId, EnemyType, EquipSlot, GameState, GearId, Material, NodeType, StructureKind, UpgradeId, WorkOutput } from './types';

export interface GearConfig {
  name: string;
  slot: EquipSlot;
  /** Weapon damage (weapons only). */
  damage?: number;
  /** Fraction of incoming damage this piece absorbs (armor only). */
  armor?: number;
  /** Highest tree tier this can fell, equipped or carried (axes only). */
  axeTier?: number;
  /** What scrapping it at the stash gives back, about half its cost. */
  scrap: Partial<Record<Material, number>>;
  description: string;
}

export interface UpgradeConfig {
  name: string;
  /** Extra bag slots, added for good. */
  bagSlots: number;
  description: string;
}

export interface ItemsConfig {
  /** Weapon damage with nothing in the main hand. */
  unarmedDamage: number;
  gear: Record<GearId, GearConfig>;
  upgrades: Record<UpgradeId, UpgradeConfig>;
  /** Gear you can make at the campfire, paid from the stash. */
  campfireRecipes: Partial<Record<GearId, { cost: Partial<Record<Material, number>> }>>;
}

export interface AbilityConfig {
  name: string;
  key: string;
  description: string;
  energyCost: number;
  herbCost?: number;
  castTime: number;
  /** Seconds before this ability can be used again, on top of the GCD. */
  cooldown?: number;
  /** Neither waits for nor triggers the global cooldown. */
  offGcd?: boolean;
  /** Stops an interruptible enemy cast. */
  interrupts?: boolean;
  channel?: boolean;
  weaponMultiplier?: number;
  range?: number;
  needsTarget: boolean;
  slow?: number;
  slowDuration?: number;
  healPercent?: number;
}

export interface AbilitiesConfig {
  gcd: number;
  facingConeDegrees: number;
  abilities: Record<AbilityId, AbilityConfig>;
}

export type PlayerConfig = typeof playerJson;

export interface EnemySpecialConfig {
  id: EnemySpecialId;
  /** Kick can stop it. */
  interruptible: boolean;
  /** How long the enemy reels, unable to act, after being interrupted. */
  staggerSeconds?: number;
  /** The enemy only starts the cast with its target this close. */
  startRange: number;
  name: string;
  intervalSeconds: number;
  firstAfterSeconds: number;
  castSeconds: number;
  damageMultiplier: number;
  range: number;
  coneDegrees: number;
}

export interface EnemyConfig {
  name: string;
  health: number;
  damageMin: number;
  damageMax: number;
  swingIntervalSeconds: number;
  speed: number;
  radius: number;
  attackRange: number;
  aggroRadius: number;
  leashDistance: number;
  respawnSeconds: number | null;
  wanderRadius: number;
  fleeAtHealthPercent?: number;
  /** Each entry rolls independently on death; drops go into the killer's bag. */
  loot?: { item: Material; chance: number; min: number; max: number }[];
  /** Chance (0–1) to run away once below fleeAtHealthPercent. The howl always happens. */
  fleeChance?: number;
  fleeSeconds?: number;
  fleeSpeedMultiplier?: number;
  howlRadius?: number;
  specials?: EnemySpecialConfig[];
  /** Minimum breather between the end of one special and the start of the next. */
  specialGapSeconds?: number;
}

export interface EnemiesConfig {
  damageMultiplier: number;
  types: Record<EnemyType, EnemyConfig>;
}

export interface NodeConfig {
  name: string;
  material: Material;
  gatherSeconds: number;
  yieldMin: number;
  yieldMax: number;
  respawnSeconds: number;
  verb: string;
  /** Short verb for the action prompt, such as "Chop". */
  action: string;
  /** Trees above tier 1 need an axe of at least this tier. */
  axeTier?: number;
}

export interface WorkOrderConfig {
  input: Partial<Record<Material, number>>;
  /** Unique within a building; intents name a work order by its output. */
  output: WorkOutput;
  seconds: number;
  /** The recipe stays undiscovered until this flag is set. */
  requires?: keyof GameState['flags'];
  autoCollect: boolean;
}

export interface BuildingConfig {
  name: string;
  description: string;
  cost: Partial<Record<Material, number>>;
  maxQueued: number;
  workOrders: WorkOrderConfig[];
  /** Shown while some recipes are still undiscovered. */
  lockedHint?: string;
}

export interface BuildingsConfig {
  workOrderSpeed: number;
  buildings: Record<BuildingId, BuildingConfig>;
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ZoneConfig {
  name: string;
  /** Scene-setting text shown once the world has loaded. */
  intro: { title: string; paragraphs: string[]; prompt: string };
  forest: Rect;
  outpost: Rect & { gateHalfWidth: number; name: string };
  respawnPoint: { x: number; z: number };
  structures: { id: string; structure: StructureKind; plot?: BuildingId; x: number; z: number; name: string }[];
  nodes: { type: NodeType; x: number; z: number }[];
  packs: { id: string; wolves: { x: number; z: number }[] }[];
  ogre: { id: string; x: number; z: number; yaw: number };
  camp: { x: number; z: number; radius: number; name: string };
  ridge: { x: number; z: number; message: string };
  areas: { name: string; x: number; z: number }[];
  decor: {
    /** Shown when you try to fell a decor tree without a good enough axe. */
    treeLockedMessage: string;
    seed: number;
    treeCount: number;
    treeRadius: number;
    borderTreeSpacing: number;
    clearings: { x: number; z: number; r: number }[];
  };
  fog: { cellSize: number; revealRadius: number };
}

export interface RumorsConfig {
  scripted: {
    id: string;
    text: string;
    trigger: 'gameStart' | 'ogreDefeated';
    pointsTo: string;
    clearWhen: { type: 'entityDead' | 'entityRemoved'; entityId: string } | { type: 'never' };
  }[];
  death: { templates: string[] };
}

export interface GameConfig {
  abilities: AbilitiesConfig;
  player: PlayerConfig;
  items: ItemsConfig;
  enemies: EnemiesConfig;
  nodes: Record<NodeType, NodeConfig>;
  buildings: BuildingsConfig;
  zone: ZoneConfig;
  rumors: RumorsConfig;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A fresh, mutable copy of the tuning files. */
export function loadConfig(): GameConfig {
  return {
    abilities: clone(abilitiesJson) as AbilitiesConfig,
    player: clone(playerJson),
    items: clone(itemsJson) as ItemsConfig,
    enemies: clone(enemiesJson) as EnemiesConfig,
    nodes: clone(nodesJson) as Record<NodeType, NodeConfig>,
    buildings: clone(buildingsJson) as BuildingsConfig,
    zone: clone(zoneJson) as ZoneConfig,
    rumors: clone(rumorsJson) as RumorsConfig,
  };
}
