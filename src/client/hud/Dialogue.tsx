// Talking to the mage. He gives nobody errands: he only has something to say about how far you have got. What he says is in
// src/config/zone-forest.json.
import { useEffect } from 'react';
import { stageOf } from '../../core/story';
import { config, localPlayer, setUi, useGame, useUi } from '../store';

export function Dialogue() {
  const open = useUi((u) => u.panel?.kind === 'talk');
  const stage = useGame((s) => stageOf(s, localPlayer(s)!));
  useEffect(() => {
    if (open) setUi({ saidAt: performance.now() });
  }, [open, stage]);
  if (!open) return null;
  const { name, says } = config.zone.shop.mage;
  return (
    <div className="dialogue intro talk ready" role="dialog" aria-label={name} onPointerDown={(e) => e.stopPropagation()}>
      <div className="intro-card">
        <div className="intro-who">{name}</div>
        <p key={stage} className="intro-line">
          “{says[stage]}”
        </p>
        <div className="intro-choices">
          <button className="primary" autoFocus onClick={() => setUi({ panel: null })}>
            I’ll be off
          </button>
        </div>
      </div>
    </div>
  );
}
