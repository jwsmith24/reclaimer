import { useEffect, useState } from 'react';
import { currentStep, stepDone } from '../../core/quests';
import type { Quest } from '../../core/types';
import { config, gameStore, onGameEvent, setUi, uiStore, useGame, useUi } from '../store';
import { CoinIcon } from './icons';
import { Modal } from './Panels';

const count = (s: Quest['steps'][number]) => (s.need > 1 ? `${s.have}/${s.need}` : '');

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
        const banner = { key: `${e.type} ${e.questId}`, heading: started ? 'New quest' : 'Quest complete', name: e.name, step: started ? quest?.steps[currentStep(quest)].text : quest?.reward && `${quest.reward.gold} gold` };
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

/** How many quests there is room for on the screen. */
const ROOM = { touch: 2, desktop: 4 };

/** The quests on the screen: those lately taken on or picked, as many as there is room for. Another moves up when one is done. */
function useTracked() {
  const active = useGame((s) => s.quests).filter((q) => q.status === 'active');
  const { untracked, lately } = useUi((u) => u);
  const room = useUi((u) => (u.touch ? ROOM.touch : ROOM.desktop));
  const rank = (q: Quest) => (lately.includes(q.id) ? lately.indexOf(q.id) : Infinity);
  const picked = active
    .filter((q) => !untracked.includes(q.id))
    // Those nobody has picked are all as good as each other, and keep their order.
    .sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)))
    .slice(0, room);
  const track = (id: string, on: boolean) =>
    on
      ? setUi({ untracked: untracked.filter((x) => x !== id), lately: [id, ...lately.filter((x) => x !== id)] })
      : // Nothing is to jump into its place, so those there was no room for go as well.
        setUi({ untracked: active.filter((q) => q.id === id || !picked.includes(q)).map((q) => q.id) });
  return { active, shown: active.filter((q) => picked.includes(q)), room, track };
}

/** The current step of each quest being tracked, under the player frame. */
export function QuestTracker() {
  const onRoad = useGame((s) => !!s.road);
  const { active, shown } = useTracked();
  return (
    <div className="quest-tracker" onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}>
      <button className="quest-toggle" onClick={() => setUi({ questsOpen: !uiStore.get().questsOpen, panel: null, mapOpen: false })}>
        Quests (J){active.length > 0 && ` ${active.length}`}
      </button>
      {active.length === 0 && !onRoad && <div className="quest-hint">There is work on the notice board.</div>}
      {shown.map((q) => {
        const step = q.steps[currentStep(q)];
        return (
          <div key={q.id} className="tracked">
            <div className="tracked-name">
              {q.name} <span className="tracked-count">{count(step)}</span>
            </div>
            {/* A new step or count remounts the line, which replays its highlight. */}
            <div key={`${step.text}${step.have}`} className="tracked-step">
              {step.text}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function QuestEntry({ q }: { q: Quest }) {
  const { shown, track } = useTracked();
  const active = q.status === 'active';
  const at = currentStep(q);
  // Later steps stay hidden until the story gets there.
  const steps = active ? q.steps.slice(0, at + 1) : q.steps;
  return (
    <section className={`quest ${q.status}`}>
      <div className="quest-head">
        <span className="wo-title">{q.name}</span>
        {active && (
          <label className="quest-track">
            <input type="checkbox" checked={shown.includes(q)} onChange={(e) => track(q.id, e.target.checked)} />
            Track
          </label>
        )}
      </div>
      <p className="quest-lead">{q.lead}</p>
      {q.reward && (
        <p className="quest-terms">
          For {config.people.find((w) => w.id === q.from)!.name} · <CoinIcon /> {q.reward.gold} gold
        </p>
      )}
      <ul>
        {steps.map((s, i) => {
          const done = stepDone(s);
          const skipped = !done && (!active || i < at);
          return (
            <li key={s.text} className={done ? 'done' : skipped ? 'skipped' : 'current'}>
              <span className="quest-mark">{done ? '✓' : skipped ? '–' : '◆'}</span>
              {s.text} {count(s) && `(${count(s)})`}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function QuestLog() {
  const open = useUi((u) => u.questsOpen);
  const quests = useGame((s) => s.quests);
  const { active, room } = useTracked();
  if (!open) return null;
  const done = quests.filter((q) => q.status === 'done');
  return (
    <Modal title="Quest Log" onClose={() => setUi({ questsOpen: false })} wide>
      {active.length === 0 && <p className="dim">No work on. There is more on the notice board in town.</p>}
      {active.length > room && <p className="hint">Up to {room} are tracked on the screen. Track another, and it takes the place of the one there longest.</p>}
      {active.map((q) => (
        <QuestEntry key={q.id} q={q} />
      ))}
      {done.length > 0 && <div className="quest-divider">Completed</div>}
      {done.map((q) => (
        <QuestEntry key={q.id} q={q} />
      ))}
    </Modal>
  );
}
