import { useEffect, useRef, useState, type ReactNode } from 'react';
import { arrowsOf, bagCount, stackCap } from '../../core/bag';
import type { AbilityId, Cast, EnemyEntity, EquipSlot, Entity, FoodId, GameState, GearId, ItemId, KeyId, Material, PlayerEntity, StructureKind, SupplyId, UpgradeId, Wares } from '../../core/types';
import { ABILITY_ORDER, FOODS, GEAR, isAmmo, isFood, isGear, isMaterial, isPotion, isRelic, isStored, isSupply, RELICS, SUPPLIES, UPGRADES } from '../../core/types';
import { dist, isFacing } from '../../core/world';
import { bestAxe, bestPick, pickTier, cooldownOf, fishesLava, lockedBy, potionShare } from '../../core/skills';
import { autoTarget, canFellOldTrees, atHand, crowded, hasStrongboxKey, nearestInteraction, salvageOf, totalArmor } from '../../core/interact';
import { HandleIcon, IngotIcon, LensIcon, LanternFrameIcon,
  CloakIcon, HeartIcon, HookIcon, ChargeIcon, PowderIcon, PackIcon, RopeIcon, LanternIcon, FocusedShotIcon, PinningShotIcon, WaystoneIcon, ArrowIcon, AxeIcon, OldPickaxeIcon, BandageIcon, BootIcon, BowIcon, BuckleIcon, ChestIcon, DarkIronIcon, EmberIcon, CinderbackIcon, SearedFishIcon, DarkPickaxeIcon, DoorIcon, FlaskIcon, StopperIcon, RodIcon, FishIcon, MudStewIcon, MudwhiskerIcon, MoonfinIcon, GrilledFishIcon, SupperIcon, EnergyPotionIcon, FistIcon, GlowcapIcon, RedcapIcon, HealthPotionIcon, FlameIcon, HamstringIcon, HeavySwingIcon, HammerIcon, HelmetIcon, HeartwoodIcon, HerbIcon, JerkinIcon, KeyIcon, MapIcon, LockIcon, MeatIcon, OreIcon, PeltIcon, PickaxeIcon, PlateIcon, PurseIcon, RoastIcon, SatchelIcon, ShieldIcon, SilkIcon, StrikeIcon, SwordIcon, WoodIcon } from './icons';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { config, gameStore, localPlayer, onGameEvent, sendIntent, setUi, uiStore, useGame, useUi, world } from '../store';
import { slotProps } from './Slots';
import { press } from './Touch';

/** Re-renders every animation frame while `active`. */
export function useFrameNow(active = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const loop = () => {
      setNow(Date.now());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active]);
  return now;
}

/** A wait in few characters: seconds, or minutes once it is a long one. */
export const shortTime = (ms: number) => (ms > 90_000 ? `${Math.ceil(ms / 60_000)}m` : `${Math.ceil(ms / 1000)}`);

const pct = (a: number, b: number) => `${Math.max(0, Math.min(100, (a / b) * 100))}%`;

function Bar({ value, max, cls, label }: { value: number; max: number; cls: string; label?: string }) {
  return (
    <div className={`bar ${cls}`}>
      <div className="bar-fill" style={{ width: pct(value, max) }} />
      <div className="bar-text">{label ?? `${Math.ceil(value)} / ${max}`}</div>
    </div>
  );
}

