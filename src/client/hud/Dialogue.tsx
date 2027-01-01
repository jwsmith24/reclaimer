// Talking to the mage. He gives nobody errands: he has something to say about how far you have got, and you can ask him
// about it. What he says is in src/config/zone-forest.json.
import { useEffect, useState } from 'react';
import { stageOf } from '../../core/story';
import { config, localPlayer, setUi, useGame, useUi } from '../store';

export function Dialogue() {
  const open = useUi((u) => u.panel?.kind === 'talk');
  return open ? <Talking /> : null;
}

function Talking() {
  const stage = useGame((s) => stageOf(s, localPlayer(s)!));
  const called = useGame((s) => localPlayer(s)!.name);
  const { name, says, leave } = config.zone.shop.mage;
  const { says: opener, asks } = says[stage];
  const [asked, setAsked] = useState<string[]>([]);
  const last = asks.find((a) => a.say === asked.at(-1));
  useEffect(() => setAsked([]), [stage]);
  useEffect(() => setUi({ saidAt: performance.now() }), [stage, asked]);
  return (
    <div className="dialogue intro talk ready" role="dialog" aria-label={name} onPointerDown={(e) => e.stopPropagation()}>
      <div className="intro-card">
        <div key={last?.say ?? stage} className="intro-said">
          <div className="intro-who">{name}</div>
          <p className="intro-line">“{(last?.back ?? opener).replaceAll('{name}', called)}”</p>
          <div className="intro-choices">
            {asks
              .filter((a) => !asked.includes(a.say))
              .map((a) => (
                <button key={a.say} className="reply" onClick={() => setAsked([...asked, a.say])}>
                  {a.say}
                </button>
              ))}
            <button className="reply" autoFocus onClick={() => setUi({ panel: null })}>
              {leave}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
