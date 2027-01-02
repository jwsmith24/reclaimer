// The game core: owns all state, validates intents, runs a fixed 10 Hz tick,
// and emits events. It has no Three.js or DOM dependencies so it can move to
// a server later.
import { blowsFor, extraYield, levelOf, luckySwing, pickTier, pickTime, cooldownOf, potionShare, richFind, biteWait, findsChests, fishesLava, doubleCatch, rareCatch, harderHits, lockedBy, secondWind, SECOND_WIND, weaponSkill, wholeArrows } from './skills';
import { arrowsOf, bagAdd, bagCount, bagIsEmpty, bagRemove, bagSpaceFor, spaceFor, stackCap, stow } from './bag';
import { loadConfig, type AbilityConfig, type EnemySpecialConfig, type FoundryConfig, type GameConfig, type NodeConfig, type Rect } from './config';
import { createInitialState, GATES, inTheWay, NEVER } from './setup';
import { atHand, autoTarget, canFellOldTrees, fireLeft, forgeName, hasEnough, hasLens, hasStrongboxKey, isLootableBy, nearestInteraction, radiusOf, salvageOf, stockOf, totalArmor, treeGap } from './interact';
import type {
  AbilityId,
  BagEntity,
  BagSlot,
  BlowKind,
  Cast,
  DebugAction,
  DebugGearSet,
  EnemyEntity,
  Fight,
  Entity,
  GameEvent,
  GameState,
  Intent,
  Material,
  NodeEntity,
  PlayerEntity,
  KeyId, ShopId,
  SkillId,
  StructureEntity,
  Vec2,
  ZoneId,
  Far,
} from './types';
import { GREAT } from './story';
import { EQUIP_SLOTS, INGOTS, type IngotId, isFood, isGear, isMaterial, isPotion, isStored, isStory, SKILLS, STORED, SUPPLIES, type Stored, type EquipSlot, type FoodId, isUpgrade, type UpgradeId, type GearId, type ItemId, type StackPlace, type Wares } from './types';
import { makeSave, type Save } from './save';
import { roomAt } from './foundry';
import { beltAt, beltsAt, burningAt, channelAt, channelUnder, fightOf, furnaceAt, furnaceBy, gapTo, middleOf, pressAt, pressOver, stampAt, stampOf } from './machines';
import { dist, forward, isFacing, mulberry32, World, yawTo } from './world';

export const TICK_MS = 100;

export interface GameOptions {
  config?: GameConfig;
  /** Clock in milliseconds. Defaults to Date.now. */
  clock?: () => number;
  seed?: number;
}

/** Close enough: a last step rounds to a hair's breadth short. */
const ARRIVED = 0.01;
const PRESS = 'Press';
/** An arrow hits whoever is this close to where it was aimed (meters). */
const ARROW_WIDE = 0.9;
/** How long after a press of Tab the next one starts over from the nearest enemy. */
const TAB_FORGETS_MS = 2500;
/** How near an enemy that is after you has to be for Tab to find it wherever you face (meters). */
const TAB_BESIDE = 8;
/** An enemy going home that gets no closer for this long is stuck on something. */
const WEDGED_MS = 1500;
/** How fast an arrow flies, in meters per second. */
const ARROW_SPEED = 42;

const DEBUG_GEAR_SETS: Record<DebugGearSet, Omit<PlayerEntity['equipment'], 'neck' | 'ranged'>> = {
  // The best you can wear before the ogre falls.
  wolfhide: { mainHand: 'ironBlade', offHand: null, head: null, chest: 'wolfhideJerkin', back: null },
  iron: { mainHand: 'ironBlade', offHand: 'ironShield', head: 'ironHelmet', chest: 'ironArmor', back: null },
  ember: { mainHand: 'emberBlade', offHand: 'emberShield', head: 'emberHelmet', chest: 'emberArmor', back: 'emberwardCloak' },
};

const ENGAGED_STATES = new Set(['chase', 'attack', 'flee']);

/** Farther from where the hero can be than any lag explains (m). */
const STALE = 12;

/** How far into a swing the tool bites. The hero's animation is timed the same. */
export const BITES = 0.66;
/** How many goes a machine has at something. The hammer at the forge is quicker about it. */
const MAKING_BLOWS = 3;
const MAKES_BY: Record<ShopId, BlowKind> = { smelter: 'forge', forge: 'forge', stitcher: 'stitch', lathe: 'turn', flask: 'brew' };
/** How long it takes to feed a cold machine. */
const FEEDING_SECONDS = 2.2;
/** Of the trees and wolves where the camp is to go. */
const isInTheWay = (e: Entity) => e.id.startsWith('jar-');

/** What the blows landed on a decor tree are counted under. */
export const treeKey = (index: number) => `tree-${index}`;
/** After a meal, before there is any use in the same again. */
const FULL_SECONDS = 60;
export class Game {
  readonly cfg: GameConfig;
  readonly world: World;
  state: GameState;
  private events: GameEvent[] = [];
  private readonly clock: () => number;
  private readonly rand: () => number;
  private bagSeq = 0;
  /** Who has been targeted in this run of presses of Tab, and when the last was. */
  private tabbed = { at: 0, had: new Set<string>() };
  private lastRidgeNoticeAt = 0;
  /** Arrows in the air. */
  private loosed: { landsAt: number; from: EnemyEntity; at: Vec2; damage: number; name: string }[] = [];
  private shots: { landsAt: number; from: PlayerEntity; to: EnemyEntity; damage: number; ability: AbilityId; skill: SkillId | null }[] = [];

  constructor(opts: GameOptions = {}) {
    this.cfg = opts.config ?? loadConfig();
    this.clock = opts.clock ?? Date.now;
    this.rand = mulberry32(opts.seed ?? 42);
    this.world = new World(this.cfg.zone, this.cfg.jobs);
    this.state = this.newState();
    this.clearSites();
    this.exploreAround(this.player(this.state.playerId)!.pos);
  }

  /** From the very beginning: nothing in hand, and the camp still in its jar. Without this everything is as it is once that is behind you. */
  begin() {
    Object.assign(this.state.flags, { tools: false, campUp: false, cooked: false, taught: false });
    this.settle();
  }

  /** What is there to be used, by whether the tools have been taken and the jar opened. */
  private settle() {
    const { entities, flags } = this.state;
    for (const { id } of this.cfg.zone.structures) (entities[id] as StructureEntity).packed = !flags.campUp;
    (entities.rack as StructureEntity).spent = flags.tools;
    for (const e of inTheWay(this.cfg)) {
      if (flags.campUp) delete entities[e.id];
      else entities[e.id] ??= e;
    }
    this.world.wild = !flags.campUp;
    (entities.jar as StructureEntity).spent = flags.campUp || !this.hasRoom();
    this.clearSites();
  }

  /** Whether the trees are down and the wolves dead where the camp goes. */
  private hasRoom() {
    return inTheWay(this.cfg).every(({ id }) => {
      const e = this.entity(id);
      return e?.type === 'node' ? !!e.readyAt : e?.type !== 'enemy' || e.state === 'dead';
    });
  }

  /** One fewer in the way. */
  private makeRoom() {
    this.settle();
    if (this.hasRoom()) this.emit({ type: 'notice', message: this.cfg.zone.jar.clear, tone: 'good' });
  }

  /** Nothing gets in the way before it is there. */
  private clearSites() {
    const gone = inTheWay(this.cfg).filter(({ id }) => !this.state.entities[id]).map((e) => e.id);
    this.world.missing = new Set(gone.concat(Object.values(this.state.entities).flatMap((e) => (e.type === 'structure' && (e.packed || (e.structure === 'rockfall' && e.spent)) ? [e.id] : []))));
  }

  /** Who there was as this tick began. */
  private players: PlayerEntity[] = [];
  private foes: EnemyEntity[] = [];

  private newState() {
    return createInitialState(this.cfg, this.clock());
  }

  // ------------------------------------------------------------------------
  // Public API

  get now() {
    return this.state.now;
  }

  /** Run one fixed tick at the current clock time. */
  tick() {
    const now = this.clock();
    const dt = Math.min(0.25, Math.max(0, (now - this.state.now) / 1000)) || TICK_MS / 1000;
    this.state.now = now;
    this.state.tick++;
    // Every enemy asks after these, every tick, and there is a lot else in the world to look through.
    const all = Object.values(this.state.entities);
    this.players = all.filter((e) => e.type === 'player');
    this.foes = all.filter((e) => e.type === 'enemy');

    for (const e of Object.values(this.state.entities)) {
      if (e.type === 'player') this.updatePlayer(e, dt);
    }
    const me = this.players[0];
    if (me && !this.state.flags.edge && me.upgrades.includes('lantern') && dist(me.pos, this.cfg.zone.mine.interior.chasm.near) < 5) this.notice('edge');
    const landed = this.shots.filter((s) => now >= s.landsAt);
    this.shots = this.shots.filter((s) => now < s.landsAt);
    for (const s of landed) {
      if (s.to.state !== 'dead' && s.to.state !== 'reset') s.to.arrowsIn++;
      const ab = this.cfg.abilities.abilities[s.ability];
      this.slow(s.to, ab);
      this.damageEnemy(s.from, s.to, s.damage, ab.name, false, s.skill);
    }
    const down = this.loosed.filter((s) => now >= s.landsAt);
    this.loosed = this.loosed.filter((s) => now < s.landsAt);
    for (const s of down) {
      const p = this.player(this.state.playerId)!;
      if (p.hp > 0 && dist(p.pos, s.at) <= ARROW_WIDE) this.damagePlayer(s.from, p, s.damage, s.name);
      else this.emit({ type: 'missed', sourceId: s.from.id, targetId: p.id, text: 'Avoided!' });
    }
    this.burnFuses();
    for (const e of Object.values(this.state.entities)) {
      if (e.type === 'enemy') this.updateEnemy(e, dt);
      else if (e.type === 'node' && e.readyAt && now >= e.readyAt) e.readyAt = 0;
    }
    for (const [i, readyAt] of Object.entries(this.state.felledTrees)) {
      if (now >= readyAt) delete this.state.felledTrees[Number(i)];
    }
    this.runFoundry(dt);
    this.runSmelter(now);
  }

  /** Validate and apply one intent from a client. */
  handle(intent: Intent) {
    this.state.now = Math.max(this.state.now, this.clock());
    const p = this.player(intent.entityId);
    if (!p) return;
    switch (intent.type) {
      case 'move':
        return this.move(p, intent.pos, intent.yaw, !!intent.sprint);
      case 'target':
        return this.setTarget(p, intent.targetId);
      case 'tabTarget':
        return this.tabTarget(p);
      case 'cast':
        return this.castAbility(p, intent.ability);
      case 'setCharge':
        return this.setCharge(p);
      case 'swapWeapon':
        return this.swapWeapon(p);
      case 'interact':
        if (intent.treeIndex !== undefined) return this.chopTree(p, intent.treeIndex);
        return this.interact(p, intent.targetId, !!intent.lootAll);
      case 'takeLoot':
        this.takeLoot(p, intent.sourceId, intent.item);
        return;
      case 'equip':
        return this.equip(p, intent.bagIndex);
      case 'unequip':
        return this.unequip(p, intent.slot);
      case 'craft':
        return this.craft(p, intent.item);
      case 'setName':
        return this.setName(p, intent.name);
      case 'cancel':
        if (p.cast) this.cancelCast(p, null);
        return;
      case 'deposit':
        return this.deposit(p);
      case 'eat':
        return this.eat(p, intent.bagIndex);
      case 'moveStack':
        return this.moveStack(p, intent.from, intent.to, intent.count);
      case 'withdraw':
        return this.withdraw(p, intent.item, intent.count);
      case 'order':
        return this.order(p, intent.shop, intent.output);
      case 'smelt':
        return this.smelt(p, intent.output, intent.count);
      case 'collect':
        return this.collect(p);
      case 'upgrade':
        return this.upgradeForge(p);
      case 'build':
        return this.startBuilding(p, intent.structureId);
      case 'travel':
        return this.travel(p, intent.to);
      case 'salvage':
        return this.salvage(p, intent.shop, intent.bagIndex, intent.item);
      case 'debug':
        return this.debug(p, intent.action);
    }
  }

  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  snapshot(): GameState {
    return structuredClone(this.state);
  }

  save(): Save {
    return makeSave(this.state);
  }

  /** Starts over from saved progress. Time has gone on meanwhile. */
  load(from: Save) {
    const save = structuredClone(from);
    this.shots = [];
    this.loosed = [];
    this.throwAt = 0;
    const state = (this.state = this.newState());
    const p = this.player(state.playerId)!;
    const { now, map } = state;
    // Another device's clock may be ahead of this one, which would leave everything waiting for it.
    const ahead = Math.max(0, save.savedAt - now);
    const at = (t: number) => t - ahead;

    Object.assign(state.flags, save.flags);
    this.settle();
    state.startedAt = now - save.playedMs;
    state.stash = { ...save.stash };
    state.jobs = [...save.jobs];
    state.smelter = { ...save.smelter, nextAt: at(save.smelter.nextAt) };
    state.forgeTier = save.forgeTier;
    this.nameForge();
    state.waymark = save.waymark;
    state.stats = { ...save.stats };

    for (const e of Object.values(state.entities)) {
      if (e.type === 'node' && save.nodes[e.id]) e.readyAt = at(save.nodes[e.id]);
      const dead = e.type === 'enemy' && save.dead[e.id];
      if (dead) Object.assign(e, { state: 'dead', hp: 0, pos: { ...dead.pos }, respawnAt: dead.respawnAt && at(dead.respawnAt), loot: dead.loot, lootOwnerId: p.id });
      if (e.type === 'structure' && ((e.structure === 'strongbox' && save.flags.strongboxOpened) || (e.structure === 'note' && save.flags.scoutNote) || (e.structure === 'powder' && save.flags.powderTaken) || (e.structure === 'rockfall' && save.flags.tunnelOpen) || state.jobs.includes(e.id))) e.spent = true;
      if (e.type === 'structure' && e.unbuilt && save.built.includes(e.id)) e.unbuilt = false;
    }
    for (const [i, t] of Object.entries(save.trees)) if (this.world.trees[Number(i)]) state.felledTrees[Number(i)] = at(t);
    if (save.explored.length === map.explored.length) map.explored = Array.from(save.explored, (c) => (c === '1' ? 1 : 0));
    this.settle();
    const ridge = map.hexes.find((h) => h.id === 'ridge');
    if (ridge && save.flags.ogreDefeated) ridge.status = 'teaser';

    this.bagSeq = 0;
    for (const { id, pos, items, droppedAt } of save.packs) {
      this.bagSeq = Math.max(this.bagSeq, Number(id.slice('bag-'.length)));
      state.entities[id] = { id, type: 'bag', name: 'Your Dropped Pack', pos, items, droppedAt, ownerId: p.id };
    }

    const { hero } = save;
    this.setName(p, hero.name);
    Object.assign(p, {
      bag: hero.bag,
      equipment: { ...hero.equipment },
      quiver: hero.quiver,
      upgrades: [...hero.upgrades],
      xp: { ...hero.xp },
      made: [...hero.made],
      deaths: hero.deaths,
      cooldowns: Object.fromEntries(Object.entries(hero.cooldowns).map(([id, t]) => [id, at(t)])),
    });
    if (hero.meal) this.startMeal(p, hero.meal.item, hero.meal.msLeft);
    p.hp = Math.min(p.maxHp, hero.hp);

    // Underground you start again at the way in, since what lives there may have come back around you.
    const below = this.world.below(hero.pos);
    if (below === 'lair') this.enterLair(p);
    else if (below === 'mine') this.enterMine(p);
    else {
      const at = this.world.canWalk(hero.pos) ? hero : { pos: this.cfg.zone.town.wake, yaw: this.cfg.zone.town.wake.yaw };
      this.placePlayer(p, at.pos, at.yaw);
      this.emit({ type: 'travelled', entityId: p.id });
    }
    this.exploreAround(p.pos);
    // Putting everything back is not news. Only where the hero now stands is.
    this.events = this.events.filter((e) => e.type === 'correction' || e.type === 'travelled');
  }

