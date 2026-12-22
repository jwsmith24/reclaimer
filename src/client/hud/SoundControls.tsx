import { useState } from 'react';
import { setSound, useSound } from '../audio/sound';

/** The speaker in the corner: how loud the music and the effects are, and a mute. */
export function SoundControls() {
  const { music, effects, muted } = useSound();
  const [open, setOpen] = useState(false);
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
    <div className="sound" onPointerDown={(e) => e.stopPropagation()}>
      <button className="sound-toggle" aria-label="Sound" aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        {muted || (!music && !effects) ? '🔇' : '🔊'}
      </button>
      {open && (
        <div className="sound-panel">
          <div className="panel-title">Sound</div>
          {slider('Music', music, (v) => setSound({ music: v, muted: false }))}
          {slider('Effects', effects, (v) => setSound({ effects: v, muted: false }))}
          <button onMouseDown={(e) => e.preventDefault()} onClick={() => setSound({ muted: !muted })}>
            {muted ? 'Unmute' : 'Mute all'}
          </button>
        </div>
      )}
    </div>
  );
}
