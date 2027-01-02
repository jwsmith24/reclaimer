// Tuning config. Every number lives in src/config/*.json; the core loads a
// copy at start so the debug panel can edit values live.
import abilitiesJson from '../config/abilities.json';
import playerJson from '../config/player.json';
import enemiesJson from '../config/enemies.json';
import nodesJson from '../config/nodes.json';
import skillsJson from '../config/skills.json';
import shopsJson from '../config/shops.json';
import zoneJson from '../config/zone-forest.json';
import jobsJson from '../config/jobs.json';
import itemsJson from '../config/items.json';
import fishingJson from '../config/fishing.json';
import lairJson from '../config/lair.json';
import mineJson from '../config/mine.json';
import foundryJson from '../config/foundry.json';
import type { AbilityId, AmmoId, EnemySpecialId, EnemyType, EquipSlot, FoodId, GearId, ItemId, KeyId, Material, NodeType, RelicId, ShopId, SkillId, StructureKind, SupplyId, UpgradeId, Vec2, Wares, Wielded } from './types';
import type { Stage } from './story';

export interface GearConfig {
  name: string;
  slot: EquipSlot;
  /** Weapon damage (weapons only). */
  damage?: number;
  /** Fraction of incoming damage this piece absorbs (armor only). */
  armor?: number;
  /** Chance to turn a blow aside entirely, specials included (shields only). */
  blockChance?: number;
  /** Fraction of the harm done by fire that this turns away, on top of any armor. */
  fireResist?: number;
  /** An ability you have only while wearing this. */
  grants?: AbilityId;
  /** What it breaks down into. One-of-a-kind gear can't be. */
  salvage?: Partial<Record<Material, number>>;
  description: string;
}

export interface UpgradeConfig {
  name: string;
  /** Extra bag slots, added for good. */
  bagSlots: number;
  /** The oldest trees this can fell, and in fewer blows the higher it is. Without one it is 1. */
  axeTier?: number;
  /** Rocks take fewer blows the higher this is. Without one it is 1. */
  pickTier?: number;
  /** How much a potion gives back, in place of the usual share. */
  potionPercent?: number;
  /** Said when it is yours, unless it only makes room. */
  ready?: string;
  description: string;
}

export interface ItemsConfig {
  /** Weapon damage with nothing in the main hand. */
  unarmedDamage: number;
  gear: Record<GearId, GearConfig>;
  /** Grave goods, and what one breaks down into. */
  relics: Record<RelicId, { name: string; description: string; salvage: Partial<Record<Material, number>> }>;
  /** Meals: what one adds to health and to energy every second, how many times as fast you recover between fights, and for how long. Another only starts the time again. */
  food: Record<FoodId, { name: string; description: string; health: number; energyPerSecond: number; restMultiplier: number; seconds: number }>;
  keys: Record<KeyId, { name: string; description: string; /** Said on picking it up. */ found?: string }>;
  ammo: Record<AmmoId, { name: string; description: string }>;
  supplies: Record<SupplyId, { name: string; description: string }>;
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
  /** Only there while fighting with this. The rest always are. */
  weapon?: Wielded;
  /** The skill it takes, if not everyone can do it from the start. */
  unlock?: { skill: SkillId; level: number };
  key: string;
  description: string;
  energyCost: number;
  /** One of these is used up, from the bag. */
  uses?: SupplyId;
  /** Arrows used up with each shot. */
  arrowCost?: number;
  /** How likely each arrow that hits is to be found whole on the body. */
  arrowRecoverChance?: number;
  /** Uses the weapon in this slot instead of the one in the main hand, and takes one to be there. */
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
  energyPercent?: number;
  /** It comes with this, and is not there without it. */
  upgrade?: UpgradeId;
  /** A burst of light that reaches everything this near. What it does to each is up to the enemy. */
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
  /** Burns, whoever it comes from. */
  fire?: boolean;
  /** Looses an arrow at where the target is then, which flies this fast (meters per second) and can be stepped out of the way of. */
  arrowSpeed?: number;
}