  // ------------------------------------------------------------------------
  // Helpers

  player(id: string): PlayerEntity | undefined {
    const e = this.state.entities[id];
    return e && e.type === 'player' ? e : undefined;
  }

  private entity(id: string | null): Entity | undefined {
    return id ? this.state.entities[id] : undefined;
  }

  private emit(e: GameEvent) {
    this.events.push(e);
  }

  private error(p: PlayerEntity, message: string) {
    this.emit({ type: 'error', entityId: p.id, message });
  }

  private randInt(min: number, max: number) {
    return min + Math.floor(this.rand() * (max - min + 1));
  }

  private variance(v: number) {
    const k = this.cfg.player.weaponDamageVariance;
    return v * (1 - k + this.rand() * 2 * k);
  }

  private slowFactor(auras: { id: string; magnitude: number }[]) {
    return auras.reduce((f, a) => (a.id === 'slow' ? f * (1 - a.magnitude) : f), 1);
  }

  private radiusOf(e: Entity): number {
    return radiusOf(e, this.cfg);
  }

  /** Edge-to-edge distance between two entities. */
  private gap(a: Entity, b: Entity) {
    return dist(a.pos, b.pos) - this.radiusOf(a) - this.radiusOf(b);
  }

  isEngaged(p: PlayerEntity): boolean {
    return Object.values(this.state.entities).some(
      (e) => e.type === 'enemy' && e.targetId === p.id && ENGAGED_STATES.has(e.state),
    );
  }

  private weaponDamage(p: PlayerEntity, slot: EquipSlot = 'mainHand') {
    const w = p.equipment[slot];
    const damage = w ? (this.cfg.items.gear[w].damage ?? this.cfg.items.unarmedDamage) : this.cfg.items.unarmedDamage;
    const skill = weaponSkill(p, slot);
    return skill ? damage * harderHits(p, skill, this.cfg) : damage;
  }

  // ------------------------------------------------------------------------
  // Equipment

  /** Equips the gear in a bag slot, swapping whatever was in that equipment slot into the bag. */
  private equip(p: PlayerEntity, bagIndex: number) {
    const s = p.bag[bagIndex];
    if (s?.item === 'arrow') return this.fillQuiver(p, bagIndex);
    if (!s || !isGear(s.item)) return;
    if (p.cast) return this.error(p, 'You are busy');
    const slot = this.cfg.items.gear[s.item].slot;
    const old = p.equipment[slot];
    p.equipment[slot] = s.item;
    p.bag[bagIndex] = old ? { item: old, count: 1 } : null;
    this.emit({ type: 'equipped', entityId: p.id, slot, item: s.item });
  }

  private fillQuiver(p: PlayerEntity, bagIndex: number) {
    const { count } = p.bag[bagIndex]!;
    p.bag[bagIndex] = null;
    stow(p, 'arrow', count, this.cfg.player.stackSize);
  }

  private unequip(p: PlayerEntity, slot: EquipSlot | 'quiver') {
    if (slot === 'quiver') {
      const out = bagAdd(p.bag, 'arrow', p.quiver, this.cfg.player.stackSize);
      p.quiver -= out;
      return p.quiver ? this.error(p, 'Bag full') : undefined;
    }
    const g = p.equipment[slot];
    if (!g) return;
    if (p.cast) return this.error(p, 'You are busy');
    if (!bagAdd(p.bag, g, 1, this.cfg.player.stackSize)) return this.error(p, 'Bag full');
    p.equipment[slot] = null;
    this.emit({ type: 'equipped', entityId: p.id, slot, item: null });
  }

  /** Puts new gear in an empty equipment slot, else the bag. False if neither has room. */
  private giveGear(p: PlayerEntity, g: GearId): 'equipped' | 'bag' | false {
    const slot = this.cfg.items.gear[g].slot;
    if (!p.equipment[slot]) {
      p.equipment[slot] = g;
      this.emit({ type: 'equipped', entityId: p.id, slot, item: g });
      return 'equipped';
    }
    if (!bagAdd(p.bag, g, 1, this.cfg.player.stackSize)) return false;
    this.emit({ type: 'itemAdded', entityId: p.id, item: g, count: 1 });
    return 'bag';
  }

  private eat(p: PlayerEntity, bagIndex: number) {
    const item = p.bag[bagIndex]?.item;
    if (!item || !isFood(item)) return;
    if (p.cast) return this.error(p, 'You are busy');
    if (this.isEngaged(p)) return this.error(p, "You can't eat in combat");
    const { name, health, energyPerSecond, seconds } = this.cfg.items.food[item];
    // Another one starts the time over, so one straight after the last would be wasted.
    const fed = p.auras.find((a) => a.id === 'fed' && a.meal?.item === item);
    if (fed && fed.expiresAt - this.state.now > (seconds - FULL_SECONDS) * 1000) return this.error(p, 'You are still well fed');
    bagRemove(p.bag, item, 1);
    const hp = p.hp;
    const before = p.maxHp;
    this.startMeal(p, item, seconds * 1000);
    // The new health comes full, but eating again is not a way to heal.
    p.hp = Math.min(p.maxHp, hp + Math.max(0, p.maxHp - before));
    this.emit({ type: 'ate', entityId: p.id, item });
    this.emit({ type: 'notice', message: `${name}: +${health} health, +${energyPerSecond} energy per second and faster healing for ${Math.round(seconds / 60)} minutes.`, tone: 'good' });
  }

  private startMeal(p: PlayerEntity, item: FoodId, ms: number) {
    const { health, energyPerSecond, restMultiplier } = this.cfg.items.food[item];
    this.endMeal(p);
    p.maxHp += health;
    p.auras.push({ id: 'fed', name: 'Well Fed', magnitude: 0, meal: { item, health, energyPerSecond, restMultiplier }, expiresAt: this.state.now + ms });
  }

  private endMeal(p: PlayerEntity) {
    const fed = p.auras.find((a) => a.id === 'fed');
    if (!fed) return;
    p.maxHp -= fed.meal?.health ?? 0;
    p.hp = Math.min(p.hp, p.maxHp);
    p.auras = p.auras.filter((a) => a !== fed);
  }

  private craft(p: PlayerEntity, item: ItemId) {
    const r = this.cfg.items.campfireRecipes.find((x) => x.output === item);
    if (!r) return;
    if (!this.near(p, 'campfire')) return this.error(p, 'You need to be at the campfire');
    if (!this.make(p, item, r.count, r.cost)) return;
    this.state.flags.cooked = true;
    this.emit({ type: 'cooked' });
  }

  /** The bag as it would be, and what the chest would owe, if this were made. Says why not if it can't be. */
  private canMake(p: PlayerEntity, output: Wares, count: number, input: Partial<Record<Material, number>>, takes: KeyId[] = []) {
    const cost = Object.entries(input) as [Material, number][];
    const refuse = (why: string) => void this.error(p, why);
    if (hasEnough(p, output)) return refuse('You already have one');
    if (cost.some(([m, n]) => stockOf(this.state, p, m) < n)) return refuse('Not enough materials');
    if (takes.some((k) => !p.bag.some((s) => s?.item === k))) return refuse('Something is missing');
    // Taken from the bag first, which may be what makes room for the result.
    const bag = p.bag.map((s) => s && { ...s });
    const owed = cost.map(([m, n]) => [m, n - bagRemove(bag, m, n)] as const);
    for (const k of takes) bagRemove(bag, k, 1);
    if (!this.roomFor(p, bag, output, count)) return refuse('Bag full');
    return { bag, owed };
  }

  /** Whether it can be worn at once, or there is space for it in this bag. */
  private roomFor(p: PlayerEntity, bag: PlayerEntity['bag'], output: Wares, count: number) {
    if (isUpgrade(output) || (isGear(output) && !p.equipment[this.cfg.items.gear[output].slot])) return true;
    return spaceFor({ bag, quiver: p.quiver }, output as ItemId, this.cfg.player.stackSize) >= count;
  }

  /** Makes something of what is in the bag and the stash, and puts it on or away. */
  private make(p: PlayerEntity, output: Wares, count: number, input: Partial<Record<Material, number>>, takes: KeyId[] = []): boolean {
    const plan = this.canMake(p, output, count, input, takes);
    if (!plan) return false;
    p.bag = plan.bag;
    for (const [m, n] of plan.owed) this.state.stash[m] -= n;
    this.hand(p, output, count);
    return true;
  }

  /** An upgrade is on for good, with whatever room it adds. */
  private fit(p: PlayerEntity, what: UpgradeId) {
    if (p.upgrades.includes(what)) return;
    p.upgrades.push(what);
    for (let k = 0; k < this.cfg.items.upgrades[what].bagSlots; k++) p.bag.push(null);
  }

  /** Gives the player something there is known to be room for. */
  private hand(p: PlayerEntity, what: Wares, count: number) {
    if (isUpgrade(what)) {
      const { name, bagSlots, ready } = this.cfg.items.upgrades[what];
      if (p.upgrades.includes(what)) return;
      this.fit(p, what);
      this.emit({ type: 'notice', message: ready ?? `${name} added. +${bagSlots} bag slots.`, tone: 'good' });
    } else if (isGear(what)) {
      const { name } = this.cfg.items.gear[what];
      const worn = `${name} equipped.`;
      this.emit({ type: 'notice', message: this.giveGear(p, what) === 'equipped' ? worn : `${name} is in your bag. Click it to equip.`, tone: 'good' });
    } else {
      stow(p, what, count, this.cfg.player.stackSize);
      this.emit({ type: 'itemAdded', entityId: p.id, item: what, count });
    }
  }

  // ------------------------------------------------------------------------
  // Player

  private updatePlayer(p: PlayerEntity, dt: number) {
    const now = this.state.now;
    const pc = this.cfg.player;
    const fed = p.auras.find((a) => a.id === 'fed');
    if (fed && fed.expiresAt <= now) {
      this.endMeal(p);
      this.emit({ type: 'notice', message: 'Your meal has worn off.', tone: 'info' });
    }
    p.auras = p.auras.filter((a) => a.expiresAt > now);
    // In a fight energy comes back quickly, to keep blows coming. Between fights you take your time, unless you have eaten.
    const engaged = this.isEngaged(p);
    const resting = !engaged && now - p.lastCombatAt >= pc.healthRegenDelaySeconds * 1000;
    const meal = p.auras.find((a) => a.id === 'fed')?.meal;
    const recovery = meal?.restMultiplier ?? 1;
    const energyRegen = (resting ? pc.restingEnergyRegenPerSecond * recovery : pc.energyRegenPerSecond) + (meal?.energyPerSecond ?? 0);
    p.energy = Math.min(p.maxEnergy, p.energy + energyRegen * dt);
    // Sprinting drains energy while actually moving; at zero it stops.
    if (p.sprinting && now - p.lastMoveAt < 250) {
      p.energy -= pc.sprintEnergyPerSecond * dt;
      if (p.energy <= 0) {
        p.energy = 0;
        p.sprinting = false;
      }
    }

    if (resting && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * pc.healthRegenPercentPerSecond * recovery * dt);
    }
    if (((this.world.inCamp(p.pos) && this.state.flags.campUp) || this.world.inShop(p.pos)) && !engaged) {
      p.hp = p.maxHp;
      p.energy = p.maxEnergy;
    }

    // Taken off, or lost with everything else.
    if (!p.equipment.ranged) p.wielding = 'blade';
    if (p.cast) this.updateCast(p);

    // Auto-attack while in melee range and facing a live hostile target. Not with the bow out: changing over is up to the player.
    const t = this.entity(p.targetId);
    const busy = p.wielding === 'bow' || p.cast?.kind === 'gather' || p.cast?.kind === 'channel';
    if (t && t.type === 'enemy' && t.state !== 'dead' && !busy && now >= p.swingReadyAt) {
      if (
        this.gap(p, t) <= pc.meleeRange &&
        isFacing(p.pos, p.yaw, t.pos, this.cfg.abilities.facingConeDegrees)
      ) {
        p.swingReadyAt = now + pc.swingIntervalSeconds * 1000;
        const dmg = Math.round(this.variance(this.weaponDamage(p) * pc.autoAttackMultiplier));
        this.damageEnemy(p, t, dmg, null, true, weaponSkill(p, 'mainHand'));
      }
    }

    this.exploreAround(p.pos);

