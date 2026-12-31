import { useEffect, useState, type ReactNode } from 'react';
import { canFellOldTrees, stockOf } from '../../core/interact';
import { perksOf, pickTier } from '../../core/skills';
import type { Material, StructureEntity } from '../../core/types';
import { GIFT } from '../scene/delivery';
import { config, gameStore, localPlayer, onGameEvent, setUi, uiStore, useGame, useUi } from '../store';
import { useLostPacks, whereabouts } from '../chart';
import { MAT_ICON, MAT_NAME, partsOf, WaystoneButton } from './Frames';
import { perkShown, SKILL_ICON } from './Skills';

const BANNER_MS = 3800;
interface Banner {
  key: string;
  heading: string;
  name: string;
  /** What the mage wrote to go with it. */
  note?: string;
  step?: string;
  icon?: ReactNode;
  /** What a new level has unlocked. */
  brings?: ReturnType<typeof perkShown>[];
  /** Has been on the screen, if only for a moment. */
  shown?: boolean;
}

/** What has been unlocked takes a moment longer to read. */
const msFor = (b: Banner) => BANNER_MS + (b.brings?.length ?? 0) * 900 + (b.note ? 2500 : 0);

/** Across the middle of the screen when something is done or learned, one at a time, once whoever is talking has finished. */
export function QuestBanner() {
  const [waiting, setWaiting] = useState<Banner[]>([]);
  const busy = useUi((u) => !!u.panel || u.skillsOpen || u.mapOpen);
  useEffect(
    () =>
      onGameEvent((e) => {
        const add = (b: Banner) => setWaiting((w) => [...w, b]);
        const { order, structures } = config.zone;
        if (e.type === 'skillUp') {
          const { name } = config.skills.skills[e.skill];
          const s = gameStore.get()!;
          const brings = perksOf(e.skill, config).filter((x) => x.level === e.level);
          return add({ key: `${e.skill} ${e.level}`, heading: 'Level up!', name: `${name} ${e.level}`, icon: SKILL_ICON[e.skill], brings: brings.map((x) => perkShown(x, s)) });
        }
        if (e.type === 'parcelOpened') {
          const { gift, note, brings } = order.lines.find((l) => l.material === e.material)!;
          // The gift itself is to be seen first.
          return void setTimeout(add, GIFT.goes, { key: `order ${e.material}`, heading: e.all ? 'You got the job' : 'From the mage', name: gift, note, step: brings });
        }
        if (e.type === 'built') return add({ key: `built ${e.structureId}`, heading: 'Built', name: structures.find((x) => x.id === e.structureId)!.name });
      }),
    [],
  );
  // Cut short by opening something, it has still been seen, and doesn't come back.
  useEffect(() => {
    if (busy) setWaiting((w) => w.filter((b) => !b.shown));
  }, [busy]);
  const banner = busy ? undefined : waiting[0];
  useEffect(() => {
    if (!banner) return;
    banner.shown = true;
    const t = setTimeout(() => setWaiting((w) => w.slice(1)), msFor(banner));
    return () => clearTimeout(t);
  }, [banner]);
  if (!banner) return null;
  return (
    <div key={banner.key} className={`quest-banner ${banner.brings ? 'level-up' : ''}`} style={{ animationDuration: `${msFor(banner)}ms` }}>
      <div className="quest-banner-heading">{banner.heading}</div>
      <div className="quest-banner-name">
        {banner.icon} {banner.name}
      </div>
      {banner.note && <div className="quest-banner-note">“{banner.note}”</div>}
      {banner.step && <div className="quest-banner-step">{banner.step}</div>}
      {banner.brings?.map((b) => (
        <div key={b.name} className="quest-banner-perk">
          <span className="perk-icon">{b.icon}</span>
          <span className="perk-says">
            <b>{b.name}</b>
            <span>{b.text}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** What there is to do before anything else. After that it is up to the player. */
function BottleHint() {
  const up = useGame((s) => s.flags.campUp);
  const open = useGame((s) => s.flags.volcanoOpen);
  if (up) return null;
  return (
    <div className="tracked">
      <div className="tracked-name">Set Up Your Camp</div>
      <div className="tracked-step">Open the mage’s bottle in this clearing{open && ', or take it through his gate'}</div>
    </div>
  );
}

/** The parts of the camp still to be put up, each with what it takes. */
function CampHint() {
  const up = useGame((s) => s.flags.campUp);
  const left = useGame((s) => config.zone.structures.filter((x) => x.build && (s.entities[x.id] as StructureEntity).unbuilt).map((x) => x.id).join());
  if (!up || !left) return null;
  const sites = config.zone.structures.filter((x) => left.split(',').includes(x.id));
  return (
    <div className="tracked">
      <div className="tracked-name">Add to Your Camp</div>
      {sites.map((x) => (
        <div key={x.id} className="tracked-step">
          {x.name}: {partsOf(x.build!.cost)}
        </div>
      ))}
    </div>
  );
}

/** What the mage is waiting for, and what to do next about each. */
function OrderHint() {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  if (!s.flags.campUp) return null;
  const forge = !(s.entities.forge as StructureEntity).unbuilt;
  const makeFirst = (tool: string) => (forge ? `Make ${tool} at the forge` : 'Build a forge');
  const steps: Partial<Record<Material, string>> = {
    redcap: 'Pick them at the foot of old pines',
    heartwood: canFellOldTrees(p, config) ? 'Chop the glowing pines in the north' : makeFirst('an Iron Axe'),
    darkIron: !s.flags.ogreDefeated ? 'Kill the ogre to open the mine' : pickTier(p, config) < config.nodes.darkIron.pickTier! ? makeFirst('an Iron Pickaxe') : 'Mine it deep in the old mine',
  };
  const left = config.zone.order.lines.filter((l) => (s.sent[l.material] ?? 0) < l.count);
  if (!left.length) return null;
  return (
    <div className="tracked">
      <div className="tracked-name">For the Mage</div>
      {left.map((l) => (
        <div key={`${l.material} ${s.sent[l.material] ?? 0}`} className="tracked-step">
          {MAT_NAME[l.material]}{' '}
          <span className="tracked-count">
            {s.sent[l.material] ?? 0}/{l.count}
          </span>
          <div className="dim">{steps[l.material]}</div>
        </div>
      ))}
    </div>
  );
}

/** The gate goes on to somewhere new. What there is to do about that, until there is ember in hand. */
function BeyondHint() {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  if (!s.flags.volcanoOpen || !s.flags.campUp || stockOf(s, p, 'ember')) return null;
  const able = pickTier(p, config) >= config.nodes.ember.pickTier!;
  if (s.zone === 'volcano')
    return (
      <div className="tracked">
        <div className="tracked-name">The Volcano</div>
        <div className="tracked-step">{able ? 'Mine the ember down in the crater' : 'Ember needs a Dark Iron Pickaxe. The old mine in the Thornwood has dark iron'}</div>
      </div>
    );
  if (s.flags.volcanoSeen && !able) return null;
  return (
    <div className="tracked">
      <div className="tracked-name">Beyond the Gate</div>
      <div className="tracked-step">Pack up the camp at the fire, then step through the gate</div>
    </div>
  );
}

/** A crate from the mage is waiting. */
function ParcelHint() {
  const waiting = useGame((s) => s.parcels.length > 0);
  if (!waiting) return null;
  return (
    <div className="tracked">
      <div className="tracked-name">{config.zone.order.parcel.name}</div>
      <div className="tracked-step">Open it by the gate</div>
    </div>
  );
}

/** All of it in one small button, for a phone: what has been sent, and a red cross for a lost pack. */
function TrackerButton({ open, toggle }: { open: boolean; toggle: () => void }) {
  const up = useGame((s) => s.flags.campUp);
  const sent = useGame((s) => s.sent);
  const building = useGame((s) => config.zone.structures.some((x) => x.build && (s.entities[x.id] as StructureEntity).unbuilt));
  const lost = useLostPacks().length > 0;
  const parcel = useGame((s) => s.parcels.length > 0);
  const left = config.zone.order.lines.filter((l) => (sent[l.material] ?? 0) < l.count);
  // Until the camp is up there is only the one thing to do, which is always spelled out.
  if (!lost && (!up || (!left.length && !building && !parcel))) return null;
  return (
    <button className="tracker-button" aria-expanded={open} aria-label="To do" onClick={toggle}>
      {up &&
        left.map((l) => (
          <span key={l.material}>
            {MAT_ICON[l.material]} {sent[l.material] ?? 0}/{l.count}
          </span>
        ))}
      {!(up && left.length) && <span>To do</span>}
      {lost && <span className="lost">✕</span>}
      <span className="dim">{open ? '▴' : '▾'}</span>
    </button>
  );
}

/** What the player has set out to do, under the player frame. On a phone it stays folded up until it is tapped. */
export function QuestTracker() {
  const touch = useUi((u) => u.touch);
  const [opened, setOpened] = useState(false);
  const open = !touch || opened;
  return (
    <div className="quest-tracker" onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}>
      <button className="quest-toggle" onClick={() => setUi({ skillsOpen: !uiStore.get().skillsOpen, panel: null, mapOpen: false })}>
        Skills (K)
      </button>
      {!touch && <WaystoneButton />}
      {touch && <TrackerButton open={open} toggle={() => setOpened(!opened)} />}
      <BottleHint />
      {open && (
        <>
          <ParcelHint />
          <BeyondHint />
          <OrderHint />
          <CampHint />
          <PackHint />
        </>
      )}
    </div>
  );
}

/** Each pack left where you fell. */
function PackHint() {
  return useLostPacks().map((b) => (
    <div key={b.id} className="tracked">
      <div className="tracked-name">Your Lost Pack</div>
      <div className="tracked-step">It is {whereabouts(b.pos)}. Look for the red cross on your map</div>
    </div>
  ));
}