function CastProgress({ cast, cls = '' }: { cast: Cast; cls?: string }) {
  const now = useFrameNow(true);
  const t = Math.min(1, (now - cast.startedAt) / (cast.endsAt - cast.startedAt));
  const fill = cast.kind === 'channel' ? 1 - t : t;
  const left = Math.max(0, (cast.endsAt - now) / 1000);
  return (
    <div className={`bar cast ${cast.kind} ${cls} ${cast.interruptible ? 'interruptible' : ''}`}>
      <div className="bar-fill" style={{ width: `${fill * 100}%` }} />
      <div className="bar-text">
        {cast.name} <span className="dim">{left.toFixed(1)}s</span>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------

/** Something is after the player. */
export const inCombat = (s: GameState) =>
  Object.values(s.entities).some((e) => e.type === 'enemy' && e.targetId === s.playerId && e.state !== 'dead' && e.state !== 'reset');

export function PlayerFrame() {
  const p = useGame((s) => localPlayer(s)!);
  const engaged = useGame(inCombat);
  const now = useGame((s) => s.now);
  return (
    <div className={`unit-frame player-frame ${engaged ? 'in-combat' : ''}`}>
      <div className="portrait">{p.equipment.mainHand ? MAT_ICON[p.equipment.mainHand] : <FistIcon />}</div>
      <div className="unit-body">
        <div className="unit-name">
          <span className="player-name">{p.name}</span>
          {engaged ? <span className="combat-tag">In combat</span> : p.sprinting && <span className="sprint-tag">Sprinting</span>}
        </div>
        <Bar value={p.hp} max={p.maxHp} cls="hp" />
        <Bar value={p.energy} max={p.maxEnergy} cls="energy" />
        <div className="weapon-line">{weaponOut(p) ? MAT_NAME[weaponOut(p)!] : 'Unarmed'}</div>
        <div className="auras">
          {p.auras.map((a) => (
            <span key={a.id} className={`aura ${a.id}`} data-tip={a.meal && `${a.name}\n${mealStat(a.meal)}`}>
              {a.name} {shortTime(Math.max(0, a.expiresAt - now))}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Flashes a red vignette around the screen edge the moment something aggroes you. */
export function CombatFlash() {
  const engaged = useGame(inCombat);
  const [flashKey, setFlashKey] = useState(0);
  const was = useRef(engaged);
  useEffect(() => {
    if (engaged && !was.current) setFlashKey((k) => k + 1);
    was.current = engaged;
  }, [engaged]);
  // Re-keying remounts the div, which restarts the CSS animation.
  return flashKey ? <div key={flashKey} className="combat-flash" /> : null;
}

/** Black for a moment while you go through a door into the ground, or come out of it. */
export function TravelFade() {
  const [key, setKey] = useState(0);
  useEffect(() => onGameEvent((e) => e.type === 'travelled' && setKey((k) => k + 1)), []);
  const arriving = useUi((u) => u.arriving);
  const [was, setWas] = useState(false);
  // Stepping out of the gate is cut to in the dark too. There is nothing to hide once that is over.
  if (arriving !== was) {
    setWas(arriving);
    if (arriving) setKey(key + 1);
  }
  return key ? <div key={key} className="travel-fade" /> : null;
}

function describeTarget(t: Entity, s: GameState) {
  if (t.type === 'enemy') return { name: t.name, hostile: true };
  if (t.type === 'node') return { name: t.name, hostile: false };
  if (t.type === 'bag') return { name: t.name, hostile: false };
  if (t.type === 'structure') return { name: t.name, hostile: false };
  void s;
  return { name: 'Unknown', hostile: false };
}

export function TargetFrame() {
  const target = useGame((s) => {
    const p = localPlayer(s);
    return p?.targetId ? s.entities[p.targetId] : undefined;
  });
  const s = useGame((x) => x);
  if (!target) return null;
  const { name, hostile } = describeTarget(target, s);
  return (
    <div className={`unit-frame target-frame ${hostile ? 'hostile' : ''}`}>
      <div className="unit-body">
        <div className="unit-name">
          {name}
          {target.type === 'enemy' && target.state === 'reset' && <span className="combat-tag">Evading</span>}
        </div>
        {target.type === 'enemy' && (
          <>
            <Bar value={target.hp} max={target.maxHp} cls="hp enemy" />
            {target.cast && <CastProgress cast={target.cast} cls="enemy-cast" />}
            <div className="auras">
              {target.auras.map((a) => (
                <span key={a.id} className="aura">
                  {a.name} {Math.max(0, Math.ceil((a.expiresAt - s.now) / 1000))}s
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function PlayerCastBar() {
  const cast = useGame((s) => localPlayer(s)?.cast ?? null);
  // How long until a bite is anyone's guess.
  if (!cast || cast.fishing) return null;
  return (
    <div className="player-cast">
      <CastProgress cast={cast} />
    </div>
  );
}

// --------------------------------------------------------------------------

/** The enemy an ability would hit right now: the selected one, else the one the core would auto-target. */
function abilityTarget(s: GameState, id: AbilityId): EnemyEntity | null {
  const p = localPlayer(s)!;
  const t = p.targetId ? s.entities[p.targetId] : undefined;
  if (t?.type === 'enemy' && t.state !== 'dead') return t;
  const range = config.abilities.abilities[id].range ?? config.player.meleeRange;
  return autoTarget(s.entities, config, controller.pos, controller.yaw, range);
}

function abilityProblem(s: GameState, id: AbilityId): string | null {
  const p = localPlayer(s)!;
  const ab = config.abilities.abilities[id];
  if (lockedBy(p, id, config)) return 'skill';
  if (p.energy < ab.energyCost) return 'energy';
  if (ab.uses && !bagCount(p.bag, ab.uses)) return 'supply';
  if (ab.arrowCost && arrowsOf(p) < ab.arrowCost) return 'arrow';
  if (ab.needsTarget) {
    const range = ab.range ?? config.player.meleeRange;
    const t = abilityTarget(s, id);
    if (!t) return 'target';
    const r = config.enemies.types[t.enemyType].radius + config.player.radius;
    if (dist(controller.pos, t.pos) - r > range) return 'range';
    if (ab.arrowCost && !world.clearShot(controller.pos, t.pos)) return 'range';
    // A finger on the button turns the hero to face it.
    if (!uiStore.get().touch && !isFacing(controller.pos, controller.yaw, t.pos, config.abilities.facingConeDegrees)) return 'facing';
  }
  return null;
}

/** Fills in how much a potion gives back. */
const withShare = (text: string, p: PlayerEntity) => text.replace('{share}', `${Math.round(potionShare(p, config) * 100)}%`);
export const supplyStat = (x: SupplyId, p: PlayerEntity) => withShare(config.items.supplies[x].description, p);

const weaponOut = (p: PlayerEntity) => p.equipment[p.wielding === 'bow' ? 'ranged' : 'mainHand'];

/** Changes between the blade and the bow, and the abilities with them. Shows what is out, and small beside it what isn't. */
function SwapButton() {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  const icon = (g: GearId | null) => (g ? MAT_ICON[g] : <StrikeIcon />);
  const [out, other] = p.wielding === 'bow' ? [p.equipment.ranged, p.equipment.mainHand] : [p.equipment.mainHand, p.equipment.ranged];
  const name = (g: GearId | null) => (g ? MAT_NAME[g] : 'Bare hands');
  return (
    <button
      className={`ability swap ${crowded(s.entities, p, config) ? 'proc' : ''}`}
      aria-label="Swap weapon"
      {...press(() => sendIntent({ type: 'swapWeapon' }))}
      data-tip={`Swap weapon\nOut now: ${name(out)}\nPress for: ${name(other)}`}
    >
      <span className="ability-icon">{icon(out)}</span>
      <span className="swap-other">{icon(other)}</span>
      <span className="ability-key">Q</span>
    </button>
  );
}

/** For as long as there are any to set down. */
function ChargeButton() {
  const count = useGame((s) => bagCount(localPlayer(s)!.bag, 'powderCharge'));
  const { name, description } = config.items.ammo.powderCharge;
  if (!count) return null;
  return (
    <button className="ability charge" aria-label={name} {...press(() => sendIntent({ type: 'setCharge' }))} data-tip={`${name}\n${description}`}>
      <span className="ability-icon">
        <ChargeIcon />
      </span>
      <span className="ability-key">R</span>
      <span className="ability-count">{count}</span>
      <span className="ability-name">Powder</span>
    </button>
  );
}

export function ActionBar() {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  return (
    <div className="action-bar">
      {p.equipment.ranged && <SwapButton />}
      {/* Potions only take up room while there are some to drink. The waystone is no use in a fight, and has a place of its own. */}
      {ABILITY_ORDER.filter((id) => id !== 'waystone' && atHand(p, id, config) && (!isPotion(id) || bagCount(p.bag, id) > 0)).map((id) => (
        <AbilityButton key={id} id={id} />
      ))}
      <ChargeButton />
    </div>
  );
}

function AbilityButton({ id }: { id: AbilityId }) {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  // The core ticks often enough for the cooldowns. Every frame would be a good part of a phone's time.
  const now = Date.now();
  const ab = config.abilities.abilities[id];
  const problem = abilityProblem(s, id);
  const locked = lockedBy(p, id, config);
  // Whichever is longer: the global cooldown or the ability's own.
  const cdLeft = Math.max(0, (p.cooldowns[id] ?? 0) - now);
  const gcd = ab.offGcd ? 0 : Math.max(0, p.gcdUntil - now);
  const sweep = cdLeft > gcd ? (cdLeft / (cooldownOf(id, config) * 1000)) * 360 : (gcd / (config.abilities.gcd * 1000)) * 360;
  // Light the button up while there is a cast to stop.
  const ready = !!ab.interrupts && !cdLeft && !!abilityTarget(s, id)?.cast?.interruptible;
  return (
    <button
      className={`ability ${id} ${problem ? `bad-${problem}` : ''} ${ready ? 'proc' : ''}`}
      {...press(() => controller.cast(id))}
      data-tip={`${ab.name}\n${withShare(ab.description, p)}${ab.energyCost ? `\n${ab.energyCost} energy` : ''}${ab.cooldown ? `\nCooldown: ${duration(cooldownOf(id, config))}` : ''}${locked ? `\nUnlocks at ${config.skills.skills[locked.skill].name} level ${locked.level}` : ''}`}
    >
      <span className="ability-icon">{ABILITY_ICON[id]}</span>
      <span className="ability-key">{ab.key}</span>
      {ab.energyCost > 0 && <span className="ability-cost">{ab.energyCost}</span>}
      {ab.uses && <span className="ability-count">{bagCount(p.bag, ab.uses)}</span>}
      {ab.arrowCost && <span className="ability-count">{arrowsOf(p)}</span>}
      {locked && (
        <span className="ability-lock">
          <LockIcon />
        </span>
      )}
      {sweep > 0 && !locked && <span className="cooldown" style={{ background: `conic-gradient(rgba(0,0,0,0.65) ${sweep}deg, transparent 0)` }} />}
      {cdLeft > 0 && <span className="cooldown-text">{shortTime(cdLeft)}</span>}
      <span className="ability-name">{ab.name}</span>
    </button>
  );
}

/** The waystone, for whoever is wearing it. It glows at home while it would take you back out. */
export function WaystoneButton() {
  const s = useGame((x) => x);
  const touch = useUi((u) => u.touch);
  const p = localPlayer(s)!;
  if (!atHand(p, 'waystone', config)) return null;
  const ab = config.abilities.abilities.waystone;
  const back = !!s.waymark && world.inCamp(p.pos);
  const left = back ? 0 : Math.max(0, (p.cooldowns.waystone ?? 0) - Date.now());
  return (
    <button
      className={`waystone-button ${back ? 'proc' : ''} ${left ? 'waiting' : ''}`}
      aria-label="Waystone"
      {...press(() => controller.cast('waystone'))}
      data-tip={`${ab.name}\n${ab.description}\nCooldown: ${duration(ab.cooldown ?? 0)}`}
    >
      {touch ? left ? <small>{shortTime(left)}</small> : <WaystoneIcon /> : `${back ? 'Go back' : 'Waystone'} (${ab.key})${left ? ` ${shortTime(left)}` : ''}`}
    </button>
  );
}

export const ABILITY_ICON: Record<AbilityId, ReactNode> = { strike: <StrikeIcon />, hamstring: <HamstringIcon />, heavySwing: <HeavySwingIcon />, bandage: <BandageIcon />, kick: <BootIcon />, waystone: <WaystoneIcon />, shoot: <BowIcon />, pinningShot: <PinningShotIcon />, focusedShot: <FocusedShotIcon />, healthPotion: <HealthPotionIcon />, energyPotion: <EnergyPotionIcon /> };

// --------------------------------------------------------------------------

/** What a meal does while it lasts. */
const mealStat = (m: { health: number; energyPerSecond: number; restMultiplier: number }) =>
  `+${m.health} health, +${m.energyPerSecond} energy a second, ${Math.round((m.restMultiplier - 1) * 100)}% faster recovery between fights`;
export const foodStat = (f: FoodId) => `${mealStat(config.items.food[f])} for ${Math.round(config.items.food[f].seconds / 60)} minutes`;

const MAT_ICON: Record<ItemId | Wares, ReactNode> = {
  wood: <WoodIcon />,
  ore: <OreIcon />,
  herb: <HerbIcon />,
  redcap: <RedcapIcon />,
  glowcap: <GlowcapIcon />,
  pelt: <PeltIcon />,
  meat: <MeatIcon />,
  roastMeat: <RoastIcon />,
  bandage: <BandageIcon />,
  healthPotion: <HealthPotionIcon />,
  energyPotion: <EnergyPotionIcon />,
  cinderback: <CinderbackIcon />,
  searedCinderback: <SearedFishIcon />,
  silk: <SilkIcon />,
  heartwood: <HeartwoodIcon />,
  darkIron: <DarkIronIcon />,
  ember: <EmberIcon />,
  ironIngot: <IngotIcon top="#c3ccd6" side="#7d8896" end="#99a3b0" />,
  darkIronIngot: <IngotIcon top="#4d6296" side="#232e4d" end="#33426b" />,
  emberIngot: <IngotIcon top="#ff9a45" side="#8f2c12" end="#c4481a" />,
  woodenHandle: <HandleIcon wood="#8a5f38" light="#b98a58" />,
  heartwoodHandle: <HandleIcon wood="#b0561d" light="#f0a050" />,
  arrow: <ArrowIcon />,
  huntersBow: <BowIcon />,
  goblinBow: <BowIcon wood="#6f6a4c" />,
  wornBlade: <SwordIcon blade="#99948a" edge="#5c4f44" />,
  ironBlade: <SwordIcon blade="#dfe6ef" edge="#7d8896" />,
  darkIronBlade: <SwordIcon blade="#4d6296" edge="#232e4d" />,
  emberBlade: <SwordIcon blade="#ff8a3a" edge="#4a1a10" />,
  ironAxe: <AxeIcon />,
  darkIronAxe: <AxeIcon haft="#d9772e" head="#4d6296" />,
  ironPickaxe: <PickaxeIcon />,
  darkIronPickaxe: <DarkPickaxeIcon />,
  darkIronStopper: <StopperIcon />,
  fishingRod: <RodIcon />,
  mudwhisker: <MudwhiskerIcon />,
  trout: <FishIcon />,
  moonfin: <MoonfinIcon />,
  mudwhiskerStew: <MudStewIcon />,
  grilledTrout: <GrilledFishIcon />,
  moonfinSupper: <SupperIcon />,
  sturdyPack: <PackIcon />,
  ironShield: <ShieldIcon />,
  ironHelmet: <HelmetIcon />,
  ironArmor: <PlateIcon />,
  emberShield: <ShieldIcon wood="#3a2623" rim="#6a4b43" boss="#ff8a3a" glow="#ff7a22" />,
  emberHelmet: <HelmetIcon metal="#4a3733" band="#2c1f1d" glow="#ff8a2e" />,
  emberArmor: <PlateIcon metal="#4a3733" edge="#2c1f1d" glow="#ff8a2e" />,
  emberwardCloak: <CloakIcon />,
  wolfhideJerkin: <JerkinIcon />,
  wolfhideSatchel: <SatchelIcon />,
  waystone: <WaystoneIcon />,
  burialBuckle: <BuckleIcon />,
  burialSword: <SwordIcon blade="#8d5a40" edge="#4a2c1f" />,
  mineKey: <KeyIcon />,
  lens: <LensIcon />,
  lanternFrame: <LanternFrameIcon />,
  foundryHeart: <HeartIcon />,
  lantern: <LanternIcon />,
  silkRope: <RopeIcon />,
  grapplingHook: <HookIcon />,
  blastingPowder: <PowderIcon />,
  powderCharge: <ChargeIcon />,
};
const MAT_NAME = {
  wood: 'Wood',
  ore: 'Iron Ore',
  herb: 'Herb',
  redcap: 'Redcap',
  glowcap: 'Glowcap',
  pelt: 'Wolf Pelt',
  meat: 'Wolf Meat',
  silk: 'Spider Silk',
  silkRope: 'Silk Rope',
  blastingPowder: 'Blasting Powder',
  heartwood: 'Heartwood',
  darkIron: 'Dark Iron',
  ember: 'Ember Ore',
  mudwhisker: 'Mudwhisker',
  trout: 'Trout',
  moonfin: 'Moonfin',
  cinderback: 'Cinderback',
  ironIngot: 'Iron Ingot',
  darkIronIngot: 'Dark Iron Ingot',
  emberIngot: 'Ember Ingot',
  woodenHandle: 'Wooden Handle',
  heartwoodHandle: 'Heartwood Handle',
  ...Object.fromEntries(Object.entries(config.items.ammo).map(([k, v]) => [k, v.name])),
  ...Object.fromEntries(SUPPLIES.map((x) => [x, config.items.supplies[x].name])),
  ...Object.fromEntries(GEAR.map((g) => [g, config.items.gear[g].name])),
  ...Object.fromEntries(UPGRADES.map((u) => [u, config.items.upgrades[u].name])),
  ...Object.fromEntries(FOODS.map((f) => [f, config.items.food[f].name])),
  ...Object.fromEntries(RELICS.map((r) => [r, config.items.relics[r].name])),
  ...Object.fromEntries(Object.entries(config.items.keys).map(([k, v]) => [k, v.name])),
} as Record<ItemId | Wares, string>;
export { MAT_ICON, MAT_NAME };

/** Materials in words, as in "5 iron ore and 1 wood". */
export const partsOf = (into: Partial<Record<Material, number>>, times = 1) => (Object.entries(into) as [Material, number][]).map(([m, n]) => `${n * times} ${MAT_NAME[m].toLowerCase()}`).join(' and ');

/** Where a thing can be broken down, and what into. */
const partsTip = (item: ItemId) => {
  const parts = salvageOf(item, config);
  return parts ? `\nBreak down at the ${config.shops[parts.at].name} for ${partsOf(parts.into)}` : '';
};

export function BagPanel() {
  const open = useUi((u) => u.bagOpen);
  const bag = useGame((s) => localPlayer(s)!.bag);
  const used = bag.filter(Boolean).length;
  const full = bag.every((s) => s && s.count >= config.player.stackSize);
  if (!open)
    return (
      <button className="bag-toggle" onClick={() => setUi({ bagOpen: true })}>
        Bag (B) {used}/{bag.length}
      </button>
    );
  return (
    <div className="inventory">
      <EquipmentPanel />
      <div className={`bag-panel ${full ? 'full' : ''}`}>
        <div className="panel-title">
          Bag <span className="dim">{used}/{bag.length} slots · B</span>
        </div>
        <div className="bag-grid">
          {bag.map((s, i) => {
            const gear = s && isGear(s.item);
            return (
              <div
                key={i}
                {...slotProps(i, s)}
                className={`bag-slot ${gear || (s && isAmmo(s.item)) || (s && (isSupply(s.item) || isFood(s.item))) ? 'gear' : ''}`}
                aria-label={s ? MAT_NAME[s.item] : 'Empty'}
                data-tip={s ? (gear ? gearTip(s.item as GearId, `Click to equip${partsTip(s.item)}`) : isMaterial(s.item) ? `${MAT_NAME[s.item]} ×${s.count}\nDrag to move it${s.count > 1 ? ', with the right button for half' : ''}` : s.item === 'arrow' ? `${MAT_NAME.arrow} ×${s.count}\n${config.items.ammo.arrow.description}\nClick to put them in your quiver` : s.item === 'powderCharge' ? `${MAT_NAME.powderCharge} ×${s.count}\n${config.items.ammo.powderCharge.description}` : isSupply(s.item) ? `${MAT_NAME[s.item]} ×${s.count}\n${supplyStat(s.item, localPlayer(gameStore.get()!)!)}\nClick to use, or press ${config.abilities.abilities[s.item].key}` : isFood(s.item) ? `${MAT_NAME[s.item]} ×${s.count}\n${config.items.food[s.item].description}\n${foodStat(s.item)}\nClick to eat` : isRelic(s.item) ? `${MAT_NAME[s.item]} ×${s.count}\n${config.items.relics[s.item].description}${partsTip(s.item)}` : `${MAT_NAME[s.item]}\n${config.items.keys[s.item as KeyId].description}`) : undefined}
                onClick={gear || s?.item === 'arrow' ? () => sendIntent({ type: 'equip', bagIndex: i }) : s && isSupply(s.item) ? () => controller.cast(s.item as SupplyId) : s && isFood(s.item) ? () => sendIntent({ type: 'eat', bagIndex: i }) : undefined}
              >
                {s && (
                  <>
                    <span className="slot-icon">{MAT_ICON[s.item]}</span>
                    {(isStored(s.item) || isRelic(s.item) || isAmmo(s.item)) && <span className="slot-count">{s.count}</span>}
                  </>
                )}
              </div>
            );
          })}
        </div>
        {full && <div className="bag-warning">Bag full. Store materials in your chest in the shop.</div>}
      </div>
    </div>
  );
}

const duration = (seconds: number) => (seconds >= 120 ? `${+(seconds / 60).toFixed(1)} minutes` : `${seconds} seconds`);
export const gearStat = (g: GearId) => {
  const gc = config.items.gear[g];
  const stats = [];
  if (gc.damage !== undefined) stats.push(`${gc.damage} weapon damage`);
  if (gc.armor) stats.push(`${Math.round(gc.armor * 100)}% less damage taken`);
  if (gc.blockChance) stats.push(`${Math.round(gc.blockChance * 100)}% chance to block`);
  if (gc.fireResist) stats.push(`${Math.round(gc.fireResist * 100)}% less harm from fire`);
  if (gc.grants) {
    const ab = config.abilities.abilities[gc.grants];
    stats.push(gc.grants === 'waystone' ? `takes you to the shop and back (${ab.key}), once every ${duration(ab.cooldown ?? 0)}` : `grants ${ab.name} (${ab.key}): hits from up to ${ab.range} m away, one arrow each`);
  }
  return stats.join(' · ');
};

export const upgradeStat = (u: UpgradeId) => {
  if (u === 'lantern') return 'floats beside you, and lights up dark places';
  const { bagSlots, axeTier, pickTier, potionPercent } = config.items.upgrades[u];
  if (potionPercent) return `your potions restore ${Math.round(potionPercent * 100)}%, not ${Math.round(config.abilities.abilities.healthPotion.healPercent! * 100)}%`;
  if (axeTier) return axeTier > 2 ? 'chops fastest' : 'can chop old pines';
  return pickTier ? (pickTier > 2 ? 'mines fastest' : 'mines faster, and can break dark iron') : `+${bagSlots} bag slots`;
};

const gearTip = (g: GearId, action: string) => {
  const gc = config.items.gear[g];
  return `${gc.name}\n${gearStat(g)}\n${gc.description}\n${action}`;
};

/** Where each piece sits on the figure behind them: the head on top, a hand either side of the chest, and what is slung on the back above the shoulders. */
const SLOTS: { slot: EquipSlot; label: string; ghost: GearId; empty: string }[] = [
  { slot: 'head', label: 'Head', ghost: 'ironHelmet', empty: 'Head: empty\nMake a helmet at the Auto-forge.' },
  { slot: 'ranged', label: 'Bow', ghost: 'huntersBow', empty: 'Bow: empty\nMake one at the Auto-lathe. Goblin archers sometimes drop one.' },
  { slot: 'neck', label: 'Neck', ghost: 'waystone', empty: 'Neck: empty\nThe goblins’ shaman wears a waystone.' },
  { slot: 'back', label: 'Back', ghost: 'emberwardCloak', empty: 'Back: empty\nThe Stitcher can make a cloak, if you find something worth making it of.' },
  { slot: 'mainHand', label: 'Main hand', ghost: 'ironBlade', empty: 'Main hand: empty\nClick a weapon in your bag to equip it.' },
  { slot: 'chest', label: 'Chest', ghost: 'ironArmor', empty: 'Chest: empty\nMake armor at the Stitcher or the Auto-forge.' },
  { slot: 'offHand', label: 'Off hand', ghost: 'ironShield', empty: 'Off hand: empty\nMake a shield at the Auto-forge.' },
];
const QUIVER_HOLDS = stackCap('arrow', config.player.stackSize);

/** The shape of someone standing with their arms out a little, for the slots to sit on. */
const Figure = () => (
  <svg className="equip-figure" viewBox="0 0 180 190" preserveAspectRatio="none" aria-hidden>
    <path d="M90 6c14 0 22 10 22 24 0 12-5 20-11 25v11c20 4 36 9 44 22 8 14 14 40 19 62 2 9-10 13-14 4l-22-46-4 82H56l-4-82-22 46c-4 9-16 5-14-4 5-22 11-48 19-62 8-13 24-18 44-22V55c-6-5-11-13-11-25C68 16 76 6 90 6z" />
  </svg>
);

function EquipmentPanel() {
  const equipment = useGame((s) => localPlayer(s)!.equipment);
  const quiver = useGame((s) => localPlayer(s)!.quiver);
  const mainHand = equipment.mainHand;
  const armor = totalArmor(equipment, config);
  const dmg = mainHand ? (config.items.gear[mainHand].damage ?? config.items.unarmedDamage) : config.items.unarmedDamage;
  return (
    <div className="equip-panel" data-slot="worn">
      <div className="panel-title">
        Equipment{' '}
        <span className="dim">
          {dmg} dmg · {Math.round(armor * 100)}% armor
        </span>
      </div>
      <div className="equip-grid">
        <Figure />
        <div className="equip-cell at-quiver">
          <div
            className={`bag-slot gear ${quiver ? '' : 'empty'}`}
            data-tip={quiver ? `Quiver: ${quiver} of ${QUIVER_HOLDS} arrows\n${config.items.ammo.arrow.description}\nClick to move them to your bag` : `Quiver: empty\nHolds ${QUIVER_HOLDS} arrows. New ones go here first.`}
            onClick={quiver ? () => sendIntent({ type: 'unequip', slot: 'quiver' }) : undefined}
          >
            <span className={quiver ? 'slot-icon' : 'slot-ghost'}>{MAT_ICON.arrow}</span>
            {quiver > 0 && <span className="slot-count">{quiver}</span>}
          </div>
          <span className="equip-label">Quiver</span>
        </div>
        {SLOTS.map(({ slot, label, ghost, empty }) => {
          const g = equipment[slot];
          return (
            <div key={slot} className={`equip-cell at-${slot}`}>
              <div
                className={`bag-slot gear ${g ? '' : 'empty'}`}
                data-tip={g ? gearTip(g, 'Click to unequip') : empty}
                onClick={g ? () => sendIntent({ type: 'unequip', slot }) : undefined}
              >
                {g ? <span className="slot-icon">{MAT_ICON[g]}</span> : <span className="slot-ghost">{MAT_ICON[ghost]}</span>}
              </div>
              <span className="equip-label">{label}</span>
            </div>
          );
        })}
      </div>
      <Tools />
    </div>
  );
}

// --------------------------------------------------------------------------

/** Up under the roof of the mine: no name over it to give it away. */
const waiting = (e: EnemyEntity) => e.state === 'idle' && !!config.enemies.types[e.enemyType].riseSeconds;

/** In the dark a name shows no further than you can see. */
const unseen = (p: PlayerEntity, away: number) =>
  (!p.upgrades.includes('lantern') && !!world.below(p.pos) && away > 4.5);

/** Height of the name over each creature. */
const PLATE_HEIGHT = { wolf: 1.9, ogre: 5, goblin: 1.75, goblinArcher: 1.75, goblinFisher: 1.75, brute: 2.6, goblinChief: 3, shaman: 2.1, spider: 1.75, woodSpider: 1.75, flamingSkeleton: 2.4, magmaGolem: 4.9 };

export function Nameplates() {
  const plates = useGame((s) => {
    const p = localPlayer(s)!;
    return Object.values(s.entities)
      .filter((e) => e.type === 'enemy' && e.state !== 'dead' && dist(e.pos, p.pos) < 50 && !waiting(e) && !unseen(p, dist(e.pos, p.pos)))
      .map((e) => e.id)
      .join(',');
  });
  const ids = plates ? plates.split(',') : [];
  return (
    <>
      {ids.map((id) => (
        <Nameplate key={id} id={id} />
      ))}
    </>
  );
}

function Nameplate({ id }: { id: string }) {
  const e = useGame((s) => s.entities[id]);
  const targeted = useGame((s) => localPlayer(s)?.targetId === id);
  const ref = useRef<HTMLDivElement>(null);
  const height = e?.type === 'enemy' ? PLATE_HEIGHT[e.enemyType] : 0;
  useEffect(() => {
    overlay.register(id, ref.current, height);
    return () => overlay.register(id, null, 0);
  }, [id, height]);
  if (!e || e.type !== 'enemy') return null;
  return (
    <div ref={ref} className={`nameplate ${targeted ? 'targeted' : ''} ${e.state === 'reset' ? 'evading' : ''}`}>
      <div className="np-name">{e.name}</div>
      <div className="np-bar">
        <div className="np-fill" style={{ width: pct(e.hp, e.maxHp) }} />
      </div>
      {e.cast && <NameplateCast cast={e.cast} />}
    </div>
  );
}

function NameplateCast({ cast }: { cast: Cast }) {
  const now = useFrameNow(true);
  const t = Math.min(1, (now - cast.startedAt) / (cast.endsAt - cast.startedAt));
  return (
    <div className={`np-cast ${cast.interruptible ? 'interruptible' : ''}`}>
      <div className="np-cast-fill" style={{ width: `${t * 100}%` }} />
      <span>{cast.name}</span>
    </div>
  );
}

// --------------------------------------------------------------------------

/** Long enough to read, and brisker when more are waiting. */
const readingMs = (text: string, waiting: number) => Math.min(6500, Math.max(2500, 1200 + text.length * 50)) * (waiting > 2 ? 0.7 : 1);

/** News, one piece at a time in the order it came, and below it why the last thing you tried didn't work. */
export function Messages() {
  const [error, setError] = useState<{ id: number; text: string } | null>(null);
  const [notices, setNotices] = useState<{ id: number; text: string; tone: string }[]>([]);
  useEffect(() => {
    let seq = 0;
    return onGameEvent((e) => {
      if (e.type === 'error') setError({ id: ++seq, text: e.message });
      const notice = e.type === 'notice' ? { text: e.message, tone: e.tone ?? 'info' } : null;
      const id = ++seq;
      // Said once is enough while it is still to be read.
      if (notice) setNotices((l) => (l.some((x) => x.text === notice.text) ? l : [...l, { id, ...notice }]));
    });
  }, []);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 2000);
    return () => clearTimeout(t);
  }, [error]);
  const notice = notices[0];
  const crowded = notices.length > 3;
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotices((l) => l.slice(1)), readingMs(notice.text, notices.length - 1));
    return () => clearTimeout(t);
  }, [notice?.id, crowded]);
  return (
    <>
      <div className="errors">
        {error && (
          <div key={error.id} className="error-text">
            {error.text}
          </div>
        )}
      </div>
      <div className="notices">
        {notice && (
          <div key={notice.id} className={`notice ${notice.tone}`}>
            {notice.text}
          </div>
        )}
      </div>
    </>
  );
}

const LAIR_NAME = 'The Goblin Lair';
const MINE_NAME = config.zone.mine.name.replace(/^the/, 'The').replace(' old mine', ' Old Mine');

export function ZoneLabel() {
  const where = useGame((s) => {
    const p = localPlayer(s)!;
    const z = config.zone;
    const below = world.below(p.pos);
    if (below) return below === 'lair' ? LAIR_NAME : MINE_NAME;
    if (world.inShop(p.pos)) return z.shop.name;
    if (world.zoneAt(p.pos) === 'foundry') return z.foundry.title;
    if (world.inTown(p.pos)) return s.flags.campUp ? z.town.name : z.jar.before;
    const c = z.camp;
    if (Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < c.radius) return `${z.name}: The Old Ore Camp`;
    return z.name;
  });
  const safe = useGame((s) => world.isSafe(localPlayer(s)!.pos));
  return (
    <div className="zone-label">
      <div className="zone-name">{where}</div>
      <div className={`zone-sub ${safe ? 'safe' : 'danger'}`}>{safe ? 'Sanctuary' : 'Contested'}</div>
    </div>
  );
}

/** Lines for a hovered world entity or decor tree. */
function worldTip(e: Entity | undefined, tree: number | null): { title: string; lines: string[] } | null {
  if (e && e.type !== 'player') {
    if (e.type === 'enemy') {
      const mine = e.lootOwnerId === gameStore.get()?.playerId;
      const hint =
        e.state !== 'dead'
          ? 'Click to target'
          : e.loot.length && mine
            ? 'Click or E to loot nearby corpses\nShift-click or Shift+E to take everything'
            : 'Dead';
      return { title: e.name, lines: hint.split('\n') };
    }
    if (e.type === 'node') {
      const nc = config.nodes[e.nodeType];
      return {
        title: e.name,
        lines: [e.readyAt ? 'Nothing left here yet' : (nc.pickTier ?? 1) > pickTier(localPlayer()!, config) ? (nc.pickTier === 3 ? 'Needs a Dark Iron Pickaxe' : 'Needs an Iron Pickaxe') : `${nc.action} for ${MAT_NAME[nc.material].toLowerCase()}`],
      };
    }
    if (e.type === 'bag') return { title: e.name, lines: ['Pick it up to get your items back'] };
    if (e.type === 'structure' && e.structure === 'strongbox') {
      const p = localPlayer();
      return { title: e.name, lines: [e.spent ? 'Empty' : p && hasStrongboxKey(p) ? 'Unlock it with your key' : config.zone.strongbox.lockedMessage] };
    }
    if (e.type === 'structure' && e.structure === 'job') {
      const j = config.jobs.find((x) => x.id === e.id)!;
      if (e.spent) return null;
      return { title: e.name, lines: [`${j.verb} it`] };
    }
    if (e.type === 'structure' && e.unbuilt) return { title: e.name, lines: ['It has gone cold'] };
    if (e.type === 'structure') return { title: e.name, lines: STRUCTURE_TIP[e.structure] ? [STRUCTURE_TIP[e.structure]!] : [] };
  }
  if (tree !== null) {
    const p = localPlayer();
    const able = !!p && canFellOldTrees(p, config);
    const { name, action, material } = config.nodes[world.trees[tree].heart ? 'heartPine' : 'oldTree'];
    return { title: name, lines: [able ? `${action} for ${MAT_NAME[material].toLowerCase()}` : 'Needs an Iron Axe'] };
  }
  return null;
}

/** How long a finger rests on something before its tip shows. */
const HOLD_MS = 400;

/**
 * The one tooltip for the whole game, styled like the HUD. It shows the world
 * thing under the cursor, or any HUD element carrying a `data-tip` (first line
 * is the title). The browser's own `title` popups are never used.
 */
export function Tooltip() {
  const hoverId = useUi((u) => u.hoverId);
  const hoverTree = useUi((u) => u.hoverTree);
  const touch = useUi((u) => u.touch);
  const e = useGame((s) => (hoverId ? s.entities[hoverId] : undefined));
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [domTip, setDomTip] = useState<string | null>(null);
  useEffect(() => {
    const move = (ev: PointerEvent) => {
      setPos({ x: ev.clientX, y: ev.clientY });
      const el = (ev.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | null;
      setDomTip(el?.dataset.tip || null);
    };
    const show = (ev: PointerEvent) => {
      if (ev.pointerType !== 'touch') move(ev);
    };
    // A finger can't hover, so holding it down shows the tip, and that press then does nothing else.
    let hold = 0;
    let held = false;
    const clear = (ev: PointerEvent) => {
      setDomTip(null);
      clearTimeout(hold);
      held = false;
      if (ev.pointerType !== 'touch') return;
      hold = window.setTimeout(() => {
        held = !!(ev.target as Element | null)?.closest?.('[data-tip]');
        move(ev);
      }, HOLD_MS);
    };
    const lift = (ev: PointerEvent) => {
      clearTimeout(hold);
      if (ev.pointerType === 'touch') setDomTip(null);
    };
    const click = (ev: MouseEvent) => {
      if (held) ev.stopPropagation();
      held = false;
    };
    window.addEventListener('pointermove', show);
    window.addEventListener('pointerdown', clear);
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', lift);
    window.addEventListener('click', click, { capture: true });
    return () => {
      clearTimeout(hold);
      window.removeEventListener('pointermove', show);
      window.removeEventListener('pointerdown', clear);
      window.removeEventListener('pointerup', lift);
      window.removeEventListener('pointercancel', lift);
      window.removeEventListener('click', click, { capture: true });
    };
  }, []);
  let tip: { title: string; lines: string[] } | null = null;
  if (domTip) {
    const [title, ...lines] = domTip.split('\n');
    tip = { title, lines: touch ? lines.map((l) => l.replace(/^Click/, 'Tap')) : lines };
  } else if (!touch) tip = worldTip(e, hoverTree);
  if (!tip) return null;
  // Keep the box on screen near the right and bottom edges.
  const flipX = pos.x > window.innerWidth - 280;
  const flipY = pos.y > window.innerHeight - 120;
  return (
    <div
      className="tooltip"
      style={{
        left: flipX ? undefined : pos.x + 16,
        right: flipX ? window.innerWidth - pos.x + 12 : undefined,
        top: flipY ? undefined : pos.y + 14,
        bottom: flipY ? window.innerHeight - pos.y + 10 : undefined,
      }}
    >
      <div className="tt-title">{tip.title}</div>
      {tip.lines.map((l, i) => (
        <div key={i} className="tt-hint">
          {l}
        </div>
      ))}
    </div>
  );
}

const STRUCTURE_TIP: Partial<Record<StructureKind, string>> = {
  stash: 'Store materials, food and supplies',
  campfire: 'Cook food',
  shop: 'Make gear',
  map: 'See what you have explored',
  mage: 'Ask him about it',
  rack: 'An axe and a pickaxe, for you',
  jar: 'Room enough for a camp',
};

const STRUCTURE_ACTION: Record<string, { verb: string; icon: ReactNode }> = {
  stash: { verb: 'Stash', icon: <ChestIcon /> },
  campfire: { verb: 'Cook', icon: <FlameIcon /> },
  lairDoor: { verb: 'Enter', icon: <DoorIcon /> },
  foundryDoor: { verb: 'Enter', icon: <DoorIcon /> },
  foundryExit: { verb: 'Leave', icon: <DoorIcon /> },
  lairExit: { verb: 'Leave', icon: <DoorIcon /> },
  mineDoor: { verb: 'Enter', icon: <PickaxeIcon /> },
  mineExit: { verb: 'Leave', icon: <DoorIcon /> },
  shop: { verb: 'Craft', icon: <HammerIcon /> },
  map: { verb: 'Map', icon: <MapIcon /> },
  gate: { verb: 'Go through', icon: <DoorIcon /> },
  mage: { verb: 'Talk', icon: <HeartwoodIcon /> },
};

/** What gets used on trees and on rock, which is always the best there is to hand. */
function toolsOf(p: PlayerEntity) {
  const axe = bestAxe(p, config);
  const pick = bestPick(p, config);
  return {
    axe: axe ? { name: MAT_NAME[axe], icon: MAT_ICON[axe], stat: upgradeStat(axe) } : { name: 'Old Axe', icon: <AxeIcon head="#99948a" />, stat: 'cannot chop old pines' },
    pick: pick ? { name: MAT_NAME[pick], icon: MAT_ICON[pick], stat: upgradeStat(pick) } : { name: 'Old Pickaxe', icon: <OldPickaxeIcon />, stat: 'cannot break dark iron' },
  };
}

function Tools() {
  const p = useGame((s) => localPlayer(s)!);
  const taken = useGame((s) => s.flags.tools);
  const { axe, pick } = toolsOf(p);
  if (!taken) return null;
  return (
    <div className="tools">
      {[
        { label: 'Chopping with', use: 'chop', ...axe },
        { label: 'Mining with', use: 'mine', ...pick },
      ].map((t) => (
        <div key={t.use} className="tool" data-tip={`${t.name}\n${t.stat}\nYou always ${t.use} with the best one you have. No need to equip it.`}>
          <span className="slot-icon">{t.icon}</span>
          <span>
            <span className="equip-label">{t.label}</span>
            <b>{t.name}</b>
          </span>
        </div>
      ))}
    </div>
  );
}

export function promptFor(s: GameState): { verb: string; icon: ReactNode; locked?: boolean; /** Which machine it is. */ at?: string; /** Now or never. */ bite?: boolean; /** Only says what is going on: there is nothing to press. */ idle?: boolean } | null {
  const p = localPlayer(s);
  if (p?.cast?.fishing) return p.cast.fishing.bitten ? { verb: 'Reel in!', icon: <RodIcon />, bite: true } : { verb: 'Waiting for a bite…', icon: <RodIcon />, idle: true };
  if (!p || p.cast) return null;
  const near = nearestInteraction(s, world, config, p.id, controller.pos);
  if (!near) return null;
  if (near.kind === 'tree') return { verb: 'Chop', icon: toolsOf(p).axe.icon, locked: !canFellOldTrees(p, config) };
  if (near.kind === 'water') return { verb: 'Fish', icon: <RodIcon />, locked: !p.upgrades.includes('fishingRod') || (world.zoneAt(controller.pos) === 'foundry' && !fishesLava(p, config)) };
  const e = near.entity;
  if (e.type === 'node') {
    const { action, skill } = config.nodes[e.nodeType];
    return { verb: action, icon: skill === 'woodcutting' ? toolsOf(p).axe.icon : skill === 'mining' ? toolsOf(p).pick.icon : MAT_ICON[config.nodes[e.nodeType].material] };
  }
  if (e.type === 'enemy') return { verb: 'Loot', icon: <PurseIcon /> };
  if (e.type === 'bag') return { verb: 'Recover', icon: <SatchelIcon /> };
  if (e.type === 'structure') {
    if (e.unbuilt) return { verb: 'Feed', icon: <FlameIcon />, at: e.name };
    if (e.id === 'smelter') return { verb: 'Smelt', icon: <FlameIcon />, at: e.name };
    if (e.id === 'flask') return { verb: 'Brew', icon: <FlaskIcon />, at: e.name };
    if (e.structure === 'shop' || e.structure === 'campfire') return { ...STRUCTURE_ACTION[e.structure], at: e.name };
    if (e.structure === 'rack') return { verb: 'Take the tools', icon: <AxeIcon head="#99948a" /> };
    if (e.structure === 'jar') return { verb: 'Open the jar', icon: <SatchelIcon /> };
    if (e.id === 'shop-gate') return { ...STRUCTURE_ACTION.gate, locked: !s.flags.tools };
    if (e.structure === 'chasm') return { verb: 'Cross', icon: <HookIcon />, locked: !p.upgrades.includes('grapplingHook') };
    if (e.structure === 'rockfall') return { verb: 'Blast', icon: <ChargeIcon />, locked: !bagCount(p.bag, 'powderCharge') };
    if (e.structure === 'note') return { verb: 'Pick up', icon: <MapIcon /> };
    if (e.structure === 'powder') return { verb: 'Take', icon: <PowderIcon /> };
    if (e.structure === 'strongbox') return { verb: 'Unlock', icon: <KeyIcon />, locked: !hasStrongboxKey(p) };
    if (e.structure === 'job') return { verb: config.jobs.find((x) => x.id === e.id)!.verb, icon: <FlameIcon /> };
    return STRUCTURE_ACTION[e.structure] ?? null;
  }
  return null;
}

/** What E would do now. Asked at every tick of the core. */
export function usePrompt() {
  useGame((s) => s.now);
  return promptFor(gameStore.get()!);
}

/** A small verb badge beside your character whenever E would do something. */
export function ActionPrompt() {
  const me = useGame((s) => s.playerId);
  const prompt = usePrompt();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    overlay.register(me, ref.current, 1.5);
    return () => overlay.register(me, null, 0);
  }, [me]);
  return (
    <div ref={ref} className="action-anchor">
      {prompt && (
        <div className={`action-prompt ${prompt.locked ? 'locked' : ''} ${prompt.bite ? 'bite' : ''} ${prompt.idle ? 'idle' : ''}`}>
          {!prompt.idle && <span className="ap-key">E</span>}
          <span className="ap-icon">{prompt.locked ? <LockIcon /> : prompt.icon}</span>
          <span className="ap-verb">
            {prompt.verb}
            {prompt.at && <small>{prompt.at}</small>}
          </span>
        </div>
      )}
    </div>
  );
}
