// The game core: owns all state, validates intents, runs a fixed 10 Hz tick,
// and emits events. It has no Three.js or DOM dependencies so it can move to
// a server later.
import { arrowsOf, bagAdd, bagCount, bagIsEmpty, bagRemove, bagSpaceFor, spaceFor, stackCap, stow } from './bag';
import { loadConfig, type EnemySpecialConfig, type GameConfig, type NodeConfig, type PersonConfig, type RoadLine } from './config';
import { createEnemy, createInitialState } from './setup';
import { autoTarget, canAskOf, canFellOldTrees, canPay, costText, escortOf, hasAbility, hasStrongboxKey, hasWorker, holds, isLootableBy, isWorking, knownRecipes, livesHere, nearestInteraction, nextTalk, radiusOf, scrapOf, stockOf, totalArmor, tenderOf, turnsIn, treeGap } from './interact';
import type {
  AbilityId,
  BagEntity,
  BagSlot,
  BuildingId,
  BuildingState,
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
  Quest,
  RoadState,
  Rumor,
  StructureEntity,
  Vec2,
} from './types';
import { goalProgress, packQuest, stepDone, stepNeeds } from './quests';
import { EQUIP_SLOTS, isFood, isGear, isMaterial, isRelic, MATERIALS, type EquipSlot, type FoodId, isUpgrade, type GearId, type ItemId, type RelicId, type StackPlace, type WorkOutput } from './types';
import { cartAt, haulerAt, seatAt, wagonAt } from './road';
import { makeSave, type Save } from './save';
import { dist, forward, inRect, isFacing, mulberry32, World, yawTo } from './world';

export const TICK_MS = 100;

export interface GameOptions {
  config?: GameConfig;
  /** Clock in milliseconds. Defaults to Date.now so work orders use real time. */
  clock?: () => number;
  seed?: number;
}

/** Close enough: a last step rounds to a hair's breadth short. */
const ARRIVED = 0.01;
/** An arrow hits whoever is this close to where it was aimed (meters). */
const ARROW_WIDE = 0.9;
/** Those who don't come back once they are dead, by the pack they belong to. */
const ONCE = new Set(['cart', 'seal', 'road']);
/** An enemy going home that gets no closer for this long is stuck on something. */
const WEDGED_MS = 1500;
/** How fast an arrow flies, in meters per second. */
const ARROW_SPEED = 42;

const DEBUG_GEAR_SETS: Record<DebugGearSet, Omit<PlayerEntity['equipment'], 'neck' | 'ranged'>> = {
  // The best you can wear before the ogre falls.
  wolfhide: { mainHand: 'ironBlade', offHand: null, head: 'wolfhideHelmet', chest: 'wolfhideJerkin' },
  iron: { mainHand: 'ironBlade', offHand: 'ironShield', head: 'ironHelmet', chest: 'ironArmor' },
};

const ENGAGED_STATES = new Set(['chase', 'attack', 'flee']);

/** How far off the player has to be, in meters, for somebody new to come unseen. */
const ARRIVE_BEYOND = 45;
/** After a meal, before there is any use in the same again. */
const FULL_SECONDS = 60;
/** Less will do for somebody who comes to the outpost, behind its palisade. */
const ARRIVE_HOME = 34;
/** And for somebody to be gone from the road, and already here. */
const OUT_OF_SIGHT = 21;

export class Game {
  readonly cfg: GameConfig;
  readonly world: World;
  state: GameState;
  private events: GameEvent[] = [];
  private readonly clock: () => number;
  private readonly rand: () => number;
  private bagSeq = 0;
  private lastRidgeNoticeAt = 0;
  /** People who have come and not been noticed yet. */
  private newcomers = new Set<string>();
  private smallTalks = 0;
  private swingAt: Record<string, number> = {};
  /** Where the player has walked, for whoever is following to walk after them. */
  private trail: Vec2[] = [];
  /** What has already been remarked on, by its place in the list. */
  private remarked = new Set<number>();
  /** The player has just been put somewhere else, and saw nothing of what happened on the way. */
  private jumped = false;
  /** Arrows in the air. */
  private loosed: { landsAt: number; from: EnemyEntity; at: Vec2; damage: number; name: string }[] = [];
  private shots: { landsAt: number; from: PlayerEntity; to: EnemyEntity; damage: number; ability: string }[] = [];

