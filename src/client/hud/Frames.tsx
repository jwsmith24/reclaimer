import { useEffect, useRef, useState, type ReactNode } from 'react';
import { arrowsOf, bagCount, stackCap } from '../../core/bag';
import type { AbilityId, BuildingId, Cast, EnemyEntity, EquipSlot, Entity, FoodId, GameState, GearId, ItemId, KeyId, UpgradeId, WorkOutput } from '../../core/types';
import { ABILITY_ORDER, FOODS, GEAR, isFood, isGear, isMaterial, isRelic, RELICS, UPGRADES } from '../../core/types';
import { dist, isFacing } from '../../core/world';
import { autoTarget, canFellOldTrees, canPay, costText, escortOf, hasAbility, hasStrongboxKey, hasWorker, nearestInteraction, newsOf, nextTalk, turnsIn, totalArmor } from '../../core/interact';
import { AmuletIcon, AnvilIcon, ArrowIcon, AxeIcon, BandageIcon, BootIcon, BowIcon, BuckleIcon, CheckIcon, ChestIcon, DoorIcon, FistIcon, FlameIcon, HammerIcon, HamstringIcon, HeavySwingIcon, HelmetIcon, HerbIcon, JerkinIcon, KeyIcon, LanternIcon, MapIcon, LockIcon, MeatIcon, OreIcon, PeltIcon, PickaxeIcon, PlankIcon, PlateIcon, PurseIcon, QuestIcon, RoastIcon, SatchelIcon, SawIcon, ScrollIcon, ShieldIcon, SilkIcon, StrikeIcon, TalkIcon, SwordIcon, TombIcon, WolfHoodIcon, WoodIcon } from './icons';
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
const shortTime = (ms: number) => (ms > 90_000 ? `${Math.ceil(ms / 60_000)}m` : `${Math.ceil(ms / 1000)}`);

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
  Object.values(s.entities).some((e) => e.type === 'enemy' && (e.targetId === s.playerId || e.targetId === config.zone.crypt.escort.who) && e.state !== 'dead' && e.state !== 'reset');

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
        <div className="weapon-line">{p.equipment.mainHand ? MAT_NAME[p.equipment.mainHand] : 'Unarmed'}</div>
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

