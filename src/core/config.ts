// Tuning config. Every number lives in src/config/*.json; the core loads a
// copy at start so the debug panel can edit values live.
import abilitiesJson from '../config/abilities.json';
import playerJson from '../config/player.json';
import enemiesJson from '../config/enemies.json';
import nodesJson from '../config/nodes.json';
import shopsJson from '../config/shops.json';
import zoneJson from '../config/zone-forest.json';
import rumorsJson from '../config/rumors.json';
import jobsJson from '../config/jobs.json';
import peopleJson from '../config/people.json';
import questsJson from '../config/quests.json';
import itemsJson from '../config/items.json';
import cryptJson from '../config/crypt.json';
import mineJson from '../config/mine.json';
import roadJson from '../config/road.json';
import type { AbilityId, AmmoId, EnemySpecialId, EnemyType, EquipSlot, FoodId, GameState, GearId, ItemId, KeyId, Material, NodeType, Quest, QuestGoal, RelicId, ShopId, StructureKind, UpgradeId, Vec2, Wares, When } from './types';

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
  /** What it sells for, in gold. One-of-a-kind gear can't be sold. */
  value?: number;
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
  /** Grave goods, and what one sells for. */
  relics: Record<RelicId, { name: string; description: string; value: number }>;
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
  /** What making it is called, such as "Roast". */
  verb: string;
  cost: Partial<Record<Material, number>>;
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

/** Somewhere to have things made, and to buy and sell. */
/** Something made to order. */
export interface WareConfig {
  output: Wares;
  /** How many come of it, if more than one. */
  count?: number;
  input: Partial<Record<Material, number>>;
  fee: number;
}

