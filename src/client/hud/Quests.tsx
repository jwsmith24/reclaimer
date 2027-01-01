import { useEffect, useRef, useState, type ReactNode } from 'react';
import { canFellOldTrees, stockOf } from '../../core/interact';
import { fillable, isMet, listOpen, QUESTS } from '../../core/quests';
import { perksOf, pickTier } from '../../core/skills';
import type { Material, StructureEntity } from '../../core/types';
import { config, gameStore, localPlayer, onGameEvent, setUi, uiStore, useGame, useUi, world } from '../store';
import { goalOf, useLostPacks, wayTo, whereabouts } from '../chart';
import { MAT_ICON, MAT_NAME, CampButton, WaystoneButton } from './Frames';
import { perkShown, SKILL_ICON } from './Skills';

const BANNER_MS = 3800;
interface Banner {
  key: string;
  heading: string;
  name: string;
  /** What the mage says to go with it. */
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
        const { structures } = config.zone;
        if (e.type === 'skillUp') {
          const { name } = config.skills.skills[e.skill];
          const s = gameStore.get()!;
          const brings = perksOf(e.skill, config).filter((x) => x.level === e.level);
          return add({ key: `${e.skill} ${e.level}`, heading: 'Level up!', name: `${name} ${e.level}`, icon: SKILL_ICON[e.skill], brings: brings.map((x) => perkShown(x, s)) });
        }
        if (e.type === 'questStarted') {
          const { title, starts } = config.quests[e.quest];
          return add({ key: `start ${e.quest}`, heading: 'New quest', name: title, step: starts });
        }
        if (e.type === 'built' && e.structureId === 'workbench') {
          const s = gameStore.get()!;
          const more = s.quests.bench === 'active' && !isMet(s, localPlayer(s)!, config, 'bench') ? 'Now make a Wolfhide Jerkin at it' : undefined;
          return add({ key: 'built workbench', heading: 'Repaired', name: structures.find((x) => x.id === 'workbench')!.name, step: more });
        }
        if (e.type === 'built') return add({ key: `built ${e.structureId}`, heading: 'Built', name: structures.find((x) => x.id === e.structureId)!.name });
      }),
    [],
  );
  // He has said it all already, unless nobody let him.
  const first = useUi((u) => u.firstTrip);
  useEffect(() => {
    if (!first) return;
    const { title } = config.quests.bench;
    setWaiting((w) => [...w, { key: 'bench', heading: 'First things first', name: title, icon: MAT_ICON.pelt, step: 'Go through the gate, and follow the ◆ on your compass' }]);
  }, [first]);
  // Done, all but telling him. Not while he is being told, and not about what was so before the page was opened.
  const ready = useGame((s) => QUESTS.find((q) => s.quests[q] === 'active' && isMet(s, localPlayer(s)!, config, q)) ?? '');
  const before = useRef(ready);
  useEffect(() => {
    if (ready === before.current) return;
    before.current = ready;
    if (!ready || uiStore.get().panel?.kind === 'talk') return;
    const { title, found } = config.quests[ready];
    setWaiting((w) => [...w, { key: `ready ${ready}`, heading: 'Ready to hand in', name: title, step: `${found ? `${found} ` : ''}Talk to the mage in his shop` }]);
  }, [ready]);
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

/** Where the story goes next, and which way that is. */
function GoalHint() {
  // Put together as text, so that it is only drawn again when what it says changes.
  const said = useGame((s) => {
    const g = goalOf(s);
    const from = localPlayer(s)!.pos;
    return g && JSON.stringify([g.title, g.step, wayTo(g, from)]);
  });
  if (!said) return null;
  const [title, step, way] = JSON.parse(said) as string[];
  return (
    <div className="tracked goal">
      <div className="tracked-name">◆ {title}</div>
      {way && <div className="goal-way">{way}</div>}
      <div className="tracked-step">{step}</div>
    </div>
  );
}

/** What the mage is waiting for, and what to do next about each. */
function OrderHint() {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  if (!listOpen(s)) return null;
  const forge = !(s.entities.forge as StructureEntity).unbuilt;
  const makeFirst = (tool: string) => (forge ? `Make ${tool} at the forge` : 'Build a forge');
  const steps: Partial<Record<Material, string>> = {
    redcap: 'Pick them at the foot of old pines',
    heartwood: canFellOldTrees(p, config) ? 'Chop the glowing pines in the north' : makeFirst('an Iron Axe'),
    darkIron: !s.flags.ogreDefeated ? 'Kill the ogre to open the mine' : pickTier(p, config) < config.nodes.darkIron.pickTier! ? makeFirst('an Iron Pickaxe') : 'Mine it deep in the old mine',
  };
  const left = config.zone.order.lines.filter((l) => (s.sent[l.material] ?? 0) < l.count);
  const full = new Set(fillable(s, p, config).map((f) => f.material));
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
          <div className="dim">{full.has(l.material) ? 'Take it to the mage' : steps[l.material]}</div>
        </div>
      ))}
    </div>
  );
}

/** The gate goes on to somewhere new. What there is to do about that, until there is ember in hand. */
function BeyondHint() {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  if (!s.flags.volcanoOpen || stockOf(s, p, 'ember')) return null;
  const able = pickTier(p, config) >= config.nodes.ember.pickTier!;
  if (world.zoneAt(p.pos) === 'volcano')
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
      <div className="tracked-step">The gate in the shop goes to the volcano now</div>
    </div>
  );
}

/** All of it in one small button, for a phone: what has been sent, and a red cross for a lost pack. */
function TrackerButton({ open, toggle }: { open: boolean; toggle: () => void }) {
  const up = useGame(listOpen);
  const sent = useGame((s) => s.sent);
  const lost = useLostPacks().length > 0;
  const left = config.zone.order.lines.filter((l) => (sent[l.material] ?? 0) < l.count);
  // Until the first trip is done with there is only the one thing to do, which is always spelled out.
  if (!lost && (!up || !left.length)) return null;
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
      {!touch && <CampButton />}
      {touch && <TrackerButton open={open} toggle={() => setOpened(!opened)} />}
      <GoalHint />
      {open && (
        <>
          <BeyondHint />
          <OrderHint />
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
