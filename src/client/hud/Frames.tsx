import { useEffect, useRef, useState, type ReactNode } from 'react';
import { bagCount } from '../../core/bag';
import type { AbilityId, Cast, Entity, GameState, GearId } from '../../core/types';
import { ABILITY_ORDER, isGear } from '../../core/types';
import { dist, isFacing } from '../../core/world';
import { controller } from '../controller';
import { overlay } from '../overlay';
import { config, gameStore, localPlayer, onGameEvent, sendIntent, setUi, useGame, useUi } from '../store';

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
    <div className={`bar cast ${cast.kind} ${cls}`}>
      <div className="bar-fill" style={{ width: `${fill * 100}%` }} />
      <div className="bar-text">
        {cast.name} <span className="dim">{left.toFixed(1)}s</span>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------

export function PlayerFrame() {
  const p = useGame((s) => localPlayer(s)!);
  const engaged = useGame((s) =>
    Object.values(s.entities).some((e) => e.type === 'enemy' && e.targetId === s.playerId && e.state !== 'dead' && e.state !== 'reset'),
  );
  return (
    <div className={`unit-frame player-frame ${engaged ? 'in-combat' : ''}`}>
      <div className="portrait">{p.equipment.mainHand ? MAT_ICON[p.equipment.mainHand] : '✊'}</div>
      <div className="unit-body">
        <div className="unit-name">
          {p.name}
          {engaged ? <span className="combat-tag">In combat</span> : p.sprinting && <span className="sprint-tag">Sprinting</span>}
        </div>
        <Bar value={p.hp} max={p.maxHp} cls="hp" />
        <Bar value={p.energy} max={p.maxEnergy} cls="energy" />
        <div className="weapon-line">{p.equipment.mainHand ? MAT_NAME[p.equipment.mainHand] : 'Unarmed'}</div>
      </div>
    </div>
  );
}