  constructor(opts: GameOptions = {}) {
    this.cfg = opts.config ?? loadConfig();
    this.clock = opts.clock ?? Date.now;
    this.rand = mulberry32(opts.seed ?? 42);
    this.world = new World(this.cfg.zone, this.cfg.jobs);
    this.state = this.newState();
    for (const who of this.cfg.people) if (!who.arrives) this.settle(who);
    this.exploreAround(this.player(this.state.playerId)!.pos);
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
      this.damageEnemy(s.from, s.to, s.damage, s.ability, false);
    }
    const down = this.loosed.filter((s) => now >= s.landsAt);
    this.loosed = this.loosed.filter((s) => now < s.landsAt);
    for (const s of down) {
      const p = this.player(this.state.playerId)!;
      if (p.hp > 0 && dist(p.pos, s.at) <= ARROW_WIDE) this.damagePlayer(s.from, p, s.damage, s.name);
      else this.emit({ type: 'missed', sourceId: s.from.id, targetId: p.id, text: 'Avoided!' });
    }
    for (const e of Object.values(this.state.entities)) {
      if (e.type === 'enemy' && e.packId !== 'haulers') this.updateEnemy(e, dt);
      else if (e.type === 'node' && e.readyAt && now >= e.readyAt) e.readyAt = 0;
    }
    for (const [i, readyAt] of Object.entries(this.state.felledTrees)) {
      if (now >= readyAt) delete this.state.felledTrees[Number(i)];
    }
    if (this.state.road) return this.updateRoad(this.state.road, dt);
    this.updateEscort(dt);
    this.updateBuildings();
    this.layOutGoods();
    this.updateRumors();
    this.updateCart();
    this.updateSites();
    this.updateSupplies();
    this.updatePeople();
    this.updateQuests();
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
      case 'interact':
        if (intent.treeIndex !== undefined) return this.chopTree(p, intent.treeIndex);
        return this.interact(p, intent.targetId, !!intent.lootAll);
      case 'chat': {
        const who = this.entity(intent.targetId);
        if (who?.type !== 'structure' || who.structure !== 'person' || who.spent) return;
        if (!this.near(p, who.id)) return this.error(p, 'Too far away');
        if (who.escort?.down) return this.startHelpUp(p, who);
        return this.talk(p, who);
      }
      case 'skipRoad':
        return this.arrive(p, null);
      case 'escort':
        return this.askAlong(p, intent.who, intent.come);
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
      case 'acceptQuest':
        return this.acceptQuest(p, intent.questId);
      case 'deposit':
        return this.deposit(p);
      case 'eat':
        return this.eat(p, intent.bagIndex);
      case 'scrap':
        return this.scrap(p, intent.bagIndex, intent.item);
      case 'moveStack':
        return this.moveStack(p, intent.from, intent.to, intent.count);
      case 'withdraw':
        return this.withdraw(p, intent.material, intent.count);
      case 'build':
        return this.build(p, intent.building);
      case 'workOrder':
        return this.workOrder(p, intent.building, intent.output, intent.count);
      case 'collect':
        return this.collect(p, intent.building, intent.output);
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
    return makeSave(this.state, this.cfg);
  }

  /** Starts over from saved progress. Time has gone on meanwhile, so work ordered back then may well be done. */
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
    state.cluesFound = [...save.cluesFound];
    state.told = [...save.told];
    state.jobs = [...save.jobs];
    state.supplies = Object.fromEntries(Object.entries(save.supplies).map(([id, t]) => [id, at(t)]));
    this.newcomers.clear();
    this.trail = [];
    this.remarked.clear();
    state.stats = { ...save.stats };
    for (const [id, b] of Object.entries(save.buildings) as [BuildingId, BuildingState][]) {
      state.buildings[id] = {
        built: b.built,
        construction: b.construction && { startedAt: at(b.construction.startedAt), endsAt: at(b.construction.endsAt) },
        queue: b.queue.map((q) => ({ output: q.output, endsAt: at(q.endsAt) })),
        ready: [...b.ready],
      };
    }

    for (const who of this.cfg.people) if (!(who.arrives || who.leaves) || save.people.includes(who.id)) this.settle(who);
    this.makeRoom();
    if (save.flags.cartAmbushed) this.addCartGoblins();
    if (save.flags.smithSaved) this.saveSmith();

    for (const e of Object.values(state.entities)) {
      if (e.type === 'node' && save.nodes[e.id]) e.readyAt = at(save.nodes[e.id]);
      const dead = e.type === 'enemy' && save.dead[e.id];
      if (dead) Object.assign(e, { state: 'dead', hp: 0, pos: { ...dead.pos }, respawnAt: dead.respawnAt && at(dead.respawnAt), loot: dead.loot, lootOwnerId: p.id });
      if (e.type === 'structure' && ((e.structure === 'tomb' && save.flags.amuletFound) || (e.structure === 'strongbox' && save.flags.recipesFound))) e.spent = true;
    }
    for (const [i, t] of Object.entries(save.trees)) if (this.world.trees[Number(i)]) state.felledTrees[Number(i)] = at(t);
    if (save.explored.length === map.explored.length) map.explored = Array.from(save.explored, (c) => (c === '1' ? 1 : 0));
    const ridge = map.hexes.find((h) => h.id === 'ridge');
    if (ridge && save.flags.ogreDefeated) ridge.status = 'teaser';

    this.bagSeq = 0;
    for (const { id, pos, items, droppedAt, rumor } of save.packs) {
      this.bagSeq = Math.max(this.bagSeq, Number(id.slice('bag-'.length)));
      state.entities[id] = { id, type: 'bag', name: 'Your Dropped Pack', pos, items, droppedAt, ownerId: p.id };
      this.addPackRumor(id, rumor);
    }
    // One that is not in the save is new to the game, or was over before anybody asked. If it is over, there is no news in that.
    const saved = new Map(save.quests.map((q) => [q.id, q]));
    // The charter used to be under way without anybody to hand it over.
    const charter = state.quests.find((q) => q.id === 'charter');
    if (charter && saved.get('charter')?.status !== 'offered') {
      charter.status = 'active';
      if (!state.told.includes('wick-charter')) state.told.push('wick-charter');
    }
    // Edda used to say who she was all in one go.
    if (state.told.includes('edda-hello') && !state.told.includes('edda-intro')) state.told.push('edda-intro');
    const over = (q: Quest) => stepNeeds(q.steps.at(-1)!.goal) <= goalProgress(q.steps.at(-1)!.goal, state, p, this.cfg, this.world);
    state.quests = state.quests.filter((q) => saved.has(q.id) || !over(q));
    for (const q of state.quests) {
      const was = saved.get(q.id);
      if (!was) continue;
      q.status = was.status;
      q.steps.forEach((s, i) => (s.have = Math.min(s.need, was.have[i] ?? 0)));
    }

    const { hero } = save;
    this.setName(p, hero.name);
    Object.assign(p, {
      bag: hero.bag,
      equipment: { ...hero.equipment },
      quiver: hero.quiver,
      upgrades: [...hero.upgrades],
      deaths: hero.deaths,
      cooldowns: Object.fromEntries(Object.entries(hero.cooldowns).map(([id, t]) => [id, at(t)])),
    });
    if (hero.meal) this.startMeal(p, hero.meal.item, hero.meal.msLeft);
    p.hp = Math.min(p.maxHp, hero.hp);

    // Underground you start again at the way in, since what lives there may have come back around you.
    const below = this.world.below(hero.pos);
    if (below === 'crypt') this.enterCrypt(p);
    else if (below === 'mine') this.enterMine(p);
    else {
      const { forest, outpost } = this.cfg.zone;
      const there = inRect(hero.pos, forest) || inRect(hero.pos, outpost);
      this.placePlayer(p, there ? hero.pos : this.cfg.zone.respawnPoint, there ? hero.yaw : 0);
      this.emit({ type: 'travelled', entityId: p.id });
    }
    if (save.escorting && this.canEscort()) {
      this.setOut();
      this.bringAlong(p);
    }
    this.updateSites();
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
      (e) => e.type === 'enemy' && (e.targetId === p.id || e.targetId === this.cfg.zone.crypt.escort.who) && ENGAGED_STATES.has(e.state),
    );
  }

  private weaponDamage(p: PlayerEntity, slot: EquipSlot = 'mainHand') {
    const w = p.equipment[slot];
    return w ? (this.cfg.items.gear[w].damage ?? this.cfg.items.unarmedDamage) : this.cfg.items.unarmedDamage;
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
    if (this.isEngaged(p)) return this.error(p, "You can't eat in the middle of a fight");
    const { name, health, energyPerSecond, seconds } = this.cfg.items.food[item];
    // Another one starts the time over, so one straight after the last would be wasted.
    const fed = p.auras.find((a) => a.id === 'fed' && a.meal?.item === item);
    if (fed && fed.expiresAt - this.state.now > (seconds - FULL_SECONDS) * 1000) return this.error(p, 'You are too full to eat another yet');
    bagRemove(p.bag, item, 1);
    const hp = p.hp;
    const before = p.maxHp;
    this.startMeal(p, item, seconds * 1000);
    // The new health comes full, but eating again is not a way to heal.
    p.hp = Math.min(p.maxHp, hp + Math.max(0, p.maxHp - before));
    this.emit({ type: 'ate', entityId: p.id, item });
    this.emit({ type: 'notice', message: `You eat the ${name}. +${health} health and +${energyPerSecond} energy a second and quicker recovery for ${Math.round(seconds / 60)} minutes.`, tone: 'good' });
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
    const { items, player } = this.cfg;
    const r = knownRecipes(this.state.flags, this.cfg).find((x) => x.output === item);
    if (!r) return;
    if (!this.atWork(p, 'campfire')) return this.error(p, 'You need to be at the campfire');
    const cost = Object.entries(r.cost) as [Material, number][];
    if (cost.some(([m, n]) => stockOf(this.state, p, m) < n)) return this.error(p, 'Not enough materials');
    // Taken from the bag first, which may be what makes room for the result.
    const bag = p.bag.map((s) => s && { ...s });
    const owed = cost.map(([m, n]) => [m, n - bagRemove(bag, m, n)] as const);
    const wear = isGear(item) && !p.equipment[items.gear[item].slot];
    if (!wear && spaceFor({ bag, quiver: p.quiver }, item, player.stackSize) < r.count) return this.error(p, 'Bag full');
    p.bag = bag;
    for (const [m, n] of owed) this.state.stash[m] -= n;
    if (isGear(item)) {
      const { name } = items.gear[item];
      const where = this.giveGear(p, item) === 'equipped' ? 'It is ready to use.' : 'It is in your bag.';
      this.emit({ type: 'notice', message: `${name} made. ${where}`, tone: 'good' });
    } else {
      stow(p, item, r.count, player.stackSize);
      this.emit({ type: 'itemAdded', entityId: p.id, item, count: r.count });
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
    if (this.world.inOutpost(p.pos) && !engaged) {
      p.hp = p.maxHp;
      p.energy = p.maxEnergy;
    }

    if (p.cast) this.updateCast(p);

    // Auto-attack while in melee range and facing a live hostile target.
    const t = this.entity(p.targetId);
    const busy = p.cast && (p.cast.kind === 'gather' || p.cast.kind === 'channel' || p.cast.ability === 'shoot');
    if (t && t.type === 'enemy' && t.state !== 'dead' && !busy && now >= p.swingReadyAt) {
      if (
        this.gap(p, t) <= pc.meleeRange &&
        isFacing(p.pos, p.yaw, t.pos, this.cfg.abilities.facingConeDegrees)
      ) {
        p.swingReadyAt = now + pc.swingIntervalSeconds * 1000;
        const dmg = Math.round(this.variance(this.weaponDamage(p) * pc.autoAttackMultiplier));
        this.damageEnemy(p, t, dmg, null, true);
      }
    }

    this.exploreAround(p.pos);

    const ridge = this.cfg.zone.ridge;
    if (dist(p.pos, ridge) < 8 && now - this.lastRidgeNoticeAt > 10000) {
      this.lastRidgeNoticeAt = now;
      this.emit({
        type: 'notice',
        message: this.state.flags.ogreDefeated
          ? ridge.message
          : 'Rockfall chokes the way north-east. Something at the old ore camp keeps anyone from clearing it.',
        tone: 'info',
      });
    }
  }

  private move(p: PlayerEntity, pos: Vec2, yaw: number, sprint: boolean) {
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z) || !Number.isFinite(yaw)) return;
    // On the wagon you go where it goes.
    if (this.state.road?.phase === 'riding') {
      p.yaw = yaw;
      return;
    }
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

  private tabTarget(p: PlayerEntity) {
    const candidates = Object.values(this.state.entities)
      .filter(
        (e): e is EnemyEntity =>
          e.type === 'enemy' &&
          e.state !== 'dead' &&
          dist(e.pos, p.pos) <= 40 &&
          isFacing(p.pos, p.yaw, e.pos, this.cfg.abilities.facingConeDegrees),
      )
      .sort((a, b) => dist(a.pos, p.pos) - dist(b.pos, p.pos));
    if (!candidates.length) {
      this.error(p, 'No enemies in front of you');
      return;
    }
    const i = candidates.findIndex((c) => c.id === p.targetId);
    p.targetId = candidates[(i + 1) % candidates.length].id;
  }

  // ------------------------------------------------------------------------
  // Abilities and casts

  private castAbility(p: PlayerEntity, id: AbilityId) {
    const now = this.state.now;
    const ab = this.cfg.abilities.abilities[id];
    if (!ab || !hasAbility(p.equipment, id, this.cfg)) return;
    if (p.cast) return this.error(p, 'Another action is in progress');
    if ((!ab.offGcd && now < p.gcdUntil) || now < (p.cooldowns[id] ?? 0)) return this.error(p, 'Ability is not ready yet');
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
    if (ab.herbCost && bagCount(p.bag, 'herb') < ab.herbCost) return this.error(p, 'You need a herb in your bag');
    if (ab.arrowCost && arrowsOf(p) < ab.arrowCost) return this.error(p, 'You are out of arrows');
    if (ab.healPercent && p.hp >= p.maxHp) return this.error(p, 'You are already at full health');

    if (!ab.offGcd) {
      p.gcdUntil = now + this.cfg.abilities.gcd * 1000;
      p.gcdStartedAt = now;
    }
    if (ab.cooldown) p.cooldowns[id] = now + ab.cooldown * 1000;

    if (ab.castTime <= 0) {
      p.energy -= ab.energyCost;
      this.applyAbility(p, id);
      return;
    }
    if (ab.herbCost) bagRemove(p.bag, 'herb', ab.herbCost);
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
    if (ab.healPercent) return this.healPlayer(p, Math.round(ab.healPercent * p.maxHp), ab.name);
    if (ab.wardSeconds) {
      p.auras = p.auras.filter((a) => a.id !== 'ward');
      p.auras.push({ id: 'ward', name: 'Warded', magnitude: ab.wardBlockChance ?? 1, expiresAt: this.state.now + ab.wardSeconds * 1000 });
      this.emit({ type: 'warded', entityId: p.id, ability: ab.name });
      return;
    }
    const t = this.entity(p.targetId);
    if (!t || t.type !== 'enemy') return;
    const dmg = Math.round(this.variance(this.weaponDamage(p, ab.weaponSlot) * (ab.weaponMultiplier ?? 0)));
    if (ab.arrowCost) {
      // Spares in the bag top the quiver up as it is used.
      p.quiver -= ab.arrowCost - bagRemove(p.bag, 'arrow', ab.arrowCost);
      const flightMs = Math.round((dist(p.pos, t.pos) / ARROW_SPEED) * 1000);
      this.shots.push({ landsAt: this.state.now + flightMs, from: p, to: t, damage: dmg, ability: ab.name });
      this.emit({ type: 'shot', sourceId: p.id, targetId: t.id, flightMs });
      return;
    }
    if (ab.slow && ab.slowDuration && t.state !== 'reset') {
      t.auras = t.auras.filter((a) => a.id !== 'slow');
      t.auras.push({ id: 'slow', name: 'Slowed', magnitude: ab.slow, expiresAt: this.state.now + ab.slowDuration * 1000 });
    }
    if (ab.interrupts && t.cast?.interruptible) this.interruptEnemy(p, t);
    if (dmg > 0) this.damageEnemy(p, t, dmg, ab.name, false);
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
    if (c.kind === 'gather') {
      if (now >= c.endsAt) {
        p.cast = null;
        const s = this.entity(c.targetId);
        if (c.treeIndex !== undefined) this.finishChop(p, c.treeIndex);
        else if (s?.type === 'structure') this.finishOpening(p, s);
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
    if (reason) this.error(p, c.kind === 'gather' ? `${reason}: gathering stopped` : `${reason}: ${c.name}`);
  }

  // ------------------------------------------------------------------------
  // Damage and death

  private damageEnemy(src: PlayerEntity, t: EnemyEntity, amount: number, ability: string | null, auto: boolean) {
    const now = this.state.now;
    if (t.state === 'dead') return;
    if (t.state === 'reset') {
      this.emit({ type: 'missed', sourceId: src.id, targetId: t.id, text: 'Evade' });
      return;
    }
    amount = Math.min(amount, t.hp);
    t.hp -= amount;
    src.lastCombatAt = now;
    if (auto) this.state.stats.autoAttackDamage += amount;
    else this.state.stats.abilityDamage += amount;
    this.emit({ type: 'damageDealt', sourceId: src.id, targetId: t.id, amount, ability, auto });
    if (t.state === 'idle' || t.targetId === 'joss') this.aggro(t, src.id);
    // Already on its feet, so it need not get up again.
    else if (t.targetId === this.cfg.zone.crypt.escort.who) t.targetId = src.id;
    if (t.hp <= 0) return this.killEnemy(t, src);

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
    const ward = p.auras.find((a) => a.id === 'ward' && a.expiresAt > this.state.now)?.magnitude ?? 0;
    const roll = onShield || ward ? this.rand() : 1;
    if (roll < Math.max(onShield, ward)) {
      p.lastCombatAt = this.state.now;
      this.emit({ type: 'blocked', sourceId: src.id, targetId: p.id, ward: roll >= onShield });
      return;
    }
    amount = Math.max(1, Math.round(amount * this.cfg.enemies.damageMultiplier * (1 - totalArmor(p.equipment, this.cfg))));
    p.hp -= amount;
    p.lastCombatAt = this.state.now;
    this.emit({ type: 'damageDealt', sourceId: src.id, targetId: p.id, amount, ability, auto: !ability });
    if (p.cast && (p.cast.kind === 'gather' || p.cast.kind === 'channel')) this.cancelCast(p, 'Interrupted');
    if (p.hp <= 0) this.killPlayer(p);
  }

  private killEnemy(t: EnemyEntity, killer: PlayerEntity) {
    const ec = this.cfg.enemies.types[t.enemyType];
    t.hp = 0;
    t.state = 'dead';
    t.cast = null;
    t.auras = [];
    t.targetId = null;
    t.moving = false;
    t.respawnAt = ec.respawnSeconds === null || ONCE.has(t.packId!) || this.sentAway(t) ? null : this.state.now + ec.respawnSeconds * 1000;
    this.state.stats.enemiesKilled++;
    this.emit({ type: 'died', entityId: t.id });
    this.dropLoot(t, killer);
    if (killer.targetId === t.id) killer.targetId = null;
    if (t.enemyType === 'ogre') this.onOgreDefeated();
  }

  /** Rolls each loot entry, and each arrow in the body, independently and leaves the drops on the corpse for the killer. */
  private dropLoot(t: EnemyEntity, killer: PlayerEntity) {
    t.loot = [];
    for (const l of this.cfg.enemies.types[t.enemyType].loot ?? []) {
      if (this.rand() < l.chance) t.loot.push({ item: l.item, count: this.randInt(l.min, l.max) });
    }
    const chance = this.cfg.abilities.abilities.shoot.arrowRecoverChance ?? 0;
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
    this.state.flags.ogreDefeated = true;
    const ridge = this.state.map.hexes.find((h) => h.id === 'ridge');
    if (ridge) ridge.status = 'teaser';
    this.emit({ type: 'notice', message: 'The mine is yours. With the ogre gone, the old seams can be worked again.', tone: 'good' });
    this.emit({ type: 'notice', message: 'An iron key hangs from the ogre\'s belt. Something in this camp was worth locking up.', tone: 'info' });
  }

  private killPlayer(p: PlayerEntity) {
    // The others see to it that nobody is left on the road.
    if (this.state.road) return this.arrive(p, this.cfg.zone.road.beaten);
    const now = this.state.now;
    const deathPos = { ...p.pos };
    this.emit({ type: 'died', entityId: p.id });

    // Everything you carry drops, equipped gear included.
    const items = p.bag.filter((s): s is BagSlot => !!s).map((s) => ({ ...s }));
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
      const templates = this.cfg.rumors.death.templates;
      const text = templates[this.bagSeq % templates.length].replace(
        '{area}',
        this.world.nearestAreaName(deathPos),
      );
      this.addPackRumor(bag.id, text);
    }

    p.bag = p.bag.map(() => null);
    this.endMeal(p);
    p.hp = p.maxHp;
    p.energy = p.maxEnergy;
    p.cast = null;
    p.targetId = null;
    p.auras = [];
    p.sprinting = false;
    p.deaths++;
    this.placePlayer(p, this.cfg.zone.respawnPoint, 0);
    this.emit({
      type: 'notice',
      message: items.length
        ? 'You wake by the campfire, empty-handed. Your pack and gear lie where you fell. Check the rumor board, or whittle a sword at the campfire.'
        : 'You wake by the campfire.',
      tone: 'warn',
    });
    this.shakeOffEnemies(p);
  }

  /** Moves the player somewhere else at once, and tells the client to follow. */
  private placePlayer(p: PlayerEntity, pos: Vec2, yaw: number) {
    this.jumped = true;
    p.pos = this.world.resolve(pos, this.cfg.player.radius);
    p.yaw = yaw;
    p.lastMoveAt = this.state.now;
    this.emit({ type: 'correction', entityId: p.id, pos: { ...p.pos }, yaw });
    this.bringAlong(p);
  }

  /** Sends every enemy that is after the player, or whoever is with them, back to its post. */
  private shakeOffEnemies(p: PlayerEntity) {
    for (const e of Object.values(this.state.entities)) {
      if (e.type === 'enemy' && (e.targetId === p.id || e.targetId === this.cfg.zone.crypt.escort.who) && e.state !== 'dead') this.resetEnemy(e);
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
      if (e.respawnAt !== null && now >= e.respawnAt) {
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
      // The dead are not particular about who has woken them.
      const other = e.enemyType === 'zombie' ? escortOf(this.state, this.cfg) : undefined;
      if (other && !other.escort.down && dist(other.pos, e.pos) <= Math.min(ec.aggroRadius, dist(this.player(this.state.playerId)!.pos, e.pos))) return this.aggro(e, other.id);
      for (const p of Object.values(this.state.entities)) {
        if (p.type !== 'player' || this.world.inOutpost(p.pos)) continue;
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

    if (e.targetId === 'joss' || (e.packId === 'road' && this.entity(e.targetId)?.type === 'structure')) return this.fightSmith(e, speed, dt);
    if (e.targetId === this.cfg.zone.crypt.escort.who) return this.fightEscort(e, speed, dt);

    // chase / attack / flee need a live target outside the outpost, within leash.
    const p = this.entity(e.targetId);
    if (!p || p.type !== 'player' || this.world.inOutpost(p.pos) || dist(e.pos, e.spawn) > ec.leashDistance) {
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

  /** Move toward a point; returns false once within `stopDist`. Enemies never enter the outpost, nor pass through things unless `through`. */
  private stepToward(e: EnemyEntity, to: Vec2, speed: number, dt: number, stopDist: number, through = false): boolean {
    const d = dist(e.pos, to);
    if (d <= stopDist + ARRIVED) return false;
    const step = Math.min(speed * dt, d - stopDist);
    const yaw = yawTo(e.pos, to);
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
    const inGate = Math.abs(next.z) < 1.5 && Math.abs(next.x) <= this.cfg.zone.outpost.gateHalfWidth + 0.5;
    if (this.world.inOutpost(next) || inGate) return false;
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
    if (this.state.felledTrees[index]) return this.error(p, 'There is nothing left to gather here');
    this.beginGather(p, this.cfg.nodes.oldTree, { targetId: null, treeIndex: index });
  }

  private finishChop(p: PlayerEntity, index: number) {
    if (this.state.felledTrees[index]) return;
    this.state.felledTrees[index] = this.harvest(p, this.cfg.nodes.oldTree);
  }

  private interact(p: PlayerEntity, targetId?: string, lootAll = false) {
    const range = this.cfg.player.interactRange;
    let t: Entity | undefined;
    if (targetId) {
      t = this.entity(targetId);
      if (!t) return;
      if (t.type === 'enemy' && t.state !== 'dead') return this.setTarget(p, t.id);
      if (this.gap(p, t) > range) return this.error(p, 'Too far away');
      t = tenderOf(t, this.state, this.cfg) ?? t;
    } else {
      const near = nearestInteraction(this.state, this.world, this.cfg, p.id, p.pos);
      if (!near) return this.error(p, 'Nothing to interact with nearby');
      if (near.kind === 'tree') return this.chopTree(p, near.index);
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
      if (structure === 'cryptDoor' || structure === 'cryptExit' || structure === 'tomb') return this.useCrypt(p, t);
      if (structure === 'mineDoor' || structure === 'mineExit') return this.useMine(p, t);
      if (structure === 'wagon') return this.isEngaged(p) ? this.error(p, 'Not while something is trying to kill you') : this.arrive(p, null);
      if (structure === 'person') return t.escort?.down ? this.startHelpUp(p, t) : this.greet(p, t);
      if (structure === 'hunter') this.findHunter();
      if (structure === 'strongbox') return this.tryStrongbox(p, t);
      if (structure === 'goods') return this.takeGoods(p, t.plot!);
      if (structure === 'job') return this.startJob(p, t);
      if (structure === 'clue') this.findClue(t.id);
      this.emit({ type: 'openPanel', entityId: p.id, panel: structure, structureId: t.id });
    }
  }

  private finishOpening(p: PlayerEntity, s: StructureEntity) {
    if (s.structure === 'cryptDoor') this.enterCrypt(p);
    else if (s.structure === 'mineDoor') this.enterMine(p);
    else if (s.structure === 'tomb') this.openTomb(p, s);
    else if (s.structure === 'strongbox') this.openStrongbox(p, s);
    else if (s.structure === 'job') this.finishJob(p, s);
    else if (s.escort?.down) Object.assign(s.escort, { down: false, following: true, hp: s.escort.maxHp / 2 });
  }

  // ------------------------------------------------------------------------
  // The people of the outpost

  /** Where somebody who lives here is to be found: at their work, once there is a place for it. */
  private settle(who: PersonConfig) {
    const { id, name } = who;
    const { work } = who;
    const working = !!work && (work.building ? this.state.buildings[work.building].built : holds(work.when, this.state));
    const { x, z, yaw } = working ? work : who;
    this.state.entities[id] = { id, type: 'structure', structure: 'person', name, pos: { x, z }, yaw, settled: true, working };
    this.makeRoom();
  }

  /** Keeps others from walking through people, except those who are walking themselves. */
  private makeRoom() {
    this.world.people = this.cfg.people.flatMap(({ id }) => {
      const e = this.state.entities[id];
      return e && !(e.type === 'structure' && e.escort) ? [{ ...e.pos, r: 0.35 }] : [];
    });
  }

  /** Whether somebody has been and gone. */
  private hasLeft(who: PersonConfig) {
    return !!who.leaves && holds(who.leaves, this.state);
  }

  /** Nobody appears out of the air, or goes into it: they come, and go off to work, while the player is away. */
  private updatePeople() {
    const p = this.player(this.state.playerId);
    if (!p || (this.state.tick % 10 && !this.jumped)) return;
    const { jumped } = this;
    this.jumped = false;
    for (const who of this.cfg.people) {
      const gap = dist(p.pos, who);
      // The palisade hides those who only have to walk up the road.
      const unseen = jumped || (who.met ? Math.min(gap, dist(p.pos, who.met)) > OUT_OF_SIGHT : gap > (this.world.inOutpost(who) ? ARRIVE_HOME : ARRIVE_BEYOND));
      if (this.hasLeft(who)) {
        // Even after a jump, which may have brought the player right up to him.
        if (!unseen || gap < OUT_OF_SIGHT || !this.state.entities[who.id]) continue;
        delete this.state.entities[who.id];
        this.makeRoom();
      } else if (!livesHere(who.id, this.state)) {
        if (!unseen || !holds(who.arrives, this.state)) continue;
        this.settle(who);
        this.newcomers.add(who.id);
      } else if (who.work?.when && !isWorking(who.id, this.state)) {
        if (!unseen || (!jumped && dist(p.pos, who.work) < ARRIVE_BEYOND) || !holds(who.work.when, this.state)) continue;
        this.settle(who);
        this.newcomers.add(who.id);
      } else if (this.newcomers.has(who.id) && dist(p.pos, this.state.entities[who.id].pos) < 20) {
        this.newcomers.delete(who.id);
        const news = isWorking(who.id, this.state) ? (who.work?.arrival ?? who.arrival) : who.arrival;
        if (news) this.emit({ type: 'notice', message: news, tone: 'info' });
      }
    }
  }

  // ------------------------------------------------------------------------
  // The road to the outpost, which every new game begins on

  takeTheRoad() {
    const { state } = this;
    const { road } = this.cfg.zone;
    state.road = { phase: 'riding', since: state.now, waveAt: 0, waves: 0, said: 0, haulAt: null, cartGone: false };
    for (const who of Object.keys(road.people)) Object.assign(state.entities[who], { spent: true, moving: true, yaw: 0 });
    state.entities.wagon = { id: 'wagon', type: 'structure', structure: 'wagon', name: 'The Wagon', pos: { x: 0, z: road.from }, spent: true };
    this.world.people = [];
    this.updateRoad(state.road, 0);
    const p = this.player(state.playerId)!;
    this.placePlayer(p, p.pos, 0);
  }

  private updateRoad(s: RoadState, dt: number) {
    const { state } = this;
    const { now } = state;
    const { road } = this.cfg.zone;
    const p = this.player(state.playerId)!;
    const wagon = wagonAt(road, s, now);
    state.entities.wagon.pos = wagon;
    const t = (now - s.since) / 1000;
    if (s.phase === 'riding') {
      p.pos = seatAt(road, s, now);
      p.lastMoveAt = now;
      for (const [id, { walk }] of Object.entries(road.people)) state.entities[id].pos = { x: wagon.x + walk.x, z: wagon.z + walk.z };
      this.say(s, road.ride, t);
      if (wagon.z < road.stop) return;
      Object.assign(s, { phase: 'fight', since: now, said: 0 });
      this.world.people = [-1.1, 0, 1.1, 3.4, 4.6].map((z) => ({ x: wagon.x, z: wagon.z + z, r: 0.95 }));
      p.targetId = null;
      this.placePlayer(p, { x: wagon.x + road.getOff.x, z: wagon.z + road.getOff.z }, p.yaw);
      return this.nextWave(s);
    }
    this.updateHaul(s);
    const foes = Object.values(state.entities).filter((e): e is EnemyEntity => e.type === 'enemy' && e.packId === 'road' && e.state !== 'dead');
    for (const [id, { stand, fights }] of Object.entries(road.people)) {
      const e = state.entities[id];
      if (e?.type !== 'structure') continue;
      if (id === 'joss' && s.phase === 'after' && t > road.chase.at) {
        if (!this.walk(e, road.cart.takenTo, road.chase.speed, dt) || e.pos.x > 11) delete state.entities.joss;
        continue;
      }
      const spot = { x: wagon.x + stand.x, z: wagon.z + stand.z };
      const foe = fights && foes.filter((f) => dist(f.pos, e.pos) < this.cfg.zone.cart.smith.reach).sort((a, b) => dist(a.pos, e.pos) - dist(b.pos, e.pos))[0];
      if (dist(e.pos, spot) > 0.3 && this.walk(e, spot, 4.4, dt)) continue;
      e.moving = false;
      e.yaw = foe ? yawTo(e.pos, foe.pos) : stand.yaw;
      if (foe) this.strikeBack(e, foe);
    }
    if (s.phase === 'fight') {
      this.say(s, road.waves[s.waves - 1].lines, (now - s.waveAt) / 1000);
      const { left, seconds } = road.nextWave;
      if (s.waves < road.waves.length) {
        if (foes.length <= left || now - s.waveAt > seconds * 1000) this.nextWave(s);
      } else if (!foes.length && s.cartGone) Object.assign(s, { phase: 'after', since: now, said: 0 });
      return;
    }
    this.say(s, road.after, t);
    if (s.said === road.after.length) (state.entities.wagon as StructureEntity).spent = false;
    // Not over the last of what is said.
    if (t >= road.ready.at && t - dt < road.ready.at) this.emit({ type: 'notice', message: road.ready.text, tone: 'info' });
    if (t > road.leaveBy) this.arrive(p, null);
  }

  /** Whatever there is to be said by now. */
  private say(s: RoadState, lines: RoadLine[], t: number) {
    for (; s.said < lines.length && t >= lines[s.said].at; s.said++) {
      const { who, text } = lines[s.said];
      if (this.state.entities[who]) this.emit({ type: 'said', entityId: who, text });
    }
  }

  private nextWave(s: RoadState) {
    const { state } = this;
    const { road } = this.cfg.zone;
    const wave = road.waves[s.waves];
    wave.foes.forEach((f, i) => {
      const at = this.world.resolve({ x: f.x, z: road.stop + f.z }, 0.5);
      const e = createEnemy(this.cfg, `road-${s.waves}-${i}`, f.type, at, yawTo(at, { x: 0, z: road.stop }), 'road');
      // The wagon is what they have come for, however far off they start.
      Object.assign(e, { spawn: { x: 0, z: road.stop + 3 } });
      state.entities[e.id] = e;
      this.aggro(e, f.goesFor ?? state.playerId);
    });
    if (wave.haul) {
      s.haulAt = state.now;
      road.cart.haulers.forEach((_, i) => (state.entities[`hauler-${i}`] = { ...createEnemy(this.cfg, `hauler-${i}`, 'goblin', road.cart.takenTo, 0, 'haulers'), state: 'reset' }));
    }
    Object.assign(s, { waves: s.waves + 1, waveAt: state.now, said: 0 });
  }

  /** The smith's cart goes off into the trees, with nothing to be done about it. */
  private updateHaul(s: RoadState) {
    if (s.haulAt === null) return;
    const { road } = this.cfg.zone;
    const cart = cartAt(road, s, this.state.now);
    road.cart.haulers.forEach((_, i) => {
      const e = this.state.entities[`hauler-${i}`];
      if (!cart) delete this.state.entities[`hauler-${i}`];
      else if (e?.type === 'enemy') {
        const to = haulerAt(road, cart, i);
        e.moving = dist(e.pos, to) > 0.02;
        if (e.moving) e.yaw = yawTo(e.pos, to);
        e.pos = to;
      }
    });
    if (cart) return;
    s.haulAt = null;
    s.cartGone = true;
  }

  /** The gate, at last, whichever way it went on the road. */
  private arrive(p: PlayerEntity, how: string | null) {
    const { state } = this;
    const { road, respawnPoint } = this.cfg.zone;
    if (!state.road) return;
    state.road = null;
    this.loosed = [];
    this.shots = [];
    for (const e of Object.values(state.entities)) if (e.id === 'wagon' || (e.type === 'enemy' && (e.packId === 'road' || e.packId === 'haulers'))) delete state.entities[e.id];
    for (const who of this.cfg.people) {
      if (!who.arrives) this.settle(who);
      else if (who.met) state.entities[who.id] = { id: who.id, type: 'structure', structure: 'person', name: who.name, pos: { x: who.met.x, z: who.met.z }, yaw: who.met.yaw, spent: true };
    }
    Object.assign(p, { hp: how ? Math.ceil(p.maxHp / 2) : p.hp, cast: null, targetId: null, sprinting: false, lastCombatAt: 0 });
    this.placePlayer(p, respawnPoint, 0);
    this.emit({ type: 'travelled', entityId: p.id });
    this.emit({ type: 'notice', message: how ?? road.arrived, tone: how ? 'warn' : 'info' });
  }

  // ------------------------------------------------------------------------
  // The smith and his cart

  private updateCart() {
    const { flags, now } = this.state;
    if (flags.smithSaved || livesHere('joss', this.state)) return;
    const p = this.player(this.state.playerId);
    if (!p) return;
    const { cart } = this.cfg.zone;
    if (!flags.cartAmbushed) {
      if (p.hp <= 0 || dist(p.pos, cart) > cart.near) return;
      flags.cartAmbushed = true;
      this.emit({ type: 'notice', message: cart.shout, tone: 'warn' });
      for (const g of this.addCartGoblins()) g.pos = { ...cart.goblins.find((x) => x.id === g.id)!.from };
    }
    const alive = cart.goblins.map(({ id }) => this.state.entities[id] as EnemyEntity).filter((g) => g.state !== 'dead');
    if (!alive.length) return this.saveSmith();

    // Some go for him to begin with, and go back to it whenever they have nobody better.
    const joss = this.state.entities.joss as StructureEntity;
    for (const g of alive) {
      const { atSmith } = cart.goblins.find((x) => x.id === g.id)!;
      if (g.state === 'idle' && atSmith) Object.assign(g, { state: 'chase', targetId: joss.id, wanderTarget: null, swingReadyAt: now + 600 });
    }
    // He gives as good as he gets, near enough, but leaves the last of it to somebody with a sword.
    const foe = alive.filter((g) => g.state !== 'reset').sort((a, b) => dist(a.pos, joss.pos) - dist(b.pos, joss.pos))[0];
    if (!foe || dist(foe.pos, joss.pos) > cart.smith.reach) return;
    joss.yaw = yawTo(joss.pos, foe.pos);
    this.strikeBack(joss, foe);
  }

  /** One of ours swings at whoever is in reach. */
  private strikeBack(who: StructureEntity, foe: EnemyEntity) {
    const { now } = this.state;
    const { smith } = this.cfg.zone.cart;
    if (now < (this.swingAt[who.id] ?? 0)) return;
    this.swingAt[who.id] = now + smith.swingSeconds * 1000;
    const amount = Math.min(this.randInt(smith.damageMin, smith.damageMax), Math.floor(foe.hp - foe.maxHp * smith.leaves));
    if (amount > 0) {
      foe.hp -= amount;
      this.emit({ type: 'damageDealt', sourceId: who.id, targetId: foe.id, amount, ability: null, auto: true });
    } else this.emit({ type: 'missed', sourceId: who.id, targetId: foe.id, text: 'Dodged' });
  }

  /** A goblin with its mind on the smith. */
  private fightSmith(e: EnemyEntity, speed: number, dt: number) {
    const joss = this.entity(e.targetId);
    if (!joss) return this.resetEnemy(e);
    if (this.goAt(e, joss, speed, dt)) this.emit({ type: 'blocked', sourceId: e.id, targetId: joss.id, ward: false });
  }

  /** Goes after somebody other than the player. Says when it swings at them. */
  private goAt(e: EnemyEntity, who: Entity, speed: number, dt: number): boolean {
    const { now } = this.state;
    const ec = this.cfg.enemies.types[e.enemyType];
    if (now < e.staggeredUntil) return false;
    const reach = this.radiusOf(e) + 0.35 + ec.attackRange * 0.7;
    if (dist(e.pos, who.pos) > reach + 0.4) {
      e.state = 'chase';
      this.stepToward(e, who.pos, speed, dt, reach);
      return false;
    }
    e.state = 'attack';
    e.yaw = yawTo(e.pos, who.pos);
    if (now < e.swingReadyAt) return false;
    e.swingReadyAt = now + ec.swingIntervalSeconds * 1000;
    return true;
  }

  // ------------------------------------------------------------------------
  // Whoever comes along to the crypt

  /** From their asking until they are home again with what they went for. */
  private canEscort() {
    const { who, quest } = this.cfg.zone.crypt.escort;
    const q = this.state.quests.find((x) => x.id === quest);
    return livesHere(who, this.state) && q?.status === 'active' && !this.state.told.includes('anna-back');
  }

  private askAlong(p: PlayerEntity, who: string, come: boolean) {
    const { escort } = this.cfg.zone.crypt;
    if (who !== escort.who || !this.canEscort()) return;
    const e = escortOf(this.state, this.cfg);
    if (!come) {
      if (e && !e.escort.down) e.escort.following = false;
      return;
    }
    if (!this.near(p, who)) return this.error(p, 'Too far away');
    if (this.state.flags.amuletFound && !e) return;
    if (!e) this.setOut();
    else if (!e.escort.down) e.escort.following = true;
    this.trail = [];
  }

  private setOut() {
    const { who, health } = this.cfg.zone.crypt.escort;
    const e = this.state.entities[who] as StructureEntity;
    e.escort = { following: true, hp: health, maxHp: health, down: false, afraid: false };
    this.trail = [];
    this.makeRoom();
  }

  /** Through a door, or wherever else the player has suddenly got to. */
  private bringAlong(p: PlayerEntity) {
    const e = escortOf(this.state, this.cfg);
    if (!e?.escort.following) return;
    const f = forward(p.yaw);
    e.pos = this.world.resolve({ x: p.pos.x - f.x * 1.6, z: p.pos.z - f.z * 1.6 }, 0.35);
    e.yaw = p.yaw;
    if (e.escort.down) Object.assign(e.escort, { down: false, hp: e.escort.maxHp / 2 });
    this.trail = [];
  }

  private goHome(who: string) {
    this.settle(this.cfg.people.find((x) => x.id === who)!);
    this.trail = [];
  }

  private updateEscort(dt: number) {
    const p = this.player(this.state.playerId);
    const e = escortOf(this.state, this.cfg);
    if (!p || !e) return;
    const { escort: cfg } = this.cfg.zone.crypt;
    const { escort } = e;
    const wasMoving = e.moving;
    e.moving = false;
    const gap = dist(e.pos, p.pos);
    const home = this.cfg.people.find((x) => x.id === e.id)!;

    // Back behind the palisade with it, or told to stay there, they go to where they live.
    if (this.world.inOutpost(e.pos) && (this.state.flags.amuletFound || !escort.following)) {
      if (dist(e.pos, home) < 0.5 || !this.walk(e, home, 3.2, dt)) this.goHome(e.id);
      return;
    }
    if (!escort.following && (gap > 60 || this.world.below(e.pos) !== this.world.below(p.pos))) {
      this.goHome(e.id);
      return this.emit({ type: 'notice', message: cfg.wentHome, tone: 'info' });
    }

    const last = this.trail.at(-1);
    if (escort.following && (!last || dist(last, p.pos) > 0.6)) this.trail.push({ ...p.pos });

    const foes = Object.values(this.state.entities).filter((x): x is EnemyEntity => x.type === 'enemy' && (x.targetId === p.id || x.targetId === e.id) && ENGAGED_STATES.has(x.state));
    const nearest = foes.sort((a, b) => dist(a.pos, e.pos) - dist(b.pos, e.pos))[0];
    escort.afraid = !!nearest && dist(nearest.pos, e.pos) < 6;
    escort.busy = false;
    if (escort.down) return;
    if (this.state.seal && this.cutSeal(p, e, escort, dt)) return;
    if (!foes.length) escort.hp = Math.min(escort.maxHp, escort.hp + cfg.healthPerSecond * dt);
    if (nearest && escort.afraid) e.yaw = yawTo(e.pos, nearest.pos);

    if (!foes.length)
      cfg.remarks.forEach((r, i) => {
        if (this.remarked.has(i) || !!r.after !== this.state.flags.amuletFound || dist(e.pos, r) > r.r) return;
        this.remarked.add(i);
        this.emit({ type: 'said', entityId: e.id, text: r.text });
      });
    if (!escort.following) return;

    // They hang back from a fight, and otherwise keep a few steps behind.
    const [from, until] = foes.length ? [10, 6] : [3.2, 2.1];
    if (gap <= (wasMoving ? until : from)) {
      if (gap < 2.1) this.trail = [];
      return;
    }
    for (let i = this.trail.length - 1; i >= 0; i--)
      if (dist(this.trail[i], e.pos) < 1) {
        this.trail.splice(0, i + 1);
        break;
      }
    // Hopelessly behind, or stuck on something: they turn up a little way back.
    if (gap > 28 && this.trail.length > 12) {
      e.pos = { ...this.trail[this.trail.length - 12] };
      this.trail.splice(0, this.trail.length - 11);
    }
    this.walk(e, this.trail[0] ?? p.pos, Math.min(8.4, Math.max(1.6, (gap - 1.6) * 2.4)), dt);
  }

  /** Works through the seal on the tomb, whatever is coming up the passage. Says whether there is still work to do. */
  private cutSeal(p: PlayerEntity, e: StructureEntity, escort: NonNullable<StructureEntity['escort']>, dt: number): boolean {
    const { state } = this;
    const { seal, tomb } = this.cfg.zone.crypt.interior;
    const work = state.seal!;
    // Left alone in there, or told to wait, they give it up, and begin again another time.
    if (!escort.following || p.hp <= 0 || dist(p.pos, tomb) > 24) {
      state.seal = null;
      return false;
    }
    if (dist(e.pos, seal.stand) > 0.2) {
      if (!this.walk(e, seal.stand, 3, dt) && dist(e.pos, seal.stand) < 4) e.pos = { x: seal.stand.x, z: seal.stand.z };
      return true;
    }
    e.yaw = seal.stand.yaw;
    Object.assign(escort, { busy: true, afraid: false });
    work.done += dt;
    for (; work.came < seal.waves.length && work.done >= seal.waves[work.came].at; work.came++) {
      const id = `seal-zombie-${work.came}`;
      const there = state.entities[id];
      if (there?.type === 'enemy' && there.state !== 'dead') continue;
      const from = dist(p.pos, seal.waves[work.came]) < 8 ? seal.otherwise : seal.waves[work.came];
      // This is where it belongs, however far off it gets up.
      const z = createEnemy(this.cfg, id, 'zombie', { x: tomb.x, z: tomb.z - 4 }, 0, 'seal');
      Object.assign(z, { pos: { x: from.x, z: from.z }, state: 'chase', targetId: e.id });
      state.entities[id] = z;
      if (!work.came) this.emit({ type: 'said', entityId: e.id, text: seal.more });
    }
    if (work.done < seal.seconds) return true;
    state.seal = null;
    state.flags.tombUnsealed = true;
    escort.busy = false;
    this.trail = [];
    this.emit({ type: 'said', entityId: e.id, text: seal.done });
    return false;
  }

  /** One step toward a place. Says whether it got them anywhere. */
  private walk(e: StructureEntity, to: Vec2, speed: number, dt: number): boolean {
    const step = Math.min(speed * dt, dist(e.pos, to));
    e.yaw = yawTo(e.pos, to);
    const f = forward(e.yaw);
    const next = this.world.resolve({ x: e.pos.x + f.x * step, z: e.pos.z + f.z * step }, 0.35);
    const got = dist(next, e.pos);
    e.pos = next;
    e.moving = got > step * 0.2;
    return e.moving;
  }

  private fightEscort(e: EnemyEntity, speed: number, dt: number) {
    const who = escortOf(this.state, this.cfg);
    if (!who || who.escort.down || dist(e.pos, e.spawn) > this.cfg.enemies.types[e.enemyType].leashDistance) {
      // There is still the other one.
      const p = this.player(this.state.playerId)!;
      if (who?.escort.down && p.hp > 0 && this.world.below(p.pos) === this.world.below(e.pos)) e.targetId = p.id;
      else this.resetEnemy(e);
      return;
    }
    if (!this.goAt(e, who, speed, dt)) return;
    const ec = this.cfg.enemies.types[e.enemyType];
    const amount = Math.min(who.escort.hp, this.randInt(ec.damageMin, ec.damageMax) * this.cfg.enemies.damageMultiplier);
    who.escort.hp -= amount;
    this.emit({ type: 'damageDealt', sourceId: e.id, targetId: who.id, amount, ability: null, auto: true });
    if (who.escort.hp > 0) return;
    who.escort.down = true;
    this.emit({ type: 'notice', message: this.cfg.zone.crypt.escort.down, tone: 'warn' });
  }

  private startHelpUp(p: PlayerEntity, who: StructureEntity) {
    if (this.isEngaged(p)) return this.error(p, 'Not while something is trying to kill you');
    if (p.cast) return this.error(p, 'Another action is in progress');
    const { now } = this.state;
    p.cast = { kind: 'gather', name: `Helping ${who.name.split(' ')[0]} up`, ability: null, startedAt: now, endsAt: now + this.cfg.zone.crypt.escort.helpUpSeconds * 1000, targetId: who.id };
  }

  private addCartGoblins() {
    const { cart } = this.cfg.zone;
    return cart.goblins.map(({ id, to }) => {
      const g = createEnemy(this.cfg, id, 'goblin', to, yawTo(to, cart), 'cart');
      this.state.entities[id] = g;
      return g;
    });
  }

  private saveSmith() {
    this.state.flags.smithSaved = true;
    const smith = this.state.entities.joss;
    if (smith?.type === 'structure') smith.spent = false;
  }

  /** Somebody with a trade asks what it is you want, once you have met. */
  private greet(p: PlayerEntity, s: StructureEntity) {
    const who = this.cfg.people.find((x) => x.id === s.id)!;
    const { state } = this;
    if (!canAskOf(who, state, this.cfg) || turnsIn(nextTalk(who, state), state) || !who.talks.some((t) => state.told.includes(t.id))) return this.talk(p, s);
    this.newcomers.delete(who.id);
    this.emit({ type: 'openPanel', entityId: p.id, panel: 'person', structureId: s.id });
  }

  private talk(p: PlayerEntity, s: StructureEntity) {
    const who = this.cfg.people.find((x) => x.id === s.id)!;
    this.newcomers.delete(who.id);
    const next = nextTalk(who, this.state);
    const { met } = who;
    if (!next && met && !s.settled) return this.emit({ type: 'openPanel', entityId: p.id, panel: 'person', structureId: s.id, talk: 'met' });
    if (next) {
      if (next.gives && p.equipment[this.cfg.items.gear[next.gives].slot] && bagSpaceFor(p.bag, next.gives, 1) < 1) return this.error(p, 'Bag full');
      this.state.told.push(next.id);
      for (const [m, n] of Object.entries(next.takes ?? {}) as [Material, number][]) this.state.stash[m] -= n - bagRemove(p.bag, m, n);
      if (next.gives) this.giveGear(p, next.gives);
      if (next.sets) this.state.flags[next.sets] = true;
      if (next.starts) this.beginQuest(next.starts);
      const learned = next.sets ? Object.values(this.cfg.buildings.buildings).flatMap((b) => b.workOrders.filter((w) => w.requires === next.sets)) : [];
      if (learned.length) this.emit({ type: 'notice', message: `${who.name.split(' ')[0]} can now make: ${learned.map((w) => this.outputName(w.output)).join(', ')}.`, tone: 'good' });
    }
    const small = who.smallTalk.flatMap((t, i) => (holds(t.when, this.state) ? [i] : []));
    const talk = next?.id ?? String(small[this.smallTalks++ % small.length]);
    this.emit({ type: 'openPanel', entityId: p.id, panel: 'person', structureId: s.id, talk });
  }

  // ------------------------------------------------------------------------
  // Jobs: things to be put right, and what people then bring in

  private updateSites() {
    const { state } = this;
    for (const j of this.cfg.jobs) (state.entities[j.id] as StructureEntity).spent = state.jobs.includes(j.id) || !holds(j.when, state);
  }

  private startJob(p: PlayerEntity, s: StructureEntity) {
    const j = this.cfg.jobs.find((x) => x.id === s.id)!;
    if (s.spent) return this.error(p, 'There is nothing to do here');
    if (!canPay(p, j.cost)) return this.error(p, `You need ${costText(j.cost!)} in your bag`);
    if (this.isEngaged(p)) return this.error(p, 'Not while something is trying to kill you');
    if (p.cast) return this.error(p, 'Another action is in progress');
    const { now } = this.state;
    p.cast = { kind: 'gather', name: j.doing, ability: null, startedAt: now, endsAt: now + j.seconds * 1000, targetId: s.id };
  }

  private finishJob(p: PlayerEntity, s: StructureEntity) {
    const j = this.cfg.jobs.find((x) => x.id === s.id)!;
    if (s.spent || !canPay(p, j.cost)) return;
    for (const [m, n] of Object.entries(j.cost ?? {})) bagRemove(p.bag, m as Material, n);
    s.spent = true;
    this.state.jobs.push(j.id);
    this.emit({ type: 'jobDone', jobId: j.id });
    for (const e of Object.values(this.state.entities)) if (e.type === 'enemy' && e.state === 'dead' && this.sentAway(e)) e.respawnAt = null;
  }

  /** Nothing takes the place of a spider whose nest is gone, or of a goblin whose totem is. */
  private sentAway(e: EnemyEntity) {
    if (e.packId === 'mill') return this.state.jobs.includes(this.cfg.zone.mill.totem);
    if (e.enemyType !== 'spider') return false;
    const { nest } = this.cfg.zone.mine.interior.spiders[Number(e.id.slice('spider-'.length))];
    return !!nest && this.state.jobs.includes(nest);
  }

  private updateSupplies() {
    const { state } = this;
    for (const s of this.cfg.supplies) {
      if (!holds(s.when, state)) continue;
      let next = state.supplies[s.id] ?? state.now + s.seconds * 1000;
      for (; next <= state.now && state.stash[s.material] < s.upTo; next += s.seconds * 1000) state.stash[s.material]++;
      // With no room they wait, and what they would have brought is not owed.
      state.supplies[s.id] = next <= state.now ? state.now + s.seconds * 1000 : next;
    }
  }

  // ------------------------------------------------------------------------
  // The miners' strongbox

  private tryStrongbox(p: PlayerEntity, box: StructureEntity) {
    const { lockedMessage, openSeconds } = this.cfg.zone.strongbox;
    if (box.spent) return this.error(p, 'The strongbox is empty');
    if (!hasStrongboxKey(p)) return this.error(p, lockedMessage);
    if (this.isEngaged(p)) return this.error(p, 'Not while something is trying to kill you');
    if (p.cast) return this.error(p, 'Another action is in progress');
    const now = this.state.now;
    p.cast = { kind: 'gather', name: 'Turning the key', ability: null, startedAt: now, endsAt: now + openSeconds * 1000, targetId: box.id };
  }

  /** Uses up the key and teaches every recipe written down inside. */
  private openStrongbox(p: PlayerEntity, box: StructureEntity) {
    if (box.spent || !bagRemove(p.bag, 'mineKey', 1)) return;
    box.spent = true;
    this.state.flags.recipesFound = true;
    this.emit({ type: 'notice', message: "Inside are the miners' smithing notes. A smith could make something of these.", tone: 'good' });
  }

  // ------------------------------------------------------------------------
  // The old hunter, and the mine

  /** You take his bow, and see how he made his arrows. The bow is no use until it is mended, so it takes up no room. */
  private findHunter() {
    if (this.state.flags.hunterFound) return;
    this.state.flags.hunterFound = true;
    this.beginQuest('hunter');
    this.emit({
      type: 'notice',
      message: 'You take the weathered bow. New campfire recipe: Arrows. The bow has no string.',
      tone: 'good',
    });
  }

  private useMine(p: PlayerEntity, s: StructureEntity) {
    const { door } = this.cfg.zone.mine;
    if (s.structure === 'mineExit') {
      this.shakeOffEnemies(p);
      this.placePlayer(p, { x: door.x, z: door.z - 3.5 }, Math.PI);
      this.emit({ type: 'travelled', entityId: p.id });
      return;
    }
    if (!this.state.flags.ogreDefeated) return this.error(p, door.lockedMessage);
    if (this.isEngaged(p)) return this.error(p, 'Not while something is trying to kill you');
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

  private findClue(id: string) {
    const { cluesFound } = this.state;
    if (cluesFound.includes(id)) return;
    cluesFound.push(id);
    const { clues } = this.cfg.zone.cart;
    this.emit({ type: 'notice', message: `Clue found (${clues.filter((c) => cluesFound.includes(c.id)).length} of ${clues.length}).`, tone: 'good' });
  }

  /** The door, the stairs back up, and the tomb. */
  private useCrypt(p: PlayerEntity, s: StructureEntity) {
    const { door, interior } = this.cfg.zone.crypt;
    if (s.structure === 'cryptExit') {
      this.shakeOffEnemies(p);
      this.placePlayer(p, { x: door.x - 1.8, z: door.z }, -Math.PI / 2);
      this.emit({ type: 'travelled', entityId: p.id });
      return;
    }
    if (this.isEngaged(p)) return this.error(p, 'Not while something is trying to kill you');
    if (s.spent) return this.error(p, 'The tomb is empty');
    if (s.structure === 'tomb') {
      const reader = escortOf(this.state, this.cfg);
      if (!reader || dist(reader.pos, s.pos) > 10) return this.error(p, this.cfg.zone.crypt.escort.unread);
      if (reader.escort.down) return this.error(p, 'Help her up first');
      if (!this.state.flags.tombUnsealed) {
        if (this.state.seal) return this.error(p, 'She is not through the seal yet');
        reader.escort.following = true;
        this.state.seal = { done: 0, came: 0 };
        return this.emit({ type: 'said', entityId: reader.id, text: interior.seal.begins });
      }
    }
    if (p.cast) return this.error(p, 'Another action is in progress');
    const now = this.state.now;
    const [name, seconds] = s.structure === 'cryptDoor' ? ['Forcing the door', door.openSeconds] : ['Shifting the lid', interior.tomb.openSeconds];
    p.cast = { kind: 'gather', name, ability: null, startedAt: now, endsAt: now + seconds * 1000, targetId: s.id };
  }

  private enterCrypt(p: PlayerEntity) {
    if (p.cast) this.cancelCast(p, null);
    this.placePlayer(p, this.cfg.zone.crypt.interior.entry, 0);
    this.emit({ type: 'travelled', entityId: p.id });
  }

  private openTomb(p: PlayerEntity, tomb: StructureEntity) {
    if (tomb.spent) return;
    const g: GearId = 'morvaneAmulet';
    if (!bagAdd(p.bag, g, 1, this.cfg.player.stackSize)) return this.error(p, 'Bag full');
    tomb.spent = true;
    this.state.flags.amuletFound = true;
    this.emit({ type: 'itemAdded', entityId: p.id, item: g, count: 1 });
    this.emit({
      type: 'notice',
      message: `You lift the ${this.cfg.items.gear[g].name} from the tomb. It is warm. Click it in your bag to put it on.`,
      tone: 'good',
    });
  }

  private startGather(p: PlayerEntity, node: NodeEntity) {
    const nc = this.cfg.nodes[node.nodeType];
    if (node.readyAt) return this.error(p, 'There is nothing left to gather here');
    this.beginGather(p, nc, { targetId: node.id });
  }

  private beginGather(p: PlayerEntity, nc: NodeConfig, what: Pick<Cast, 'targetId' | 'treeIndex'>) {
    if (p.cast) return this.error(p, 'Another action is in progress');
    if (bagSpaceFor(p.bag, nc.material, this.cfg.player.stackSize) <= 0) return this.error(p, 'Bag full');
    const now = this.state.now;
    p.cast = {
      kind: 'gather',
      name: `${nc.verb} ${nc.name}`,
      ability: null,
      startedAt: now,
      endsAt: now + nc.gatherSeconds * 1000,
      ...what,
    };
  }

  private finishGather(p: PlayerEntity, nodeId: string | null) {
    const node = this.entity(nodeId);
    if (!node || node.type !== 'node' || node.readyAt) return;
    node.readyAt = this.harvest(p, this.cfg.nodes[node.nodeType]);
  }

  /** Rolls a yield into the bag. Returns the time the source is ready again. */
  private harvest(p: PlayerEntity, nc: NodeConfig): number {
    const count = this.randInt(nc.yieldMin, nc.yieldMax);
    const added = bagAdd(p.bag, nc.material, count, this.cfg.player.stackSize);
    if (added > 0) this.emit({ type: 'itemAdded', entityId: p.id, item: nc.material, count: added });
    if (added < count) this.error(p, 'Bag full');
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
      this.emit({ type: 'notice', message: 'You recover your pack.', tone: 'good' });
      if (p.targetId === bag.id) p.targetId = null;
    } else {
      this.error(p, any ? 'Bag full: some items are still in the pack' : 'Bag full');
    }
  }

  // ------------------------------------------------------------------------
  // Outpost: stash, buildings, work orders

  /** Close enough to have something made there, or to ask the one who makes it. */
  private atWork(p: PlayerEntity, structureId: string) {
    return this.near(p, structureId) || this.cfg.people.some((who) => who.trade?.at === structureId && livesHere(who.id, this.state) && this.near(p, who.id));
  }

  private near(p: PlayerEntity, structureId: string, range = 8) {
    const s = this.entity(structureId);
    return !!s && dist(s.pos, p.pos) <= range;
  }

  private deposit(p: PlayerEntity) {
    if (!this.near(p, 'stash')) return this.error(p, 'You need to be at the outpost stash');
    let n = 0;
    p.bag.forEach((s, i) => {
      if (!s || !isMaterial(s.item)) return;
      this.state.stash[s.item] += s.count;
      n += s.count;
      p.bag[i] = null;
    });
    if (!n) return this.error(p, 'You have no resources to stash');
    this.emit({ type: 'notice', message: `Stashed ${n} resources. They are safe now.`, tone: 'good' });
  }

  /** Breaks down a piece of gear from the bag; its materials go straight into the stash. */
  /** Breaks down what is in a bag slot, the whole stack of it. */
  private scrap(p: PlayerEntity, bagIndex: number, item: GearId | RelicId) {
    if (!this.near(p, 'stash')) return this.error(p, 'You need to be at the outpost stash');
    const slot = p.bag[bagIndex];
    if (!slot || slot.item !== item || !(isGear(item) || isRelic(item))) return;
    const gc = isGear(item) ? this.cfg.items.gear[item] : this.cfg.items.relics[item];
    const scrap = scrapOf(item, this.cfg);
    if (!scrap) return this.error(p, `The ${gc.name} is not something you break down`);
    p.bag[bagIndex] = null;
    for (const [m, n] of Object.entries(scrap)) this.state.stash[m as Material] += (n ?? 0) * slot.count;
    this.emit({ type: 'notice', message: `You break down the ${gc.name}. The scraps are in the stash.`, tone: 'good' });
  }

  private moveStack(p: PlayerEntity, from: StackPlace, to: StackPlace, wanted: number) {
    const { bag } = p;
    const { stash } = this.state;
    const known = (at: StackPlace) => (typeof at === 'number' ? at in bag : MATERIALS.includes(at));
    if (from === to || !known(from) || !known(to)) return;
    const atStash = typeof from === 'string' || typeof to === 'string';
    if (atStash && !this.near(p, 'stash')) return this.error(p, 'You need to be at the outpost stash');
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
      if (!isMaterial(item)) return this.error(p, 'Only resources go in the stash');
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
      if (!isMaterial(there.item)) return this.error(p, 'There is something else there');
      const n = Math.min(count, max);
      take(n);
      stash[there.item] += there.count;
      bag[to] = { item, count: n };
    }
  }

  private withdraw(p: PlayerEntity, material: Material, count: number) {
    if (!this.near(p, 'stash')) return this.error(p, 'You need to be at the outpost stash');
    if (!MATERIALS.includes(material)) return;
    const want = Math.min(Math.max(0, Math.floor(count)), this.state.stash[material]);
    if (!want) return this.error(p, 'Nothing to withdraw');
    const added = bagAdd(p.bag, material, want, this.cfg.player.stackSize);
    this.state.stash[material] -= added;
    if (added < want) this.error(p, 'Bag full');
  }

  private hasCost(cost: Partial<Record<Material, number>>, times = 1) {
    return Object.entries(cost).every(([m, n]) => this.state.stash[m as Material] >= (n ?? 0) * times);
  }

  private payCost(cost: Partial<Record<Material, number>>, times = 1) {
    for (const [m, n] of Object.entries(cost)) this.state.stash[m as Material] -= (n ?? 0) * times;
  }

  private build(p: PlayerEntity, id: BuildingId) {
    const bc = this.cfg.buildings.buildings[id];
    const bs = this.state.buildings[id];
    if (!bc || !bs) return;
    if (!this.atWork(p, `plot-${id}`)) return this.error(p, 'You need to be at the building');
    if (bs.built) return this.error(p, 'Already repaired');
    if (bs.construction) return this.error(p, 'Already being repaired');
    if (!hasWorker(bc, this.state)) return this.error(p, 'There is nobody here to work it');
    if (!livesHere(this.cfg.buildings.builder, this.state)) return this.error(p, 'There is nobody here to repair it');
    if (!this.hasCost(bc.cost)) return this.error(p, 'Not enough materials in the stash');
    this.payCost(bc.cost);
    const { now } = this.state;
    bs.construction = { startedAt: now, endsAt: now + bc.buildSeconds * 1000 };
  }

  private workOrder(p: PlayerEntity, id: BuildingId, output: WorkOutput, count: number) {
    const bc = this.cfg.buildings.buildings[id];
    const bs = this.state.buildings[id];
    if (!bc || !bs) return;
    if (!this.atWork(p, `plot-${id}`)) return this.error(p, 'You need to be at the building');
    if (!bs.built) return this.error(p, `Repair the ${bc.name} first`);
    if (!hasWorker(bc, this.state)) return this.error(p, 'There is nobody here to work it');
    const wo = bc.workOrders.find((w) => w.output === output);
    if (!wo) return;
    if (wo.requires && !this.state.flags[wo.requires]) return this.error(p, "You don't know how to make that yet");
    const room = bc.maxQueued - bs.queue.length;
    if (room <= 0) return this.error(p, 'The work order queue is full');
    if (isUpgrade(output)) {
      const started = bs.ready.includes(output) || bs.queue.some((q) => q.output === output);
      if (started || p.upgrades.includes(output)) return this.error(p, 'You only need one of those');
    }
    let n = Math.min(isUpgrade(output) ? 1 : Math.max(1, Math.floor(count)), room);
    while (n > 0 && !this.hasCost(wo.input, n)) n--;
    if (n <= 0) return this.error(p, 'Not enough materials in the stash');
    this.payCost(wo.input, n);
    const now = this.state.now;
    const dur = (wo.seconds * 1000) / this.cfg.buildings.workOrderSpeed;
    let start = Math.max(now, bs.queue[bs.queue.length - 1]?.endsAt ?? now);
    for (let i = 0; i < n; i++) {
      start += dur;
      bs.queue.push({ output, endsAt: start });
    }
  }

  /** Everything on a workshop's table, until something won't fit. */
  private takeGoods(p: PlayerEntity, id: BuildingId) {
    const { ready } = this.state.buildings[id];
    for (let left = ready.length; left; left--) {
      this.collect(p, id, ready[0]);
      if (ready.length >= left) return;
    }
  }

  private collect(p: PlayerEntity, id: BuildingId, out: WorkOutput) {
    const bs = this.state.buildings[id];
    if (!bs) return;
    if (!this.atWork(p, `plot-${id}`) && !this.near(p, `goods-${id}`)) return this.error(p, 'You need to be at the building');
    const i = bs.ready.indexOf(out);
    if (i < 0) return this.error(p, 'Nothing is ready yet');
    if (isUpgrade(out)) {
      bs.ready.splice(i, 1);
      if (p.upgrades.includes(out)) return;
      const uc = this.cfg.items.upgrades[out];
      p.upgrades.push(out);
      for (let k = 0; k < uc.bagSlots; k++) p.bag.push(null);
      this.emit({ type: 'notice', message: `You fit the ${uc.name}. Your bag holds ${uc.bagSlots} more stacks.`, tone: 'good' });
      return;
    }
    if (out === 'arrow') {
      const count = this.cfg.buildings.buildings[id].workOrders.find((w) => w.output === out)?.count ?? 1;
      const { stackSize } = this.cfg.player;
      if (spaceFor(p, out, stackSize) < count) return this.error(p, 'Bag full');
      bs.ready.splice(i, 1);
      stow(p, out, count, stackSize);
      return this.emit({ type: 'itemAdded', entityId: p.id, item: out, count });
    }
    if (!isGear(out)) {
      bs.ready.splice(i, 1);
      this.state.stash[out] += 1;
      return;
    }
    const where = this.giveGear(p, out);
    if (!where) return this.error(p, 'Bag full');
    bs.ready.splice(i, 1);
    if (out === 'ironBlade') this.state.flags.ironBladeCrafted = true;
    const gc = this.cfg.items.gear[out];
    const worn = gc.slot === 'mainHand' ? `You take the ${gc.name} in hand.` : `You put on the ${gc.name}.`;
    this.emit({
      type: 'notice',
      message: where === 'equipped' ? worn : `The ${gc.name} is in your bag. Click it to equip.`,
      tone: 'good',
    });
  }

  private outputName(o: WorkOutput): string {
    if (isGear(o)) return this.cfg.items.gear[o].name;
    return isUpgrade(o) ? this.cfg.items.upgrades[o].name : o;
  }

  private layOutGoods() {
    for (const [id, { ready }] of Object.entries(this.state.buildings)) {
      const table = this.state.entities[`goods-${id}`];
      if (table?.type === 'structure') table.spent = !ready.length;
    }
  }

  private updateBuildings() {
    const now = this.state.now;
    for (const id of Object.keys(this.state.buildings) as BuildingId[]) {
      const bs = this.state.buildings[id];
      const bc = this.cfg.buildings.buildings[id];
      if (bs.construction && now >= bs.construction.endsAt) {
        bs.construction = null;
        bs.built = true;
        for (const who of this.cfg.people) if (who.work?.building === id && livesHere(who.id, this.state)) this.settle(who);
        this.emit({ type: 'notice', message: `${bc.name} built.`, tone: 'good' });
      }
      while (bs.queue.length && bs.queue[0].endsAt <= now) {
        const out = bs.queue.shift()!.output;
        const wo = bc.workOrders.find((w) => w.output === out);
        if (wo?.autoCollect && isMaterial(out as ItemId)) this.state.stash[out as Material] += 1;
        else bs.ready.push(out);
        if (isGear(out) || isUpgrade(out)) {
          const name = this.outputName(out);
          this.emit({ type: 'notice', message: `The ${name} is ready at the ${bc.name}.`, tone: 'good' });
        } else if (out === 'arrow') this.emit({ type: 'notice', message: `${wo?.count} arrows are ready at the ${bc.name}.`, tone: 'good' });
        else if (!bs.queue.some((q) => q.output === out)) {
          this.emit({ type: 'notice', message: 'Lumber Yard: all planks are sawn and stacked in the stash.', tone: 'info' });
        }
      }
    }
  }

  // ------------------------------------------------------------------------
  // Rumors and map

  private addPackRumor(bagId: string, text: string) {
    this.addRumor({
      id: `rumor-${bagId}`,
      text,
      pointsTo: bagId,
      createdAt: this.state.now,
    });
  }

  private addRumor(r: Rumor) {
    this.state.rumors.push(r);
    this.emit({ type: 'rumorAdded', rumorId: r.id });
    this.state.quests.push(packQuest(r));
  }

  private acceptQuest(p: PlayerEntity, id: string) {
    if (!this.near(p, 'board')) return this.error(p, 'You need to be at the rumor board');
    this.beginQuest(id);
  }

  private beginQuest(id: string) {
    const q = this.state.quests.find((x) => x.id === id);
    if (!q || q.status !== 'offered') return;
    q.status = 'active';
    this.emit({ type: 'questStarted', questId: q.id, name: q.name });
  }

  private updateQuests() {
    const { state } = this;
    const p = this.player(state.playerId);
    if (!p) return;
    for (const q of state.quests) {
      if (q.status === 'done') continue;
      for (const s of q.steps) {
        if (!stepDone(s)) s.have = Math.max(s.have, goalProgress(s.goal, state, p, this.cfg, this.world));
      }
      if (!stepDone(q.steps[q.steps.length - 1])) continue;
      const accepted = q.status === 'active';
      q.status = 'done';
      if (accepted) this.emit({ type: 'questCompleted', questId: q.id, name: q.name });
      // One never picked up goes quietly, and recovered packs would only pile up in the log.
      if (!accepted || q.steps[0].goal.type === 'recovered') state.quests = state.quests.filter((x) => x !== q);
    }
  }

  /** Word of a pack comes down once the pack is gone. */
  private updateRumors() {
    const { state } = this;
    for (const r of state.rumors) {
      if (state.entities[r.pointsTo]) continue;
      state.rumors = state.rumors.filter((x) => x !== r);
      this.emit({ type: 'rumorCleared', rumorId: r.id });
    }
  }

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
        if (a.key === 'workOrderSpeed' && v > 0) {
          // Rescale the remaining time of queued orders so the change is felt now.
          const old = cfg.buildings.workOrderSpeed;
          const now = this.state.now;
          for (const bs of Object.values(this.state.buildings)) {
            bs.queue = bs.queue.map((q) => ({ ...q, endsAt: now + ((q.endsAt - now) * old) / v }));
          }
          cfg.buildings.workOrderSpeed = v;
        }
        if (a.key === 'shieldBlockChance') cfg.items.gear.ironShield.blockChance = v;
        const { mercy } = cfg.abilities.abilities;
        if (a.key === 'wardBlockChance') mercy.wardBlockChance = v;
        if (a.key === 'wardSeconds') mercy.wardSeconds = v;
        if (a.key === 'wardCooldown') mercy.cooldown = v;
        this.state.tuning[a.key] = v;
        return;
      }
      case 'giveMaterials':
        this.state.stash.wood += 30;
        this.state.stash.ore += 30;
        this.state.stash.plank += 10;
        this.state.stash.herb += 5;
        this.state.stash.pelt += 10;
        this.state.stash.silk += 8;
        this.state.stash.meat += 4;
        this.emit({ type: 'notice', message: 'Debug: materials added to the stash.', tone: 'info' });
        return;
      case 'killTarget': {
        const t = this.entity(p.targetId);
        if (t && t.type === 'enemy' && t.state !== 'dead') {
          if (t.state === 'reset') t.state = 'chase';
          this.damageEnemy(p, t, t.hp, 'Debug', false);
        }
        return;
      }
      case 'fullHeal':
        p.hp = p.maxHp;
        p.energy = p.maxEnergy;
        p.cooldowns = {};
        return;
      case 'equipSet':
        // Replaces weapon and armor, so the fight is tested in exactly this set. The amulet, the bow and the bag are untouched.
        p.equipment = { ...p.equipment, ...DEBUG_GEAR_SETS[a.set] };
        return;
      case 'giveAmulet':
        p.equipment.neck = 'morvaneAmulet';
        p.cooldowns = {};
        return;
      case 'settle':
        for (const who of cfg.people) if (!livesHere(who.id, this.state) && !this.hasLeft(who)) this.settle(who);
        return;
      case 'giveBow':
        p.equipment.ranged = 'huntersBow';
        p.quiver = stackCap('arrow', cfg.player.stackSize);
        return;
      case 'teleport': {
        this.arrive(p, null);
        if (p.cast) this.cancelCast(p, null);
        // Whatever was chasing you goes home, so you arrive to a fresh fight or a quiet camp.
        this.shakeOffEnemies(p);
        const base = this.cfg.zone.respawnPoint;
        if (a.to === 'base') return this.placePlayer(p, base, 0);
        if (a.to === 'insideCrypt') return this.enterCrypt(p);
        if (a.to === 'insideMine') return this.enterMine(p);
        if (a.to === 'hunter') {
          const { hunter } = this.cfg.zone;
          const at = { x: hunter.x + 7, z: hunter.z - 5 };
          return this.placePlayer(p, at, yawTo(at, hunter));
        }
        if (a.to === 'cart') {
          const { cart } = this.cfg.zone;
          const at = { x: cart.x - 10, z: cart.z - 15 };
          return this.placePlayer(p, at, yawTo(at, cart));
        }
        // On the trail to the crypt, short of its goblins.
        if (a.to === 'crypt') return this.placePlayer(p, { x: 50, z: 50 }, yawTo({ x: 50, z: 50 }, this.cfg.zone.crypt.door));
        // In front of the ogre's post on the outpost side, just outside his notice.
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
