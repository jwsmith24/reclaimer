// Tuning config. Every number lives in src/config/*.json; the core loads a
// copy at start so the debug panel can edit values live.
import abilitiesJson from '../config/abilities.json';
import playerJson from '../config/player.json';
import enemiesJson from '../config/enemies.json';
import nodesJson from '../config/nodes.json';
import buildingsJson from '../config/buildings.json';
import zoneJson from '../config/zone-forest.json';
import rumorsJson from '../config/rumors.json';
import jobsJson from '../config/jobs.json';
import peopleJson from '../config/people.json';
import questsJson from '../config/quests.json';
import itemsJson from '../config/items.json';
import cryptJson from '../config/crypt.json';
import mineJson from '../config/mine.json';
import roadJson from '../config/road.json';
import type { AbilityId, AmmoId, BuildingId, EnemySpecialId, EnemyType, EquipSlot, FoodId, GameState, GearId, ItemId, KeyId, Material, NodeType, QuestGoal, RelicId, StructureKind, UpgradeId, Vec2, When, WorkOutput } from './types';

export interface GearConfig {
  name: string;
  slot: EquipSlot;
  /** Weapon damage (weapons only). */
  damage?: number;
  /** Fraction of incoming damage this piece absorbs (armor only). */
  armor?: number;
  /** Chance to turn a blow aside entirely, specials included (shields only). */
  blockChance?: number;
  /** Highest tree tier this can fell, equipped or carried (axes only). */
  axeTier?: number;
  /** An ability you have only while wearing this. */
  grants?: AbilityId;
  /** What scrapping it at the stash gives back, about half its cost. One-of-a-kind gear can't be scrapped. */
  scrap?: Partial<Record<Material, number>>;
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
  /** Grave goods, and what one gives when broken down at the stash. */
  relics: Record<RelicId, { name: string; description: string; scrap: Partial<Record<Material, number>> }>;
  /** Meals: what one adds to health and to energy every second, how many times as fast you recover between fights, and for how long. Another only starts the time again. */
  food: Record<FoodId, { name: string; description: string; health: number; energyPerSecond: number; restMultiplier: number; seconds: number }>;
  keys: Record<KeyId, { name: string; description: string }>;
  ammo: Record<AmmoId, { name: string; description: string }>;
  upgrades: Record<UpgradeId, UpgradeConfig>;
  /** What you can make at the campfire, paid from the stash and the bag together. */
  campfireRecipes: RecipeConfig[];
}

export interface RecipeConfig {
  /** Unique among the recipes; intents name a recipe by its output. */
  output: ItemId;
  count: number;
  /** What making it is called, such as "Whittle". */
  verb: string;
  cost: Partial<Record<Material, number>>;
  /** Unknown until this flag is set. */
  requires?: keyof GameState['flags'];
}

export interface AbilityConfig {
  name: string;
  key: string;
  description: string;
  energyCost: number;
  herbCost?: number;
  /** Arrows used up with each shot. */
  arrowCost?: number;
  /** How likely each arrow that hits is to be found whole on the body. */
  arrowRecoverChance?: number;
  /** Uses the weapon in this slot instead of the one in the main hand. */
  weaponSlot?: EquipSlot;
  castTime: number;
  /** Moving doesn't break it. */
  castWhileMoving?: boolean;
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
  /** For this many seconds, blows are blocked with this chance (1 is every one of them), shield or no shield. */
  wardSeconds?: number;
  wardBlockChance?: number;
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
  /** Looses an arrow at where the target is then, which flies this fast (meters per second) and can be stepped out of the way of. */
  arrowSpeed?: number;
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
  /** Stays this far off rather than closing in, but fights anyone who comes up to it. */
  keepsOff?: number;
  aggroRadius: number;
  leashDistance: number;
  respawnSeconds: number | null;
  wanderRadius: number;
  fleeAtHealthPercent?: number;
  /** Each entry rolls independently on death; drops stay on the corpse for the killer to loot. */
  loot?: { item: ItemId; chance: number; min: number; max: number }[];
  /** Chance (0–1) to run away once below fleeAtHealthPercent. The howl always happens. */
  fleeChance?: number;
  fleeSeconds?: number;
  fleeSpeedMultiplier?: number;
  howlRadius?: number;
  /** Attacking or alerting one brings its whole pack. */
  packAggro?: boolean;
  /** Keeps still and out of sight until someone comes close, then takes this long to join the fight. */
  riseSeconds?: number;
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
  /** How many come of one order, if more than one. */
  count?: number;
  seconds: number;
  /** The recipe stays undiscovered until this flag is set. */
  requires?: keyof GameState['flags'];
  autoCollect: boolean;
}

