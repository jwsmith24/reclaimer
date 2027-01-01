// The game core: owns all state, validates intents, runs a fixed 10 Hz tick,
// and emits events. It has no Three.js or DOM dependencies so it can move to
// a server later.
import { blowsFor, canWork, extraYield, levelOf, luckySwing, madeAtOnce, pickTier, quickHands, cooldownOf, potionShare, richFind, thrift, biteWait, findsChests, fishesLava, doubleCatch, rareCatch, harderHits, lockedBy, secondWind, SECOND_WIND, weaponSkill, wholeArrows } from './skills';
import { arrowsOf, bagAdd, bagCount, bagIsEmpty, bagRemove, bagSpaceFor, spaceFor, stackCap, stow } from './bag';
import { loadConfig, type AbilityConfig, type EnemySpecialConfig, type GameConfig, type NodeConfig } from './config';
import { CAMPSIDE, partOf, partsOf, roomFor } from './camp';
import { hasPick, isMet, listOpen, nextTalk, QUESTS } from './quests';
import { createInitialState, GATES } from './setup';
import { atHand, autoTarget, canFellOldTrees, hasLens, hasStrongboxKey, holds, isLootableBy, nearestInteraction, radiusOf, salvageOf, stockOf, chestInReach, totalArmor, treeGap } from './interact';
import type {
  AbilityId,
  BagEntity,
  BagSlot,
  BlowKind,
  Cast,
  DebugAction,
  DebugGearSet,
  EnemyEntity,
  Entity,
  GameEvent,
  GameState,
  Intent,
  Material,
  NodeEntity,
  PlayerEntity,
  QuestId,
  StructureKind,
  ShopId,
  SkillId,
  StructureEntity,
  Vec2,
  ZoneId,
  Far,
} from './types';
import { EQUIP_SLOTS, isFood, isGear, isMaterial, isPotion, isStored, isStory, SKILLS, STORED, SUPPLIES, type Stored, type EquipSlot, type FoodId, isUpgrade, type UpgradeId, type GearId, type ItemId, type StackPlace, type Wares } from './types';
import { makeSave, type Save } from './save';
import { heatAt } from './volcano';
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
  wolfhide: { mainHand: 'ironBlade', offHand: null, head: null, chest: 'wolfhideJerkin' },
  iron: { mainHand: 'ironBlade', offHand: 'ironShield', head: 'ironHelmet', chest: 'ironArmor' },
};

const ENGAGED_STATES = new Set(['chase', 'attack', 'flee']);

/** How near an enemy is too near to sleep (m). */
const UNSAFE = 14;

/** Farther from where the hero can be than any lag explains (m). */
const STALE = 12;