/** Whoever is out with you, and how they are bearing up. */
export function CompanionFrame() {
  const who = useGame((s) => escortOf(s, config));
  const cut = useGame((s) => s.seal && Math.floor((100 * s.seal.done) / config.zone.crypt.interior.seal.seconds));
  if (!who) return null;
  const { hp, maxHp, down, following } = who.escort;
  return (
    <div className={`unit-frame companion-frame ${down ? 'down' : ''}`}>
      <div className="unit-body">
        <div className="unit-name">
          <span className="player-name">{who.name}</span>
          <span className="dim">{down ? 'Down!' : cut !== null ? `The seal: ${cut}%` : following ? '' : 'Waiting'}</span>
        </div>
        <Bar value={hp} max={maxHp} cls="hp" />
      </div>
      {!down && following && cut === null && (
        <button onClick={() => sendIntent({ type: 'escort', who: who.id, come: false })} data-tip="They stay where they are until you come back for them.">
          Wait here
        </button>
      )}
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

/** For somebody who has been up that road before. */
export function SkipRide() {
  const riding = useGame((s) => s.road?.phase === 'riding');
  return riding ? (
    <button className="skip-ride" onClick={() => sendIntent({ type: 'skipRoad' })}>
      Skip to the outpost
    </button>
  ) : null;
}

/** Black for a moment while you go through the crypt's door. */
export function TravelFade() {
  const [key, setKey] = useState(0);
  useEffect(() => onGameEvent((e) => e.type === 'travelled' && setKey((k) => k + 1)), []);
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
  if (!cast) return null;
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
  if (p.energy < ab.energyCost) return 'energy';
  if (ab.herbCost && bagCount(p.bag, 'herb') < ab.herbCost) return 'herb';
  if (ab.arrowCost && arrowsOf(p) < ab.arrowCost) return 'arrow';
  if (ab.needsTarget) {
    const range = ab.range ?? config.player.meleeRange;
    const t = abilityTarget(s, id);
    if (!t) return 'target';
    const r = config.enemies.types[t.enemyType].radius + config.player.radius;
    if (dist(controller.pos, t.pos) - r > range) return 'range';
    if (id === 'shoot' && !world.clearShot(controller.pos, t.pos)) return 'range';
    // A finger on the button turns the hero to face it.
    if (!uiStore.get().touch && !isFacing(controller.pos, controller.yaw, t.pos, config.abilities.facingConeDegrees)) return 'facing';
  }
  return null;
}

export function ActionBar() {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  const now = useFrameNow(true);
  const herbs = bagCount(p.bag, 'herb');
  const gcdLeft = Math.max(0, p.gcdUntil - now);
  const gcdTotal = config.abilities.gcd * 1000;
  return (
    <div className="action-bar">
      {ABILITY_ORDER.filter((id) => hasAbility(p.equipment, id, config)).map((id) => {
        const ab = config.abilities.abilities[id];
        const problem = abilityProblem(s, id);
        // Whichever is longer: the global cooldown or the ability's own.
        const cdLeft = Math.max(0, (p.cooldowns[id] ?? 0) - now);
        const gcd = ab.offGcd ? 0 : gcdLeft;
        const sweep = cdLeft > gcd ? (cdLeft / ((ab.cooldown ?? 1) * 1000)) * 360 : (gcd / gcdTotal) * 360;
        // Light the button up while there is a cast to stop.
        const t = abilityTarget(s, id);
        const ready = !!ab.interrupts && !cdLeft && !!t?.cast?.interruptible;
        return (
          <button
            key={id}
            className={`ability ${id} ${problem ? `bad-${problem}` : ''} ${ready ? 'proc' : ''}`}
            {...press(() => controller.cast(id))}
            data-tip={`${ab.name}\n${ab.description}${id === 'mercy' ? `\nWhile it lasts: ${wardStat()}` : ''}${ab.energyCost ? `\n${ab.energyCost} energy` : ''}${ab.cooldown ? `\nCooldown: ${duration(ab.cooldown)}` : ''}`}
          >
            <span className="ability-icon">{ICONS[id]}</span>
            <span className="ability-key">{ab.key}</span>
            {ab.energyCost > 0 && <span className="ability-cost">{ab.energyCost}</span>}
            {id === 'bandage' && <span className="ability-count">{herbs}</span>}
            {ab.arrowCost && <span className="ability-count">{arrowsOf(p)}</span>}
            {sweep > 0 && <span className="cooldown" style={{ background: `conic-gradient(rgba(0,0,0,0.65) ${sweep}deg, transparent 0)` }} />}
            {cdLeft > 0 && <span className="cooldown-text">{shortTime(cdLeft)}</span>}
            <span className="ability-name">{ab.name}</span>
          </button>
        );
      })}
    </div>
  );
}

const ICONS: Record<AbilityId, ReactNode> = { strike: <StrikeIcon />, hamstring: <HamstringIcon />, heavySwing: <HeavySwingIcon />, bandage: <BandageIcon />, kick: <BootIcon />, mercy: <AmuletIcon />, shoot: <BowIcon /> };

// --------------------------------------------------------------------------

/** What a meal does while it lasts. */
const mealStat = (m: { health: number; energyPerSecond: number; restMultiplier: number }) =>
  `+${m.health} health, +${m.energyPerSecond} energy a second, ${Math.round((m.restMultiplier - 1) * 100)}% faster recovery between fights`;
export const foodStat = (f: FoodId) => `${mealStat(config.items.food[f])} for ${Math.round(config.items.food[f].seconds / 60)} minutes`;

const MAT_ICON: Record<ItemId | WorkOutput, ReactNode> = {
  wood: <WoodIcon />,
  ore: <OreIcon />,
  herb: <HerbIcon />,
  plank: <PlankIcon />,
  pelt: <PeltIcon />,
  meat: <MeatIcon />,
  roastMeat: <RoastIcon />,
  silk: <SilkIcon />,
  arrow: <ArrowIcon />,
  huntersBow: <BowIcon />,
  woodenSword: <SwordIcon blade="#b9894f" edge="#6b4a2b" />,
  ironBlade: <SwordIcon blade="#dfe6ef" edge="#7d8896" />,
  ironAxe: <AxeIcon />,
  ironShield: <ShieldIcon />,
  ironHelmet: <HelmetIcon />,
  ironArmor: <PlateIcon />,
  wolfhideHelmet: <WolfHoodIcon />,
  wolfhideJerkin: <JerkinIcon />,
  wolfhideSatchel: <SatchelIcon />,
  morvaneAmulet: <AmuletIcon />,
  burialBuckle: <BuckleIcon />,
  burialSword: <SwordIcon blade="#8d5a40" edge="#4a2c1f" />,
  mineKey: <KeyIcon />,
};
const MAT_NAME = {
  wood: 'Wood',
  ore: 'Iron Ore',
  herb: 'Herb',
  plank: 'Planks',
  pelt: 'Wolf Pelt',
  meat: 'Wolf Meat',
  silk: 'Spider Silk',
  arrow: config.items.ammo.arrow.name,
  ...Object.fromEntries(GEAR.map((g) => [g, config.items.gear[g].name])),
  ...Object.fromEntries(UPGRADES.map((u) => [u, config.items.upgrades[u].name])),
  ...Object.fromEntries(FOODS.map((f) => [f, config.items.food[f].name])),
  ...Object.fromEntries(RELICS.map((r) => [r, config.items.relics[r].name])),
  mineKey: config.items.keys.mineKey.name,
} as Record<ItemId | WorkOutput, string>;
export { MAT_ICON, MAT_NAME };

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
                className={`bag-slot ${gear || s?.item === 'arrow' || (s && isFood(s.item)) ? 'gear' : ''}`}
                aria-label={s ? MAT_NAME[s.item] : 'Empty'}
                data-tip={s ? (gear ? gearTip(s.item as GearId, `Click to equip${config.items.gear[s.item as GearId].scrap ? '\nScrap it at the stash' : ''}`) : isMaterial(s.item) ? `${MAT_NAME[s.item]} ×${s.count}\nDrag to move it${s.count > 1 ? ', with the right button for half' : ''}` : s.item === 'arrow' ? `${MAT_NAME.arrow} ×${s.count}\n${config.items.ammo.arrow.description}\nClick to put them in your quiver` : isFood(s.item) ? `${MAT_NAME[s.item]} ×${s.count}\n${config.items.food[s.item].description}\n${foodStat(s.item)}\nClick to eat` : isRelic(s.item) ? `${MAT_NAME[s.item]} ×${s.count}\n${config.items.relics[s.item].description}\nBreak it down at the stash` : `${MAT_NAME[s.item]}\n${config.items.keys[s.item as KeyId].description}`) : undefined}
                onClick={gear || s?.item === 'arrow' ? () => sendIntent({ type: 'equip', bagIndex: i }) : s && isFood(s.item) ? () => sendIntent({ type: 'eat', bagIndex: i }) : undefined}
              >
                {s && (
                  <>
                    <span className="slot-icon">{MAT_ICON[s.item]}</span>
                    {(isMaterial(s.item) || isRelic(s.item) || isFood(s.item) || s.item === 'arrow') && <span className="slot-count">{s.count}</span>}
                  </>
                )}
              </div>
            );
          })}
        </div>
        {full && <div className="bag-warning">Bag full. Head home to stash.</div>}
      </div>
    </div>
  );
}