export interface EnemyConfig {
  name: string;
  /** Everything it does burns. */
  fire?: boolean;
  /** The one of its kind it has on it, until you have it. */
  carries?: KeyId;
  health: number;
  /** What killing it teaches of the weapon that does it. */
  xp: number;
  damageMin: number;
  damageMax: number;
  swingIntervalSeconds: number;
  speed: number;
  radius: number;
  attackRange: number;
  /** Stays this far off rather than closing in, but fights anyone who comes up to it. */
  keepsOff?: number;
  /** Against somebody underground without the lantern: times the damage it does, its speed, how far off it notices them, and the share of their blows that it feels. */
  inTheDark?: { damage: number; speed: number; notices: number; feels: number };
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
  /** Chance to catch a blow from in front on its shield. Never while it winds up or reels. */
  blockChance?: number;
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
  /** For what is not done in blows. */
  gatherSeconds?: number;
  /** Blows it takes with an axe or a pickaxe of each tier, before any skill. */
  blows?: Record<string, number>;
  /** What it teaches, and how much. */
  skill?: 'woodcutting' | 'mining' | 'foraging';
  xp?: number;
  yieldMin: number;
  yieldMax: number;
  respawnSeconds: number;
  verb: string;
  /** Short verb for the action prompt, such as "Chop". */
  action: string;
  /** Trees above tier 1 need an axe of at least this tier. */
  axeTier?: number;
  /** Rock that only a pickaxe of at least this tier can break. */
  pickTier?: number;
}

/** Something the player can make at a machine in the camp. */
export interface WareConfig {
  output: Wares;
  /** How many come of it, if more than one. */
  count?: number;
  input: Partial<Record<Material, number>>;
  /** The tier the machine has to be, if more than the first. */
  tier?: number;
  /** Found or made before, and carried in the bag. Each is used up, whatever luck there is. */
  takes?: KeyId[];
}

export interface TierConfig {
  input: Partial<Record<Material, number>>;
  /** Something found, and carried in the bag, that goes into it for good. */
  takes?: KeyId;
  /** What the machine is called from then on. */
  name?: string;
}

