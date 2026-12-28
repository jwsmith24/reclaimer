import { useEffect, useState } from 'react';
import { canFellOldTrees, holds, stockOf } from '../../core/interact';
import { perksOf } from '../../core/skills';
import type { Quest, StructureEntity } from '../../core/types';
import { config, gameStore, localPlayer, onGameEvent, setUi, uiStore, useGame, useUi } from '../store';
import { partsOf } from './Frames';
import { Modal } from './Panels';

const BANNER_MS = 3800;
interface Banner {
  key: string;
  heading: string;
  name: string;
  step?: string;
  /** Has been on the screen, if only for a moment. */
  shown?: boolean;
}

/** Across the middle of the screen when something is done or learned, one at a time, once whoever is talking has finished. */
export function QuestBanner() {
  const [waiting, setWaiting] = useState<Banner[]>([]);
  const busy = useUi((u) => !!u.panel || u.questsOpen || u.skillsOpen || u.mapOpen);
  useEffect(
    () =>
      onGameEvent((e) => {
        const add = (b: Banner) => setWaiting((w) => [...w, b]);
        const { order, structures } = config.zone;
        if (e.type === 'skillUp') {
          const { name } = config.skills.skills[e.skill];
          const s = gameStore.get()!;
          const brings = perksOf(e.skill, config).filter((x) => x.level === e.level && holds(x.when, s));
          return add({ key: `${e.skill} ${e.level}`, heading: 'Getting better', name: `${name} ${e.level}`, step: brings.map((x) => x.text).join('. ') || undefined });
        }
        if (e.type === 'orderFilled') return add({ key: 'order', heading: 'Order filled', name: `${order.count} Heartwood`, step: 'An anvil has come through the gate for your forge' });
        if (e.type === 'built' && e.structureId !== 'map') return add({ key: `built ${e.structureId}`, heading: 'Built', name: structures.find((x) => x.id === e.structureId)!.name });
        if (e.type !== 'questStarted' && e.type !== 'questCompleted') return;
        const started = e.type === 'questStarted';
        const quest = gameStore.get()?.quests.find((q) => q.id === e.questId);
        const banner = { key: `${e.type} ${e.questId}`, heading: started ? 'New quest' : 'Quest complete', name: e.name, step: started ? quest?.step : undefined };
        add(banner);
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
    const t = setTimeout(() => setWaiting((w) => w.slice(1)), BANNER_MS);
    return () => clearTimeout(t);
  }, [banner]);
  if (!banner) return null;
  return (
    <div key={banner.key} className="quest-banner" style={{ animationDuration: `${BANNER_MS}ms` }}>
      <div className="quest-banner-heading">{banner.heading}</div>
      <div className="quest-banner-name">{banner.name}</div>
      {banner.step && <div className="quest-banner-step">{banner.step}</div>}
    </div>
  );
}

/** What there is to do before anything else. After that it is up to the player. */
function FireHint() {
  const lit = useGame((s) => s.flags.fireLit);
  const { wood } = config.zone.fire;
  const have = useGame((s) => Math.min(wood, stockOf(s, localPlayer(s)!, 'wood')));
  if (lit) return null;
  return (
    <div className="tracked">
      <div className="tracked-name">
        A Cold Fire <span className="tracked-count">{have < wood && `${have}/${wood}`}</span>
      </div>
      <div key={have} className="tracked-step">
        {have < wood ? 'Chop wood from the young pines by the way out of camp' : 'Light the campfire'}
      </div>
    </div>
  );
}

/** The parts of the camp still to be put up, each with what it takes. */
function CampHint() {
  const lit = useGame((s) => s.flags.fireLit);
  const left = useGame((s) => config.zone.structures.filter((x) => x.build && (s.entities[x.id] as StructureEntity).unbuilt).map((x) => x.id).join());
  if (!lit || !left) return null;
  const sites = config.zone.structures.filter((x) => left.split(',').includes(x.id));
  return (
    <div className="tracked">
      <div className="tracked-name">Make Camp</div>
      {sites.map((x) => (
        <div key={x.id} className="tracked-step">
          {x.name}: {partsOf(x.build!.cost)}
        </div>
      ))}
    </div>
  );
}

/** What home is waiting for. */
function OrderHint() {
  const sent = useGame((s) => s.sent);
  const lit = useGame((s) => s.flags.fireLit);
  const able = useGame((s) => canFellOldTrees(localPlayer(s)!, config));
  const { count } = config.zone.order;
  if (!lit || sent >= count) return null;
  return (
    <div className="tracked">
      <div className="tracked-name">
        Heartwood for Home{' '}
        <span className="tracked-count">
          {sent}/{count}
        </span>
      </div>
      <div key={sent} className="tracked-step">
        {able ? 'Fell the old pines that bleed amber, far to the north, and put it in the crate by the gate' : 'It takes an iron axe. Build a forge and make one'}
      </div>
    </div>
  );
}

/** What the player has set out to do, under the player frame. */
export function QuestTracker() {
  const active = useGame((s) => s.quests).filter((q) => q.status === 'active');
  return (
    <div className="quest-tracker" onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}>
      <button className="quest-toggle" onClick={() => setUi({ questsOpen: !uiStore.get().questsOpen, panel: null, mapOpen: false, skillsOpen: false })}>
        Quests (J){active.length > 0 && ` ${active.length}`}
      </button>{' '}
      <button className="quest-toggle" onClick={() => setUi({ skillsOpen: !uiStore.get().skillsOpen, questsOpen: false, panel: null, mapOpen: false })}>
        Skills (K)
      </button>
      <FireHint />
      <OrderHint />
      <CampHint />
      {active.map((q) => (
        <div key={q.id} className="tracked">
          <div className="tracked-name">{q.name}</div>
          <div className="tracked-step">{q.step}</div>
        </div>
      ))}
    </div>
  );
}

const QuestEntry = ({ q }: { q: Quest }) => (
  <section className="quest">
    <div className="quest-head">
      <span className="wo-title">{q.name}</span>
    </div>
    <p className="quest-lead">{q.lead}</p>
    <ul>
      <li className="current">
        <span className="quest-mark">◆</span>
        {q.step}
      </li>
    </ul>
  </section>
);

export function QuestLog() {
  const open = useUi((u) => u.questsOpen);
  const active = useGame((s) => s.quests).filter((q) => q.status === 'active');
  if (!open) return null;
  return (
    <Modal title="Quest Log" onClose={() => setUi({ questsOpen: false })} wide>
      {active.length === 0 && <p className="dim">Nothing but the order. The forest is north, and where you go in it is up to you.</p>}
      {active.map((q) => (
        <QuestEntry key={q.id} q={q} />
      ))}
    </Modal>
  );
}
