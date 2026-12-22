import { useEffect, useRef, useState, type ReactNode } from 'react';
import { arrowsOf, bagCount, stackCap } from '../../core/bag';
import type { AbilityId, BuildingId, Cast, EnemyEntity, EquipSlot, Entity, FoodId, GameState, GearId, ItemId, KeyId, UpgradeId, WorkOutput } from '../../core/types';
import { ABILITY_ORDER, FOODS, GEAR, isFood, isGear, isMaterial, isRelic, RELICS, UPGRADES } from '../../core/types';
import { dist, isFacing } from '../../core/world';
import { autoTarget, canFellOldTrees, hasAbility, hasStrongboxKey, nearestInteraction, totalArmor } from '../../core/interact';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { config, gameStore, localPlayer, onGameEvent, sendIntent, setUi, uiStore, useGame, useUi, world } from '../store';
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
  Object.values(s.entities).some((e) => e.type === 'enemy' && e.targetId === s.playerId && e.state !== 'dead' && e.state !== 'reset');

export function PlayerFrame() {
  const p = useGame((s) => localPlayer(s)!);
  const engaged = useGame(inCombat);
  const now = useGame((s) => s.now);
  return (
    <div className={`unit-frame player-frame ${engaged ? 'in-combat' : ''}`}>
      <div className="portrait">{p.equipment.mainHand ? MAT_ICON[p.equipment.mainHand] : '✊'}</div>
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

const ICONS: Record<AbilityId, ReactNode> = { strike: '⚔', hamstring: '🦵', heavySwing: '💥', bandage: '✚', kick: '🥾', mercy: <AmuletIcon />, shoot: <BowIcon /> };

// --------------------------------------------------------------------------

/** A lump of rock with copper flecks, matching the ore nodes in the world. */
function OreIcon() {
  return (
    <svg className="ore-icon" viewBox="0 0 24 24" aria-label="Iron ore">
      <polygon points="4,17 3,11 7,5 14,3 20,7 21,14 17,20 9,21" fill="#7a7570" stroke="#3a3632" strokeWidth="1" />
      <polygon points="7,5 14,3 20,7 13,9" fill="#8f8a84" />
      <polygon points="9,12 12,10 13,13 10,15" fill="#4a5058" />
      <polygon points="15,13 18,12 17,16" fill="#c3ccd6" />
      <polygon points="6,14 8,13 8,16" fill="#7a4a34" />
      <polygon points="12,5 14,6 12,7" fill="#aab4bf" />
    </svg>
  );
}

/** A gold disc with a green stone, on its chain. */
function AmuletIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 2 Q6 10 12 11.5 Q18 10 20 2" fill="none" stroke="#c79a45" strokeWidth="1.4" />
      <circle cx="12" cy="16" r="6.2" fill="#c79a45" stroke="#6b4c1a" strokeWidth="1" />
      <ellipse cx="12" cy="16" rx="3" ry="3.7" fill="#3fd69a" stroke="#1c5a42" strokeWidth="0.8" />
      <ellipse cx="11" cy="14.6" rx="0.9" ry="1.2" fill="#d6fff0" />
    </svg>
  );
}

/** A strung bow with an arrow across it. */
function BowIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M5 2 Q21 3 22 19" fill="none" stroke="#8a5a32" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M5 2 L22 19" stroke="#ded8c4" strokeWidth="0.9" />
      <path d="M5 19 L17.5 6.5" stroke="#c9a36a" strokeWidth="1.5" />
      <polygon points="20,4 18.6,8.2 15.8,5.4" fill="#c3ccd6" />
      <path d="M4 17 L4 20 L7 20" fill="none" stroke="#e8e2d0" strokeWidth="1.4" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 20 L18 6" stroke="#b98f5a" strokeWidth="1.8" />
      <polygon points="22,2 20,8.4 15.6,4" fill="#c3ccd6" stroke="#5d6875" strokeWidth="0.7" />
      <path d="M2.5 17 L6 13.5 M5 19 L8.5 15.5 M7 21.5 L10.5 18" stroke="#e8e2d0" strokeWidth="1.6" />
    </svg>
  );
}

