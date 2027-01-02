import { useEffect, useRef, useState, type ReactNode } from 'react';
import { stockOf } from '../../core/interact';
import { perksOf, pickTier } from '../../core/skills';
import { stageOf } from '../../core/story';
import type { GameState } from '../../core/types';
import { config, localPlayer, onGameEvent, setUi, uiStore, useGame, useUi, world } from '../store';
import { PICTURES, type PictureId } from '../scrap';
import { goalOf, useLostPacks, wayTo, whereabouts } from '../chart';
import { WaystoneButton } from './Frames';
import { perkShown, SKILL_ICON } from './Skills';

const BANNER_MS = 3800;
interface Banner {
  key: string;
  heading: string;
  name: string;
  step?: string;
  icon?: ReactNode;
  /** What a new level has unlocked. */
  brings?: ReturnType<typeof perkShown>[];
  /** Has been on the screen, if only for a moment. */
  shown?: boolean;
}

/** What has been unlocked takes a moment longer to read. */
const msFor = (b: Banner) => BANNER_MS + (b.brings?.length ?? 0) * 900;

/** Across the middle of the screen when something is done or learned, one at a time, once whoever is talking has finished. */
export function QuestBanner() {
  const [waiting, setWaiting] = useState<Banner[]>([]);
  const busy = useUi((u) => !!u.panel || u.skillsOpen || u.mapOpen);
  useEffect(
    () =>
      onGameEvent((e) => {
        const add = (b: Banner) => setWaiting((w) => [...w, b]);
        const { structures } = config.zone;
        if (e.type === 'skillUp') {
          const { name } = config.skills.skills[e.skill];
          const brings = perksOf(e.skill, config).filter((x) => x.level === e.level);
          return add({ key: `${e.skill} ${e.level}`, heading: 'Level up!', name: `${name} ${e.level}`, icon: SKILL_ICON[e.skill], brings: brings.map((x) => perkShown(x)) });
        }
        if (e.type === 'campUp') return add({ key: 'camp', heading: 'Out of the jar', name: 'Your camp', step: 'Each machine has a tag saying what it takes and what it makes' });
        if (e.type === 'upgraded') return add({ key: `tier ${e.tier}`, heading: 'Upgraded', name: config.shops.forge.tiers![e.tier - 1].name ?? `${structures.find((x) => x.id === e.structureId)!.name}, tier ${e.tier}` });
        if (e.type === 'built') return add({ key: `built ${e.structureId}`, heading: 'Awake', name: structures.find((x) => x.id === e.structureId)!.name });
      }),
    [],
  );
  // The forge is the last thing there is to be shown how to do.
  const taught = useGame((s) => s.flags.taught);
  const was = useRef(taught);
  useEffect(() => {
    if (taught && !was.current) setWaiting((w) => [...w, { key: 'taught', heading: 'You know your way around', name: 'The rest is up to you', step: 'The mine is dark, and the goblins have the lens. Go where you like, and make what you need' }]);
    was.current = taught;
  }, [taught]);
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

/** Where the story goes next, and which way that is. */
function GoalHint() {
  // Put together as text, so that it is only drawn again when what it says changes.
  const said = useGame((s) => {
    const g = goalOf(s);
    const from = localPlayer(s)!.pos;
    return g && JSON.stringify([g.title, g.step, wayTo(g, from), g.tip?.[+uiStore.get().touch] ?? '', g.note ?? '', s.playerId]);
  });
  if (!said) return null;
  const [title, step, way, tip, note, holder] = JSON.parse(said) as [string, string, string, string, PictureId | '', string];
  return (
    <div className="tracked goal">
      <div className="tracked-name">◆ {title}</div>
      {way && <div className="goal-way">{way}</div>}
      <div className="tracked-step">{step}</div>
      {tip && <div className="tracked-tip">{tip}</div>}
      {/* In your own hands by now, so there is no walking away from it. */}
      {note && (
        <button className="quest-toggle" onClick={() => setUi({ panel: { kind: note, structureId: holder }, mapOpen: false, skillsOpen: false })}>
          {PICTURES[note].name}
        </button>
      )}
    </div>
  );
}

/** The gate goes on to somewhere new. What there is to do about that, until the Foreman is dead and robbed. */
function beyond(s: GameState): [name: string, step: string] | null {
  const p = localPlayer(s)!;
  const stage = stageOf(s, p);
  if (!s.flags.foundryOpen || stage === 'heart' || stage === 'great') return null;
  if (s.flags.foundrySeen && (stockOf(s, p, 'ember') || stockOf(s, p, 'emberIngot') || p.equipment.back)) return ['The Foundry', 'Get past the Foreman, down on the floor'];
  const able = pickTier(p, config) >= config.nodes.ember.pickTier!;
  if (world.zoneAt(p.pos) === 'foundry') return ['The Foundry', able ? 'Mine the ember down on the floor' : 'Ember needs a Dark Iron Pickaxe. The old mine in the Thornwood has dark iron'];
  return s.flags.foundrySeen && !able ? null : ['The Foundry', 'Go through the doors behind the ogre, or the gate in the shop'];
}

function BeyondHint() {
  const said = useGame((s) => JSON.stringify(beyond(s)));
  const hint = JSON.parse(said) as ReturnType<typeof beyond>;
  if (!hint) return null;
  return (
    <div className="tracked">
      <div className="tracked-name">{hint[0]}</div>
      <div className="tracked-step">{hint[1]}</div>
    </div>
  );
}

/** All but the goal in one small button, for a phone, with a red cross for a lost pack. */
function TrackerButton({ open, toggle }: { open: boolean; toggle: () => void }) {
  const more = useGame((s) => !!beyond(s));
  const lost = useLostPacks().length > 0;
  if (!lost && !more) return null;
  return (
    <button className="tracker-button" aria-expanded={open} aria-label="To do" onClick={toggle}>
      <span>To do</span>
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
      <GoalHint />
      {open && (
        <>
          <BeyondHint />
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