export interface ShopConfig {
  name: string;
  /** Who runs it, by their id in people.json. */
  keeper: string;
  /** Made at once, of the player's own materials, for a fee in gold. */
  makes: WareConfig[];
  sells: { item: ItemId; count: number; price: number }[];
  /** They give money for old gear, and for what the dead were buried with. */
  buys?: boolean;
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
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
  /** What they have to have said before they come along, and what they say once they are home. */
  asked: string;
  home: string;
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

/** The road that runs through town, and the ride in on it. Places on the wagon are to its left, and ahead of its middle. */
export interface RoadConfig {
  name: string;
  /** It runs along this, from west to east. */
  z: number;
  /** Level ground, a good way further than anybody can go. */
  level: Rect;
  /** The wagon goes from one of these to the other, along x, so many meters a second. There it stays. */
  from: number;
  stop: number;
  speed: number;
  yaw: number;
  /** Who drives, by their id in people.json. */
  driver: string;
  drive: Vec2;
  seat: { x: number; z: number; height: number };
  getOff: Vec2;
  trees: { seed: number; count: number; openHalfWidth: number };
  /** What the driver says on the way, so many seconds in. */
  ride: { at: number; text: string }[];
  arrived: string;
}

/** Goblins who have made themselves at home. */
export interface CampConfig {
  id: string;
  name: string;
  x: number;
  z: number;
  /** The job that sends them away for good. */
  totem?: string;
  /** Decor trees are left out here, without disturbing the rest of the forest. */
  clearings: { x: number; z: number; r: number }[];
  fire: Vec2;
  tents: { x: number; z: number; yaw: number }[];
  /** A plain goblin unless it says otherwise. */
  goblins: { id: string; type?: EnemyType; x: number; z: number; yaw: number }[];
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

export interface StructureConfig {
  id: string;
  structure: StructureKind;
  x: number;
  z: number;
  yaw?: number;
  name: string;
}

export interface ZoneConfig {
  name: string;
  /** Scene-setting text shown once the world has loaded. */
  intro: { title: string; paragraphs: string[]; prompt: string };
  forest: Rect;
  /** Nothing comes in here that means any harm. */
  town: Rect & {
    name: string;
    /** The open ground between it and the forest. */
    pass: Rect;
    /** Said at the end of what can be walked. */
    edge: string;
    /** Shut buildings, and houses, which are only there to be walked round. */
    solid: Rect[];
    houses: { look: 'a' | 'b' | 'office'; x: number; z: number; yaw: number }[];
    well: Vec2;
    trees: { x: number; z: number; r: number }[];
    /** Where the road crosses the stream. */
    bridge: { x: number; z: number; halfLength: number; halfWidth: number };
    /** The low ground the stream leaves by. */
    hollow: Rect;
  };
  respawnPoint: { x: number; z: number };
  structures: StructureConfig[];
  nodes: { type: NodeType; x: number; z: number }[];
  packs: { id: string; wolves: { x: number; z: number }[] }[];
  ogre: { id: string; x: number; z: number; yaw: number };
  camp: { x: number; z: number; radius: number; name: string };
  /** Holds the miners' last wages. The ogre carries its key. */
  strongbox: { x: number; z: number; yaw: number; name: string; openSeconds: number; lockedMessage: string; gold: number };
  hunter: HunterConfig;
  camps: CampConfig[];
  /** The sawmill's works, on the stream through town. `solid` is what cannot be walked through. */
  mill: {
    yaw: number;
    /** The middle of its water wheel. */
    wheel: Vec2;
    shed: Vec2;
    roof: Vec2;
    solid: { x: number; z: number; r: number }[];
  };
  /** From crypt.json. */
  crypt: CryptConfig;
  /** From mine.json. */
  mine: MineConfig;
  road: RoadConfig;
  ridge: { x: number; z: number; message: string };
  /** The way each stream runs, from high in the hills down to its pond or out of sight. They are shallow enough to wade. */
  streams: { way: [number, number][]; pond?: { x: number; z: number; r: number } }[];
  /** `clear: false` where the trees are left out some other way. */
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

export interface QuestConfig extends Pick<Quest, 'id' | 'name' | 'lead' | 'from' | 'reward' | 'takes' | 'repeat'> {
  kind: Exclude<Quest['kind'], 'pack'>;
  /** Under way from the start. */
  starts?: boolean;
  /** It goes up on the board once this holds. */
  when?: When;
  /** What whoever posted it says on paying. */
  paid?: string[];
  steps: { text: string; doneWhen: QuestGoal }[];
}

/** Somebody who lives in town. */
export interface PersonConfig {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  /** At work where they stand, with an axe. */
  busy?: boolean;
  /** Where they go to work once this holds, and what you hear the first time you find them there. */
  work?: { when: When; x: number; z: number; yaw: number; arrival?: string };
  /** What they do for you: at which structure, the button that asks for it, and what they say when you come up to them. */
  trade?: { at: string; ask: string; greeting: string };
  /** Each is had once. The first that can be had comes first. `reply` is the button that leads on to the next, and `close` the one that ends it. */
  talks: {
    id: string;
    when?: When;
    text: string[];
    reply?: string;
    close?: string;
    /** A quest that is taken on by hearing this. */
    starts?: string;
    /** What it costs, from the bag and the stash, what you are given, in gear and in gold, and what has then happened. */
    takes?: Partial<Record<Material, number>>;
    gives?: GearId;
    pays?: number;
    sets?: keyof GameState['flags'];
    /** Quests that wait for it. Worked out from their steps on loading. */
    turnsIn?: string[];
  }[];
  /** What they say otherwise, by turns. */
  smallTalk: { when?: When; text: string }[];
}

/** Something to be put right, once. */
export interface JobConfig {
  id: string;
  place: 'forest' | 'mine';
  look: 'nest' | 'totem';
  x: number;
  z: number;
  yaw?: number;
  name: string;
  /** On the button, and over the bar while it is being done. */
  verb: string;
  doing: string;
  seconds: number;
}

export interface GameConfig {
  abilities: AbilitiesConfig;
  player: PlayerConfig;
  items: ItemsConfig;
  enemies: EnemiesConfig;
  nodes: Record<NodeType, NodeConfig>;
  shops: Record<ShopId, ShopConfig>;
  zone: ZoneConfig;
  rumors: RumorsConfig;
  quests: QuestConfig[];
  people: PersonConfig[];
  jobs: JobConfig[];
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A fresh, mutable copy of the tuning files. */
export function loadConfig(): GameConfig {
  const quests = clone(questsJson) as QuestConfig[];
  const people = clone(peopleJson) as PersonConfig[];
  // You come to town for somebody, and until you have seen them nobody else has any business with you.
  const [first] = quests.flatMap(({ starts, from, steps: [{ doneWhen: g }] }) => (starts && g.type === 'told' ? [{ who: from, talk: g.talk }] : []));
  const after = (when: When | undefined): When => ({ ...when, told: [first.talk, ...(when?.told ?? [])] });
  for (const q of quests) if (!q.starts) q.when = after(q.when);
  for (const who of people) if (who.id !== first.who) for (const t of who.talks) t.when = after(t.when);
  // Being sent to somebody to hear what it is about is not handing it in, unless it is what you came for.
  for (const who of people)
    for (const t of who.talks)
      t.turnsIn = quests.filter((q) => q.steps.slice(q.starts ? 0 : 1).some(({ doneWhen: g }) => (g.type === 'told' && g.talk === t.id) || (g.type === 'flag' && g.flag === t.sets))).map((q) => q.id);
  return {
    abilities: clone(abilitiesJson) as AbilitiesConfig,
    player: clone(playerJson),
    items: clone(itemsJson) as ItemsConfig,
    enemies: clone(enemiesJson) as EnemiesConfig,
    nodes: clone(nodesJson) as Record<NodeType, NodeConfig>,
    shops: clone(shopsJson) as Record<ShopId, ShopConfig>,
    zone: clone({ ...zoneJson, crypt: cryptJson, mine: mineJson, road: roadJson }) as unknown as ZoneConfig,
    rumors: clone(rumorsJson) as RumorsConfig,
    quests,
    people,
    jobs: clone(jobsJson) as JobConfig[],
  };
}
