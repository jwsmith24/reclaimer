import { useEffect, useState } from 'react';
import { toCode } from '../../core/saveCode';
import { setSound, useSound } from '../audio/sound';
import { setHigh, useHigh } from '../graphics';
import { game } from '../store';
import { CogIcon } from './icons';

/** How loud the music and the effects are, and a mute. */
function Sound() {
  const { music, effects, muted } = useSound();
  const slider = (label: string, value: number, set: (v: number) => void) => (
    <label>
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(value * 100)}
        onChange={(e) => set(Number(e.target.value) / 100)}
        // Or the arrow keys would go on moving the slider instead of the hero.
        onPointerUp={(e) => e.currentTarget.blur()}
      />
      <span className="dim">{Math.round(value * 100)}</span>
    </label>
  );
  return (
    <>
      <div className="panel-title">Sound</div>
      {slider('Music', music, (v) => setSound({ music: v, muted: false }))}
      {slider('Effects', effects, (v) => setSound({ effects: v, muted: false }))}
      <button onMouseDown={(e) => e.preventDefault()} onClick={() => setSound({ muted: !muted })}>
        {muted ? 'Unmute' : 'Mute all'}
      </button>
    </>
  );
}

/** Everything the 3D view can do, or what runs on anything. */
function Graphics() {
  const high = useHigh();
  return (
    <>
      <div className="panel-title">Graphics</div>
      <button aria-pressed={high} onMouseDown={(e) => e.preventDefault()} onClick={() => setHigh(!high)}>
        Detailed lighting: {high ? 'on' : 'off'}
      </button>
      <p className="hint">Turn it off if the game stutters.</p>
    </>
  );
}

/** Progress keeps itself. This is for taking it somewhere else. */
function Progress() {
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  // Made ahead of the press, since browsers only let a page copy at the moment of one.
  useEffect(() => {
    let open = true;
    const make = () => void toCode(game.save()).then((c) => open && setCode(c));
    make();
    const t = setInterval(make, 2000);
    return () => {
      open = false;
      clearInterval(t);
    };
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  };
  return (
    <>
      <div className="panel-title">Progress</div>
      <p className="hint">Kept in this browser by itself. To play on somewhere else, copy a save code and load it on the opening screen there.</p>
      <button disabled={!code} onMouseDown={(e) => e.preventDefault()} onClick={copy}>
        {copied === 'yes' ? 'Copied ✓' : 'Copy save code'}
      </button>
      {copied === 'no' && (
        <>
          <p className="hint">This browser won’t copy it. Select it here and copy it yourself.</p>
          <textarea readOnly aria-label="Save code" value={code} onFocus={(e) => e.currentTarget.select()} />
        </>
      )}
    </>
  );
}

/** The cog in the corner. */
export function Menu() {
  const [open, setOpen] = useState(false);
  return (
    <div className="menu" onPointerDown={(e) => e.stopPropagation()}>
      <button className="menu-toggle" aria-label="Menu" aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        <CogIcon />
      </button>
      {open && (
        <div className="menu-panel">
          <Sound />
          <Graphics />
          <Progress />
        </div>
      )}
    </div>
  );
}