/** How far into a swing the tool bites. The hero's animation is timed the same. */
export const BITES = 0.66;
/** Blows of the hammer it takes to make something, and to put something up. */
const MAKING_BLOWS = 3;
const BUILDING_BLOWS = 4;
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

  /** Nothing gets in the way before it is there. */
  private clearSites() {
    this.world.missing = new Set(Object.values(this.state.entities).flatMap((e) => (e.type === 'structure' && e.unbuilt && !this.mends(e.id) ? [e.id] : [])));
  }

  /** Whether it is there from the start, only broken. */
  private mends(id: string) {
    return !!this.cfg.zone.structures.find((x) => x.id === id)?.build?.repair;
  }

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

    for (const e of Object.values(this.state.entities)) {
      if (e.type === 'player') this.updatePlayer(e, dt);
    }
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
    for (const e of Object.values(this.state.entities)) {
      if (e.type === 'enemy') this.updateEnemy(e, dt);
      else if (e.type === 'node' && e.readyAt && now >= e.readyAt) e.readyAt = 0;
    }
    for (const [i, readyAt] of Object.entries(this.state.felledTrees)) {
      if (now >= readyAt) delete this.state.felledTrees[Number(i)];
    }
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
      case 'build':
        return this.startBuilding(p, intent.structureId);
      case 'travel':
        return this.travel(p, intent.to);
      case 'quest':
        return this.quest(p, intent.quest);
      case 'send':
        return this.send(p, intent.material, intent.count);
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
    const state = (this.state = this.newState());
    const p = this.player(state.playerId)!;
    const { now, map } = state;
    // Another device's clock may be ahead of this one, which would leave everything waiting for it.
    const ahead = Math.max(0, save.savedAt - now);
    const at = (t: number) => t - ahead;

    Object.assign(state.flags, save.flags);
    state.startedAt = now - save.playedMs;
    state.stash = { ...save.stash };
    state.jobs = [...save.jobs];
    state.sent = { ...save.sent };
    state.quests = { ...save.quests };
    state.waymark = save.waymark;
    if (save.camp) this.setCamp(save.camp);
    state.stats = { ...save.stats };

    for (const e of Object.values(state.entities)) {
      if (e.type === 'node' && save.nodes[e.id]) e.readyAt = at(save.nodes[e.id]);
      const dead = e.type === 'enemy' && save.dead[e.id];
      if (dead) Object.assign(e, { state: 'dead', hp: 0, pos: { ...dead.pos }, respawnAt: dead.respawnAt && at(dead.respawnAt), loot: dead.loot, lootOwnerId: p.id });
      if (e.type === 'structure' && ((e.structure === 'strongbox' && save.flags.strongboxOpened) || state.jobs.includes(e.id))) e.spent = true;
      if (e.type === 'structure' && e.unbuilt && save.built.includes(e.id)) e.unbuilt = false;
    }
    for (const [i, t] of Object.entries(save.trees)) if (this.world.trees[Number(i)]) state.felledTrees[Number(i)] = at(t);
    if (save.explored.length === map.explored.length) map.explored = Array.from(save.explored, (c) => (c === '1' ? 1 : 0));
    this.clearSites();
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
    this.leaveLens();
    this.openGate();
    if (hero.meal) this.startMeal(p, hero.meal.item, hero.meal.msLeft);
    p.hp = Math.min(p.maxHp, hero.hp);

    // Underground you start again at the way in, since what lives there may have come back around you.
    const below = this.world.below(hero.pos);
    if (below === 'crypt') this.enterCrypt(p);
    else if (below === 'mine') this.enterMine(p);
    else {
      const at = this.world.canWalk(hero.pos) ? hero : { pos: this.cfg.zone.shop.wake, yaw: this.cfg.zone.shop.wake.yaw };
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
    if (!this.near(p, 'campfire')) return this.error(p, 'You need to be at the hearth');
    this.make(p, item, r.count, r.cost);
  }

  /** The bag as it would be, and what the chest would owe, if this were made. Says why not if it can't be. */
  private canMake(p: PlayerEntity, output: Wares, count: number, input: Partial<Record<Material, number>>, chest = true) {
    const cost = Object.entries(input) as [Material, number][];
    const refuse = (why: string) => void this.error(p, why);
    if ((isUpgrade(output) && p.upgrades.includes(output)) || (isStory(output) && p.bag.some((s) => s?.item === output))) return refuse('You already have one');
    if (cost.some(([m, n]) => stockOf(this.state, p, m, chest) < n)) return refuse('Not enough materials');
    // Taken from the bag first, which may be what makes room for the result.
    const bag = p.bag.map((s) => s && { ...s });
    const owed = cost.map(([m, n]) => [m, n - bagRemove(bag, m, n)] as const);
    if (!this.roomFor(p, bag, output, count)) return refuse('Bag full');
    return { bag, owed };
  }

  /** Whether it can be worn at once, or there is space for it in this bag. */
  private roomFor(p: PlayerEntity, bag: PlayerEntity['bag'], output: Wares, count: number) {
    if (isUpgrade(output) || (isGear(output) && !p.equipment[this.cfg.items.gear[output].slot])) return true;
    return spaceFor({ bag, quiver: p.quiver }, output as ItemId, this.cfg.player.stackSize) >= count;
  }

  /** Makes something of what is in the bag and the stash, and puts it on or away. */
  private make(p: PlayerEntity, output: Wares, count: number, input: Partial<Record<Material, number>>, free = false, chest = true): boolean {
    const plan = this.canMake(p, output, count, input, chest);
    if (!plan) return false;
    if (!free) {
      p.bag = plan.bag;
      for (const [m, n] of plan.owed) this.state.stash[m] -= n;
    }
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
      const { name, bagSlots, potionPercent } = this.cfg.items.upgrades[what];
      this.fit(p, what);
      this.emit({ type: 'notice', message: bagSlots ? `${name} added. +${bagSlots} bag slots.` : potionPercent ? `${name} ready. Your potions are stronger now.` : `${name} ready. You mine much faster now.`, tone: 'good' });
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
    // There is nothing like your own fire.
    const recovery = (meal?.restMultiplier ?? 1) * (this.atCamp(p.pos) ? 3 : 1);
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
    if (this.world.isHome(p.pos) && !engaged) {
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
    if (this.updateHeat(p, dt)) return;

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
    if (id === 'waystone' && this.world.isHome(p.pos) && !this.state.waymark) return this.error(p, 'You are already home');
    if (id === 'camp' && !this.canCamp(p)) return;
    if (ab.healPercent && p.hp >= p.maxHp) return this.error(p, 'You are already at full health');
    if (ab.energyPercent && p.energy >= p.maxEnergy) return this.error(p, 'You are already at full energy');
    if (ab.uses) bagRemove(p.bag, ab.uses, 1);

    if (!ab.offGcd) {
      p.gcdUntil = now + this.cfg.abilities.gcd * 1000;
      p.gcdStartedAt = now;
    }
    // The waystone only needs a rest once it has taken you somewhere.
    if (ab.cooldown && id !== 'waystone') p.cooldowns[id] = now + cooldownOf(p, id, this.cfg) * 1000;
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
    if (ab.flashRadius) return this.flash(p, ab.flashRadius);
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

  /** The lantern flares: the dead reel from it, and what is hardly there at all is there for as long as it lasts. */
  private flash(p: PlayerEntity, radius: number) {
    const { now } = this.state;
    this.emit({ type: 'flashed', entityId: p.id, radius });
    for (const e of Object.values(this.state.entities)) {
      if (e.type !== 'enemy' || e.state === 'dead' || e.state === 'reset') continue;
      const { flash } = this.cfg.enemies.types[e.enemyType];
      if (!flash || dist(e.pos, p.pos) > radius || !this.world.clearShot(p.pos, e.pos)) continue;
      if (e.state === 'idle') {
        // Light alone doesn't wake those that lie still.
        if (!flash.solidSeconds) continue;
        this.aggro(e, p.id);
      }
      if (e.cast) {
        this.emit({ type: 'interrupted', sourceId: p.id, targetId: e.id, name: e.cast.name });
        e.cast = null;
      }
      e.staggeredUntil = Math.max(e.staggeredUntil, now + flash.stunSeconds * 1000);
      if (flash.solidSeconds) e.litUntil = now + flash.solidSeconds * 1000;
      this.delaySpecials(e, e.staggeredUntil);
      p.lastCombatAt = now;
    }
  }

  /** Whether blows go straight through it, as they do through a wraith that no light is on. */
  private unreal(t: EnemyEntity) {
    return !!this.cfg.enemies.types[t.enemyType].flash?.solidSeconds && this.state.now >= t.litUntil;
  }

  private slow(t: EnemyEntity, { slow, slowDuration }: AbilityConfig) {
    if (!slow || !slowDuration || t.state === 'reset' || t.state === 'dead' || this.unreal(t)) return;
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
    return id === 'waystone' && !!this.state.waymark && this.world.isHome(p.pos);
  }

  /** Home, by the gate, and from there back to where it was used. */
  private useWaystone(p: PlayerEntity) {
    const { state } = this;
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    const isHome = this.world.isHome(p.pos);
    const back = isHome ? state.waymark : null;
    if (back) {
      state.waymark = null;
      this.placePlayer(p, back.pos, back.yaw);
    } else {
      if (isHome) return;
      state.waymark = { pos: { ...p.pos }, yaw: p.yaw };
      p.cooldowns.waystone = state.now + (this.cfg.abilities.abilities.waystone.cooldown ?? 0) * 1000;
      const { pos, yaw } = this.atGate('shop');
      this.placePlayer(p, pos, yaw);
    }
    this.emit({ type: 'travelled', entityId: p.id });
    this.emit({ type: 'waystone', entityId: p.id, home: !back });
  }

  /** Within reach of its fire. */
  private atCamp(at: Vec2, reach = CAMPSIDE) {
    const { camp } = this.state;
    return !!camp && dist(camp.pos, at) < reach;
  }

  /** Whether it could be tipped out here, or back in. Says why not if it can't. */
  private canCamp(p: PlayerEntity): boolean {
    const refuse = (why: string) => (this.error(p, why), false);
    if (this.isEngaged(p)) return refuse("You can't do that in combat");
    if (this.atCamp(p.pos)) return true;
    if (this.world.inside(p.pos)) return refuse('There is no room for a camp in here');
    if (Object.values(this.state.entities).some((e) => e.type === 'enemy' && e.state !== 'dead' && dist(e.pos, p.pos) < UNSAFE)) return refuse('Something is too close to sleep here');
    if (!roomFor(this.world, p.pos, p.yaw)) return refuse('There is no level, open ground here');
    return true;
  }

  /** Back in, for whoever is standing at it. Anywhere else it comes out there, wherever it was before. */
  private useVase(p: PlayerEntity) {
    if (!this.canCamp(p)) return;
    const up = !this.atCamp(p.pos);
    // The old one is out of the way before there is a new one.
    this.setCamp(null);
    if (up) this.setCamp(roomFor(this.world, p.pos, p.yaw));
    this.emit({ type: 'camp', up });
  }

  private setCamp(camp: GameState['camp']) {
    const { state } = this;
    state.camp = camp;
    this.world.camp = camp ? partsOf(camp) : [];
    delete state.entities['camp-fire'];
    delete state.entities['camp-chest'];
    if (!camp) return;
    const stand = (id: string, structure: StructureKind, name: string, { x, z }: Vec2) => (state.entities[id] = { id, type: 'structure', structure, name, pos: { x, z } });
    stand('camp-fire', 'campfire', 'Campfire', partOf(camp, 'fire'));
    // What goes in here comes out at the shop. He won't say how.
    stand('camp-chest', 'stash', 'Chest', partOf(camp, 'chest'));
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
    if (c.ability === 'camp') {
      if (now < c.endsAt) return;
      p.cast = null;
      return this.useVase(p);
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
  private damageEnemy(src: PlayerEntity, t: EnemyEntity, amount: number, ability: string | null, auto: boolean, skill: SkillId | null) {
    const now = this.state.now;
    if (t.state === 'dead') return;
    if (t.state === 'reset') {
      this.emit({ type: 'missed', sourceId: src.id, targetId: t.id, text: 'Evade' });
      return;
    }
    if (ability !== 'Debug' && this.unreal(t)) {
      src.lastCombatAt = now;
      this.emit({ type: 'missed', sourceId: src.id, targetId: t.id, text: 'Goes right through' });
      if (t.state === 'idle') this.aggro(t, src.id);
      return;
    }
    const { blockChance } = this.cfg.enemies.types[t.enemyType];
    const guarding = (t.state === 'chase' || t.state === 'attack') && !t.cast && now >= t.staggeredUntil && isFacing(t.pos, t.yaw, src.pos, 120);
    if (blockChance && guarding && ability !== 'Debug' && this.rand() < blockChance) {
      src.lastCombatAt = now;
      this.emit({ type: 'blocked', sourceId: src.id, targetId: t.id });
      return;
    }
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
    this.leaveLens(t);
    if (killer.targetId === t.id) killer.targetId = null;
    if (t.enemyType === 'ogre') this.onOgreDefeated();
    if (t.enemyType === 'magmaGolem') this.emit({ type: 'notice', message: this.cfg.zone.volcano.golem.dies, tone: 'good' });
  }

  /** Rolls each loot entry, and each arrow in the body, independently and leaves the drops on the corpse for the killer. */
  private dropLoot(t: EnemyEntity, killer: PlayerEntity) {
    t.loot = [];
    for (const l of this.cfg.enemies.types[t.enemyType].loot ?? []) {
      if (this.rand() < l.chance) t.loot.push({ item: l.item, count: this.randInt(l.min, l.max) });
    }
    const chance = wholeArrows(killer, this.cfg);
    const whole = Array.from({ length: t.arrowsIn }, () => this.rand()).filter((r) => r < chance).length;
    if (whole) t.loot.push({ item: 'arrow', count: whole });
    t.arrowsIn = 0;
    t.lootOwnerId = t.loot.length ? killer.id : null;
  }

  /** Whoever falls last in a goblin camp had the mage's lens, unless it has been found. It is never lost for good: if nobody has it, the next camp to fall does. */
  private leaveLens(last?: EnemyEntity) {
    const p = this.player(this.state.playerId)!;
    if (p.upgrades.includes('lantern') || hasLens(p)) return;
    const all = Object.values(this.state.entities).filter((e): e is EnemyEntity => e.type === 'enemy');
    if (all.some((e) => e.state === 'dead' && e.loot.some((l) => l.item === 'lens'))) return;
    for (const c of this.cfg.zone.camps) {
      const lived = all.filter((e) => e.packId === c.id);
      if (!lived.length || lived.some((e) => e.state !== 'dead')) continue;
      const had = lived.find((e) => e === last) ?? lived[0];
      had.loot.push({ item: 'lens', count: 1 });
      had.lootOwnerId = p.id;
      return;
    }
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
    if (added && (item === 'lens' || item === 'spectralChain')) {
      const quest = item === 'lens' ? 'lens' : 'crypt';
      // Whoever was sent for it is told to take it back (Quests.tsx).
      if (this.state.quests[quest] !== 'active' || !isMet(this.state, p, this.cfg, quest)) this.emit({ type: 'notice', message: this.cfg.quests[quest].found!, tone: 'good' });
      this.openGate();
    }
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
    this.emit({ type: 'notice', message: 'The ogre is dead. The mine is open.', tone: 'good' });
    this.emit({ type: 'notice', message: 'You found a key. It opens the strongbox in this camp.', tone: 'info' });
  }

  /** The way to the ridge and its mine is clear. */
  private openRidge() {
    this.state.flags.ogreDefeated = true;
    const ridge = this.state.map.hexes.find((h) => h.id === 'ridge');
    if (ridge) ridge.status = 'teaser';
  }

  /** The lava rises, and it gets hot down there. Whether it was the end of you. */
  private updateHeat(p: PlayerEntity, dt: number): boolean {
    const { heat, swell } = this.cfg.zone.volcano;
    const { now } = this.state;
    const there = this.world.zoneAt(p.pos) === 'volcano';
    const safe = !there || this.world.inTown(p.pos);
    const y = there ? this.world.heightAt(p.pos.x, p.pos.z) : 0;
    const was = p.heat;
    p.heat = Math.min(1, Math.max(0, p.heat + (safe ? heat.camp : (there && this.drawnOff(p)) || heatAt(y, heat)) * dt));
    if (!there) return false;
    const { level, risesIn } = this.world.lavaAt(now);
    if (y < swell.warnBelow) {
      const before = this.world.lavaAt(now - dt * 1000).risesIn;
      if (risesIn <= swell.warnSeconds && before > swell.warnSeconds) this.emit({ type: 'notice', message: swell.coming, tone: 'warn' });
      if (before < risesIn) this.emit({ type: 'notice', message: swell.over, tone: 'good' });
    }
    if (p.heat >= heat.warnAt && was < heat.warnAt) this.emit({ type: 'notice', message: heat.warning, tone: 'warn' });
    const share = y < level ? heat.lavaHurts : p.heat >= 1 ? heat.hurts : 0;
    if (!share) return false;
    p.hp -= p.maxHp * share * dt;
    // Nothing mends while it burns.
    p.lastCombatAt = now;
    if (p.hp > 0) return false;
    this.killPlayer(p);
    return true;
  }

  /** How fast the heat goes from around somebody, if whatever they are fighting is drawing it in. */
  private drawnOff(p: PlayerEntity): number | undefined {
    for (const e of Object.values(this.state.entities)) {
      const draws = e.type === 'enemy' && e.targetId === p.id && this.cfg.enemies.types[e.enemyType].drawsHeat;
      if (draws) return draws;
    }
  }

  private killPlayer(p: PlayerEntity) {
    const now = this.state.now;
    const deathPos = { ...p.pos };
    this.emit({ type: 'died', entityId: p.id });

    // Everything you carry drops, equipped gear included. Only what the story hangs on stays with you.
    const items = p.bag.filter((s): s is BagSlot => !!s && !isStory(s.item)).map((s) => ({ ...s }));
    for (const slot of EQUIP_SLOTS) {
      const g = p.equipment[slot];
      if (g) items.push({ item: g, count: 1 });
      p.equipment[slot] = null;
    }
    if (p.quiver) items.push({ item: 'arrow', count: p.quiver });
    p.quiver = 0;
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

    p.bag = p.bag.map((s) => (s && isStory(s.item) ? s : null));
    this.endMeal(p);
    p.hp = p.maxHp;
    p.energy = p.maxEnergy;
    p.cast = null;
    p.targetId = null;
    p.auras = [];
    p.heat = 0;
    p.sprinting = false;
    p.deaths++;
    this.state.waymark = null;
    const { wake, name } = this.cfg.zone.shop;
    const { camp } = this.state;
    const where = `You died and woke ${camp ? 'at your camp' : `in ${name.replace('The', 'the')}`}`;
    if (camp) this.placePlayer(p, camp.wake, camp.yaw);
    else this.placePlayer(p, wake, wake.yaw);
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
    if (e.enemyType === 'magmaGolem') this.emit({ type: 'notice', message: this.cfg.zone.volcano.golem.wakes, tone: 'warn' });
    if (!ec.packAggro) return;
    for (const o of Object.values(this.state.entities)) {
      if (o.type === 'enemy' && o.packId === e.packId && o.state === 'idle') this.aggro(o, targetId);
    }
  }

  private resetEnemy(e: EnemyEntity) {
    e.state = 'reset';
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
      if (e.respawnAt !== null && now >= e.respawnAt && !this.atCamp(e.spawn, UNSAFE)) {
        e.state = 'idle';
        e.hp = e.maxHp;
        e.pos = { ...e.spawn };
        e.yaw = e.spawnYaw;
        e.fledOnce = false;
        e.respawnAt = null;
        e.nextWanderAt = now + 3000;
        e.loot = [];
        e.lootOwnerId = null;
      }
      return;
    }
    e.auras = e.auras.filter((a) => a.expiresAt > now);
    const speed = ec.speed * this.slowFactor(e.auras);

    if (e.state === 'idle') {
      for (const p of Object.values(this.state.entities)) {
        if (p.type !== 'player' || this.world.inTown(p.pos)) continue;
        if (dist(p.pos, e.pos) <= ec.aggroRadius) {
          this.aggro(e, p.id);
          return;
        }
      }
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
    if (!p || p.type !== 'player' || this.world.inTown(p.pos) || dist(e.pos, e.spawn) > ec.leashDistance) {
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
    // Of the specials that are due, the one that has waited longest goes first.
    const sp = (ec.specials ?? [])
      .filter((s) => now >= (e.nextSpecialAt[s.id] ?? 0) && gap <= s.startRange)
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

    if (ec.keepsOff && gap > ec.attackRange && gap <= ec.keepsOff) {
      e.state = 'attack';
      e.yaw = yawTo(e.pos, p.pos);
      return;
    }
    if (gap > ec.attackRange) {
      e.state = 'chase';
      this.stepToward(e, p.pos, speed, dt, this.radiusOf(e) + this.radiusOf(p) + ec.attackRange * 0.7);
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
    const others = Object.values(this.state.entities)
      .filter((o): o is EnemyEntity => o.type === 'enemy' && o.id !== e.id && o.state !== 'dead' && dist(o.pos, e.pos) < 4)
      .map((o) => ({ x: o.pos.x, z: o.pos.z, r: this.radiusOf(o) }));
    const next = this.world.resolve({ x: e.pos.x + f.x * step, z: e.pos.z + f.z * step }, r, others);
    if (this.world.inTown(next)) return false;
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
      if (structure === 'cryptDoor' || structure === 'cryptExit') return this.useCrypt(p, t);
      if (structure === 'mineDoor' || structure === 'mineExit') return this.useMine(p, t);
      if (structure === 'strongbox') return this.tryStrongbox(p, t);
      if (structure === 'job') return this.startJob(p, t);
      if (structure === 'mage') return this.emit({ type: 'openPanel', entityId: p.id, panel: 'talk', structureId: t.id });
      if (structure === 'gate') return this.useGate(p, t);
      this.emit({ type: 'openPanel', entityId: p.id, panel: structure, structureId: t.id });
    }
  }

  private finishOpening(p: PlayerEntity, s: StructureEntity, to?: Far) {
    if (s.structure === 'cryptDoor') this.enterCrypt(p);
    else if (s.structure === 'mineDoor') this.enterMine(p);
    else if (s.structure === 'strongbox') this.openStrongbox(p, s);
    else if (s.structure === 'job') this.finishJob(s);
    else if (s.structure === 'gate' && to) this.goThrough(p, to);
  }

  // ------------------------------------------------------------------------
  // The mage, and his gate

  /** Takes on what he is asking, or tells him that it is done, whichever it is time for. */
  private quest(p: PlayerEntity, quest: QuestId) {
    const talk = nextTalk(this.state, p, this.cfg);
    if (talk?.quest !== quest) return;
    if (!this.near(p, 'mage')) return this.error(p, 'Too far away');
    const { quests } = this.state;
    if (talk.what === 'offer') {
      quests[quest] = 'active';
      return this.emit({ type: 'questStarted', quest });
    }
    const { takes, gives } = this.cfg.quests[quest];
    let at = -1;
    for (const item of takes ?? []) {
      at = p.bag.findIndex((x) => x?.item === item);
      p.bag[at] = null;
    }
    if (gives && 'upgrade' in gives) this.fit(p, gives.upgrade);
    // There was a waystone in the crypt once, so somebody may have one already.
    else if (gives && p.equipment.neck !== gives.gear && !p.bag.some((x) => x?.item === gives.gear)) {
      if (p.equipment.neck) p.bag[at] = { item: gives.gear, count: 1 };
      else p.equipment.neck = gives.gear;
    }
    quests[quest] = 'done';
    this.emit({ type: 'questDone', quest });
  }

  /** For the debug panel: everything before this one is done, and this one under way. */
  private skipTo(quest: QuestId) {
    const { quests } = this.state;
    for (const q of QUESTS.slice(0, QUESTS.indexOf(quest))) quests[q] = 'done';
    this.fit(this.player(this.state.playerId)!, 'vase');
    quests[quest] ??= 'active';
  }

  /** Enough heartwood holds the gate open to somewhere farther off. */
  private openGate() {
    const { flags, sent } = this.state;
    const { count } = this.cfg.zone.order.lines.find((l) => l.material === 'heartwood')!;
    if (flags.volcanoOpen || (sent.heartwood ?? 0) < count) return;
    flags.volcanoOpen = true;
  }

  /** From outside there is one way through it, and from the shop as many as the mage can hold open. */
  private useGate(p: PlayerEntity, s: StructureEntity) {
    if (s.id !== GATES.shop) return this.step(p, s, 'shop');
    if (this.state.flags.volcanoOpen) return this.emit({ type: 'openPanel', entityId: p.id, panel: 'gate', structureId: s.id });
    this.step(p, s, 'thornwood');
  }

  private travel(p: PlayerEntity, to: ZoneId) {
    const s = this.entity(GATES.shop);
    if (s?.type !== 'structure' || this.gap(p, s) > this.cfg.player.interactRange) return this.error(p, 'Too far away');
    if (to === 'volcano' && !this.state.flags.volcanoOpen) return;
    this.step(p, s, to);
  }

  private step(p: PlayerEntity, gate: StructureEntity, to: Far) {
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const { now } = this.state;
    p.cast = { kind: 'gather', name: 'Stepping through the gate', ability: null, startedAt: now, endsAt: now + this.cfg.zone.gate.seconds * 1000, targetId: gate.id, to };
  }

  private goThrough(p: PlayerEntity, to: Far) {
    const from = this.world.isHome(p.pos) ? 'shop' : this.world.zoneAt(p.pos);
    // It would only take you back to where you have just come from.
    this.state.waymark = null;
    if (to === 'volcano') this.state.flags.volcanoSeen = true;
    p.targetId = null;
    const { pos, yaw } = this.atGate(to);
    this.placePlayer(p, pos, yaw);
    this.emit({ type: 'travelled', entityId: p.id });
    this.emit({ type: 'throughGate', entityId: p.id, from, to });
  }

  // ------------------------------------------------------------------------
  // Mending and building what is missing from the shop

  /** What is to go up under this id, if it can. Says why not. */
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
    if (site) this.beginBlows(p, 'build', `${this.mends(id) ? 'Repairing' : 'Building'} the ${site.s.name}`, BUILDING_BLOWS, { targetId: id });
  }

  private finishBuilding(p: PlayerEntity, st: StructureEntity) {
    const site = this.siteAt(p, st.id);
    if (!site) return;
    for (const [m, n] of Object.entries(site.build.cost) as [Material, number][]) this.state.stash[m] -= n - bagRemove(p.bag, m, n);
    st.unbuilt = false;
    this.emit({ type: 'built', structureId: st.id });
    this.clearSites();
    // Out from under it
    this.placePlayer(p, p.pos, p.yaw);
    this.emit({ type: 'notice', message: `${st.name} ${this.mends(st.id) ? 'repaired' : 'built'}. ${site.build.does}`, tone: 'good' });
  }

  // ------------------------------------------------------------------------
  // The order

  private send(p: PlayerEntity, material: Material, wanted: number) {
    if (!this.near(p, 'mage')) return this.error(p, 'Too far away');
    if (!listOpen(this.state)) return;
    const { sent } = this.state;
    const { lines } = this.cfg.zone.order;
    const line = lines.find((l) => l.material === material);
    if (!line) return;
    const n = Math.min(Math.floor(wanted), line.count - (sent[material] ?? 0), stockOf(this.state, p, material));
    if (!(n > 0)) return;
    this.state.stash[material] -= n - bagRemove(p.bag, material, n);
    sent[material] = (sent[material] ?? 0) + n;
    this.emit({ type: 'sent', material, count: n });
    if (sent[material] < line.count) return;
    if (line.flag) this.state.flags[line.flag] = true;
    if (line.gives) this.fit(p, line.gives);
    this.emit({ type: 'orderFilled', material, all: lines.every((l) => (sent[l.material] ?? 0) >= l.count) });
    this.openGate();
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
    const what = c.treeIndex !== undefined ? this.world.trees[c.treeIndex] : (this.entity(c.targetId)?.pos ?? (kind === 'brew' ? p.pos : undefined));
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

  /** Nothing takes the place of a spider whose nest is gone. */
  private sentAway(e: EnemyEntity) {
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
    const { darkIron, found } = this.cfg.zone.strongbox;
    bagAdd(p.bag, 'darkIron', darkIron, this.cfg.player.stackSize);
    this.emit({ type: 'itemAdded', entityId: p.id, item: 'darkIron', count: darkIron });
    this.emit({ type: 'notice', message: found, tone: 'good' });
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
    if (!this.state.flags.ogreDefeated) return this.error(p, door.lockedMessage);
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const now = this.state.now;
    p.cast = { kind: 'gather', name: 'Ducking under the boards', ability: null, startedAt: now, endsAt: now + door.openSeconds * 1000, targetId: s.id };
  }

  private enterMine(p: PlayerEntity) {
    if (p.cast) this.cancelCast(p, null);
    this.placePlayer(p, this.cfg.zone.mine.interior.entry, 0);
    this.emit({ type: 'travelled', entityId: p.id });
  }

  // ------------------------------------------------------------------------
  // The crypt

  /** The door, and the stairs back up. */
  private useCrypt(p: PlayerEntity, s: StructureEntity) {
    const { door } = this.cfg.zone.crypt;
    if (s.structure === 'cryptExit') {
      this.shakeOffEnemies(p);
      this.placePlayer(p, { x: door.x - 1.8, z: door.z }, -Math.PI / 2);
      this.emit({ type: 'travelled', entityId: p.id });
      return;
    }
    if (this.isEngaged(p)) return this.error(p, "You can't do that in combat");
    if (p.cast) return this.error(p, 'Another action is in progress');
    const now = this.state.now;
    p.cast = { kind: 'gather', name: 'Forcing the door', ability: null, startedAt: now, endsAt: now + door.openSeconds * 1000, targetId: s.id };
  }

  private enterCrypt(p: PlayerEntity) {
    if (p.cast) this.cancelCast(p, null);
    this.placePlayer(p, this.cfg.zone.crypt.interior.entry, 0);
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
    if (nc.skill === 'mining' && !hasPick(this.state, p, this.cfg)) return this.error(p, 'You have nothing to break rock with yet');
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
      endsAt: now + (nc.gatherSeconds ?? 0) * 1000,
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
  }

  /** Rolls a yield into the bag. Returns the time the source is ready again. */
  private harvest(p: PlayerEntity, nc: NodeConfig): number {
    let count = this.randInt(nc.yieldMin, nc.yieldMax) + extraYield(p, nc, this.cfg);
    if (nc.skill) {
      const chance = richFind(p, nc.skill, this.cfg);
      if (chance && this.rand() < chance) {
        count *= 2;
        this.emit({ type: 'notice', message: nc.skill === 'mining' ? 'Motherlode! Double ore.' : 'Windfall! Double wood.', tone: 'good' });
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
    const lava = this.world.zoneAt(p.pos) === 'volcano';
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
  // The camp: chest, forge and workbench

  /** The forge or the workbench, if the player is close enough to it and it can be used, or the flask, if they have it. */
  private shopAt(p: PlayerEntity, id: ShopId) {
    if (id === 'flask') return p.upgrades.includes('thirstyFlask') ? this.cfg.shops.flask : void this.error(p, 'You need the Thirsty Flask');
    const at = this.entity(id);
    if (at?.type !== 'structure' || at.unbuilt) return void this.error(p, 'You need to build that first');
    if (!this.near(p, id)) return void this.error(p, 'Too far away');
    return this.cfg.shops[id];
  }

  /** What can be made there, if the player knows how. */
  private wareAt(p: PlayerEntity, id: ShopId, output: Wares) {
    const shop = this.shopAt(p, id);
    const w = shop?.makes.find((x) => x.output === output && holds(x.when, this.state));
    if (!shop || !w) return null;
    if (!canWork(p, shop, w, this.cfg)) return void this.error(p, `Requires ${this.cfg.skills.skills[shop.skill].name} ${w.level}`);
    return { shop, w };
  }

  private order(p: PlayerEntity, id: ShopId, output: Wares) {
    const at = this.wareAt(p, id, output);
    if (!at || !this.canMake(p, output, madeAtOnce(p, at.shop.skill, at.w, this.cfg), at.w.input, chestInReach(p, id, this.world))) return;
    // The mage's hammer saves a hit on whatever is forged.
    const blows = MAKING_BLOWS - +quickHands(p, at.shop.skill, this.cfg) - +(id === 'forge' && this.state.flags.orderFilled);
    this.beginBlows(p, id === 'forge' ? 'forge' : id === 'flask' ? 'brew' : 'build', at.shop.verb, blows, { targetId: id, making: output });
  }

  private finishMaking(p: PlayerEntity, id: ShopId, output: Wares) {
    const at = this.wareAt(p, id, output);
    const count = at ? madeAtOnce(p, at.shop.skill, at.w, this.cfg) : 1;
    // Using up materials may be what makes room for it.
    const free = !!at && this.roomFor(p, p.bag, output, count) && this.rand() < thrift(p, at.shop.skill, this.cfg);
    if (!at || !this.make(p, output, count, at.w.input, free, chestInReach(p, id, this.world))) return;
    this.emit({ type: 'made', shop: id, item: output });
    if (free) this.emit({ type: 'notice', message: 'Nothing wasted! You used no materials.', tone: 'good' });
    const first = !p.made.includes(output);
    if (first) p.made.push(output);
    this.learn(p, at.shop.skill, at.w.xp * (first ? this.cfg.skills.firstTimeMultiplier : 1));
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
    // The fire and the chest at the camp are as good as those at home.
    const at = { campfire: 'camp-fire', stash: 'camp-chest' }[structureId];
    return [structureId, at].some((id) => {
      const s = id && this.entity(id);
      return !!s && !(s.type === 'structure' && s.unbuilt) && dist(s.pos, p.pos) <= range;
    });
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
        this.fit(p, 'thirstyFlask');
        for (const x of SUPPLIES) this.state.stash[x] += 5;
        this.state.stash.heartwood += 20;
        this.state.stash.darkIron += 20;
        this.state.stash.ember += 20;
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
      case 'giveVase':
        return this.fit(p, 'vase');
      case 'giveLens':
        this.skipTo('lens');
        for (const item of cfg.quests.lens.takes!) if (!p.bag.some((x) => x?.item === item)) stow(p, item, 1, cfg.player.stackSize);
        return;
      case 'giveChain':
        this.skipTo('crypt');
        if (!p.bag.some((x) => x?.item === 'spectralChain')) stow(p, 'spectralChain', 1, cfg.player.stackSize);
        return;
      case 'giveLantern':
        this.skipTo('crypt');
        this.fit(p, 'lantern');
        return;
      case 'giveTools':
        p.equipment.mainHand = a.metal === 'iron' ? 'ironAxe' : 'darkIronAxe';
        this.fit(p, a.metal === 'iron' ? 'ironPickaxe' : 'darkIronPickaxe');
        return;
      case 'openMine':
        this.openRidge();
        this.emit({ type: 'notice', message: 'Debug: the mine is open.', tone: 'info' });
        return;
      case 'openVolcano':
        this.state.flags.volcanoOpen = true;
        this.emit({ type: 'notice', message: 'Debug: the gate goes to the volcano.', tone: 'info' });
        return;
      case 'buildShop':
        // Past the first trips, and sent out for whatever a forge is good for
        this.skipTo('lens');
        if (!p.made.includes('wolfhideJerkin')) p.made.push('wolfhideJerkin');
        for (const s of Object.values(this.state.entities)) if (s.type === 'structure' && s.unbuilt) s.unbuilt = false;
        this.clearSites();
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
        if (a.to === 'craterFloor') {
          this.state.flags.volcanoOpen = true;
          const { shift, crater } = this.cfg.zone.volcano;
          return this.placePlayer(p, { x: crater.x + shift.x + 20, z: crater.z + shift.z + 1 }, -Math.PI / 2);
        }
        if (a.to === 'golem') {
          this.state.flags.volcanoOpen = true;
          const { shift, golem } = this.cfg.zone.volcano;
          // On the side of him the path comes down, just outside his notice
          const post = { x: golem.x + shift.x, z: golem.z + shift.z };
          const f = forward(golem.yaw);
          const out = this.cfg.enemies.types.magmaGolem.aggroRadius + 4;
          const at = this.world.resolve({ x: post.x + f.x * out, z: post.z + f.z * out }, cfg.player.radius);
          return this.placePlayer(p, at, yawTo(at, post));
        }
        if (a.to === 'skeletons') {
          this.state.flags.volcanoOpen = true;
          const { shift, skeletons } = this.cfg.zone.volcano;
          // Up the path from the first of them, just outside its notice
          const post = { x: skeletons[0].x + shift.x, z: skeletons[0].z + shift.z };
          const f = forward(skeletons[0].yaw);
          const out = this.cfg.enemies.types.flamingSkeleton.aggroRadius + 3;
          const at = this.world.resolve({ x: post.x + f.x * out, z: post.z + f.z * out }, cfg.player.radius);
          return this.placePlayer(p, at, yawTo(at, post));
        }
        if (a.to === 'base') return this.placePlayer(p, this.cfg.zone.shop.wake, this.cfg.zone.shop.wake.yaw);
        const gate = this.atGate('thornwood');
        if (a.to === 'gate') return this.placePlayer(p, gate.pos, gate.yaw);
        const base = gate.pos;
        if (a.to === 'insideCrypt') return this.enterCrypt(p);
        if (a.to === 'wraith') {
          const { wraith } = this.cfg.zone.crypt.interior;
          return this.placePlayer(p, { x: wraith.x, z: wraith.z - cfg.enemies.types.wraith.aggroRadius - 2 }, 0);
        }
        if (a.to === 'insideMine') return this.enterMine(p);
        // Among the dark iron, deep in the mine.
        if (a.to === 'veins') return this.placePlayer(p, { x: -301, z: 56.5 }, 0.15);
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
        // On the trail to the crypt, short of its goblins.
        if (a.to === 'crypt') return this.placePlayer(p, { x: 50, z: 50 }, yawTo({ x: 50, z: 50 }, this.cfg.zone.crypt.door));
        // In front of the ogre's post on the camp side, just outside his notice.
        const post = this.cfg.zone.ogre;
        const f = (this.cfg.enemies.types.ogre.aggroRadius + 5) / dist(post, base);
        const at = { x: post.x + (base.x - post.x) * f, z: post.z + (base.z - post.z) * f };
        return this.placePlayer(p, at, yawTo(at, post));
      }
    }
  }
}

/** Exposed for tests and the HUD. */
export { bagCount, bagIsEmpty };