/** Somewhere to make things. */
export interface ShopConfig {
  name: string;
  /** What making something here is called. */
  verb: string;
  /** The Smelter: how long an ingot takes. */
  seconds?: number;
  /** The Auto-forge: what each tier takes to reach, from the first. */
  tiers?: TierConfig[];
  /** Made of the player's own materials. */
  makes: WareConfig[];
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Old tombs that the goblins live in, off the side of the mine. */
export interface LairConfig {
  name: string;
  /** In the mine. */
  door: { x: number; z: number; name: string; openSeconds: number };
  interior: {
    /** Where feet can go; the walls stand just outside. Rooms that touch are open to each other. */
    rooms: Rect[];
    entry: { x: number; z: number };
    exit: { x: number; z: number; name: string };
    /** Built in front of a seam of dark iron, which is one of the mine's nodes. */
    altar: Vec2;
    pillars: { x: number; z: number; broken?: boolean }[];
    /** What has come down: slides of earth and stone against a wall, and smaller wreckage. */
    rubble: { look: 'slide' | 'rocks' | 'bones'; x: number; z: number; r: number }[];
    /** Pairs of braziers, `side` meters either way from the middle. */
    braziers: { x: number; z: number; side: number }[];
    goblins: { id: string; pack: string; /** A plain goblin otherwise. */ type?: EnemyType; x: number; z: number; yaw: number }[];
    /** What they have dragged up against the way in. */
    barricade: { look: string; x: number; z: number; yaw: number }[];
    shaman: { id: string; pack: string; x: number; z: number; yaw: number };
  };
}

/** Goblins who have made themselves at home. */
export interface CampConfig {
  id: string;
  name: string;
  x: number;
  z: number;
  /** A pole of skulls, to say whose clearing it is. */
  totem?: { x: number; z: number; yaw: number };
  /** Decor trees are left out here, without disturbing the rest of the forest. */
  clearings: { x: number; z: number; r: number }[];
  fire: Vec2;
  /** Where somebody has been learning about powder. */
  crater?: { x: number; z: number; r: number };
  tents: { x: number; z: number; yaw: number; burnt?: boolean }[];
  /** A plain goblin unless it says otherwise. */
  goblins: { id: string; type?: EnemyType; x: number; z: number; yaw: number }[];
}

/** The mine beyond the ore camp. Its tunnels sit far off the forest's own map. */
export interface MineConfig {
  name: string;
  door: { x: number; z: number; name: string; openSeconds: number };
  interior: {
    rooms: Rect[];
    entry: { x: number; z: number };
    exit: { x: number; z: number; name: string };
    /** Timbers holding up the roof. */
    props: { x: number; z: number }[];
    /** What the spiders are saving for later. */
    cocoons: { x: number; z: number; r: number; stands?: boolean }[];
    nodes: { type: NodeType; x: number; z: number }[];
    /** `nest`: the job, in jobs.json, that puts an end to there being more of them. */
    spiders: { x: number; z: number; yaw: number; nest?: string }[];
    /** Between the upper mine and the lower. It is crossed from `near` to `far` and back, with a grappling hook. */
    chasm: Rect & { near: Vec2; far: Vec2; name: string; crossSeconds: number; lockedMessage: string };
    /** Behind the ogre. */
    foundryDoor: { x: number; z: number; name: string; openSeconds: number; lockedMessage: string; solid: Rect };
    /** In the mouth of a side tunnel, until a charge goes off beside it. */
    rockfall: { x: number; z: number; name: string; solid: Rect; lockedMessage: string; opened: string };
  };
}

export interface FoundryRoom extends Rect {
  name: string;
  /** How high its floor is at either end of it, or `along` which way it slopes. */
  y: [number, number];
  along?: 'x' | 'z';
}

/** The ancient foundry, under the mine: behind the ogre, and on the far side of the mage's gate. It lies far off the forest's own map. What is called lava here is molten metal to anybody who plays. */
export interface FoundryConfig {
  /** In the middle of a sentence, and on its own. */
  name: string;
  title: string;
  /** The inside of the doors behind the ogre, measured from the clearing. */
  door: { x: number; z: number; name: string };
  /** From anywhere in the clearing in the forest to the same place in the hall here. */
  shift: Vec2;
  /** In the order one walks them, each next to the one before. */
  rooms: FoundryRoom[];
  /** What holds up the roof of the hall. */
  columns: Vec2[];
  /** The pool of metal in the middle of the lowest floor, and how high the metal stands. */
  basin: { x: number; z: number; r: number; level: number };
  /** Carts of iron, and ember in the walls. They look along `yaw`, which for ember is out of the wall. */
  nodes: { type: NodeType; x: number; z: number; yaw: number }[];
  /** The train of wheels on the east wall, each turning the next: where their axles are, and how many teeth they have at half a meter across to each. */
  wheels: { z: number; y: number; teeth: number }[];
  /** The burning dead who still work there. */
  skeletons: { x: number; z: number; yaw: number }[];
  /** The master of the place, down on the lowest floor. */
  golem: { x: number; z: number; yaw: number; wakes: string; dies: string };
  /** What still runs. `way` is which way it goes. */
  machines: {
    /** In meters a second. */
    beltSpeed: number;
    /** A belt, and the press it feeds. */
    lines: { belt: Rect; way: [number, number]; press: Rect }[];
    /** In seconds: a round, the fall, and how long it lies there. It takes `hurts` of your health, and `crushes` of a skeleton's. */
    press: { every: number; falls: number; lies: number; hurts: number; crushes: number; staggerSeconds: number };
    furnaces: { burns: Rect; way: [number, number] }[];
    /** Takes `hurts` of your health. A skeleton lying dead in it gets up once, with `relights` of its health. */
    furnace: { every: number; warns: number; lasts: number; hurts: number; relights: number };
    /** `hurts` is how much of your health a full one takes a second. */
    channels: { at: (Rect & { way: [number, number] })[]; every: number; warns: number; lasts: number; hurts: number };
    floor: ForemansFloor;
    /** Each is said once, on first coming near. */
    says: Record<'line' | 'furnace' | 'channels' | 'relit' | 'jam', string>;
  };
}

export type StampPattern = 'lanes' | 'columns' | 'squares';
/**
 * The Foreman's own, which only runs while he fights: belts side by side from wall to wall, every other one the other way, with a
 * fire at either end, and a press over every part of them. Times are in seconds, and what `hurts` is a share of your health, a
 * second unless it is a press.
 */
export interface ForemansFloor {
  minX: number;
  maxX: number;
  minZ: number;
  lanes: number;
  /** How wide each belt is. */
  wide: number;
  /** How many presses there are along each. */
  columns: number;
  /** How much of each end is in the fire. */
  ends: number;
  endsHurt: number;
  /** The rest of his floor, which the metal comes up over so long `after` he starts. */
  flood: Rect & { after: number; hurts: number };
  /** Each lasts while he has more than `above` of his health. The belts change direction every so many seconds, if it `turns`. */
  phases: { above: number; every: number; patterns: StampPattern[]; plates?: boolean; turns?: number; says?: string }[];
  /** What is about to be stamped is lit for as long as it `warns`. */
  stamp: { warns: number; falls: number; lies: number; lifts: number; hurts: number; foremanShare: number; staggerSeconds: number };
  /** Every phase after the first begins with so many of them, close together. */
  burst: { after: number; count: number; every: number; warns: number };
  /** Hot iron that rides the belts, so far `apart` and a little to one side. */
  plates: { long: number; wide: number; apart: number; aside: number; hurts: number };
}

/** From fishing.json. Times are in seconds, distances in meters, and `[least, most]` where there are two. */
export interface FishingConfig {
  /** How near to the water you must be. */
  reach: number;
  /** How far out the float can land. */
  cast: number[];
  noRod: string;
  biteAfter: number[];
  /** How long there is to pull it in. */
  biteSeconds: number;
  /** What comes up in place of a trout, and how often before any skill. */
  poor: { item: Material; xp: number; chance: number };
  /** Where the fish are thickest. They are somewhere else every `moveSeconds`. */
  ripples: { count: number; moveSeconds: number; radius: number; biteAfter: number[] };
  rare: { item: Material; xp: number; chance: number; inRipples: number };
  catches: { item: Material | RelicId; xp: number; weight: number }[];
  /** A small chest, for those who know how. `finds` is how many different things are in one. */
  chest: { chance: number; xp: number; finds: number; holds: { item: ItemId; min: number; max: number; weight: number }[] };
  /** The lake in the foundry. */
  lava: { locked: string; catches: { item: Material; xp: number; weight: number }[] };
}

export interface SkillConfig {
  name: string;
  /** How to get better at it. */
  how: string;
  extraYield?: number[];
  /** Each of these levels makes it this much likelier that a swing counts twice. */
  luckySwing?: { levels: number[]; each: number };
  /** Each of these levels takes this share off the time it takes to pick something. */
  quickPick?: { levels: number[]; each: number };
  /** Each of these levels takes this share off the wait for a bite. */
  quickBite?: { levels: number[]; each: number };
  /** Each of these levels makes it this much likelier that two fish come up at once. */
  doubleCatch?: { levels: number[]; each: number };
  /** Each of these levels adds this much to the chance of the rare fish. */
  rareCatch?: { levels: number[]; each: number };
  /** From this level on, a small chest comes up now and then. */
  sunkenThings?: number;
  /** From this level on, lava can be fished. */
  lavaLine?: number;
  /** From this level on, a heartwood pine gives one more length. */
  cleanHeartwood?: number;
  /** Each of these levels makes it this much likelier that a tree, a rock or a plant gives twice as much. */
  richFind?: { levels: number[]; each: number };
  /** Each of these levels adds this share to the damage of the weapons it is about. */
  harderHits?: { levels: number[]; each: number };
  /** Each of these levels adds this much energy back for a kill with them. */
  secondWind?: { levels: number[]; each: number };
  /** Each of these levels makes it this much likelier to find an arrow whole. */
  wholeArrows?: { levels: number[]; each: number };
}

export interface SkillsConfig {
  /** All that has to be learned to reach each level, from the first. */
  xpForLevel: number[];
  /** How many times as much the first of a kind teaches. */
  skills: Record<SkillId, SkillConfig>;
}

export interface StructureConfig {
  id: string;
  structure: StructureKind;
  x: number;
  z: number;
  yaw?: number;
  name: string;
  /** Where to stand to make something here, and what to turn to: the anvil, or the bench. */
  work?: { stand: Vec2; face: Vec2 };
  /** What the mage wrote on the tag tied to it: what goes in, what comes out, and a word of advice. */
  tag?: { takes: string; makes: string; note: string };
  /** Cold until it has been fed this much for the first time. */
  build?: { does: string; /** Said once it is awake. */ woken: string; cost: Partial<Record<Material, number>> };
}

/** How he carries himself while he says something, and where you are looking (Shop.tsx). */
export type Saying = 'enter' | 'hire' | 'nail' | 'chat' | 'world' | 'why' | 'jar' | 'rack' | 'gate';

/** Something the mage says as a new game begins, and what you can say to it. `{name}` is the one you gave. */
export interface Line {
  beat: Saying;
  says: string;
  /** What you can say, and which line that leads to. None is the end of it. */
  replies: { say: string; to: string }[];
  /** He asks for your name instead, and this is the button under it. The line after that is `nail`. */
  button?: string;
}

/** What he has to say once you work there, and what you can ask him about it. */
export interface Talk {
  says: string;
  asks: { say: string; back: string }[];
}

export interface ZoneConfig {
  name: string;
  /** How a new game begins: you come in, and he talks to you. `first` is the line it begins with. */
  intro: { first: string; talk: Record<string, Line>; prompt: string };
  forest: Rect;
  /** The clearing the mage's gate opens on, and your camp in it, which is home: you heal, wake and make things there. Nothing comes in here that means any harm. */
  town: Rect & {
    name: string;
    /** The open ground between it and the forest. */
    pass: Rect;
    trees: { x: number; z: number; r: number }[];
    /** Where you wake, by the fire. */
    wake: Vec2 & { yaw: number };
    /** What can't be walked through, `of` the thing it belongs to. */
    solid: (Rect & { of?: string })[];
  };
  /** The mage's shop, where a new game begins. `solid` is what can't be walked through, `of` the thing it belongs to. */
  shop: {
    name: string;
    room: Rect;
    wake: Vec2 & { yaw: number };
    /** `says` is what he has to say, by how far you have got (story.ts). */
    mage: Vec2 & { yaw: number; name: string; says: Record<Stage, Talk>; /** What you say to be off. */ leave: string };
    /** The axe and the pickaxe he lends you hang here. `first` is what you hear at the gate without them. */
    rack: Vec2 & { yaw: number; name: string; taken: string; first: string };
    gate: Vec2 & { yaw: number; out: number };
    solid: (Rect & { of?: string })[];
  };
  /** Where his gate comes out in the clearing, which way it faces, and how far `out` in front of it you find yourself. */
  gate: { x: number; z: number; yaw: number; out: number; name: string; /** Said when it goes on to the foundry. */ opens: string; seconds: number; };
  /**
   * Where the jar with your camp in it is opened, how long that takes, and what is said once it is `up`. Until then the
   * clearing goes by what it was called `before`, and there are trees and wolves where the camp is to go. They are only ever there the once, and out of the way of the camera as you arrive.
   */
  jar: Vec2 & { name: string; seconds: number; before: string; trees: Vec2[]; wolves: Vec2[]; crowded: string; clear: string; up: string };
  structures: StructureConfig[];
  nodes: { type: NodeType; x: number; z: number }[];
  /** Ore out in the open, and what has moved in round it. Trees are left out here without disturbing the rest of the forest. */
  /** An old digging that the spiders have taken. `face` is the rock that was being cut, and `solid` what of it all can't be walked through. */
  spiderRocks: { x: number; z: number; r: number; face: { x: number; z: number; yaw: number }; spoil: { x: number; z: number; yaw: number }[]; solid: { x: number; z: number; r: number }[]; spiders: { x: number; z: number; yaw: number }[]; cocoons: { x: number; z: number; yaw: number }[] };
  packs: { id: string; wolves: { x: number; z: number }[] }[];
  /** He goes round and round his side of the chasm, slowly, and never near enough to it to notice somebody who has just come over. */
  ogre: { id: string; x: number; z: number; yaw: number; march: { speed: number; restSeconds: number; round: Vec2[] } };
  camp: { x: number; z: number; radius: number; name: string };
  /** Holds some of what the miners dug up. The goblin chief outside the mine carries its key. */
  strongbox: { x: number; z: number; yaw: number; name: string; openSeconds: number; lockedMessage: string; /** Said on opening it. */ found: string };
  /** What the raiders took from the miners without knowing what it was. A blast does `damage` to anything hostile, `hurts` to you, and to the ogre a share of all its health. */
  powder: { x: number; z: number; name: string; count: number; fuseSeconds: number; radius: number; damage: number; hurts: number; ogreShare: number; /** How much of `damage` one of the raiders' own does. */ raidersShare: number; staggerSeconds: number; /** Into a fight with the raiders, when they try one themselves. */ throwAfterSeconds: number; /** Said on taking it. */ found: string };
  /** What the scouts have drawn, lying in their camp. It is only ever looked at: nobody says what it means. */
  note: { x: number; z: number; name: string };
  /** What is found out from the goblins, and said then. */
  clues: Record<'unlit' | 'barred' | 'edge', string>;
  camps: CampConfig[];
  /** From lair.json. */
  lair: LairConfig;
  /** From mine.json. */
  mine: MineConfig;
  /** From foundry.json. */
  foundry: FoundryConfig;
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
    /** How many of the old pines have heartwood in them, how far north they begin, and how far apart they stand. */
    heartPines: { count: number; minZ: number; apart: number };
    clearings: { x: number; z: number; r: number }[];
  };
  fog: { cellSize: number; revealRadius: number };
}

/** What somebody says, and what you say to that. */
export interface Line {
  says: string;
  answer: string;
}

/** Something in the mine to be put right, once. */
export interface JobConfig {
  id: string;
  x: number;
  z: number;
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
  skills: SkillsConfig;
  zone: ZoneConfig;
  jobs: JobConfig[];
  fishing: FishingConfig;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A fresh, mutable copy of the tuning files. */
export function loadConfig(): GameConfig {
  return {
    abilities: clone(abilitiesJson) as AbilitiesConfig,
    player: clone(playerJson),
    fishing: clone(fishingJson) as FishingConfig,
    items: clone(itemsJson) as ItemsConfig,
    enemies: clone(enemiesJson) as EnemiesConfig,
    nodes: clone(nodesJson) as Record<NodeType, NodeConfig>,
    shops: clone(shopsJson) as Record<ShopId, ShopConfig>,
    skills: clone(skillsJson) as SkillsConfig,
    zone: clone({ ...zoneJson, lair: lairJson, mine: mineJson, foundry: foundryJson }) as unknown as ZoneConfig,
    jobs: clone(jobsJson) as JobConfig[],
  };
}