const duration = (seconds: number) => (seconds >= 120 ? `${+(seconds / 60).toFixed(1)} minutes` : `${seconds} seconds`);
/** Says what the amulet's power does, from the tuning file. */
const wardStat = () => {
  const { wardSeconds = 0, wardBlockChance = 1 } = config.abilities.abilities.mercy;
  return `${wardBlockChance >= 1 ? 'block every blow' : `${Math.round(wardBlockChance * 100)}% chance to block`} for ${wardSeconds} seconds`;
};

/** One line saying what a piece of gear does. */
export const gearStat = (g: GearId) => {
  const gc = config.items.gear[g];
  const stats = [];
  if (gc.damage !== undefined) stats.push(`${gc.damage} weapon damage`);
  if (gc.armor) stats.push(`${Math.round(gc.armor * 100)}% less damage taken`);
  if (gc.blockChance) stats.push(`${Math.round(gc.blockChance * 100)}% chance to block a blow entirely`);
  if (gc.axeTier) stats.push(`chops tier ${gc.axeTier} trees`);
  if (gc.grants) {
    const ab = config.abilities.abilities[gc.grants];
    stats.push(gc.grants === 'mercy' ? `grants ${ab.name} (${ab.key}): ${wardStat()}, once every ${duration(ab.cooldown ?? 0)}` : `grants ${ab.name} (${ab.key}): hits from up to ${ab.range} m away, one arrow each`);
  }
  return stats.join(' · ');
};