/** Flashes a red vignette around the screen edge the moment something aggroes you. */
export function CombatFlash() {
  const engaged = useGame((s) =>
    Object.values(s.entities).some((e) => e.type === 'enemy' && e.targetId === s.playerId && e.state !== 'dead' && e.state !== 'reset'),
  );
  const [flashKey, setFlashKey] = useState(0);
  const was = useRef(engaged);
  useEffect(() => {
    if (engaged && !was.current) setFlashKey((k) => k + 1);
    was.current = engaged;
  }, [engaged]);
  // Re-keying remounts the div, which restarts the CSS animation.
  return flashKey ? <div key={flashKey} className="combat-flash" /> : null;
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

function abilityProblem(s: GameState, id: AbilityId): string | null {
  const p = localPlayer(s)!;
  const ab = config.abilities.abilities[id];
  if (p.energy < ab.energyCost) return 'energy';
  if (ab.herbCost && bagCount(p.bag, 'herb') < ab.herbCost) return 'herb';
  if (ab.needsTarget) {
    const t = p.targetId ? s.entities[p.targetId] : undefined;
    if (!t || t.type !== 'enemy' || t.state === 'dead') return 'target';
    const r = config.enemies.types[t.enemyType].radius + config.player.radius;
    if (dist(controller.pos, t.pos) - r > (ab.range ?? config.player.meleeRange)) return 'range';
    if (!isFacing(controller.pos, controller.yaw, t.pos, config.abilities.facingConeDegrees)) return 'facing';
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
      {ABILITY_ORDER.map((id) => {
        const ab = config.abilities.abilities[id];
        const problem = abilityProblem(s, id);
        const sweep = gcdLeft > 0 ? (gcdLeft / gcdTotal) * 360 : 0;
        return (
          <button
            key={id}
            className={`ability ${problem ? `bad-${problem}` : ''}`}
            onClick={() => sendIntent({ type: 'cast', ability: id })}
            title={`${ab.name}: ${ab.description}`}
          >
            <span className="ability-icon">{ICONS[id]}</span>
            <span className="ability-key">{ab.key}</span>
            {ab.energyCost > 0 && <span className="ability-cost">{ab.energyCost}</span>}
            {id === 'bandage' && <span className="ability-count">{herbs}</span>}
            {sweep > 0 && <span className="cooldown" style={{ background: `conic-gradient(rgba(0,0,0,0.65) ${sweep}deg, transparent 0)` }} />}
            <span className="ability-name">{ab.name}</span>
          </button>
        );
      })}
    </div>
  );
}

const ICONS: Record<AbilityId, string> = { strike: '⚔', hamstring: '🦵', heavySwing: '💥', bandage: '✚' };

// --------------------------------------------------------------------------

/** A lump of rock with copper flecks, matching the ore nodes in the world. */
function OreIcon() {
  return (
    <svg className="ore-icon" viewBox="0 0 24 24" aria-label="Ore">
      <polygon points="4,17 3,11 7,5 14,3 20,7 21,14 17,20 9,21" fill="#7a7570" stroke="#3a3632" strokeWidth="1" />
      <polygon points="7,5 14,3 20,7 13,9" fill="#8f8a84" />
      <polygon points="9,12 12,10 13,13 10,15" fill="#d08a4a" />
      <polygon points="15,13 18,12 17,16" fill="#e0a05a" />
      <polygon points="6,14 8,13 8,16" fill="#c47a3a" />
      <polygon points="12,5 14,6 12,7" fill="#e8b070" />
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

const MAT_ICON: Record<string, ReactNode> = {
  wood: '🪵',
  ore: <OreIcon />,
  herb: '🌿',
  plank: '▤',
  pelt: '🐺',
  meat: '🍖',
  woodenSword: <SwordIcon blade="#b9894f" edge="#6b4a2b" />,
  ironBlade: <SwordIcon blade="#dfe6ef" edge="#7d8896" />,
};
const MAT_NAME: Record<string, string> = {
  wood: 'Wood',
  ore: 'Ore',
  herb: 'Herb',
  plank: 'Planks',
  pelt: 'Wolf Pelt',
  meat: 'Wolf Meat',
  woodenSword: 'Wooden Sword',
  ironBlade: 'Iron Blade',
};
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
                className={`bag-slot ${gear ? 'gear' : ''}`}
                title={s ? (gear ? gearTip(s.item as GearId, 'Click to equip') : `${MAT_NAME[s.item]} ×${s.count}`) : 'Empty'}
                onClick={gear ? () => sendIntent({ type: 'equip', bagIndex: i }) : undefined}
              >
                {s && (
                  <>
                    <span className="slot-icon">{MAT_ICON[s.item]}</span>
                    {!gear && <span className="slot-count">{s.count}</span>}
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

const gearTip = (g: GearId, action: string) => {
  const gc = config.items.gear[g];
  return `${gc.name}\n${gc.damage} weapon damage\n${gc.description}\n${action}`;
};

/** Slots that exist on the paper doll but have no gear in this slice. */
const FUTURE_SLOTS = ['Head', 'Chest', 'Off hand'];

function EquipmentPanel() {
  const mainHand = useGame((s) => localPlayer(s)!.equipment.mainHand);
  const dmg = mainHand ? config.items.gear[mainHand].damage : config.items.unarmedDamage;
  return (
    <div className="equip-panel">
      <div className="panel-title">
        Equipment <span className="dim">{dmg} weapon dmg</span>
      </div>
      <div className="equip-grid">
        <div className="equip-cell">
          <div
            className={`bag-slot gear ${mainHand ? '' : 'empty'}`}
            title={mainHand ? gearTip(mainHand, 'Click to unequip') : 'Main hand: empty. Click a weapon in your bag to equip it.'}
            onClick={mainHand ? () => sendIntent({ type: 'unequip', slot: 'mainHand' }) : undefined}
          >
            {mainHand ? <span className="slot-icon">{MAT_ICON[mainHand]}</span> : <span className="slot-ghost">✊</span>}
          </div>
          <span className="equip-label">Main hand</span>
        </div>
        {FUTURE_SLOTS.map((name) => (
          <div key={name} className="equip-cell locked" title={`${name}: no gear for this slot yet`}>
            <div className="bag-slot empty" />
            <span className="equip-label">{name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------

export function Nameplates() {
  const plates = useGame((s) => {
    const p = localPlayer(s)!;
    return Object.values(s.entities)
      .filter((e) => e.type === 'enemy' && e.state !== 'dead' && dist(e.pos, p.pos) < 50)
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
  const isOgre = e?.type === 'enemy' && e.enemyType === 'ogre';
  useEffect(() => {
    overlay.register(id, ref.current, isOgre ? 5 : 1.9);
    return () => overlay.register(id, null, 0);
  }, [id, isOgre]);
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
    <div className="np-cast">
      <div className="np-cast-fill" style={{ width: `${t * 100}%` }} />
      <span>{cast.name}</span>
    </div>
  );
}

// --------------------------------------------------------------------------

export function Messages() {
  const [errors, setErrors] = useState<{ id: number; text: string }[]>([]);
  const [notices, setNotices] = useState<{ id: number; text: string; tone: string }[]>([]);
  useEffect(() => {
    let seq = 0;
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
            : null;
      if (notice) {
        const id = ++seq;
        setNotices((l) => [...l.slice(-3), { id, ...notice }]);
        setTimeout(() => setNotices((l) => l.filter((x) => x.id !== id)), 5500);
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
        {notices.map((n) => (
          <div key={n.id} className={`notice ${n.tone}`}>
            {n.text}
          </div>
        ))}
      </div>
    </>
  );
}

export function ZoneLabel() {
  const where = useGame((s) => {
    const p = localPlayer(s)!;
    const z = config.zone;
    if (p.pos.z < 0) return z.outpost.name;
    const c = z.camp;
    if (Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < c.radius) return `${z.name}: The Old Ore Camp`;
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

/** Hover tooltip that follows the cursor. */
export function Tooltip() {
  const hoverId = useUi((u) => u.hoverId);
  const e = useGame((s) => (hoverId ? s.entities[hoverId] : undefined));
  const [pos, setPos] = useState({ x: 0, y: 0 });
  useEffect(() => {
    const move = (ev: PointerEvent) => setPos({ x: ev.clientX, y: ev.clientY });
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, []);
  if (!e || e.type === 'player') return null;
  let title = '';
  let hint = '';
  if (e.type === 'enemy') {
    title = e.name;
    const mine = e.lootOwnerId === gameStore.get()?.playerId;
    hint =
      e.state !== 'dead'
        ? 'Click to target'
        : e.loot.length && mine
          ? 'Click or E to loot · Shift-click to loot all nearby'
          : 'Dead';
  } else if (e.type === 'node') {
    const nc = config.nodes[e.nodeType];
    title = e.name;
    hint = e.readyAt ? 'Depleted, regrowing' : `Click or press E to gather ${MAT_NAME[nc.material].toLowerCase()}`;
  } else if (e.type === 'bag') {
    title = e.name;
    hint = 'Click to recover';
  } else if (e.type === 'structure') {
    title = e.name;
    hint = 'Click or press E';
  }
  return (
    <div className="tooltip" style={{ left: pos.x + 16, top: pos.y + 12 }}>
      <div className="tt-title">{title}</div>
      <div className="tt-hint">{hint}</div>
    </div>
  );
}
