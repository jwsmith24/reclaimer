import { useEffect, useState } from 'react';
import { stockOf } from '../../core/interact';
import type { Quest } from '../../core/types';
import { config, gameStore, localPlayer, onGameEvent, setUi, uiStore, useGame, useUi } from '../store';
import { Modal } from './Panels';

const BANNER_MS = 5000;
interface Banner {
  key: string;
  heading: string;
  name: string;
  step?: string;
  /** Has been on the screen, if only for a moment. */
  shown?: boolean;
}

/** Across the middle of the screen when a quest starts or is done, one at a time, once whoever is talking has finished. */
export function QuestBanner() {
  const [waiting, setWaiting] = useState<Banner[]>([]);
  const busy = useUi((u) => !!u.panel || u.questsOpen || u.mapOpen);
  useEffect(
    () =>
      onGameEvent((e) => {
        if (e.type !== 'questStarted' && e.type !== 'questCompleted') return;
        const started = e.type === 'questStarted';
        const quest = gameStore.get()?.quests.find((q) => q.id === e.questId);
        const banner = { key: `${e.type} ${e.questId}`, heading: started ? 'New quest' : 'Quest complete', name: e.name, step: started ? quest?.step : undefined };
        setWaiting((w) => [...w, banner]);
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

/** What the player has set out to do, under the player frame. */
export function QuestTracker() {
  const active = useGame((s) => s.quests).filter((q) => q.status === 'active');
  return (
    <div className="quest-tracker" onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}>
      <button className="quest-toggle" onClick={() => setUi({ questsOpen: !uiStore.get().questsOpen, panel: null, mapOpen: false })}>
        Quests (J){active.length > 0 && ` ${active.length}`}
      </button>
      <FireHint />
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
      {active.length === 0 && <p className="dim">Nobody has asked you for anything. The forest is north, and where you go in it is up to you.</p>}
      {active.map((q) => (
        <QuestEntry key={q.id} q={q} />
      ))}
    </Modal>
  );
}