export const upgradeStat = (u: UpgradeId) => `+${config.items.upgrades[u].bagSlots} bag slots, yours for good`;

const gearTip = (g: GearId, action: string) => {
  const gc = config.items.gear[g];
  return `${gc.name}\n${gearStat(g)}\n${gc.description}\n${action}`;
};

/** Where each piece sits on the figure behind them: the head on top, a hand either side of the chest, and what is slung on the back above the shoulders. */
const SLOTS: { slot: EquipSlot; label: string; ghost: GearId; empty: string }[] = [
  { slot: 'head', label: 'Head', ghost: 'ironHelmet', empty: 'Head: empty\nA smith who works leather could make a hood of wolf pelts.' },
  { slot: 'ranged', label: 'Bow', ghost: 'huntersBow', empty: 'Bow: empty\nSomebody must have hunted these woods once.' },
  { slot: 'neck', label: 'Neck', ghost: 'morvaneAmulet', empty: 'Neck: empty\nNothing you can make goes here. Someone was buried with something, though.' },
  { slot: 'mainHand', label: 'Main hand', ghost: 'ironBlade', empty: 'Main hand: empty\nClick a weapon in your bag to equip it.' },
  { slot: 'chest', label: 'Chest', ghost: 'ironArmor', empty: 'Chest: empty\nA smith who works leather could make armor of wolf pelts.' },
  { slot: 'offHand', label: 'Off hand', ghost: 'ironShield', empty: 'Off hand: empty\nA shield would go here.' },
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
    </div>
  );
}

// --------------------------------------------------------------------------

/** Still on its knees in the crypt, or up under the roof of the mine: no name over it to give it away. */
const waiting = (e: EnemyEntity) => e.state === 'idle' && !!config.enemies.types[e.enemyType].riseSeconds;

/** Height of the name over each creature. */
const PLATE_HEIGHT = { wolf: 1.9, ogre: 5, goblin: 1.75, goblinArcher: 1.75, brute: 2.6, zombie: 2.25, spider: 1.75 };