    const { ridge } = this.cfg.zone;
    if (dist(p.pos, ridge) < 8 && now - this.lastRidgeNoticeAt > 10000) {
      this.lastRidgeNoticeAt = now;
      this.emit({
        type: 'notice',
        message: this.state.flags.ogreDefeated
          ? ridge.message
          : 'Rocks block the path.',
        tone: 'info',
      });
    }
  }

  private move(p: PlayerEntity, pos: Vec2, yaw: number, sprint: boolean) {
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z) || !Number.isFinite(yaw)) return;
    const now = this.state.now;
    const pc = this.cfg.player;
    const wasSprinting = p.sprinting;
    // Sprint starts only on a fresh request (a new double-tap), so running out
    // of energy doesn't stutter-restart it as soon as a little regenerates.
    if (!sprint) p.sprinting = false;
    else if (!p.sprintWanted && p.energy >= pc.sprintMinEnergy) p.sprinting = true;
    p.sprintWanted = sprint;
    const elapsed = Math.max(0.05, (now - p.lastMoveAt) / 1000);
    const speedMult = wasSprinting || p.sprinting ? pc.sprintMultiplier : 1;
    const maxDist = pc.runSpeed * speedMult * this.slowFactor(p.auras) * elapsed * 1.5 + 0.75;
    let target = pos;
    const d = dist(p.pos, pos);
    // Sent before hearing of having been put somewhere else entirely. Following it would drag the hero off the spot.
    if (d > maxDist + STALE) return this.emit({ type: 'correction', entityId: p.id, pos: { ...p.pos }, yaw: p.yaw });
    if (d > maxDist) {
      const f = maxDist / d;
      target = { x: p.pos.x + (pos.x - p.pos.x) * f, z: p.pos.z + (pos.z - p.pos.z) * f };
    }
    const resolved = this.world.resolve(target, pc.radius);
    const moved = dist(p.pos, resolved) > 0.02;
    p.pos = resolved;
    p.yaw = yaw;
    p.lastMoveAt = now;
    if (dist(resolved, pos) > 0.3) {
      this.emit({ type: 'correction', entityId: p.id, pos: { ...resolved }, yaw });
    }
    const casting = p.cast?.kind === 'cast' && this.cfg.abilities.abilities[p.cast.ability as AbilityId];
    if (moved && p.cast && !(casting && casting.castWhileMoving)) this.cancelCast(p, 'Interrupted');
  }

  private setName(p: PlayerEntity, raw: string) {
    // Control and invisible formatting characters go; runs of spaces collapse.
    const clean = raw.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
    const name = Array.from(clean).slice(0, this.cfg.player.nameMaxLength).join('').trim();
    if (name) p.name = name;
  }

  private setTarget(p: PlayerEntity, targetId: string | null) {
    if (targetId === null) {
      p.targetId = null;
      return;
    }
    const t = this.entity(targetId);
    if (!t || t.id === p.id) return;
    if (t.type === 'enemy' && t.state === 'dead') return;
    p.targetId = targetId;
  }

  /** The nearest enemy first, then the next nearest with each press. After a pause, or once all have had their turn, it is the nearest again. */
  private tabTarget(p: PlayerEntity) {
    const { now } = this.state;
    const near = Object.values(this.state.entities)
      .filter(
        (e): e is EnemyEntity =>
          e.type === 'enemy' &&
          e.state !== 'dead' &&
          dist(e.pos, p.pos) <= 40 &&
          // Whatever is at you from the side counts too, or a press would go past it to something far off.
          (isFacing(p.pos, p.yaw, e.pos, this.cfg.abilities.facingConeDegrees) || (e.targetId === p.id && dist(e.pos, p.pos) <= TAB_BESIDE)),
      )
      .sort((a, b) => dist(a.pos, p.pos) - dist(b.pos, p.pos));
    if (!near.length) {
      this.error(p, 'No enemies in front of you');
      return;
    }
    if (now - this.tabbed.at > TAB_FORGETS_MS) this.tabbed.had.clear();
    // A press is for somebody else than the one there is.
    if (p.targetId) this.tabbed.had.add(p.targetId);
    let next = near.find((e) => !this.tabbed.had.has(e.id));
    if (!next) {
      this.tabbed.had.clear();
      next = near.find((e) => e.id !== p.targetId) ?? near[0];
    }
    this.tabbed.had.add(next.id);
    this.tabbed.at = now;
    p.targetId = next.id;
  }

  // ------------------------------------------------------------------------
  // Abilities and casts

  private castAbility(p: PlayerEntity, id: AbilityId) {
    const now = this.state.now;
    const ab = this.cfg.abilities.abilities[id];
    if (!ab || !atHand(p, id, this.cfg)) return;
    const locked = lockedBy(p, id, this.cfg);
    if (locked) return this.error(p, `${ab.name} takes ${this.cfg.skills.skills[locked.skill].name} level ${locked.level}`);
    if (p.cast) return this.error(p, 'Another action is in progress');
    if ((!ab.offGcd && now < p.gcdUntil) || (now < (p.cooldowns[id] ?? 0) && !this.wayBack(p, id))) return this.error(p, 'Ability is not ready yet');
    if (ab.needsTarget) {
      let t = this.entity(p.targetId);
      if (!t || t.type !== 'enemy' || t.state === 'dead') {
        const auto = autoTarget(this.state.entities, this.cfg, p.pos, p.yaw, ab.range ?? this.cfg.player.meleeRange);
        if (!auto) return this.error(p, 'No target selected');
        p.targetId = auto.id;
        t = auto;
      }
      if (this.gap(p, t) > (ab.range ?? this.cfg.player.meleeRange)) return this.error(p, 'Out of range');
      if (!isFacing(p.pos, p.yaw, t.pos, this.cfg.abilities.facingConeDegrees))
        return this.error(p, 'You are not facing your target');
      // Refuse up front rather than burn the cooldown on a cast it cannot stop.
      if (ab.interrupts && t.cast && !t.cast.interruptible)
        return this.error(p, `${t.cast.name} can't be interrupted. Get clear!`);
      if (ab.arrowCost && !this.world.clearShot(p.pos, t.pos)) return this.error(p, 'There is no clear shot');
    }
    if (p.energy < ab.energyCost) return this.error(p, 'Not enough energy');
    if (ab.uses && !bagCount(p.bag, ab.uses)) return this.error(p, 'You have none left. Make some at the shop');
    if (ab.arrowCost && arrowsOf(p) < ab.arrowCost) return this.error(p, 'You are out of arrows');
    if (id === 'waystone' && this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (id === 'waystone' && this.world.inCamp(p.pos) && !this.state.waymark) return this.error(p, 'You are already home');
    if (ab.healPercent && p.hp >= p.maxHp) return this.error(p, 'You are already at full health');
    if (ab.energyPercent && p.energy >= p.maxEnergy) return this.error(p, 'You are already at full energy');
    if (ab.uses) bagRemove(p.bag, ab.uses, 1);

    if (!ab.offGcd) {
      p.gcdUntil = now + this.cfg.abilities.gcd * 1000;
      p.gcdStartedAt = now;
    }
    // The waystone only needs a rest once it has taken you somewhere.
    if (ab.cooldown && id !== 'waystone') p.cooldowns[id] = now + cooldownOf(id, this.cfg) * 1000;
    // One potion at a time, whichever it is.
    if (isPotion(id)) p.cooldowns.healthPotion = p.cooldowns.energyPotion = p.cooldowns[id];

    if (ab.castTime <= 0) {
      p.energy -= ab.energyCost;
      this.applyAbility(p, id);
      return;
    }
    p.cast = {
      kind: ab.channel ? 'channel' : 'cast',
      name: ab.name,
      ability: id,
      startedAt: now,
      endsAt: now + ab.castTime * 1000,
      targetId: ab.needsTarget ? p.targetId : p.id,
      ...(ab.channel ? { nextTickAt: now + 1000 } : {}),
    };
  }

  private applyAbility(p: PlayerEntity, id: AbilityId) {
    const ab = this.cfg.abilities.abilities[id];
    if (ab.healPercent) return this.healPlayer(p, Math.round((isPotion(id) ? potionShare(p, this.cfg) : ab.healPercent) * p.maxHp), ab.name);
    if (ab.energyPercent) {
      const amount = Math.min(potionShare(p, this.cfg) * p.maxEnergy, p.maxEnergy - p.energy);
      p.energy += amount;
      return this.emit({ type: 'energized', targetId: p.id, amount, ability: ab.name });
    }
    const t = this.entity(p.targetId);
    if (!t || t.type !== 'enemy') return;
    const dmg = Math.round(this.variance(this.weaponDamage(p, ab.weaponSlot) * (ab.weaponMultiplier ?? 0)));
    if (ab.arrowCost) {
      // Spares in the bag top the quiver up as it is used.
      p.quiver -= ab.arrowCost - bagRemove(p.bag, 'arrow', ab.arrowCost);
      const flightMs = Math.round((dist(p.pos, t.pos) / ARROW_SPEED) * 1000);
      this.shots.push({ landsAt: this.state.now + flightMs, from: p, to: t, damage: dmg, ability: id, skill: weaponSkill(p, 'ranged') });
      this.emit({ type: 'shot', sourceId: p.id, targetId: t.id, flightMs });
      return;
    }
    this.slow(t, ab);
    if (ab.interrupts && t.cast?.interruptible) this.interruptEnemy(p, t);
    if (dmg > 0) this.damageEnemy(p, t, dmg, ab.name, false, weaponSkill(p, 'mainHand'));
  }

  private slow(t: EnemyEntity, { slow, slowDuration }: AbilityConfig) {
    if (!slow || !slowDuration || t.state === 'reset' || t.state === 'dead') return;
    t.auras = t.auras.filter((a) => a.id !== 'slow');
    t.auras.push({ id: 'slow', name: 'Slowed', magnitude: slow, expiresAt: this.state.now + slowDuration * 1000 });
  }

  private swapWeapon(p: PlayerEntity) {
    if (!p.equipment.ranged) return;
    if (p.cast) return this.error(p, 'You are busy');
    p.wielding = p.wielding === 'bow' ? 'blade' : 'bow';
    this.emit({ type: 'swapped', entityId: p.id, to: p.wielding });
  }

  /** Whether the waystone would take you back out, which it does however lately it brought you here. */
  private wayBack(p: PlayerEntity, id: AbilityId) {
    return id === 'waystone' && !!this.state.waymark && this.world.inCamp(p.pos);
  }

  /** Home, by the gate, and from there back to where it was used. */
  private useWaystone(p: PlayerEntity) {
    const { state } = this;
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    const isHome = this.world.inCamp(p.pos);
    const back = isHome ? state.waymark : null;
    if (back) {
      state.waymark = null;
      this.placePlayer(p, back.pos, back.yaw);
    } else {
      if (isHome) return;
      state.waymark = { pos: { ...p.pos }, yaw: p.yaw };
      p.cooldowns.waystone = state.now + (this.cfg.abilities.abilities.waystone.cooldown ?? 0) * 1000;
      const { wake } = this.cfg.zone.town;
      this.placePlayer(p, wake, wake.yaw);
    }
    this.emit({ type: 'travelled', entityId: p.id });
    this.emit({ type: 'waystone', entityId: p.id, home: !back });
  }

  private healPlayer(p: PlayerEntity, amount: number, ability: string) {
    const healed = Math.min(amount, p.maxHp - p.hp);
    p.hp += healed;
    this.emit({ type: 'healed', targetId: p.id, amount: healed, ability });
  }

  /** Breaks an enemy's cast and leaves it reeling for a moment. */
  private interruptEnemy(p: PlayerEntity, t: EnemyEntity) {
    const c = t.cast!;
    const now = this.state.now;
    const ec = this.cfg.enemies.types[t.enemyType];
    const sp = ec.specials?.find((s) => s.id === c.ability);
    t.cast = null;
    t.staggeredUntil = now + (sp?.staggerSeconds ?? 0) * 1000;
    this.delaySpecials(t, t.staggeredUntil);
    this.emit({ type: 'interrupted', sourceId: p.id, targetId: t.id, name: c.name });
  }

  /** Holds every special back until a breather after `from`, so they never chain. */
  private delaySpecials(e: EnemyEntity, from: number) {
    const ec = this.cfg.enemies.types[e.enemyType];
    const earliest = from + (ec.specialGapSeconds ?? 0) * 1000;
    for (const s of ec.specials ?? []) e.nextSpecialAt[s.id] = Math.max(e.nextSpecialAt[s.id] ?? 0, earliest);
  }

  private updateCast(p: PlayerEntity) {
    const c = p.cast!;
    const now = this.state.now;
    if (c.fishing) return this.waitForBite(p, c);
    if (c.kind === 'gather') {
      if (c.blows) {
        const period = this.cfg.player.swingSeconds * 1000;
        while (c.blows.landed < c.blows.total && now >= c.startedAt + (c.blows.landed + BITES) * period) this.landBlow(p, c);
      }
      if (now >= c.endsAt) {
        p.cast = null;
        const s = this.entity(c.targetId);
        if (c.making) return this.finishMaking(p, c.targetId as ShopId, c.making);
        if (s?.type === 'structure' && s.unbuilt) return this.finishBuilding(p, s);
        if (c.treeIndex !== undefined) this.finishChop(p, c.treeIndex);
        else if (s?.type === 'structure') this.finishOpening(p, s, c.to);
        else this.finishGather(p, c.targetId);
      }
      return;
    }
    if (c.ability === 'bandage') {
      const ab = this.cfg.abilities.abilities.bandage;
      const ticks = Math.round(ab.castTime);
      while (c.nextTickAt !== undefined && now >= c.nextTickAt && c.nextTickAt <= c.endsAt) {
        this.healPlayer(p, Math.round(((ab.healPercent ?? 0) * p.maxHp) / ticks), ab.name);
        c.nextTickAt += 1000;
      }
      if (now >= c.endsAt) p.cast = null;
      return;
    }
    if (c.ability === 'waystone') {
      if (now < c.endsAt) return;
      p.cast = null;
      return this.useWaystone(p);
    }
    if (now >= c.endsAt && c.ability) {
      p.cast = null;
      const id = c.ability as AbilityId;
      const ab = this.cfg.abilities.abilities[id];
      const t = this.entity(c.targetId);
      if (!t || t.type !== 'enemy' || t.state === 'dead') return this.error(p, 'Your target is gone');
      if (this.gap(p, t) > (ab.range ?? this.cfg.player.meleeRange)) return this.error(p, 'Out of range');
      if (!isFacing(p.pos, p.yaw, t.pos, this.cfg.abilities.facingConeDegrees))
        return this.error(p, 'You are not facing your target');
      if (ab.arrowCost && !this.world.clearShot(p.pos, t.pos)) return this.error(p, 'There is no clear shot');
      if (p.energy < ab.energyCost) return this.error(p, 'Not enough energy');
      p.energy -= ab.energyCost;
      p.targetId = t.id;
      this.applyAbility(p, id);
    }
  }

  private cancelCast(p: PlayerEntity, reason: string | null) {
    const c = p.cast;
    if (!c) return;
    p.cast = null;
    if (reason) this.error(p, c.kind === 'gather' && !c.making ? `${reason}: work stopped` : `${reason}: ${c.name}`);
  }

  // ------------------------------------------------------------------------
  // Damage and death

  /** `skill` is what it teaches if it kills. */
  /** What the dark does for a thing that lives in it, against somebody who has brought no light. */
  private darkFor(e: EnemyEntity, p: PlayerEntity | undefined) {
    if (!p || p.upgrades.includes('lantern') || !this.world.below(p.pos)) return undefined;
    return this.cfg.enemies.types[e.enemyType].inTheDark;
  }

  private damageEnemy(src: PlayerEntity, t: EnemyEntity, amount: number, ability: string | null, auto: boolean, skill: SkillId | null) {
    const now = this.state.now;
    if (t.state === 'dead') return;
    if (t.state === 'reset') {
      this.emit({ type: 'missed', sourceId: src.id, targetId: t.id, text: 'Evade' });
      return;
    }
    const { blockChance } = this.cfg.enemies.types[t.enemyType];
    const guarding = (t.state === 'chase' || t.state === 'attack') && !t.cast && now >= t.staggeredUntil && isFacing(t.pos, t.yaw, src.pos, 120);
    if (blockChance && guarding && ability !== 'Debug' && this.rand() < blockChance) {
      src.lastCombatAt = now;
      this.emit({ type: 'blocked', sourceId: src.id, targetId: t.id });
      return;
    }
    const dark = this.darkFor(t, src);
    if (dark && ability !== 'Debug') amount = Math.max(1, Math.round(amount * dark.feels));
    amount = Math.min(amount, t.hp);
    t.hp -= amount;
    src.lastCombatAt = now;
    if (auto) this.state.stats.autoAttackDamage += amount;
    else this.state.stats.abilityDamage += amount;
    this.emit({ type: 'damageDealt', sourceId: src.id, targetId: t.id, amount, ability, auto });
    if (t.state === 'idle') this.aggro(t, src.id);
    if (t.hp <= 0) {
      this.killEnemy(t, src);
      if (skill) this.learnFromKill(src, t, skill);
      return;
    }

    const ec = this.cfg.enemies.types[t.enemyType];
    if (ec.fleeAtHealthPercent && !t.fledOnce && t.hp / t.maxHp < ec.fleeAtHealthPercent) {
      // Crossing the threshold always howls; only some wolves also bolt.
      t.fledOnce = true;
      if (this.rand() < (ec.fleeChance ?? 1)) {
        t.state = 'flee';
        t.cast = null;
        t.fleeUntil = now + (ec.fleeSeconds ?? 3) * 1000;
      }
      this.emit({ type: 'howl', entityId: t.id });
      // The howl pulls the nearest idle packmate.
      const helper = Object.values(this.state.entities)
        .filter(
          (e): e is EnemyEntity =>
            e.type === 'enemy' &&
            e.enemyType === t.enemyType &&
            e.id !== t.id &&
            e.state === 'idle' &&
            dist(e.pos, t.pos) <= (ec.howlRadius ?? 15),
        )
        .sort((a, b) => dist(a.pos, t.pos) - dist(b.pos, t.pos))[0];
      if (helper) this.aggro(helper, src.id);
    }
  }

  private damagePlayer(src: EnemyEntity, p: PlayerEntity, amount: number, ability: string | null) {
    const shield = p.equipment.offHand;
    const onShield = (shield && this.cfg.items.gear[shield].blockChance) || 0;
    if (onShield && this.rand() < onShield) {
      p.lastCombatAt = this.state.now;
      this.emit({ type: 'blocked', sourceId: src.id, targetId: p.id });
      return;
    }
    amount *= this.darkFor(src, p)?.damage ?? 1;
    const kind = this.cfg.enemies.types[src.enemyType];
    if (kind.fire || kind.specials?.some((x) => x.fire && x.name === ability)) amount *= fireLeft(p.equipment, this.cfg);
    amount = Math.max(1, Math.round(amount * this.cfg.enemies.damageMultiplier * (1 - totalArmor(p.equipment, this.cfg))));
    p.hp -= amount;
    p.lastCombatAt = this.state.now;
    this.emit({ type: 'damageDealt', sourceId: src.id, targetId: p.id, amount, ability, auto: !ability });
    if (p.cast && (p.cast.kind === 'gather' || p.cast.kind === 'channel')) this.cancelCast(p, 'Interrupted');
    if (p.hp <= 0) this.killPlayer(p);
  }

  private learnFromKill(p: PlayerEntity, t: EnemyEntity, skill: SkillId) {
    // An arrow can land after whoever shot it has died.
    const amount = p.hp > 0 ? Math.min(secondWind(p, skill, this.cfg), p.maxEnergy - p.energy) : 0;
    if (amount > 0) {
      p.energy += amount;
      this.emit({ type: 'energized', targetId: p.id, amount, ability: SECOND_WIND });
    }
    this.learn(p, skill, this.cfg.enemies.types[t.enemyType].xp);
  }

  private killEnemy(t: EnemyEntity, killer: PlayerEntity) {
    const ec = this.cfg.enemies.types[t.enemyType];
    t.hp = 0;
    t.state = 'dead';
    t.cast = null;
    t.auras = [];
    t.targetId = null;
    t.moving = false;
    t.respawnAt = ec.respawnSeconds === null || this.sentAway(t) ? null : this.state.now + ec.respawnSeconds * 1000;
    this.state.stats.enemiesKilled++;
    this.emit({ type: 'died', entityId: t.id });
    this.dropLoot(t, killer);
    if (isInTheWay(t)) this.makeRoom();
    if (killer.targetId === t.id) killer.targetId = null;
    if (t.enemyType === 'ogre') this.onOgreDefeated();
    if (t.enemyType === 'magmaGolem') this.emit({ type: 'notice', message: this.cfg.zone.foundry.golem.dies, tone: 'good' });
  }

  /** Rolls each loot entry, and each arrow in the body, independently and leaves the drops on the corpse for the killer. */
  private dropLoot(t: EnemyEntity, killer: PlayerEntity) {
    t.loot = [];
    const { carries, loot } = this.cfg.enemies.types[t.enemyType];
    // Left behind, it is there again the next time.
    if (carries && !hasEnough(killer, carries) && this.state.forgeTier < GREAT) t.loot.push({ item: carries, count: 1 });
    for (const l of loot ?? []) {
      // The first two are for learning what wolves are good for.
      if (this.rand() < l.chance || (isInTheWay(t) && l.item !== 'herb')) t.loot.push({ item: l.item, count: this.randInt(l.min, l.max) });
    }
    const chance = wholeArrows(killer, this.cfg);
    const whole = Array.from({ length: t.arrowsIn }, () => this.rand()).filter((r) => r < chance).length;
    if (whole) t.loot.push({ item: 'arrow', count: whole });
    t.arrowsIn = 0;
    t.lootOwnerId = t.loot.length ? killer.id : null;
  }

  private isLootable(e: Entity, p: PlayerEntity): e is EnemyEntity {
    return isLootableBy(e, p.id);
  }

  /**
   * Gathers every lootable corpse near the player (the clicked one first). Opens
   * one loot window over all of them, or with `lootAll`, takes everything at once.
   */
  private openLoot(p: PlayerEntity, corpse: EnemyEntity, lootAll: boolean) {
    const sources = Object.values(this.state.entities)
      .filter(
        (e): e is EnemyEntity =>
          e.id !== corpse.id && this.isLootable(e, p) && dist(e.pos, p.pos) <= this.cfg.player.areaLootRadius,
      )
      .sort((a, b) => dist(a.pos, p.pos) - dist(b.pos, p.pos));
    sources.unshift(corpse);
    if (lootAll) {
      for (const s of sources) {
        for (const l of [...s.loot]) {
          if (!this.takeLoot(p, s.id, l.item, true)) {
            return this.error(p, 'Bag full');
          }
        }
      }
      return;
    }
    this.emit({
      type: 'openPanel',
      entityId: p.id,
      panel: 'loot',
      structureId: corpse.id,
      sourceIds: sources.map((s) => s.id),
    });
  }

  /** Moves one item stack from a corpse into the bag. Returns false if the bag could not take all of it. */
  private takeLoot(p: PlayerEntity, sourceId: string, item: ItemId, quiet = false): boolean {
    const corpse = this.entity(sourceId);
    if (!corpse || !this.isLootable(corpse, p)) {
      this.error(p, 'There is nothing to loot');
      return true;
    }
    const reach = Math.max(this.cfg.player.areaLootRadius, this.cfg.player.interactRange) + 1;
    if (dist(corpse.pos, p.pos) > reach) {
      this.error(p, 'Too far away');
      return true;
    }
    const slot = corpse.loot.find((s) => s.item === item);
    if (!slot) return true;
    const added = stow(p, item, slot.count, this.cfg.player.stackSize);
    if (added) this.emit({ type: 'itemAdded', entityId: p.id, item, count: added });
    const found = added && Object.hasOwn(this.cfg.items.keys, item) && this.cfg.items.keys[item as KeyId].found;
    if (found) this.emit({ type: 'notice', message: found, tone: 'good' });
    slot.count -= added;
    corpse.loot = corpse.loot.filter((s) => s.count > 0);
    if (slot.count > 0) {
      if (!quiet) this.error(p, 'Bag full');
      return false;
    }
    return true;
  }

  private onOgreDefeated() {
    if (this.state.flags.ogreDefeated) return;
    this.openRidge();
    this.emit({ type: 'notice', message: 'The ogre is dead.', tone: 'good' });
    this.emit({ type: 'notice', message: this.cfg.zone.gate.opens, tone: 'good' });
  }

  /** The way to the ridge and its mine is clear. */
  private openRidge() {
    this.state.flags.ogreDefeated = true;
    // The mage can reach further once nothing that size is in the way.
    this.state.flags.foundryOpen = true;
    const ridge = this.state.map.hexes.find((h) => h.id === 'ridge');
    if (ridge) ridge.status = 'teaser';
  }

  /** When each machine last got each of them, by the round it was on. */
  private caught = new Map<string, number | string>();
  private told = new Set<string>();
  /** Skeletons a furnace has got up again since they last came back by themselves. */
  private relit = new Set<string>();

  private tellOnce(what: keyof FoundryConfig['machines']['says']) {
    if (this.told.has(what)) return;
    this.told.add(what);
    this.emit({ type: 'notice', message: this.cfg.zone.foundry.machines.says[what], tone: 'warn' });
  }

  /** The belts, the presses, the furnaces and the channels, for whoever is among them. */
  private runFoundry(dt: number) {
    const p = this.players[0];
    if (!p || this.world.zoneAt(p.pos) !== 'foundry') return;
    const { machines: m, shift: to } = this.cfg.zone.foundry;
    const { now } = this.state;
    const fight = this.runFight();
    const from = (pos: Vec2) => ({ x: pos.x - to.x, z: pos.z - to.z });
    const firstOf = (key: string, every: number) => {
      const round = Math.floor(now / 1000 / every);
      if (this.caught.get(key) === round) return false;
      this.caught.set(key, round);
      return true;
    };
    const down = pressAt(now, m.press) === 1;
    const blasting = (i: number) => i >= 0 && furnaceAt(now, i, m.furnace).blasting;

    const heard = (where: Rect) => {
      const at = middleOf(where);
      const pos = { x: at.x + to.x, z: at.z + to.z };
      return dist(pos, p.pos) < 32 && pos;
    };
    m.lines.forEach((l, i) => {
      const at = down && heard(l.press);
      if (at && firstOf(`press ${i}`, m.press.every)) this.emit({ type: 'machine', what: 'press', at });
    });
    m.furnaces.forEach((f, i) => {
      const at = blasting(i) && heard(f.burns);
      if (at && firstOf(`furnace ${i}`, m.furnace.every)) this.emit({ type: 'machine', what: 'furnace', at });
    });

    const stamp = fight && stampAt(now, m, fight);
    const stamps = (at: Vec2) => !!stamp && stamp.down === 1 && stamp.cells.some((c) => gapTo(at, stampOf(c, m.floor)) === 0);
    if (stamp?.down === 1 && this.caught.get('stamp') !== stamp.round) {
      this.caught.set('stamp', stamp.round);
      // One noise does for all of them, from the nearest.
      const nearest = stamp.cells.map((c) => middleOf(stampOf(c, m.floor))).sort((a, b) => dist(a, from(p.pos)) - dist(b, from(p.pos)))[0];
      this.emit({ type: 'machine', what: 'press', at: { x: nearest.x + to.x, z: nearest.z + to.z } });
      const foreman = this.state.entities['magma-golem'] as EnemyEntity;
      if (stamps(from(foreman.pos))) {
        foreman.cast = null;
        this.damageEnemy(p, foreman, Math.round(foreman.maxHp * m.floor.stamp.foremanShare), PRESS, false, null);
        foreman.staggeredUntil = now + m.floor.stamp.staggerSeconds * 1000;
        this.delaySpecials(foreman, foreman.staggeredUntil);
        this.tellOnce('jam');
      }
      if (p.hp > 0 && stamps(from(p.pos)) && this.burn(p, m.floor.stamp.hurts, PRESS)) return;
    }

    for (const e of this.foes) {
      // The Foreman is too heavy for a belt to move.
      if (e.enemyType !== 'flamingSkeleton') continue;
      const at = from(e.pos);
      if (e.state === 'dead') {
        // One that has been robbed has nothing left to burn.
        if (!e.loot.length || !blasting(furnaceBy(at, m)) || this.relit.has(e.id)) continue;
        Object.assign(e, { state: 'idle', hp: Math.round(e.maxHp * m.furnace.relights), loot: [], lootOwnerId: null, respawnAt: null });
        this.aggro(e, p.id);
        // It only works the once.
        this.relit.add(e.id);
        this.tellOnce('relit');
        continue;
      }
      if (e.state !== 'chase' && e.state !== 'attack') continue;
      this.carry(e, beltAt(at, now, m, fight), dt);
      const press = down ? pressOver(at, m) : -1;
      if (press < 0 || !firstOf(`press ${press} ${e.id}`, m.press.every)) continue;
      e.cast = null;
      this.damageEnemy(p, e, Math.round(e.maxHp * m.press.crushes), PRESS, false, null);
      if ((e.state as EnemyEntity['state']) === 'dead') continue;
      e.staggeredUntil = now + m.press.staggerSeconds * 1000;
      this.delaySpecials(e, e.staggeredUntil);
    }

    const at = from(p.pos);
    if (p.hp <= 0 || this.world.isSafe(p.pos)) return;
    const near = (where: Rect, by: number) => gapTo(at, where) < by && !this.world.storeysApart(p.pos, { x: middleOf(where).x + to.x, z: middleOf(where).z + to.z });
    if (m.lines.some((l) => near(l.belt, 5))) this.tellOnce('line');
    if (m.furnaces.some((f) => near(f.burns, 5))) this.tellOnce('furnace');
    if (m.channels.at.some((c) => near(c, 5))) this.tellOnce('channels');
    this.carry(p, beltAt(at, now, m, fight), dt);
    const press = down ? pressOver(at, m) : -1;
    if (press >= 0 && firstOf(`press ${press} ${p.id}`, m.press.every) && this.burn(p, m.press.hurts, PRESS)) return;
    const furnace = furnaceBy(at, m);
    if (blasting(furnace) && firstOf(`furnace ${furnace} ${p.id}`, m.furnace.every) && this.burn(p, m.furnace.hurts, 'Furnace')) return;
    const channel = channelUnder(at, m);
    const burning = channel >= 0 && channelAt(now, channel, m.channels) === 1 ? m.channels.hurts : burningAt(at, now, m, fight);
    if (!burning) return;
    p.hp -= p.maxHp * burning * this.cfg.enemies.damageMultiplier * fireLeft(p.equipment, this.cfg) * dt;
    p.lastCombatAt = now;
    if (p.hp <= 0) this.killPlayer(p);
  }

  /** He won't leave it, nor be shot at from anywhere else. */
  private onHisFloor(at: Vec2) {
    const { rooms, shift } = this.cfg.zone.foundry;
    return this.world.zoneAt(at) === 'foundry' && rooms[roomAt({ x: at.x - shift.x, z: at.z - shift.z }, rooms)].name === 'floor';
  }

  /** Moves the Foreman's fight on to its next phase as he weakens. */
  private runFight(): Fight | null {
    const fight = fightOf(this.state);
    if (!fight) return null;
    const foreman = this.state.entities['magma-golem'] as EnemyEntity;
    const { machines: m } = this.cfg.zone.foundry;
    const next = fight.phase + 1;
    if (next >= m.floor.phases.length || foreman.hp / foreman.maxHp > m.floor.phases[fight.phase].above) return fight;
    const { now } = this.state;
    foreman.fight = { since: fight.since, phase: next, at: now, run: beltsAt(now, m, fight).run };
    this.emit({ type: 'notice', message: m.floor.phases[next].says!, tone: 'warn' });
    return foreman.fight;
  }

  /** Armor is no help against what a foundry does, though what wards off fire is, unless it is a press. Whether it was the end of you. */
  private burn(p: PlayerEntity, share: number, what: string): boolean {
    const amount = Math.round(p.maxHp * share * this.cfg.enemies.damageMultiplier * (what === PRESS ? 1 : fireLeft(p.equipment, this.cfg)));
    p.hp -= amount;
    p.lastCombatAt = this.state.now;
    this.emit({ type: 'damageDealt', sourceId: p.id, targetId: p.id, amount, ability: what, auto: false });
    if (p.cast) this.cancelCast(p, 'Interrupted');
    if (p.hp > 0) return false;
    this.killPlayer(p);
    return true;
  }

  private carry(e: PlayerEntity | EnemyEntity, belt: Vec2 | null, dt: number) {
    if (belt) e.pos = this.world.resolve({ x: e.pos.x + belt.x * dt, z: e.pos.z + belt.z * dt }, this.radiusOf(e));
  }

  private killPlayer(p: PlayerEntity) {
    const now = this.state.now;
    const deathPos = { ...p.pos };
    this.emit({ type: 'died', entityId: p.id });

    // Everything you carry drops, equipped gear included. Only what the story hangs on stays with you.
    // Before there is a camp nothing drops at all: bare hands are no good against the wolves that did it.
    const { campUp } = this.state.flags;
    const items = campUp ? p.bag.filter((s): s is BagSlot => !!s && !isStory(s.item)).map((s) => ({ ...s })) : [];
    for (const slot of campUp ? EQUIP_SLOTS : []) {
      const g = p.equipment[slot];
      if (g) items.push({ item: g, count: 1 });
      p.equipment[slot] = null;
    }
    if (campUp && p.quiver) items.push({ item: 'arrow', count: p.quiver });
    if (campUp) p.quiver = 0;
    if (items.length) {
      const bag: BagEntity = {
        id: `bag-${++this.bagSeq}`,
        type: 'bag',
        name: 'Your Dropped Pack',
        pos: deathPos,
        items,
        droppedAt: now,
        ownerId: p.id,
      };
      this.state.entities[bag.id] = bag;
    }

    if (campUp) p.bag = p.bag.map((s) => (s && isStory(s.item) ? s : null));
    this.endMeal(p);
    p.hp = p.maxHp;
    p.energy = p.maxEnergy;
    p.cast = null;
    p.targetId = null;
    p.auras = [];
    p.sprinting = false;
    p.deaths++;
    this.state.waymark = null;
    // Without a camp there is nowhere to wake but where you set out from.
    const { wake } = campUp ? this.cfg.zone.town : this.cfg.zone.shop;
    const where = campUp ? 'You died and woke at your camp' : 'You died and woke in the artificer’s shop';
    this.placePlayer(p, wake, wake.yaw);
    this.emit({
      type: 'notice',
      message: items.length
        ? `${where}. Your bag and gear are where you died. Look for the red cross on your map.`
        : `${where}.`,
      tone: 'warn',
    });
    this.shakeOffEnemies(p);
  }

  /** Just in front of one end of the gate, facing away from it. */
  private atGate(end: Far) {
    const { shop, gate } = this.cfg.zone;
    const { yaw, out } = end === 'shop' ? shop.gate : gate;
    const { pos } = this.entity(GATES[end])!;
    const f = forward(yaw);
    return { pos: { x: pos.x + f.x * out, z: pos.z + f.z * out }, yaw };
  }

  /** Moves the player somewhere else at once, and tells the client to follow. */
  private placePlayer(p: PlayerEntity, pos: Vec2, yaw: number) {
    p.pos = this.world.resolve(pos, this.cfg.player.radius);
    p.yaw = yaw;
    p.lastMoveAt = this.state.now;
    this.emit({ type: 'correction', entityId: p.id, pos: { ...p.pos }, yaw });
  }

  /** Sends every enemy that is after the player back to its post. */
  private shakeOffEnemies(p: PlayerEntity) {
    for (const e of Object.values(this.state.entities)) {
      if (e.type === 'enemy' && e.targetId === p.id && e.state !== 'dead') this.resetEnemy(e);
    }
  }

  // ------------------------------------------------------------------------
  // Enemy AI: Idle -> Aggro -> Chase -> Attack -> Reset

  private aggro(e: EnemyEntity, targetId: string) {
    const now = this.state.now;
    const ec = this.cfg.enemies.types[e.enemyType];
    e.state = 'chase';
    e.targetId = targetId;
    e.wanderTarget = null;
    e.swingReadyAt = now + 600;
    e.staggeredUntil = 0;
    for (const s of ec.specials ?? []) e.nextSpecialAt[s.id] = now + s.firstAfterSeconds * 1000;
    if (ec.riseSeconds) e.staggeredUntil = now + ec.riseSeconds * 1000;
    if (e.enemyType === 'magmaGolem') {
      e.fight = { since: now, phase: 0, at: now, run: 0 };
      this.emit({ type: 'notice', message: this.cfg.zone.foundry.golem.wakes, tone: 'warn' });
    }
    if (e.packId === 'raiders' && !this.throwAt) this.throwAt = now + this.cfg.zone.powder.throwAfterSeconds * 1000;
    if (!ec.packAggro) return;
    for (const o of Object.values(this.state.entities)) {
      if (o.type === 'enemy' && o.packId === e.packId && o.state === 'idle') this.aggro(o, targetId);
    }
  }

  private resetEnemy(e: EnemyEntity) {
    e.state = 'reset';
    delete e.fight;
    e.targetId = null;
    e.cast = null;
    e.auras = [];
    e.hp = e.maxHp;
    e.arrowsIn = 0;
    e.fledOnce = false;
    e.homing = null;
  }

  private updateEnemy(e: EnemyEntity, dt: number) {
    const now = this.state.now;
    const ec = this.cfg.enemies.types[e.enemyType];
    e.moving = false;

    if (e.state === 'dead') {
      // Nobody comes back to where somebody is camping.
      if (e.respawnAt !== null && now >= e.respawnAt) {
        e.state = 'idle';
        e.hp = e.maxHp;
        e.pos = { ...e.spawn };
        e.yaw = e.spawnYaw;
        e.fledOnce = false;
        e.respawnAt = null;
        this.relit.delete(e.id);
        e.nextWanderAt = now + 3000;
        e.loot = [];
        e.lootOwnerId = null;
      }
      return;
    }
    e.auras = e.auras.filter((a) => a.expiresAt > now);
    const speed = ec.speed * this.slowFactor(e.auras);

    if (e.state === 'idle') {
      for (const p of this.players) {
        // Not through a wall, under the ground.
        if (dist(p.pos, e.pos) <= ec.aggroRadius * (this.darkFor(e, p)?.notices ?? 1) && !this.world.isSafe(p.pos) && this.world.clearShot(e.pos, p.pos) && !this.world.storeysApart(e.pos, p.pos)) {
          this.aggro(e, p.id);
          return;
        }
      }
      if (e.id === this.cfg.zone.ogre.id) return this.march(e, dt);
      if (ec.wanderRadius > 0) {
        if (now >= e.nextWanderAt) {
          // Somewhere worth the walk: a step or two and a halt looks like a stutter.
          for (let i = 0; i < 5; i++) {
            const a = this.rand() * Math.PI * 2;
            const r = Math.sqrt(this.rand()) * ec.wanderRadius;
            e.wanderTarget = { x: e.spawn.x + Math.sin(a) * r, z: e.spawn.z + Math.cos(a) * r };
            if (dist(e.pos, e.wanderTarget) > ec.wanderRadius * 0.8) break;
          }
          e.nextWanderAt = now + 4000 + this.rand() * 6000;
        }
        if (e.wanderTarget) {
          if (!this.stepToward(e, e.wanderTarget, speed * 0.25, dt, 0.2)) e.wanderTarget = null;
        }
      }
      return;
    }

    if (e.state === 'reset') {
      // It can't be fought on the way, so nothing may keep it from getting there: it goes straight through what it can't get round.
      const gap = dist(e.pos, e.spawn);
      e.homing ??= { gap, at: now, stuck: false };
      if (gap < e.homing.gap - 0.2) Object.assign(e.homing, { gap, at: now });
      if (now - e.homing.at > WEDGED_MS) e.homing.stuck = true;
      this.stepToward(e, e.spawn, Math.max(speed, ec.speed) * 1.5, dt, 0.3, e.homing.stuck);
      if (dist(e.pos, e.spawn) <= 0.3 + ARRIVED) {
        e.homing = null;
        e.state = 'idle';
        e.yaw = e.spawnYaw;
        e.nextWanderAt = now + 2000;
      }
      return;
    }

    // chase / attack / flee need a live target outside camp, within leash.
    const p = this.entity(e.targetId);
    if (!p || p.type !== 'player' || this.world.isSafe(p.pos) || dist(e.pos, e.spawn) > ec.leashDistance || (e.fight && !this.onHisFloor(p.pos))) {
      this.resetEnemy(e);
      return;
    }

    if (e.state === 'flee') {
      if (now >= e.fleeUntil) {
        e.state = 'chase';
      } else {
        const away = yawTo(p.pos, e.pos);
        const f = forward(away);
        this.stepToward(e, { x: e.pos.x + f.x * 10, z: e.pos.z + f.z * 10 }, speed * (ec.fleeSpeedMultiplier ?? 1), dt, 0);
        return;
      }
    }

    if (now < e.staggeredUntil) return;

    if (e.cast) {
      const ability = e.cast.ability;
      const sp = ec.specials?.find((s) => s.id === ability);
      if (sp?.arrowSpeed) e.yaw = yawTo(e.pos, p.pos);
      if (now >= e.cast.endsAt && sp) {
        e.cast = null;
        this.delaySpecials(e, now);
        if (sp.arrowSpeed) return this.loose(e, p, sp);
        const inRange = this.gap(e, p) <= sp.range;
        const inFront = isFacing(e.pos, e.yaw, p.pos, sp.coneDegrees);
        if (inRange && inFront) {
          const base = (ec.damageMin + ec.damageMax) / 2;
          this.damagePlayer(e, p, base * sp.damageMultiplier, sp.name);
        } else {
          this.emit({ type: 'missed', sourceId: e.id, targetId: p.id, text: 'Avoided!' });
        }
        e.swingReadyAt = Math.max(e.swingReadyAt, now + 800);
      }
      return; // stand still and keep facing locked while winding up
    }

    const gap = this.gap(e, p);
    const sees = this.world.clearShot(e.pos, p.pos);
    // Of the specials that are due, the one that has waited longest goes first.
    const sp = (ec.specials ?? [])
      .filter((s) => now >= (e.nextSpecialAt[s.id] ?? 0) && gap <= s.startRange && (!s.arrowSpeed || sees))
      .sort((a, b) => (e.nextSpecialAt[a.id] ?? 0) - (e.nextSpecialAt[b.id] ?? 0))[0];
    if (sp) {
      e.yaw = yawTo(e.pos, p.pos);
      e.cast = {
        kind: 'cast',
        name: sp.name,
        ability: sp.id,
        interruptible: sp.interruptible,
        startedAt: now,
        endsAt: now + sp.castSeconds * 1000,
        targetId: p.id,
      };
      e.nextSpecialAt[sp.id] = now + sp.intervalSeconds * 1000;
      this.emit({ type: 'castStarted', entityId: e.id, name: sp.name, interruptible: sp.interruptible });
      return;
    }

    if (ec.keepsOff && sees && gap > ec.attackRange && gap <= ec.keepsOff) {
      e.state = 'attack';
      e.yaw = yawTo(e.pos, p.pos);
      return;
    }
    if (gap > ec.attackRange) {
      e.state = 'chase';
      this.stepToward(e, p.pos, speed * (this.darkFor(e, p)?.speed ?? 1), dt, this.radiusOf(e) + this.radiusOf(p) + ec.attackRange * 0.7);
      return;
    }
    e.state = 'attack';
    e.yaw = yawTo(e.pos, p.pos);
    if (now >= e.swingReadyAt) {
      e.swingReadyAt = now + ec.swingIntervalSeconds * 1000;
      this.damagePlayer(e, p, this.randInt(ec.damageMin, ec.damageMax), null);
    }
  }

  /** Lets an arrow go at where somebody is standing. They have as long as it flies to be somewhere else. */
  private loose(e: EnemyEntity, p: PlayerEntity, sp: EnemySpecialConfig) {
    const ec = this.cfg.enemies.types[e.enemyType];
    const at = { ...p.pos };
    const flightMs = Math.round((dist(e.pos, at) / sp.arrowSpeed!) * 1000);
    this.loosed.push({ landsAt: this.state.now + flightMs, from: e, at, damage: ((ec.damageMin + ec.damageMax) / 2) * sp.damageMultiplier, name: sp.name });
    this.emit({ type: 'shot', sourceId: e.id, targetId: p.id, flightMs, at });
  }

  /** Move toward a point; returns false once within `stopDist`. Enemies never come into camp, nor pass through things unless `through`. */
  /** Which corner of his round the ogre is making for. */
  private corner = 0;

  private march(e: EnemyEntity, dt: number) {
    const { speed, restSeconds, round } = this.cfg.zone.ogre.march;
    if (this.state.now < e.nextWanderAt) return;
    if (this.stepToward(e, round[this.corner], speed * this.slowFactor(e.auras), dt, 0.3)) return;
    this.corner = (this.corner + 1) % round.length;
    e.nextWanderAt = this.state.now + restSeconds * 1000;
  }

  private stepToward(e: EnemyEntity, to: Vec2, speed: number, dt: number, stopDist: number, through = false): boolean {
    const d = dist(e.pos, to);
    if (d <= stopDist + ARRIVED) return false;
    const step = Math.min(speed * dt, d - stopDist);
    const yaw = yawTo(e.pos, through ? to : this.world.wayTo(e.pos, to));
    const f = forward(yaw);
    if (through) {
      e.pos = { x: e.pos.x + f.x * step, z: e.pos.z + f.z * step };
      e.yaw = yaw;
      e.moving = true;
      return true;
    }
    const r = this.radiusOf(e);
    const others = this.foes
      .filter((o) => o.id !== e.id && o.state !== 'dead' && dist(o.pos, e.pos) < 4)
      .map((o) => ({ x: o.pos.x, z: o.pos.z, r: this.radiusOf(o) }));
    const next = this.world.resolve({ x: e.pos.x + f.x * step, z: e.pos.z + f.z * step }, r, others);
    // Whoever was in there when it became so may still leave.
    if (this.world.isSafe(next) && !this.world.isSafe(e.pos)) return false;
    e.pos = next;
    e.yaw = yaw;
    e.moving = true;
    return true;
  }

  // ------------------------------------------------------------------------
  // Interaction and gathering

  /** Fells an old decor tree, given an axe good enough for its tier. */
  private chopTree(p: PlayerEntity, index: number) {
    const t = this.world.trees[index];
    if (!t || t.border) return;
    if (!canFellOldTrees(p, this.cfg)) return this.error(p, this.cfg.zone.decor.treeLockedMessage);
    if (treeGap(this.world, this.cfg, index, p.pos) > this.cfg.player.interactRange) return this.error(p, 'Too far away');
    if (this.state.felledTrees[index]) return this.error(p, 'Nothing left here yet');
    this.beginGather(p, this.treeKind(index), { targetId: null, treeIndex: index });
  }

  private finishChop(p: PlayerEntity, index: number) {
    if (this.state.felledTrees[index]) return;
    this.emit({ type: 'felled', targetId: null, treeIndex: index, at: { x: this.world.trees[index].x, z: this.world.trees[index].z }, from: { ...p.pos }, wood: true });
    delete this.state.struck[treeKey(index)];
    this.state.felledTrees[index] = this.harvest(p, this.treeKind(index));
  }

  private treeKind = (index: number) => this.cfg.nodes[this.world.trees[index].heart ? 'heartPine' : 'oldTree'];

  private interact(p: PlayerEntity, targetId?: string, lootAll = false) {
    const range = this.cfg.player.interactRange;
    if (p.cast?.fishing) return this.reelIn(p, p.cast);
    let t: Entity | undefined;
    if (targetId) {
      t = this.entity(targetId);
      if (!t) return;
      if (t.type === 'enemy' && t.state !== 'dead') return this.setTarget(p, t.id);
      if (this.gap(p, t) > range) return this.error(p, 'Too far away');
    } else {
      const near = nearestInteraction(this.state, this.world, this.cfg, p.id, p.pos);
      if (!near) return this.error(p, 'Nothing to interact with nearby');
      if (near.kind === 'tree') return this.chopTree(p, near.index);
      if (near.kind === 'water') return this.fish(p);
      t = near.entity;
    }

    if (t.type === 'enemy') {
      if (!this.isLootable(t, p)) return this.error(p, 'There is nothing to loot');
      return this.openLoot(p, t, lootAll);
    }
    if (t.type === 'node') return this.startGather(p, t);
    if (t.type === 'bag') return this.pickUpBag(p, t);
    if (t.type === 'structure') {
      const { structure } = t;
      if (t.unbuilt) return this.emit({ type: 'openPanel', entityId: p.id, panel: 'site', structureId: t.id });
      if (structure === 'lairDoor' || structure === 'lairExit') return this.useLair(p, t);
      if (structure === 'foundryDoor' || structure === 'foundryExit') return this.useFoundry(p, t);
      if (structure === 'chasm') return this.cross(p, t);
      if (structure === 'rockfall') return bagCount(p.bag, 'powderCharge') && !t.spent ? this.setCharge(p) : this.error(p, this.cfg.zone.mine.interior.rockfall.lockedMessage);
      if (structure === 'mineDoor' || structure === 'mineExit') return this.useMine(p, t);
      if (structure === 'strongbox') return this.tryStrongbox(p, t);
      if (structure === 'note') return this.takeNote(p, t);
      if (structure === 'powder') return this.takePowder(p, t);
      if (structure === 'job') return this.startJob(p, t);
      if (structure === 'rack') return this.takeTools();
      if (structure === 'jar') return this.openJar(p, t);
      if (structure === 'mage') return this.emit({ type: 'openPanel', entityId: p.id, panel: 'talk', structureId: t.id });
      if (structure === 'gate') return this.useGate(p, t);
      if (structure !== 'tent') this.emit({ type: 'openPanel', entityId: p.id, panel: structure, structureId: t.id });
    }
  }

  private finishOpening(p: PlayerEntity, s: StructureEntity, to?: Far) {
    if (s.structure === 'lairDoor') this.enterLair(p);
    else if (s.structure === 'foundryDoor') this.enterFoundry(p);
    else if (s.structure === 'chasm') this.land(p, s);
    else if (s.structure === 'mineDoor') this.enterMine(p);
    else if (s.structure === 'strongbox') this.openStrongbox(p, s);
    else if (s.structure === 'job') this.finishJob(s);
    else if (s.structure === 'jar') this.setCamp(p);
    else if (s.structure === 'gate' && to) this.goThrough(p, to);
  }

  // ------------------------------------------------------------------------
  // The mage, and his gate

  /** From outside there is one way through it, and from the shop as many as the mage can hold open. */
  private useGate(p: PlayerEntity, s: StructureEntity) {
    if (s.id !== GATES.shop) return this.step(p, s, 'shop');
    if (this.state.flags.foundryOpen) return this.emit({ type: 'openPanel', entityId: p.id, panel: 'gate', structureId: s.id });
    this.step(p, s, 'thornwood');
  }

  private travel(p: PlayerEntity, to: ZoneId) {
    const s = this.entity(GATES.shop);
    if (s?.type !== 'structure' || this.gap(p, s) > this.cfg.player.interactRange) return this.error(p, 'Too far away');
    if (to === 'foundry' && !this.state.flags.foundryOpen) return;
    this.step(p, s, to);
  }

  private step(p: PlayerEntity, gate: StructureEntity, to: Far) {
    if (!this.state.flags.tools) return this.error(p, this.cfg.zone.shop.rack.first);
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const { now } = this.state;
    p.cast = { kind: 'gather', name: 'Stepping through the gate', ability: null, startedAt: now, endsAt: now + this.cfg.zone.gate.seconds * 1000, targetId: gate.id, to };
  }

  private takeTools() {
    this.state.flags.tools = true;
    this.settle();
    this.emit({ type: 'notice', message: this.cfg.zone.shop.rack.taken, tone: 'good' });
  }

  private openJar(p: PlayerEntity, jar: StructureEntity) {
    if (this.state.flags.campUp) return;
    if (!this.hasRoom()) return this.error(p, this.cfg.zone.jar.crowded);
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const { now } = this.state;
    p.cast = { kind: 'gather', name: 'Opening the jar', ability: null, startedAt: now, endsAt: now + this.cfg.zone.jar.seconds * 1000, targetId: jar.id };
  }

  private setCamp(p: PlayerEntity) {
    // Whatever was left on the wolves is in the chest, since the camp comes down on top of them.
    for (const { id } of inTheWay(this.cfg)) {
      const e = this.entity(id);
      if (e?.type === 'enemy') for (const { item, count } of e.loot) if (item in this.state.stash) this.state.stash[item as Material] += count;
    }
    this.state.flags.campUp = true;
    this.settle();
    this.emit({ type: 'campUp' });
    this.emit({ type: 'notice', message: this.cfg.zone.jar.up, tone: 'good' });
    // Out from under whatever came up here
    this.placePlayer(p, p.pos, p.yaw);
  }

  private goThrough(p: PlayerEntity, to: Far) {
    const from = this.world.inShop(p.pos) ? 'shop' : this.world.zoneAt(p.pos);
    // It would only take you back to where you have just come from.
    this.state.waymark = null;
    if (to === 'foundry') this.state.flags.foundrySeen = true;
    p.targetId = null;
    const { pos, yaw } = this.atGate(to);
    this.placePlayer(p, pos, yaw);
    this.emit({ type: 'travelled', entityId: p.id });
    this.emit({ type: 'throughGate', entityId: p.id, from, to });
  }

  // ------------------------------------------------------------------------
  // Waking the machines that came out of the jar cold

  /** The cold machine of this id, if there is enough to feed it. Says why not. */
  private siteAt(p: PlayerEntity, id: string) {
    const s = this.entity(id);
    const build = this.cfg.zone.structures.find((x) => x.id === id)?.build;
    if (s?.type !== 'structure' || !s.unbuilt || !build) return null;
    if (dist(s.pos, p.pos) > 8) return void this.error(p, 'Too far away');
    if (Object.entries(build.cost).some(([m, n]) => stockOf(this.state, p, m as Material) < n)) return void this.error(p, 'Not enough materials');
    return { s, build };
  }

  private startBuilding(p: PlayerEntity, id: string) {
    const site = this.siteAt(p, id);
    if (!site) return;
    if (p.cast) return this.error(p, 'Another action is in progress');
    const { now } = this.state;
    p.cast = { kind: 'gather', name: `Feeding the ${site.s.name}`, ability: null, startedAt: now, endsAt: now + FEEDING_SECONDS * 1000, targetId: id };
  }

  private finishBuilding(p: PlayerEntity, st: StructureEntity) {
    const site = this.siteAt(p, st.id);
    if (!site) return;
    for (const [m, n] of Object.entries(site.build.cost) as [Material, number][]) this.state.stash[m] -= n - bagRemove(p.bag, m, n);
    st.unbuilt = false;
    this.emit({ type: 'built', structureId: st.id });
    // The last of what there is to be shown
    if (st.id === 'forge') this.state.flags.taught = true;
    this.emit({ type: 'notice', message: site.build.woken, tone: 'good' });
  }

  // ------------------------------------------------------------------------
  // Work done a blow at a time, and what is learned from it

  private beginBlows(p: PlayerEntity, kind: BlowKind, name: string, total: number, what: Pick<Cast, 'targetId' | 'treeIndex' | 'making'>) {
    if (p.cast) return this.error(p, 'Another action is in progress');
    const { now } = this.state;
    const last = (total - 1 + BITES) * this.cfg.player.swingSeconds * 1000;
    p.cast = { kind: 'gather', name, ability: null, startedAt: now, endsAt: now + last, blows: { kind, total, landed: 0 }, ...what };
  }

  private landBlow(p: PlayerEntity, c: Cast) {
    const { kind, total } = c.blows!;
    c.blows!.landed++;
    const skill = kind === 'chop' ? 'woodcutting' : kind === 'mine' ? 'mining' : null;
    const lucky = !!skill && c.blows!.landed < total && this.rand() < luckySwing(p, skill, this.cfg);
    if (lucky) {
      // It counts for two, so all the rest comes one swing sooner.
      const swing = this.cfg.player.swingSeconds * 1000;
      c.blows!.landed++;
      c.startedAt -= swing;
      c.endsAt -= swing;
    }
    const left = total - c.blows!.landed;
    const what = c.treeIndex !== undefined ? this.world.trees[c.treeIndex] : this.entity(c.targetId)?.pos;
    if (skill) {
      const key = c.treeIndex !== undefined ? treeKey(c.treeIndex) : c.targetId!;
      this.state.struck[key] = (this.state.struck[key] ?? 0) + (lucky ? 2 : 1);
    }
    if (what) this.emit({ type: 'blow', entityId: p.id, kind, at: { x: what.x, z: what.z }, targetId: c.targetId, treeIndex: c.treeIndex, left, lucky });
  }

  private learn(p: PlayerEntity, skill: SkillId, amount: number) {
    const before = levelOf(p, skill, this.cfg);
    p.xp[skill] += amount;
    this.emit({ type: 'xp', entityId: p.id, skill, amount });
    const level = levelOf(p, skill, this.cfg);
    if (level > before) this.emit({ type: 'skillUp', entityId: p.id, skill, level });
  }

  // ------------------------------------------------------------------------
  // Jobs: things to be seen to

  private startJob(p: PlayerEntity, s: StructureEntity) {
    const j = this.cfg.jobs.find((x) => x.id === s.id)!;
    if (s.spent) return this.error(p, 'There is nothing to do here');
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const { now } = this.state;
    p.cast = { kind: 'gather', name: j.doing, ability: null, startedAt: now, endsAt: now + j.seconds * 1000, targetId: s.id };
  }

  private finishJob(s: StructureEntity) {
    const j = this.cfg.jobs.find((x) => x.id === s.id)!;
    if (s.spent) return;
    s.spent = true;
    this.state.jobs.push(j.id);
    this.emit({ type: 'jobDone', jobId: j.id });
    for (const e of Object.values(this.state.entities)) if (e.type === 'enemy' && e.state === 'dead' && this.sentAway(e)) e.respawnAt = null;
  }

  /** Nothing takes the place of a spider whose nest is gone, or of what was where the camp is now. */
  private sentAway(e: EnemyEntity) {
    if (isInTheWay(e)) return true;
    if (e.enemyType !== 'spider') return false;
    const { nest } = this.cfg.zone.mine.interior.spiders[Number(e.id.slice('spider-'.length))];
    return !!nest && this.state.jobs.includes(nest);
  }

  // ------------------------------------------------------------------------
  // The miners' strongbox

  private tryStrongbox(p: PlayerEntity, box: StructureEntity) {
    const { lockedMessage, openSeconds } = this.cfg.zone.strongbox;
    if (box.spent) return this.error(p, 'The strongbox is empty');
    if (!hasStrongboxKey(p)) return this.error(p, lockedMessage);
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const now = this.state.now;
    p.cast = { kind: 'gather', name: 'Turning the key', ability: null, startedAt: now, endsAt: now + openSeconds * 1000, targetId: box.id };
  }

  /** Uses up the key, which leaves room for what is inside. */
  private openStrongbox(p: PlayerEntity, box: StructureEntity) {
    if (box.spent || !bagRemove(p.bag, 'mineKey', 1)) return;
    box.spent = true;
    this.state.flags.strongboxOpened = true;
    this.state.flags.drawing = true;
    this.emit({ type: 'notice', message: this.cfg.zone.strongbox.found, tone: 'good' });
    if (!hasLens(p) && !p.upgrades.includes('lantern')) this.hand(p, 'lens', 1);
    this.hand(p, 'sturdyPack', 1);
    this.emit({ type: 'openPanel', entityId: p.id, panel: 'drawing', structureId: box.id });
  }

  // ------------------------------------------------------------------------
  // Blasting powder

  /** When the raiders will try out a sack of their own, in the fight that is going on. */
  private throwAt = 0;

  /** What the scouts drew. Once picked up it can be looked at again at any time. */
  private takeNote(p: PlayerEntity, s: StructureEntity) {
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    s.spent = true;
    this.state.flags.scoutNote = true;
    this.emit({ type: 'openPanel', entityId: p.id, panel: 'note', structureId: s.id });
  }

  private takePowder(p: PlayerEntity, s: StructureEntity) {
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    const { count, found } = this.cfg.zone.powder;
    if (s.spent) return this.error(p, 'There is none left');
    if (bagSpaceFor(p.bag, 'blastingPowder', this.cfg.player.stackSize) < count) return this.error(p, 'Bag full');
    s.spent = true;
    this.state.flags.powderTaken = true;
    this.hand(p, 'blastingPowder', count);
    this.emit({ type: 'notice', message: found, tone: 'good' });
  }

  private setCharge(p: PlayerEntity) {
    if (!bagCount(p.bag, 'powderCharge')) return this.error(p, 'You have no powder charges');
    if (this.world.isSafe(p.pos)) return this.error(p, 'Not in here');
    if (p.cast) return this.error(p, 'You are busy');
    bagRemove(p.bag, 'powderCharge', 1);
    const f = forward(p.yaw);
    this.light(this.world.resolve({ x: p.pos.x + f.x, z: p.pos.z + f.z }, 0.35), p.id);
  }

  private light(pos: Vec2, entityId: string, weak = false) {
    const { now, tick } = this.state;
    this.state.lit.push({ id: `charge-${tick}-${this.state.lit.length}`, pos, litAt: now, at: now + this.cfg.zone.powder.fuseSeconds * 1000, ...(weak && { weak }) });
    this.emit({ type: 'fuse', at: pos, entityId });
  }

  private burnFuses() {
    const { now } = this.state;
    const p = this.player(this.state.playerId)!;
    if (this.throwAt) {
      // One of them always wants to know what it does.
      const up = Object.values(this.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.packId === 'raiders' && e.targetId === p.id && e.state !== 'dead');
      if (!up.length) this.throwAt = 0;
      else if (now >= this.throwAt) {
        this.throwAt = Infinity;
        this.light({ ...p.pos }, up[0].id, true);
      }
    }
    const due = this.state.lit.filter((k) => now >= k.at);
    if (!due.length) return;
    this.state.lit = this.state.lit.filter((k) => now < k.at);
    for (const k of due) this.blast(k.pos, p, k.weak);
  }

  /** It doesn't care whose side anybody is on. */
  private blast(at: Vec2, p: PlayerEntity, weak = false) {
    const { radius, damage, hurts, ogreShare, staggerSeconds, raidersShare } = this.cfg.zone.powder;
    this.emit({ type: 'blast', at, radius });
    this.shakeRockfall(at, radius);
    const reaches = (e: Entity) => dist(e.pos, at) - this.radiusOf(e) <= radius && this.world.clearShot(at, e.pos);
    for (const e of Object.values(this.state.entities)) {
      if (e.type !== 'enemy' || e.state === 'dead' || e.state === 'reset' || !reaches(e)) continue;
      if (!weak) e.cast = null;
      this.damageEnemy(p, e, e.enemyType === 'ogre' ? e.maxHp * ogreShare : damage * (weak ? raidersShare : 1), 'Blasting Powder', false, null);
      if (weak || (e.state as EnemyEntity['state']) === 'dead') continue;
      e.staggeredUntil = this.state.now + staggerSeconds * 1000;
      this.delaySpecials(e, e.staggeredUntil);
    }
    if (p.hp <= 0 || this.world.isSafe(p.pos) || !reaches(p)) return;
    const amount = Math.round(hurts * this.cfg.enemies.damageMultiplier);
    p.hp -= amount;
    p.lastCombatAt = this.state.now;
    this.emit({ type: 'damageDealt', sourceId: p.id, targetId: p.id, amount, ability: 'Blasting Powder', auto: false });
    if (p.hp <= 0) this.killPlayer(p);
  }

  // ------------------------------------------------------------------------
  // The mine

  private useMine(p: PlayerEntity, s: StructureEntity) {
    const { door } = this.cfg.zone.mine;
    if (s.structure === 'mineExit') {
      this.shakeOffEnemies(p);
      this.placePlayer(p, { x: door.x, z: door.z - 3.5 }, Math.PI);
      this.emit({ type: 'travelled', entityId: p.id });
      return;
    }
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const now = this.state.now;
    p.cast = { kind: 'gather', name: 'Ducking under the boards', ability: null, startedAt: now, endsAt: now + door.openSeconds * 1000, targetId: s.id };
  }

  private enterMine(p: PlayerEntity) {
    if (p.cast) this.cancelCast(p, null);
    this.placePlayer(p, this.cfg.zone.mine.interior.entry, 0);
    this.emit({ type: 'travelled', entityId: p.id });
    if (!p.upgrades.includes('lantern')) this.emit({ type: 'notice', message: this.cfg.zone.clues.unlit, tone: 'info' });
  }

  /** Whoever is after you can't follow. */
  private cross(p: PlayerEntity, s: StructureEntity) {
    const { crossSeconds, lockedMessage } = this.cfg.zone.mine.interior.chasm;
    if (!p.upgrades.includes('grapplingHook')) return this.error(p, lockedMessage);
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const { now } = this.state;
    p.cast = { kind: 'gather', name: 'Swinging the hook', ability: null, startedAt: now, endsAt: now + crossSeconds * 1000, targetId: s.id };
  }

  private land(p: PlayerEntity, from: StructureEntity) {
    const { near, far } = this.cfg.zone.mine.interior.chasm;
    const over = from.id === 'chasm-near';
    this.placePlayer(p, over ? { x: far.x, z: far.z + 0.8 } : { x: near.x, z: near.z - 0.8 }, over ? 0 : Math.PI);
    this.emit({ type: 'travelled', entityId: p.id });
  }

  /** Clears the mouth of the side tunnel, if it went off near enough. */
  private shakeRockfall(at: Vec2, radius: number) {
    const s = this.entity('rockfall');
    if (s?.type !== 'structure' || s.spent || dist(s.pos, at) > radius) return;
    s.spent = true;
    this.state.flags.tunnelOpen = true;
    this.clearSites();
    this.emit({ type: 'notice', message: this.cfg.zone.mine.interior.rockfall.opened, tone: 'good' });
  }

  // ------------------------------------------------------------------------
  // The goblins' lair

  /** In from the mine, and back out to it. */
  private useLair(p: PlayerEntity, s: StructureEntity) {
    const { door } = this.cfg.zone.lair;
    if (s.structure === 'lairExit') {
      this.shakeOffEnemies(p);
      this.placePlayer(p, { x: door.x + 2, z: door.z - 0.6 }, Math.PI / 2);
      this.emit({ type: 'travelled', entityId: p.id });
      return;
    }
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const now = this.state.now;
    p.cast = { kind: 'gather', name: 'Ducking inside', ability: null, startedAt: now, endsAt: now + door.openSeconds * 1000, targetId: s.id };
  }

  private enterLair(p: PlayerEntity) {
    if (p.cast) this.cancelCast(p, null);
    this.placePlayer(p, this.cfg.zone.lair.interior.entry, 0);
    this.emit({ type: 'travelled', entityId: p.id });
    this.notice('barred');
  }

  /** What there is to be seen about the goblins and the ogre, said once. Nobody needs telling when he is dead. */
  private notice(what: 'barred' | 'edge') {
    const { flags } = this.state;
    if (flags[what] || flags.ogreDefeated) return;
    flags[what] = true;
    this.emit({ type: 'notice', message: this.cfg.zone.clues[what], tone: 'info' });
  }

  // ------------------------------------------------------------------------
  // The doors behind the ogre

  private useFoundry(p: PlayerEntity, s: StructureEntity) {
    const { foundryDoor } = this.cfg.zone.mine.interior;
    if (s.structure === 'foundryExit') {
      this.shakeOffEnemies(p);
      this.placePlayer(p, { x: foundryDoor.x, z: foundryDoor.z - 1.5 }, Math.PI);
      this.emit({ type: 'travelled', entityId: p.id });
      return;
    }
    if (!this.state.flags.ogreDefeated) return this.error(p, foundryDoor.lockedMessage);
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const { now } = this.state;
    p.cast = { kind: 'gather', name: 'Heaving the doors open', ability: null, startedAt: now, endsAt: now + foundryDoor.openSeconds * 1000, targetId: s.id };
  }

  private enterFoundry(p: PlayerEntity) {
    const { door, shift } = this.cfg.zone.foundry;
    Object.assign(this.state.flags, { foundryOpen: true, foundrySeen: true });
    this.state.waymark = null;
    p.targetId = null;
    this.placePlayer(p, { x: door.x + shift.x, z: door.z + shift.z + 1.8 }, 0);
    this.emit({ type: 'travelled', entityId: p.id });
  }

  private startGather(p: PlayerEntity, node: NodeEntity) {
    const nc = this.cfg.nodes[node.nodeType];
    if (node.readyAt) return this.error(p, 'Nothing left here yet');
    this.beginGather(p, nc, { targetId: node.id });
  }

  private beginGather(p: PlayerEntity, nc: NodeConfig, what: Pick<Cast, 'targetId' | 'treeIndex'>) {
    if (p.cast) return this.error(p, 'Another action is in progress');
    if (bagSpaceFor(p.bag, nc.material, this.cfg.player.stackSize) <= 0) return this.error(p, 'Bag full');
    if ((nc.pickTier ?? 1) > pickTier(p, this.cfg)) return this.error(p, `You need ${nc.pickTier === 3 ? 'a Dark Iron Pickaxe' : 'an Iron Pickaxe'} to mine this`);
    if (nc.blows) {
      const key = what.treeIndex !== undefined ? treeKey(what.treeIndex) : what.targetId!;
      // Whatever has been cut stays cut.
      const left = Math.max(1, blowsFor(p, nc, this.cfg) - (this.state.struck[key] ?? 0));
      return this.beginBlows(p, nc.skill === 'mining' ? 'mine' : 'chop', `${nc.verb} ${nc.name}`, left, what);
    }
    const now = this.state.now;
    p.cast = {
      kind: 'gather',
      name: `${nc.verb} ${nc.name}`,
      ability: null,
      startedAt: now,
      endsAt: now + (nc.gatherSeconds ?? 0) * pickTime(p, this.cfg) * 1000,
      ...what,
    };
  }

  private finishGather(p: PlayerEntity, nodeId: string | null) {
    const node = this.entity(nodeId);
    if (!node || node.type !== 'node' || node.readyAt) return;
    const nc = this.cfg.nodes[node.nodeType];
    if (nc.blows) this.emit({ type: 'felled', targetId: node.id, at: { ...node.pos }, from: { ...p.pos }, wood: nc.skill === 'woodcutting' });
    delete this.state.struck[node.id];
    node.readyAt = this.harvest(p, nc);
    if (!isInTheWay(node)) return;
    node.readyAt = NEVER;
    this.makeRoom();
  }

  /** Rolls a yield into the bag. Returns the time the source is ready again. */
  private harvest(p: PlayerEntity, nc: NodeConfig): number {
    let count = this.randInt(nc.yieldMin, nc.yieldMax) + extraYield(p, nc, this.cfg);
    if (nc.skill) {
      const chance = richFind(p, nc.skill, this.cfg);
      if (chance && this.rand() < chance) {
        count *= 2;
        this.emit({ type: 'notice', message: nc.skill === 'mining' ? 'Motherlode! Double ore.' : nc.skill === 'foraging' ? 'A good patch! Twice as much.' : 'Windfall! Double wood.', tone: 'good' });
      }
    }
    const added = bagAdd(p.bag, nc.material, count, this.cfg.player.stackSize);
    if (added > 0) this.emit({ type: 'itemAdded', entityId: p.id, item: nc.material, count: added });
    if (added < count) this.error(p, 'Bag full');
    if (nc.skill) this.learn(p, nc.skill, nc.xp ?? 0);
    return this.state.now + nc.respawnSeconds * 1000;
  }

  private pickUpBag(p: PlayerEntity, bag: BagEntity) {
    const stack = this.cfg.player.stackSize;
    let any = false;
    for (const s of bag.items) {
      if (isGear(s.item)) {
        if (this.giveGear(p, s.item)) {
          s.count = 0;
          any = true;
        }
        continue;
      }
      const added = stow(p, s.item, s.count, stack);
      if (added > 0) {
        any = true;
        this.emit({ type: 'itemAdded', entityId: p.id, item: s.item, count: added });
      }
      s.count -= added;
    }
    bag.items = bag.items.filter((s) => s.count > 0);
    if (!bag.items.length) {
      delete this.state.entities[bag.id];
      this.state.stats.bagsRecovered++;
      this.emit({ type: 'notice', message: 'You got your pack back.', tone: 'good' });
      if (p.targetId === bag.id) p.targetId = null;
    } else {
      this.error(p, any ? 'Bag full: some items are still in the pack' : 'Bag full');
    }
  }

  // ------------------------------------------------------------------------
  // Fishing

  private fish(p: PlayerEntity) {
    const { fishing: f } = this.cfg;
    if (p.cast) return this.error(p, 'Another action is in progress');
    if (!p.upgrades.includes('fishingRod')) return this.emit({ type: 'notice', message: f.noRod, tone: 'info' });
    const lava = this.world.zoneAt(p.pos) === 'foundry';
    if (lava && !fishesLava(p, this.cfg)) return this.error(p, f.lava.locked);
    const { now } = this.state;
    const ripples = lava ? [] : this.world.ripplesAt(now, f.ripples);
    const at = this.world.floatFrom(p.pos, p.yaw, f.cast, ripples);
    if (!at) return this.error(p, lava ? 'Get closer to the lava' : 'You need more open water');
    const inRipples = ripples.some((r) => dist(r, at) <= f.ripples.radius);
    const bitesAt = now + this.untilBite(p, inRipples);
    p.cast = { kind: 'gather', name: 'Fishing', ability: null, startedAt: now, endsAt: bitesAt + f.biteSeconds * 1000, targetId: null, fishing: { at, ripples: inRipples, lava, bitesAt, bitten: false } };
    this.emit({ type: 'lineCast', at: { ...at } });
  }

  private untilBite(p: PlayerEntity, inRipples: boolean) {
    const { biteAfter, ripples } = this.cfg.fishing;
    const [least, most] = inRipples ? ripples.biteAfter : biteAfter;
    return (least + this.rand() * (most - least)) * 1000 * biteWait(p, this.cfg);
  }

  private waitForBite(p: PlayerEntity, c: Cast) {
    const f = c.fishing!;
    const { now } = this.state;
    if (!f.bitten && now >= f.bitesAt) {
      f.bitten = true;
      this.emit({ type: 'fishBit', at: { ...f.at } });
    }
    if (now >= c.endsAt) this.waitAgain(p, c, 'Missed it. Wait for another bite.');
  }

  /** Nothing is ever lost but time: the line stays out, and there is another bite to wait for. */
  private waitAgain(p: PlayerEntity, c: Cast, why: string) {
    const f = c.fishing!;
    f.bitten = false;
    f.bitesAt = this.state.now + this.untilBite(p, f.ripples);
    c.endsAt = f.bitesAt + this.cfg.fishing.biteSeconds * 1000;
    this.error(p, why);
  }

  /** While something bites it is always a catch. Before that it only makes the wait longer. */
  private reelIn(p: PlayerEntity, c: Cast) {
    const { at, bitesAt, ripples, lava } = c.fishing!;
    if (this.state.now < bitesAt) return this.waitAgain(p, c, 'Too soon. Wait for the float to go under.');
    p.cast = null;
    const { rare, poor, chest, lava: fire } = this.cfg.fishing;
    const catches: { item: ItemId; xp: number; weight: number }[] = lava ? fire.catches : this.cfg.fishing.catches;
    if (!lava && findsChests(p, this.cfg) && this.rand() < chest.chance) return this.openSunken(p, at);
    let caught: { item: ItemId; xp: number } = rare;
    if (lava || this.rand() >= (ripples ? rare.inRipples : rare.chance) + rareCatch(p, this.cfg)) {
      caught = this.pick(catches);
    }
    if (caught.item === 'trout' && this.rand() < poor.chance) caught = poor;
    const { item, xp } = caught;
    const isFish = item === 'trout' || item === 'mudwhisker' || item === 'moonfin' || item === 'cinderback';
    const count = isFish && this.rand() < doubleCatch(p, this.cfg) ? 2 : 1;
    this.emit({ type: 'reeledIn', at: { ...at }, item });
    const added = stow(p, item, count, this.cfg.player.stackSize);
    if (added) this.emit({ type: 'itemAdded', entityId: p.id, item, count: added });
    if (added < count) this.error(p, 'Bag full');
    this.learn(p, 'fishing', xp);
  }

  /** One of these, the heavier the likelier. */
  private pick<T extends { weight: number }>(from: T[]): T {
    let roll = this.rand() * from.reduce((n, x) => n + x.weight, 0);
    return from.find((x) => (roll -= x.weight) < 0) ?? from[0];
  }

  /** A small chest off the bottom. It comes open in your hands. */
  private openSunken(p: PlayerEntity, at: Vec2) {
    const { chest } = this.cfg.fishing;
    this.emit({ type: 'reeledIn', at: { ...at }, item: 'chest' });
    this.emit({ type: 'notice', message: 'You pulled up a small chest!', tone: 'good' });
    let left = chest.holds;
    let full = false;
    for (let i = 0; i < chest.finds; i++) {
      const found = this.pick(left);
      left = left.filter((x) => x !== found);
      const count = this.randInt(found.min, found.max);
      const added = stow(p, found.item, count, this.cfg.player.stackSize);
      if (added) this.emit({ type: 'itemAdded', entityId: p.id, item: found.item, count: added });
      full ||= added < count;
    }
    if (full) this.error(p, 'Bag full');
    this.learn(p, 'fishing', chest.xp);
  }

  // ------------------------------------------------------------------------
  // The camp: the chest, and the machines

  /** The machine, if the player is close enough to it and it can be used. */
  private shopAt(p: PlayerEntity, id: ShopId) {
    const at = this.entity(id);
    if (at?.type !== 'structure' || at.unbuilt) return void this.error(p, 'It’s still cold. Feed it first');
    if (!this.near(p, id)) return void this.error(p, 'Too far away');
    return this.cfg.shops[id];
  }

  /** What can be made there, if the player knows how. */
  private wareAt(p: PlayerEntity, id: ShopId, output: Wares) {
    const shop = this.shopAt(p, id);
    const w = shop?.makes.find((x) => x.output === output);
    if (!shop || !w) return null;
    if ((w.tier ?? 1) > this.state.forgeTier) return void this.error(p, `Needs a tier ${w.tier} ${shop.name}`);
    return { shop, w };
  }

  /** Puts ore in the Smelter, which takes it from there. */
  private smelt(p: PlayerEntity, output: IngotId, count: number) {
    const w = this.shopAt(p, 'smelter')?.makes.find((x) => x.output === output);
    if (!w || !Number.isInteger(count) || count < 1) return;
    const cost = Object.entries(w.input).map(([m, n]) => [m, n * count] as [Material, number]);
    if (cost.some(([m, n]) => stockOf(this.state, p, m) < n)) return this.error(p, 'Not enough materials');
    for (const [m, n] of cost) this.state.stash[m] -= n - bagRemove(p.bag, m, n);
    const { smelter, now } = this.state;
    if (!INGOTS.some((i) => smelter.queue[i])) smelter.nextAt = now + this.cfg.shops.smelter.seconds! * 1000;
    smelter.queue[output] += count;
    this.emit({ type: 'notice', message: `The Smelter gets to work on ${count} ${count > 1 ? 'ingots' : 'ingot'}.`, tone: 'info' });
  }

  /** However long it has been, everything that would be done by now is. */
  private runSmelter(now: number) {
    const { queue, ready, nextAt } = this.state.smelter;
    if (!INGOTS.some((i) => queue[i]) || now < nextAt) return;
    while (this.state.smelter.nextAt <= now) {
      const next = INGOTS.find((i) => queue[i]);
      if (!next) break;
      queue[next]--;
      ready[next]++;
      this.state.smelter.nextAt += this.cfg.shops.smelter.seconds! * 1000;
    }
    if (!INGOTS.some((i) => queue[i])) this.emit({ type: 'notice', message: 'The Smelter is done. Your ingots are waiting in it.', tone: 'good' });
  }

  private collect(p: PlayerEntity) {
    const { ready } = this.state.smelter;
    if (!this.shopAt(p, 'smelter') || !INGOTS.some((i) => ready[i])) return;
    this.emit({ type: 'collected', ingots: { ...ready } });
    for (const i of INGOTS) {
      this.state.stash[i] += ready[i];
      ready[i] = 0;
    }
  }

  private upgradeForge(p: PlayerEntity) {
    const shop = this.shopAt(p, 'forge');
    const cost = shop?.tiers?.[this.state.forgeTier];
    if (!shop || !cost) return;
    const all = Object.entries(cost.input) as [Material, number][];
    const { takes } = cost;
    if (takes && !hasEnough(p, takes)) return this.error(p, `It wants ${this.cfg.items.keys[takes].name}`);
    if (all.some(([m, n]) => stockOf(this.state, p, m) < n)) return this.error(p, 'Not enough materials');
    if (takes) bagRemove(p.bag, takes, 1);
    for (const [m, n] of all) this.state.stash[m] -= n - bagRemove(p.bag, m, n);
    this.state.forgeTier++;
    this.nameForge();
    this.emit({ type: 'upgraded', structureId: 'forge', tier: this.state.forgeTier });
  }

  private nameForge() {
    const { forge } = this.state.entities;
    forge.name = forgeName(this.cfg, this.state.forgeTier) ?? forge.name;
  }

  private order(p: PlayerEntity, id: ShopId, output: Wares) {
    if (id === 'smelter') return;
    const at = this.wareAt(p, id, output);
    if (!at || !this.canMake(p, output, at.w.count ?? 1, at.w.input, at.w.takes)) return;
    // The restless hammer saves a hit on whatever is forged.
    const blows = MAKING_BLOWS - +(id === 'forge');
    this.beginBlows(p, MAKES_BY[id], at.shop.verb, blows, { targetId: id, making: output });
  }

  private finishMaking(p: PlayerEntity, id: ShopId, output: Wares) {
    const at = this.wareAt(p, id, output);
    if (!at || !this.make(p, output, at.w.count ?? 1, at.w.input, at.w.takes)) return;
    this.emit({ type: 'made', shop: id, item: output });
    if (!p.made.includes(output)) p.made.push(output);
  }

  /** What comes of it goes in the chest, so there is always room. */
  private salvage(p: PlayerEntity, id: ShopId, bagIndex: number, item: ItemId) {
    if (!this.shopAt(p, id)) return;
    const slot = p.bag[bagIndex];
    const parts = salvageOf(item, this.cfg);
    if (!slot || slot.item !== item || parts?.at !== id) return;
    if (!this.near(p, 'stash', Infinity)) return this.error(p, 'You need your chest for that');
    p.bag[bagIndex] = null;
    const into = Object.fromEntries(Object.entries(parts.into).map(([m, n]) => [m, n * slot.count])) as typeof parts.into;
    for (const [m, n] of Object.entries(into)) this.state.stash[m as Material] += n;
    this.emit({ type: 'salvaged', shop: id, item, into });
  }

  private near(p: PlayerEntity, structureId: string, range = 8) {
    const s = this.entity(structureId);
    return !!s && !(s.type === 'structure' && s.unbuilt) && dist(s.pos, p.pos) <= range;
  }

  /** All the materials at once. Food and supplies are left in the bag, to be put away by hand. */
  private deposit(p: PlayerEntity) {
    if (!this.near(p, 'stash')) return this.error(p, 'You need to be at the chest');
    let n = 0;
    p.bag.forEach((s, i) => {
      if (!s || !isMaterial(s.item)) return;
      this.state.stash[s.item] += s.count;
      n += s.count;
      p.bag[i] = null;
    });
    if (!n) return this.error(p, 'You have no materials to store');
    this.emit({ type: 'notice', message: `Stored ${n} materials.`, tone: 'good' });
  }

  private moveStack(p: PlayerEntity, from: StackPlace, to: StackPlace, wanted: number) {
    const { bag } = p;
    const { stash } = this.state;
    const known = (at: StackPlace) => (typeof at === 'number' ? at in bag : STORED.includes(at));
    if (from === to || !known(from) || !known(to)) return;
    const atStash = typeof from === 'string' || typeof to === 'string';
    if (atStash && !this.near(p, 'stash')) return this.error(p, 'You need to be at the chest');
    const source = typeof from === 'number' ? bag[from] : { item: from, count: stash[from] };
    const count = Math.min(Math.floor(wanted), source?.count ?? 0);
    if (!source || !(count > 0)) return;
    const { item } = source;
    const take = (n: number) => {
      if (typeof from === 'string') stash[from] -= n;
      else bag[from] = source.count > n ? { item, count: source.count - n } : null;
    };
    if (typeof to === 'string') {
      // Wherever in the stash it is put down, it goes with its own kind.
      if (!isStored(item)) return this.error(p, 'Gear stays with you. Only materials, food and supplies go in the chest');
      if (typeof from === 'string') return;
      take(count);
      stash[item] += count;
      return;
    }
    const there = bag[to];
    const max = stackCap(item, this.cfg.player.stackSize);
    if (!there || there.item === item) {
      const n = Math.min(count, max - (there?.count ?? 0));
      if (n <= 0) return;
      take(n);
      bag[to] = { item, count: (there?.count ?? 0) + n };
    } else if (typeof from === 'number') {
      // Only a whole stack can change places with another.
      if (count < source.count) return this.error(p, 'There is something else there');
      bag[from] = there;
      bag[to] = source;
    } else {
      if (!isStored(there.item)) return this.error(p, 'There is something else there');
      const n = Math.min(count, max);
      take(n);
      stash[there.item] += there.count;
      bag[to] = { item, count: n };
    }
  }

  private withdraw(p: PlayerEntity, item: Stored, count: number) {
    if (!this.near(p, 'stash')) return this.error(p, 'You need to be at the chest');
    if (!STORED.includes(item)) return;
    const want = Math.min(Math.max(0, Math.floor(count)), this.state.stash[item]);
    if (!want) return this.error(p, 'Nothing to withdraw');
    const added = bagAdd(p.bag, item, want, this.cfg.player.stackSize);
    this.state.stash[item] -= added;
    if (added < want) this.error(p, 'Bag full');
  }

  // ------------------------------------------------------------------------
  // The map

  private exploreAround(pos: Vec2) {
    const m = this.state.map;
    const f = this.cfg.zone.forest;
    const rr = this.cfg.zone.fog.revealRadius;
    const c0 = Math.floor((pos.x - rr - f.minX) / m.cellSize);
    const c1 = Math.floor((pos.x + rr - f.minX) / m.cellSize);
    const r0 = Math.floor((pos.z - rr - f.minZ) / m.cellSize);
    const r1 = Math.floor((pos.z + rr - f.minZ) / m.cellSize);
    for (let r = Math.max(0, r0); r <= Math.min(m.rows - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(m.cols - 1, c1); c++) {
        const cx = f.minX + (c + 0.5) * m.cellSize;
        const cz = f.minZ + (r + 0.5) * m.cellSize;
        if (Math.hypot(cx - pos.x, cz - pos.z) <= rr) m.explored[r * m.cols + c] = 1;
      }
    }
  }

  // ------------------------------------------------------------------------
  // Debug

  private debug(p: PlayerEntity, a: DebugAction) {
    const cfg = this.cfg;
    switch (a.kind) {
      case 'set': {
        const v = Math.max(0, a.value);
        if (!Number.isFinite(v)) return;
        if (a.key === 'energyRegen') cfg.player.energyRegenPerSecond = v;
        if (a.key === 'autoAttackMultiplier') cfg.player.autoAttackMultiplier = v;
        if (a.key === 'enemyDamageMultiplier') cfg.enemies.damageMultiplier = v;
        if (a.key === 'shieldBlockChance') cfg.items.gear.ironShield.blockChance = v;
        this.state.tuning[a.key] = v;
        return;
      }
      case 'giveMaterials':
        this.state.stash.wood += 30;
        this.state.stash.ore += 30;
        for (const m of ['herb', 'redcap', 'glowcap'] as const) this.state.stash[m] += 5;
        this.state.stash.pelt += 10;
        this.state.stash.silk += 8;
        this.state.stash.meat += 4;
        this.state.stash.trout += 4;
        this.state.stash.mudwhisker += 4;
        this.state.stash.moonfin += 2;
        this.state.stash.cinderback += 2;
        this.fit(p, 'fishingRod');
        for (const x of SUPPLIES) this.state.stash[x] += 5;
        this.state.stash.heartwood += 20;
        this.state.stash.darkIron += 20;
        this.state.stash.ember += 20;
        for (const m of INGOTS) this.state.stash[m] += 30;
        for (const m of ['woodenHandle', 'heartwoodHandle'] as const) this.state.stash[m] += 5;
        this.emit({ type: 'notice', message: 'Debug: materials added to the stash.', tone: 'info' });
        return;
      case 'killTarget': {
        const t = this.entity(p.targetId);
        if (t && t.type === 'enemy' && t.state !== 'dead') {
          if (t.state === 'reset') t.state = 'chase';
          this.damageEnemy(p, t, t.hp, 'Debug', false, null);
        }
        return;
      }
      case 'fullHeal':
        p.hp = p.maxHp;
        p.energy = p.maxEnergy;
        p.cooldowns = {};
        return;
      case 'equipSet':
        // Replaces weapon and armor, so the fight is tested in exactly this set. The waystone, the bow and the bag are untouched.
        p.equipment = { ...p.equipment, ...DEBUG_GEAR_SETS[a.set] };
        return;
      case 'giveWaystone':
        p.equipment.neck = 'waystone';
        p.cooldowns = {};
        return;
      case 'giveLens':
        for (const item of ['lens', 'lanternFrame'] as const) if (!hasEnough(p, item)) stow(p, item, 1, cfg.player.stackSize);
        return;
      case 'giveLantern':
        this.fit(p, 'lantern');
        return;
      case 'giveHook':
        this.fit(p, 'grapplingHook');
        return;
      case 'giveHeart':
        if (!hasEnough(p, 'foundryHeart')) stow(p, 'foundryHeart', 1, cfg.player.stackSize);
        return;
      case 'giveTools':
        this.fit(p, a.metal === 'iron' ? 'ironAxe' : 'darkIronAxe');
        this.fit(p, a.metal === 'iron' ? 'ironPickaxe' : 'darkIronPickaxe');
        return;
      case 'givePowder':
        stow(p, 'powderCharge', cfg.zone.powder.count, cfg.player.stackSize);
        return;
      case 'openMine':
        this.openRidge();
        this.emit({ type: 'notice', message: 'Debug: the ogre is as good as dead.', tone: 'info' });
        return;
      case 'openFoundry':
        this.state.flags.foundryOpen = true;
        this.emit({ type: 'notice', message: 'Debug: the gate goes to the foundry.', tone: 'info' });
        return;
      case 'buildShop':
        if (!p.made.includes('wolfhideJerkin')) p.made.push('wolfhideJerkin');
        for (const s of Object.values(this.state.entities)) if (s.type === 'structure' && s.unbuilt) s.unbuilt = false;
        Object.assign(this.state.flags, { tools: true, campUp: true, cooked: true, taught: true });
        this.settle();
        return this.placePlayer(p, p.pos, p.yaw);
      case 'giveXp':
        for (const k of SKILLS) this.learn(p, k, 100);
        return;
      case 'giveBow':
        p.equipment.ranged = 'huntersBow';
        p.quiver = stackCap('arrow', cfg.player.stackSize);
        return;
      case 'teleport': {
        if (p.cast) this.cancelCast(p, null);
        // Whatever was chasing you goes home, so you arrive to a fresh fight or a quiet camp.
        this.shakeOffEnemies(p);
        if (a.to === 'foundryFloor') {
          this.state.flags.foundryOpen = true;
          const { shift } = this.cfg.zone.foundry;
          return this.placePlayer(p, { x: 5 + shift.x, z: 36 + shift.z }, -Math.PI / 2);
        }
        if (a.to === 'golem') {
          this.state.flags.foundryOpen = true;
          const { shift, golem } = this.cfg.zone.foundry;
          // On the side of him one comes in by, just outside his notice
          const post = { x: golem.x + shift.x, z: golem.z + shift.z };
          const f = forward(golem.yaw);
          const out = this.cfg.enemies.types.magmaGolem.aggroRadius + 4;
          const at = this.world.resolve({ x: post.x + f.x * out, z: post.z + f.z * out }, cfg.player.radius);
          return this.placePlayer(p, at, yawTo(at, post));
        }
        if (a.to === 'skeletons') {
          this.state.flags.foundryOpen = true;
          const { shift, skeletons } = this.cfg.zone.foundry;
          // Short of the first of them, just outside its notice
          const post = { x: skeletons[0].x + shift.x, z: skeletons[0].z + shift.z };
          const f = forward(skeletons[0].yaw);
          const out = this.cfg.enemies.types.flamingSkeleton.aggroRadius + 3;
          const at = this.world.resolve({ x: post.x + f.x * out, z: post.z + f.z * out }, cfg.player.radius);
          return this.placePlayer(p, at, yawTo(at, post));
        }
        if (a.to === 'base') return this.placePlayer(p, this.cfg.zone.town.wake, this.cfg.zone.town.wake.yaw);
        const gate = this.atGate('thornwood');
        if (a.to === 'gate') return this.placePlayer(p, gate.pos, gate.yaw);
        const base = gate.pos;
        if (a.to === 'insideLair') return this.enterLair(p);
        if (a.to === 'chasm') {
          const { near } = this.cfg.zone.mine.interior.chasm;
          return this.placePlayer(p, { x: near.x, z: near.z - 1 }, 0);
        }
        if (a.to === 'shaman') {
          const { shaman } = this.cfg.zone.lair.interior;
          return this.placePlayer(p, { x: shaman.x, z: shaman.z - cfg.enemies.types.shaman.aggroRadius - 2 }, 0);
        }
        if (a.to === 'insideMine') return this.enterMine(p);
        // Among the dark iron, deep in the mine.
        if (a.to === 'veins') return this.placePlayer(p, { x: -301, z: 75 }, 0.15);
        if (a.to === 'heartPine') {
          const pine = this.world.trees.filter((t) => t.heart).sort((x, y) => dist(x, base) - dist(y, base))[0];
          const at = { x: pine.x, z: pine.z - 4 };
          return this.placePlayer(p, at, yawTo(at, pine));
        }
        const camp = this.cfg.zone.camps.find((c) => c.id === a.to);
        if (camp) {
          const at = { x: camp.x + (camp.x < 0 ? 20 : -20), z: camp.z - 12 };
          return this.placePlayer(p, at, yawTo(at, camp));
        }
        if (a.to === 'spiderRocks') {
          const { spiderRocks } = this.cfg.zone;
          const at = { x: spiderRocks.x - 18, z: spiderRocks.z - 4 };
          return this.placePlayer(p, at, yawTo(at, spiderRocks));
        }
        // In front of the ogre, on the side you would come from, just outside his notice.
        const post = this.cfg.zone.ogre;
        const at = { x: post.x, z: post.z - this.cfg.enemies.types.ogre.aggroRadius - 5 };
        return this.placePlayer(p, at, yawTo(at, post));
      }
    }
  }
}

/** Exposed for tests and the HUD. */
export { bagCount, bagIsEmpty };