export interface BuildingConfig {
  name: string;
  description: string;
  /** What there is to see before it is repaired. */
  ruin: string;
  cost: Partial<Record<Material, number>>;
  /** From paying for it until it stands. */
  buildSeconds: number;
  maxQueued: number;
  /** Who does the work, by their id in people.json. It stays in ruins until they come, and nothing is made without them. */
  worker?: string;
  /** What has to have happened before they want it. */
  after?: keyof GameState['flags'];
  /** Shown while they are not here, or not ready for it. */
  wantedHint?: string;
  workOrders: WorkOrderConfig[];
  /** Said of recipes that are still undiscovered, by the flag they wait for. */
  lockedHints?: Partial<Record<keyof GameState['flags'], string>>;
}

export interface BuildingsConfig {
  workOrderSpeed: number;
  /** Who puts the buildings right, and what is said at one while they are not here. */
  builder: string;
  builderHint: string;
  buildings: Record<BuildingId, BuildingConfig>;
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ClueConfig {
  id: string;
  /** Which scene to draw for it. */
  look: 'roadCamp' | 'tongs' | 'anvilBlock';
  x: number;
  z: number;
  yaw?: number;
  name: string;
  verb: string;
  text: string;
  /** The clue its words point to, and the way they say it lies. */
  leadsTo?: string;
  heading?: string;
}

/** The crypt in the woods, and the rooms under it. The rooms sit far off the forest's own map. */
export interface CryptConfig {
  name: string;
  building: { x: number; z: number };
  /** The hillside that has taken most of it. Nothing walks here. */
  bank: Rect[];
  door: { x: number; z: number; name: string; openSeconds: number };
  /** Decor trees are left out here, without disturbing the rest of the forest. */
  clearings: { x: number; z: number; r: number }[];
  goblins: { id: string; pack: string; /** A plain goblin otherwise. */ type?: EnemyType; x: number; z: number; yaw: number }[];
  interior: {
    /** Where feet can go; the walls stand just outside. Rooms that touch are open to each other. */
    rooms: Rect[];
    entry: { x: number; z: number };
    exit: { x: number; z: number; name: string };
    tomb: { x: number; z: number; name: string; openSeconds: number };
    /** What has to be cut through before the lid can be moved, and who comes to see about the noise: seconds into it, and from where. */
    seal: {
      seconds: number;
      stand: { x: number; z: number; yaw: number };
      waves: { at: number; x: number; z: number }[];
      /** Where they come from instead if the player is standing there. */
      otherwise: Vec2;
      begins: string;
      more: string;
      done: string;
    };
    pillars: { x: number; z: number; broken?: boolean }[];
    /** What has come down: slides of earth and stone against a wall, and smaller wreckage. */
    rubble: { look: 'slide' | 'drums' | 'coffin'; x: number; z: number; r: number }[];
    /** Pairs of braziers, `side` meters either way from the middle. */
    braziers: { x: number; z: number; side: number }[];
    zombies: { x: number; z: number; yaw: number }[];
  };
  escort: EscortConfig;
}

/** Somebody who asks to be taken there and back. */
export interface EscortConfig {
  /** Their id in people.json, and the quest that is about it. */
  who: string;
  quest: string;
  health: number;
  healthPerSecond: number;
  helpUpSeconds: number;
  /** Said when you come up to them, before setting out and on the way. */
  ready: string;
  waiting: string;
  /** Said of the tomb when they are not there to read it. */
  unread: string;
  down: string;
  wentHome: string;
  /** What they say on coming near a place, once. */
  remarks: { x: number; z: number; r: number; text: string; /** Only once the amulet is found. */ after?: boolean }[];
}

/** Something somebody says, so many seconds in. */
export interface RoadLine {
  at: number;
  who: string;
  text: string;
}

/** The road up to the outpost from the south, and what happens on it. Places are from the middle of the wagon, but for `area` and `takenTo`. */
export interface RoadConfig {
  name: string;
  area: Rect;
  /** The wagon goes from one of these to the other, northward, so many meters a second. */
  from: number;
  stop: number;
  speed: number;
  seat: { x: number; z: number; height: number };
  getOff: Vec2;
  trees: { seed: number; count: number; openHalfWidth: number };
  cart: { behind: number; takenTo: Vec2; speed: number; haulers: Vec2[] };
  people: Record<string, { walk: Vec2; stand: Vec2 & { yaw: number }; fights?: boolean }>;
  ride: RoadLine[];
  waves: { lines: RoadLine[]; haul?: boolean; foes: { type: 'goblin' | 'goblinArcher'; x: number; z: number; goesFor?: string }[] }[];
  /** More of them come once this few are left, or after this long. */
  nextWave: { left: number; seconds: number };
  after: RoadLine[];
  /** When the smith goes after his cart. */
  chase: { at: number; speed: number };
  /** The wagon goes on without being told, this many seconds after the last of them. */
  leaveBy: number;
  ready: { at: number; text: string };
  beaten: string;
  arrived: string;
}

/** The mine beyond the ore camp. Like the crypt's, its tunnels sit far off the forest's own map. */
export interface MineConfig {
  name: string;
  door: { x: number; z: number; name: string; openSeconds: number; lockedMessage: string };
  interior: {
    rooms: Rect[];
    entry: { x: number; z: number };
    exit: { x: number; z: number; name: string };
    /** Timbers holding up the roof. */
    props: { x: number; z: number }[];
    /** Clumps of glowing fungus, the only light there is. */
    glows: { x: number; z: number }[];
    /** What the spiders are saving for later. */
    cocoons: { x: number; z: number; r: number; stands?: boolean }[];
    nodes: { type: NodeType; x: number; z: number }[];
    /** `nest`: the job, in jobs.json, that puts an end to there being more of them. */
    spiders: { x: number; z: number; yaw: number; nest?: string }[];
  };
}

/** What is left of the old hunter, and the bow beside him. */
export interface HunterConfig {
  x: number;
  z: number;
  yaw: number;
  /** Decor trees are left out this far around. */
  clear: number;
  name: string;
  text: string;
}

export interface ZoneConfig {
  name: string;
  /** Scene-setting text shown once the world has loaded. */
  intro: { title: string; paragraphs: string[]; prompt: string };
  forest: Rect;
  /** The rectangle is the one its walls fit in. */
  outpost: Rect & {
    gateHalfWidth: number;
    name: string;
    /** The palisade's corners as [x, z], all the way round from one gatepost to the other. */
    corners: [number, number][];
    /** Where a wall has come down: which one, counting from 0, and the part of it. Still too choked to climb through. */
    breaches: { wall: number; from: number; to: number }[];
  };
  respawnPoint: { x: number; z: number };
  structures: { id: string; structure: StructureKind; plot?: BuildingId; x: number; z: number; name: string; /** The table where what is finished is laid out. */ goods?: { x: number; z: number; yaw: number } }[];
  nodes: { type: NodeType; x: number; z: number }[];
  packs: { id: string; wolves: { x: number; z: number }[] }[];
  ogre: { id: string; x: number; z: number; yaw: number };
  camp: { x: number; z: number; radius: number; name: string };
  /** Holds the miners' smithing notes. The ogre carries its key. */
  strongbox: { x: number; z: number; yaw: number; name: string; openSeconds: number; lockedMessage: string };
  hunter: HunterConfig;
  /** A broken cart. Coming within `near` of it brings the goblins out of the trees at `from`; they gather at `to`. */
  cart: { x: number; z: number; yaw: number; clear: number; near: number; shout: string; /** `atSmith`: those that go for the smith until the player hits them. */
    goblins: { id: string; from: Vec2; to: Vec2; atSmith?: boolean }[];
    /** The way it was dragged, from the road to where it is, and what there is to find along it. */
    ruts: [number, number][];
    clues: ClueConfig[];
    /** How he fights back. He never takes a goblin below the share of its health in `leaves`. */
    smith: { reach: number; swingSeconds: number; damageMin: number; damageMax: number; leaves: number };
  };
  /** The old mill. What can be mended there is in jobs.json; `solid` is what else cannot be walked through. */
  mill: {
    x: number;
    z: number;
    yaw: number;
    /** The job that sends the goblins away for good. */
    totem: string;
    /** The middle of its water wheel. */
    wheel: { x: number; z: number };
    shed: Vec2;
    clearings: { x: number; z: number; r: number }[];
    goblins: { id: string; x: number; z: number; yaw: number }[];
    /** Two old pines, for the two who will be at work on them. */
    trees: { x: number; z: number; r: number }[];
    solid: { x: number; z: number; r: number }[];
  };
  /** From crypt.json. */
  crypt: CryptConfig;
  /** From mine.json. */
  mine: MineConfig;
  road: RoadConfig;
  ridge: { x: number; z: number; message: string };
  /** `clear: false` where the trees are left out some other way. */
  /** The way a stream runs, from high on the ridge down to its pond. It is shallow enough to wade. */
  stream: [number, number][];
  pond: { x: number; z: number; r: number };
  areas: { name: string; x: number; z: number; clear?: boolean }[];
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
  death: { templates: string[] };
}

export interface QuestConfig {
  id: string;
  name: string;
  /** What it is about, in the log. */
  lead: string;
  inOrder?: boolean;
  steps: { text: string; doneWhen: QuestGoal }[];
}

/** Somebody who comes to live at the outpost. */
export interface PersonConfig {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  /** Where they are met, for those who are somewhere else to begin with, and what they say there once there is nothing new. */
  met?: { x: number; z: number; yaw: number; text: string };
  /** Where they stand once their building is up, or this holds, and what you hear the first time you find them there. */
  work?: { building?: BuildingId; when?: When; x: number; z: number; yaw: number; arrival?: string };
  /** What they do for you: at which structure, the button that asks for it, and what they say when you come up to them. */
  trade?: { at: string; ask: string; greeting: string };
  /** They turn up once this holds, while nobody is looking. Without it they came with the player, and are there from the start. */
  arrives?: When;
  /** And are gone again once this does. */
  leaves?: When;
  /** Said the first time the player comes back to find them. */
  arrival?: string;
  /** Each is had once. The first that can be had comes first. `reply` is the button that leads on to the next, and `close` the one that ends it. */
  talks: { id: string; when?: When; text: string[]; reply?: string; close?: string; /** A quest that is taken on by hearing this. */ starts?: string; /** What it costs, from the bag and the stash, what you are given, and what has then happened. */ takes?: Partial<Record<Material, number>>; gives?: GearId; sets?: keyof GameState['flags']; /** Quests that wait for it. Worked out from their steps on loading. */ turnsIn?: string[] }[];
  /** What they say otherwise, by turns. */
  smallTalk: { when?: When; text: string }[];
}

/** Something to be put right, once. */
export interface JobConfig {
  id: string;
  place: 'forest' | 'mine';
  look: 'nest' | 'prop' | 'cart' | 'totem' | 'trunk' | 'roof' | 'saw';
  x: number;
  z: number;
  yaw?: number;
  name: string;
  /** On the button, and over the bar while it is being done. */
  verb: string;
  doing: string;
  seconds: number;
  /** Taken from the bag. */
  cost?: Partial<Record<Material, number>>;
  /** It can be done once this holds. */
  when: When;
}

/** People who bring something to the stash, one at a time, also while the game is closed. */
export interface SupplyConfig {
  id: string;
  material: Material;
  seconds: number;
  /** They stop when the stash has this many. */
  upTo: number;
  when: When;
  /** Shown at the stash. */
  note: string;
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
  quests: QuestConfig[];
  people: PersonConfig[];
  jobs: JobConfig[];
  supplies: SupplyConfig[];
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A fresh, mutable copy of the tuning files. */
export function loadConfig(): GameConfig {
  const quests = clone(questsJson) as QuestConfig[];
  const people = clone(peopleJson) as PersonConfig[];
  // The first thing somebody says is only getting to know them, even if a quest sent you.
  for (const who of people)
    for (const t of who.talks.slice(1))
      t.turnsIn = quests.filter((q) => q.steps.some(({ doneWhen: g }) => (g.type === 'told' && g.talk === t.id) || (g.type === 'flag' && g.flag === t.sets))).map((q) => q.id);
  return {
    abilities: clone(abilitiesJson) as AbilitiesConfig,
    player: clone(playerJson),
    items: clone(itemsJson) as ItemsConfig,
    enemies: clone(enemiesJson) as EnemiesConfig,
    nodes: clone(nodesJson) as Record<NodeType, NodeConfig>,
    buildings: clone(buildingsJson) as BuildingsConfig,
    zone: clone({ ...zoneJson, crypt: cryptJson, mine: mineJson, road: roadJson }) as unknown as ZoneConfig,
    rumors: clone(rumorsJson) as RumorsConfig,
    quests,
    people,
    jobs: clone(jobsJson.jobs) as JobConfig[],
    supplies: clone(jobsJson.supplies) as SupplyConfig[],
  };
}