export function Nameplates() {
  const plates = useGame((s) => {
    const p = localPlayer(s)!;
    return Object.values(s.entities)
      .filter((e) => e.type === 'enemy' && e.state !== 'dead' && dist(e.pos, p.pos) < 50 && !waiting(e))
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

/** The names of people nearby, with a mark over them if there is a reason to go and talk to them. */
export function PersonPlates() {
  const near = useGame((s) => {
    const p = localPlayer(s)!;
    return config.people
      .flatMap((who) => {
        const e = s.entities[who.id];
        if (e?.type !== 'structure') return [];
        const news = e.spent ? null : newsOf(who, s);
        return dist(e.pos, p.pos) < (news ? 40 : 14) ? [`${who.id} ${news ?? ''}`] : [];
      })
      .join();
  });
  return (near ? near.split(',') : []).map((n) => {
    const [id, news] = n.split(' ');
    return <PersonPlate key={id} id={id} news={news as keyof typeof NEWS_ICON | ''} />;
  });
}

const NEWS_ICON = { turnIn: <CheckIcon />, quest: <QuestIcon />, talk: <TalkIcon /> };

function PersonPlate({ id, news }: { id: string; news: keyof typeof NEWS_ICON | '' }) {
  const ref = useRef<HTMLDivElement>(null);
  const onRoad = useGame((s) => !!s.road);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(
    () =>
      onGameEvent((e) => {
        // One at a time, or a small screen fills up with talk.
        if (e.type === 'said') setSaid(e.entityId === id ? e.text : null);
        else if (e.type === 'travelled') setSaid(null);
      }),
    [id],
  );
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), 2500 + said.length * 55);
    return () => clearTimeout(t);
  }, [said]);
  useEffect(() => {
    overlay.register(id, ref.current, 1.95);
    return () => overlay.register(id, null, 0);
  }, [id]);
  return (
    <div ref={ref} className="nameplate person-plate">
      {said && <div className="said">{said}</div>}
      {news && NEWS_ICON[news]}
      {/* With all of them around the wagon, only whoever is speaking. */}
      {(said || !onRoad) && <div className="np-name">{config.people.find((who) => who.id === id)!.name}</div>}
    </div>
  );
}

/** How far along a building is, from 0 to 1, and the seconds left. */
export function buildProgress({ startedAt, endsAt }: { startedAt: number; endsAt: number }, now: number) {
  return { done: Math.max(0, Math.min(1, (now - startedAt) / (endsAt - startedAt))), left: Math.max(0, Math.ceil((endsAt - now) / 1000)) };
}

/** Over the hammer of each building being repaired. */
export function BuildBars() {
  const going = useGame((s) => {
    const p = localPlayer(s)!;
    return (Object.keys(s.buildings) as BuildingId[]).filter((b) => s.buildings[b].construction && dist(s.entities[`plot-${b}`].pos, p.pos) < 50).join(',');
  });
  return (
    <>
      {(going ? (going.split(',') as BuildingId[]) : []).map((b) => (
        <BuildBar key={b} building={b} />
      ))}
    </>
  );
}

/** What is ready, over each workshop's table, to be taken from there. */
export function Goods() {
  const out = useGame((s) => {
    const p = localPlayer(s)!;
    return (Object.keys(s.buildings) as BuildingId[]).filter((b) => s.buildings[b].ready.length && dist(s.entities[`goods-${b}`].pos, p.pos) < 40).join(',');
  });
  return (out ? (out.split(',') as BuildingId[]) : []).map((b) => <GoodsTable key={b} building={b} />);
}

function GoodsTable({ building }: { building: BuildingId }) {
  const ready = useGame((s) => s.buildings[building].ready);
  const touch = useUi((u) => u.touch);
  const id = `goods-${building}`;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { x, z } = gameStore.get()!.entities[id].pos;
    overlay.setPosition(id, x, world.heightAt(x, z), z);
    overlay.register(id, ref.current, 1.25);
    return () => overlay.register(id, null, 0);
  }, [id]);
  return (
    <div ref={ref} className="goods">
      {[...new Set(ready)].map((output) => {
        const { count = 1 } = config.buildings.buildings[building].workOrders.find((w) => w.output === output)!;
        const n = count * ready.filter((o) => o === output).length;
        return (
          <button
            key={output}
            className="goods-item"
            aria-label={`Take ${MAT_NAME[output]}`}
            data-tip={`${MAT_NAME[output]}\nReady to take`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (touch ? controller.goTo({ id, act: 'interact' }) : sendIntent({ type: 'collect', building, output }))}
          >
            <span className="slot-icon">{MAT_ICON[output]}</span>
            {n > 1 && <span className="slot-count">{n}</span>}
          </button>
        );
      })}
    </div>
  );
}

