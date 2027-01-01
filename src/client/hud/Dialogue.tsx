// Talking to the mage. He says one thing at a time and you answer, as at the very start: this is how everything he wants
// done begins and ends. What he says is in src/config/quests.json, and when is up to src/core/quests.ts.
import { useEffect, useRef, useState } from 'react';
import type { Line } from '../../core/config';
import { fillable, hasFound, listOpen, nextTalk, underWay } from '../../core/quests';
import { config, gameStore, localPlayer, onGameEvent, sendIntent, setUi, useGame, useUi } from '../store';
import { MAT_NAME } from './Frames';

interface Page extends Line {
  /** What he has just given you, and what it does. */
  brings?: string;
}
const close = () => setUi({ panel: null });

/** Whatever he has to say about what you have just handed him. It comes before anything else. */
function useThanks(): [Page[], () => void] {
  const [pages, setPages] = useState<Page[]>([]);
  useEffect(
    () =>
      onGameEvent((e) => {
        if (e.type === 'questDone') {
          const { thanks, brings } = config.quests[e.quest];
          setPages((was) => [...was, { ...thanks, brings }]);
        }
        if (e.type === 'orderFilled') {
          const { lines, thanks } = config.zone.order;
          const { gift, note, brings } = lines.find((l) => l.material === e.material)!;
          setPages((was) => [...was, { says: note, answer: 'Thank you', brings: `${gift}. ${brings}` }, ...(e.all ? [{ says: thanks, answer: 'Good to hear' }] : [])]);
        }
      }),
    [],
  );
  return [pages, () => setPages((was) => was.slice(1))];
}

export function Dialogue() {
  const open = useUi((u) => u.panel?.kind === 'talk');
  const [thanks, heard] = useThanks();
  const [page, setPage] = useState(0);
  /** He has had his say, and there is nothing more to ask him. */
  const spoke = useRef(false);
  const talk = useGame((s) => JSON.stringify(nextTalk(s, localPlayer(s)!, config)));
  const next = JSON.parse(talk) as ReturnType<typeof nextTalk>;
  useEffect(() => setPage(0), [talk, open]);
  useEffect(() => {
    if (!open) spoke.current = false;
  }, [open]);
  // What he gives for something on his list, he gives from across the list.
  useEffect(() => {
    if (thanks.length && !open) setUi({ panel: { kind: 'talk', structureId: 'mage' } });
  }, [thanks.length, open]);
  // He says what he came to say, and then the conversation is over.
  const over = open && !thanks.length && !next && spoke.current;
  useEffect(() => {
    if (over) close();
  }, [over]);

  let says: string | null = null;
  let brings: string | undefined;
  let shows: 'pickaxe' | null = null;
  let answers: { text: string; act: () => void }[] = [];
  if (thanks.length) {
    says = thanks[0].says;
    brings = thanks[0].brings;
    answers = [{ text: thanks[0].answer, act: heard }];
  } else if (next) {
    const { handIn, offer } = config.quests[next.quest];
    const tell = () => sendIntent({ type: 'quest', quest: next.quest });
    if (next.what === 'handIn') {
      says = handIn.says;
      answers = [{ text: handIn.answer, act: tell }];
    } else {
      const line = offer![Math.min(page, offer!.length - 1)];
      const last = page >= offer!.length - 1;
      const has = last && hasFound(localPlayer()!, config, next.quest);
      says = line.says;
      shows = line.shows ?? null;
      answers = [{ text: has && line.has ? line.has : line.answer, act: last ? tell : () => setPage(page + 1) }];
    }
  } else if (!over) {
    const s = gameStore.get()!;
    const doing = underWay(s);
    const { lines, thanks: done, asks } = config.zone.order;
    const full = lines.every((l) => (s.sent[l.material] ?? 0) >= l.count);
    const ready = fillable(s, localPlayer(s)!, config);
    says = ready.length ? asks.ready : doing ? config.quests[doing].reminds : full ? done : asks.idle;
    answers = [
      ...ready.map(({ material, count }) => ({ text: `Hand over ${count} ${MAT_NAME[material]}`, act: () => sendIntent({ type: 'send', material, count }) })),
      ...(listOpen(s) && !full ? [{ text: 'What’s on the list?', act: () => setUi({ panel: { kind: 'order', structureId: 'mage' } }) }] : []),
      { text: 'I’ll be off', act: close },
    ];
  }
  useEffect(() => {
    setUi(open && says ? { saidAt: performance.now(), shows } : { shows: null });
  }, [open, says, shows]);
  if (!open || !says) return null;
  return (
    <div className="dialogue intro talk ready" role="dialog" aria-label="The Mage" onPointerDown={(e) => e.stopPropagation()}>
      <div className="intro-card">
        <div className="intro-who">{config.zone.shop.mage.name}</div>
        <p key={says} className="intro-line">
          “{says}”
        </p>
        {brings && (
          <p key={brings} className="dialogue-gift">
            {brings}
          </p>
        )}
        <div key={`${says} answers`} className="intro-choices">
          {answers.map(({ text, act }, i) => (
            <button
              key={text}
              className={i ? '' : 'primary'}
              autoFocus={!i}
              onClick={() => {
                if (next || thanks.length) spoke.current = true;
                act();
              }}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