/** A coil of line. */
function StringIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <g fill="none" stroke="#e4decb" strokeWidth="1.3">
        <ellipse cx="11" cy="11" rx="8" ry="6.4" />
        <ellipse cx="11.6" cy="11.8" rx="6.2" ry="4.8" />
        <ellipse cx="11" cy="11.2" rx="7.2" ry="5.4" />
        <path d="M18 14 Q21 17 18.5 21" strokeLinecap="round" />
      </g>
      <rect x="9.6" y="3.6" width="2.6" height="5" rx="1" fill="#8a7347" />
    </svg>
  );
}

/** A simple sword glyph tinted per material, so wood and iron read apart at a glance. */
function SwordIcon({ blade, edge }: { blade: string; edge: string }) {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <polygon points="19,2 22,2 22,5 10,17 7,14" fill={blade} stroke={edge} strokeWidth="0.8" />
      <rect x="4.5" y="13.5" width="7" height="2.2" rx="0.6" transform="rotate(45 8 14.6)" fill="#6b4a2b" />
      <rect x="3" y="17" width="2.4" height="5" rx="0.8" transform="rotate(45 4.2 19.5)" fill="#4a3020" />
    </svg>
  );
}

/** A sleeveless fur jerkin. */
function JerkinIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M8 3 L5 5 L4 11 L6 12 L6 21 L18 21 L18 12 L20 11 L19 5 L16 3 L14 6 L10 6 Z" fill="#8a8d92" stroke="#4a4038" strokeWidth="1" />
      <path d="M10 6 L12 12 L14 6" fill="none" stroke="#5a4a38" strokeWidth="1" />
      <rect x="6" y="14" width="12" height="1.6" fill="#6b4a2b" />
    </svg>
  );
}

/** Plate cuirass. */
function PlateIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M7 3 L3 6 L4 11 L6 11 L6 17 L12 21 L18 17 L18 11 L20 11 L21 6 L17 3 L14 5 L10 5 Z" fill="#c3ccd6" stroke="#5d6875" strokeWidth="1" />
      <path d="M12 5 L12 21 M6 12 Q12 15 18 12" fill="none" stroke="#7d8896" strokeWidth="1" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="9.5" fill="#6b4a2b" stroke="#aab4c0" strokeWidth="2.4" />
      <path d="M12 3 L12 21 M3 12 L21 12" stroke="#aab4c0" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="3" fill="#dfe6ef" stroke="#7d8896" strokeWidth="0.8" />
    </svg>
  );
}

function AxeIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <rect x="11" y="2" width="2.4" height="21" rx="1" transform="rotate(35 12 12)" fill="#8a5a32" />
      <path d="M13 3 L20 7 Q22 13 17 16 Q15 12 10 9 Z" fill="#dfe6ef" stroke="#7d8896" strokeWidth="1" />
    </svg>
  );
}

function HelmetIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 14 Q4 4 12 4 Q20 4 20 14 L20 19 L15 19 L15 14 L9 14 L9 19 L4 19 Z" fill="#c3ccd6" stroke="#5d6875" strokeWidth="1" />
      <rect x="11" y="4" width="2" height="13" fill="#8d98a5" />
      <rect x="3.5" y="12" width="17" height="2.2" fill="#8d98a5" />
    </svg>
  );
}

/** A fur hood with wolf ears. */
function WolfHoodIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 2 L9 6 L15 6 L20 2 L20 12 Q20 21 12 22 Q4 21 4 12 Z" fill="#8a8d92" stroke="#4a4038" strokeWidth="1" />
      <path d="M8 12 Q12 8 16 12 L15 18 Q12 20 9 18 Z" fill="#2c2620" />
    </svg>
  );
}