function BuildBar({ building }: { building: BuildingId }) {
  const work = useGame((s) => s.buildings[building].construction);
  const now = useFrameNow(true);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = `build-${building}`;
    const { x, z } = gameStore.get()!.entities[`plot-${building}`].pos;
    overlay.setPosition(id, x, world.heightAt(x, z), z);
    overlay.register(id, ref.current, 3.65);
    return () => overlay.register(id, null, 0);
  }, [building]);
  const { done, left } = work ? buildProgress(work, now) : { done: 1, left: 0 };
  return (
    <div ref={ref} className="nameplate build-plate">
      <div className="np-name">
        {config.buildings.buildings[building].name} <span className="dim">{left}s</span>
      </div>
      <div className="np-bar">
        <div className="np-fill" style={{ width: `${done * 100}%` }} />
      </div>
    </div>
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

const atOutpost = () => {
  const { pos } = localPlayer(gameStore.get())!;
  return !world.below(pos) && pos.z < 0;
};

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
      const notice =
        e.type === 'notice'
          ? { text: e.message, tone: e.tone ?? 'info' }
          : e.type === 'rumorAdded'
            ? { text: atOutpost() ? 'There is something new on the rumor board.' : 'Word of this will get back to the outpost. Look at the rumor board when you do.', tone: 'info' }
            : null;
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

const CRYPT_NAME = config.zone.crypt.name.replace(/^the/, 'The');
const MINE_NAME = config.zone.mine.name.replace(/^the/, 'The').replace(' old mine', ' Old Mine');

export function ZoneLabel() {
  const where = useGame((s) => {
    const p = localPlayer(s)!;
    const z = config.zone;
    const below = world.below(p.pos);
    if (below) return below === 'crypt' ? CRYPT_NAME : MINE_NAME;
    if (s.road) return z.road.name;
    if (p.pos.z < 0) return z.outpost.name;
    const c = z.camp;
    if (Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < c.radius) return `${z.name}: The Old Ore Camp`;
    if (dist(p.pos, z.crypt.door) < 13) return `${z.name}: ${CRYPT_NAME}`;
    return z.name;
  });
  const safe = where === config.zone.outpost.name;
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
        lines: [e.nodeType === 'tree' ? 'Tier 1 tree' : '', e.readyAt ? 'Depleted, regrowing' : `Click or E to ${nc.action.toLowerCase()} for ${MAT_NAME[nc.material].toLowerCase()}`].filter(Boolean),
      };
    }
    if (e.type === 'bag') return { title: e.name, lines: ['Click or E to recover'] };
    if (e.type === 'structure' && e.structure === 'strongbox') {
      const p = localPlayer();
      return { title: e.name, lines: [e.spent ? 'Empty' : p && hasStrongboxKey(p) ? 'Click or press E to unlock' : 'Locked. Needs a key.'] };
    }
    if (e.type === 'structure' && e.structure === 'mineDoor' && !gameStore.get()?.flags.ogreDefeated) return { title: e.name, lines: ['The ogre dens across the way in.'] };
    if (e.type === 'structure' && e.structure === 'job') {
      const j = config.jobs.find((x) => x.id === e.id)!;
      if (e.spent) return null;
      return { title: e.name, lines: [`Click or press E to ${j.verb.toLowerCase()}`, j.cost ? `Takes ${costText(j.cost)} from your bag` : ''].filter(Boolean) };
    }
    if (e.type === 'structure') return { title: e.name, lines: ['Click or press E'] };
  }
  if (tree !== null) {
    const p = localPlayer();
    const able = !!p && canFellOldTrees(p, config);
    return { title: config.nodes.oldTree.name, lines: ['Tier 2 tree', able ? 'Click or E to chop for wood' : 'Too tough for your axe. Needs an Iron Axe.'] };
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

const STRUCTURE_ACTION: Record<string, { verb: string; icon: ReactNode }> = {
  stash: { verb: 'Stash', icon: <ChestIcon /> },
  board: { verb: 'Read', icon: <ScrollIcon /> },
  campfire: { verb: 'Craft', icon: <FlameIcon /> },
  cryptDoor: { verb: 'Enter', icon: <DoorIcon /> },
  cryptExit: { verb: 'Leave', icon: <DoorIcon /> },
  tomb: { verb: 'Push', icon: <TombIcon /> },
  wagon: { verb: 'Climb up', icon: <DoorIcon /> },
  clue: { verb: 'Search', icon: <LanternIcon /> },
  hunter: { verb: 'Search', icon: <LanternIcon /> },
  person: { verb: 'Talk', icon: <TalkIcon /> },
  mineDoor: { verb: 'Enter', icon: <PickaxeIcon /> },
  mineExit: { verb: 'Leave', icon: <DoorIcon /> },
  goods: { verb: 'Take', icon: <PurseIcon /> },
};
const BUILDING_ACTION: Record<BuildingId, { verb: string; icon: ReactNode }> = {
  lumberYard: { verb: 'Saw', icon: <SawIcon /> },
  forge: { verb: 'Forge', icon: <AnvilIcon /> },
  study: { verb: 'Map', icon: <MapIcon /> },
};
const NODE_ICON: Record<string, ReactNode> = { tree: <AxeIcon />, rock: <PickaxeIcon />, richOre: <PickaxeIcon />, herb: <HerbIcon /> };

export function promptFor(s: GameState): { verb: string; icon: ReactNode; locked?: boolean } | null {
  const p = localPlayer(s);
  if (!p || p.cast) return null;
  if (uiStore.get().panel?.kind === 'person') return null;
  const near = nearestInteraction(s, world, config, p.id, controller.pos);
  if (!near) return null;
  if (near.kind === 'tree') return { verb: 'Chop', icon: <AxeIcon />, locked: !canFellOldTrees(p, config) };
  const e = near.entity;
  if (e.type === 'node') return { verb: config.nodes[e.nodeType].action, icon: NODE_ICON[e.nodeType] };
  if (e.type === 'enemy') return { verb: 'Loot', icon: <PurseIcon /> };
  if (e.type === 'bag') return { verb: 'Recover', icon: <SatchelIcon /> };
  if (e.type === 'structure') {
    if (e.escort?.down) return { verb: 'Help up', icon: <BandageIcon /> };
    if (e.structure === 'person' && turnsIn(nextTalk(config.people.find((who) => who.id === e.id)!, s), s)) return { verb: 'Turn in', icon: <CheckIcon /> };
    if (e.structure === 'plot' && e.plot) {
      if (s.buildings[e.plot].built) return BUILDING_ACTION[e.plot];
      return { verb: !s.buildings[e.plot].construction && hasWorker(config.buildings.buildings[e.plot], s) ? (config.buildings.buildings[e.plot].ruin ? 'Repair' : 'Build') : 'Look', icon: <HammerIcon /> };
    }
    if (e.structure === 'tomb' && !s.flags.tombUnsealed) return { verb: 'Unseal', icon: <TombIcon />, locked: !escortOf(s, config) || !!s.seal };
    if (e.structure === 'strongbox') return { verb: 'Unlock', icon: <KeyIcon />, locked: !hasStrongboxKey(p) };
    if (e.structure === 'mineDoor') return { ...STRUCTURE_ACTION.mineDoor, locked: !s.flags.ogreDefeated };
    if (e.structure === 'job') {
      const { verb, look, cost } = config.jobs.find((x) => x.id === e.id)!;
      return { verb, icon: look === 'nest' || look === 'totem' ? <FlameIcon /> : <HammerIcon />, locked: !canPay(p, cost) };
    }
    return STRUCTURE_ACTION[e.structure] ?? null;
  }
  return null;
}

/** A small verb badge beside your character whenever E would do something. */
export function ActionPrompt() {
  const me = useGame((s) => s.playerId);
  // Recomputed each frame: reach follows the locally predicted position.
  useFrameNow(true);
  const prompt = promptFor(gameStore.get()!);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    overlay.register(me, ref.current, 1.5);
    return () => overlay.register(me, null, 0);
  }, [me]);
  return (
    <div ref={ref} className="action-anchor">
      {prompt && (
        <div className={`action-prompt ${prompt.locked ? 'locked' : ''}`}>
          <span className="ap-key">E</span>
          <span className="ap-icon">{prompt.locked ? <LockIcon /> : prompt.icon}</span>
          <span className="ap-verb">{prompt.verb}</span>
        </div>
      )}
    </div>
  );
}