/** A bent belt buckle, green and brown with age. */
function BuckleIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M5 6 L18 4.5 L20 17.5 L6.5 19.5 Z" fill="none" stroke="#8a5a3c" strokeWidth="3.4" strokeLinejoin="round" />
      <path d="M5 6 L18 4.5 M20 17.5 L13 18.5" stroke="#6f8a6c" strokeWidth="1.5" />
      <path d="M5.8 13 L20.5 10.5" stroke="#a9764e" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function KeyIcon() {
  return (
    <svg viewBox="0 0 24 24" className="sword-icon">
      <g fill="none" stroke="#a9834a" strokeWidth="2.6" strokeLinecap="round">
        <circle cx="7.5" cy="7.5" r="4" />
        <path d="M10.5 10.5 L20 20 M16.5 16.5 L19 14 M19.5 19.5 L22 17" />
      </g>
    </svg>
  );
}

/** What a meal does while it lasts. */
const mealStat = (m: { health: number; energyPerSecond: number }) => `+${m.health} health, +${m.energyPerSecond} energy a second`;
export const foodStat = (f: FoodId) => `${mealStat(config.items.food[f])} for ${Math.round(config.items.food[f].seconds / 60)} minutes`;

const MAT_ICON: Record<ItemId | WorkOutput, ReactNode> = {
  wood: '🪵',
  ore: <OreIcon />,
  herb: '🌿',
  plank: '▤',
  pelt: '🐺',
  meat: '🥩',
  roastMeat: '🍖',
  silk: '🕸',
  bowstring: <StringIcon />,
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
  wolfhideSatchel: '🎒',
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
  bowstring: 'Bowstring',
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
                className={`bag-slot ${gear || s?.item === 'arrow' || (s && isFood(s.item)) ? 'gear' : ''}`}
                data-tip={s ? (gear ? gearTip(s.item as GearId, `Click to equip${config.items.gear[s.item as GearId].scrap ? '\nScrap it at the stash' : ''}`) : isMaterial(s.item) ? `${MAT_NAME[s.item]} ×${s.count}` : s.item === 'arrow' ? `${MAT_NAME.arrow} ×${s.count}\n${config.items.ammo.arrow.description}\nClick to put them in your quiver` : isFood(s.item) ? `${MAT_NAME[s.item]} ×${s.count}\n${config.items.food[s.item].description}\n${foodStat(s.item)}\nClick to eat` : isRelic(s.item) ? `${MAT_NAME[s.item]} ×${s.count}\n${config.items.relics[s.item].description}\nBreak it down at the stash` : `${MAT_NAME[s.item]}\n${config.items.keys[s.item as KeyId].description}`) : undefined}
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
  { slot: 'head', label: 'Head', ghost: 'ironHelmet', empty: 'Head: empty\nThe Tannery can stitch wolf pelts into a hood.' },
  { slot: 'ranged', label: 'Bow', ghost: 'huntersBow', empty: 'Bow: empty\nThere was a hunter at the outpost once.' },
  { slot: 'neck', label: 'Neck', ghost: 'morvaneAmulet', empty: 'Neck: empty\nNothing you can make goes here. Someone was buried with something, though.' },
  { slot: 'mainHand', label: 'Main hand', ghost: 'ironBlade', empty: 'Main hand: empty\nClick a weapon in your bag to equip it.' },
  { slot: 'chest', label: 'Chest', ghost: 'ironArmor', empty: 'Chest: empty\nThe Tannery can stitch wolf pelts into armor.' },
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
    <div className="equip-panel">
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
const PLATE_HEIGHT = { wolf: 1.9, ogre: 5, goblin: 1.75, zombie: 2.25, spider: 1.75 };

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

/** How far along a building is, from 0 to 1, and the seconds left. */
export function buildProgress({ startedAt, endsAt }: { startedAt: number; endsAt: number }, now: number) {
  return { done: Math.max(0, Math.min(1, (now - startedAt) / (endsAt - startedAt))), left: Math.max(0, Math.ceil((endsAt - now) / 1000)) };
}

/** Over the hammer of each building that is going up. */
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

export function Messages() {
  const touch = useUi((u) => u.touch);
  const [errors, setErrors] = useState<{ id: number; text: string }[]>([]);
  const [notices, setNotices] = useState<{ id: number; text: string; tone: string }[]>([]);
  useEffect(() => {
    let seq = 0;
    let lastGoes = 0;
    return onGameEvent((e) => {
      if (e.type === 'error') {
        const id = ++seq;
        setErrors((l) => [...l.filter((x) => x.text !== e.message).slice(-2), { id, text: e.message }]);
        setTimeout(() => setErrors((l) => l.filter((x) => x.id !== id)), 2000);
      }
      const notice =
        e.type === 'notice'
          ? { text: e.message, tone: e.tone ?? 'info' }
          : e.type === 'rumorAdded'
            ? { text: 'A new rumor is pinned to the board at the outpost.', tone: 'info' }
            : e.type === 'questStarted' || e.type === 'questCompleted'
              ? { text: `Quest ${e.type === 'questStarted' ? 'started' : 'complete'}: ${e.name}`, tone: 'good' }
            : null;
      if (notice) {
        const id = ++seq;
        // A small screen has room for two at once, so there the rest wait their turn.
        const touch = uiStore.get().touch;
        const now = performance.now();
        lastGoes = touch ? Math.max(now + 4000, lastGoes + 2000) : now + 5500;
        setNotices((l) => [...(touch ? l : l.slice(-3)), { id, ...notice }]);
        setTimeout(() => setNotices((l) => l.filter((x) => x.id !== id)), lastGoes - now);
      }
    });
  }, []);
  return (
    <>
      <div className="errors">
        {errors.map((e) => (
          <div key={e.id} className="error-text">
            {e.text}
          </div>
        ))}
      </div>
      <div className="notices">
        {(touch ? notices.slice(0, 2) : notices).map((n) => (
          <div key={n.id} className={`notice ${n.tone}`}>
            {n.text}
          </div>
        ))}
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

const STRUCTURE_ACTION: Record<string, { verb: string; icon: string }> = {
  stash: { verb: 'Stash', icon: '📦' },
  board: { verb: 'Read', icon: '📜' },
  campfire: { verb: 'Craft', icon: '🔥' },
  cryptDoor: { verb: 'Enter', icon: '🚪' },
  cryptExit: { verb: 'Leave', icon: '🚪' },
  tomb: { verb: 'Open', icon: '⚰' },
  clue: { verb: 'Search', icon: '🔍' },
  hunter: { verb: 'Search', icon: '🔍' },
  mineDoor: { verb: 'Enter', icon: '⛏' },
  mineExit: { verb: 'Leave', icon: '🚪' },
};
const BUILDING_ACTION: Record<BuildingId, { verb: string; icon: string }> = {
  lumberYard: { verb: 'Saw', icon: '🪚' },
  forge: { verb: 'Forge', icon: '⚒' },
  tannery: { verb: 'Tan', icon: '🧵' },
};
const NODE_ICON: Record<string, string> = { tree: '🪓', rock: '⛏', richOre: '⛏', herb: '🌿' };

export function promptFor(s: GameState): { verb: string; icon: string; locked?: boolean } | null {
  const p = localPlayer(s);
  if (!p || p.cast) return null;
  const near = nearestInteraction(s, world, config, p.id, controller.pos);
  if (!near) return null;
  if (near.kind === 'tree') return { verb: 'Chop', icon: '🪓', locked: !canFellOldTrees(p, config) };
  const e = near.entity;
  if (e.type === 'node') return { verb: config.nodes[e.nodeType].action, icon: NODE_ICON[e.nodeType] };
  if (e.type === 'enemy') return { verb: 'Loot', icon: '💰' };
  if (e.type === 'bag') return { verb: 'Recover', icon: '🎒' };
  if (e.type === 'structure') {
    if (e.structure === 'plot' && e.plot) return s.buildings[e.plot].built ? BUILDING_ACTION[e.plot] : { verb: s.buildings[e.plot].construction ? 'Check' : 'Build', icon: '🔨' };
    if (e.structure === 'strongbox') return { verb: 'Unlock', icon: '🗝', locked: !hasStrongboxKey(p) };
    if (e.structure === 'mineDoor') return { ...STRUCTURE_ACTION.mineDoor, locked: !s.flags.ogreDefeated };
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
          <span className="ap-icon">{prompt.locked ? '🔒' : prompt.icon}</span>
          <span className="ap-verb">{prompt.verb}</span>
        </div>
      )}
    </div>
  );
}
