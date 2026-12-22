import { controller } from '../controller';
import { localPlayer, setUi, useGame, useUi } from '../store';
import { inCombat } from './Frames';
import { press } from './Touch';

function DrawnIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <polygon points="19.5,1.5 22.5,1.5 22.5,4.5 10,17 7,14" fill="#dfe5eb" stroke="#59636d" strokeWidth="0.8" />
      <rect x="3.9" y="14.4" width="9" height="2" rx="0.6" transform="rotate(45 8.4 15.4)" fill="#d9a94e" />
      <rect x="4.2" y="16.6" width="2.2" height="5.2" rx="0.8" transform="rotate(45 5.3 19.2)" fill="#a8743f" />
    </svg>
  );
}

function ScabbardIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <polygon points="15,5.6 18.4,9 7.2,20.2 2.8,21.2 3.8,16.8" fill="#8a5a34" stroke="#2e1c10" strokeWidth="0.8" />
      <polygon points="15,5.6 18.4,9 16.6,10.8 13.2,7.4" fill="#b08a4a" />
      <rect x="14" y="5.6" width="7" height="1.8" rx="0.6" transform="rotate(45 17.5 6.5)" fill="#c9cdd2" />
      <rect x="18.9" y="1.6" width="2" height="4.6" rx="0.8" transform="rotate(45 19.9 3.9)" fill="#8a5a34" />
    </svg>
  );
}

/** Two small switches beside the combat log. Each shows the current state, and a click changes it. */
export function StanceBar() {
  const drawn = useUi((u) => u.drawn);
  const walking = useUi((u) => u.walking);
  const fighting = useGame(inCombat);
  const unarmed = useGame((s) => {
    const { mainHand, offHand } = localPlayer(s)!.equipment;
    return !mainHand && !offHand;
  });
  const locked = fighting || unarmed;
  const hint = unarmed ? 'Nothing equipped to draw' : fighting ? "Can't sheathe in combat" : `Click to ${drawn ? 'sheathe' : 'draw'}`;
  return (
    // Keep focus off the buttons, so Space and Enter don't press them again later.
    <div className="stance-bar" onMouseDown={(e) => e.preventDefault()}>
      <button
        className={`stance ${drawn && !unarmed ? 'on' : ''} ${locked ? 'locked' : ''}`}
        aria-pressed={drawn && !unarmed}
        aria-disabled={locked}
        {...press(() => {
          if (!locked) controller.sheathePressed = true;
        })}
        data-tip={`Weapon: ${unarmed ? 'none' : drawn ? 'drawn' : 'sheathed'}\n${hint}`}
      >
        <span className="ability-key">Z</span>
        <span className="stance-icon">{drawn && !unarmed ? <DrawnIcon /> : <ScabbardIcon />}</span>
        <span className="stance-name">{unarmed ? 'Unarmed' : drawn ? 'Drawn' : 'Sheathed'}</span>
      </button>
      <button
        className={`stance ${walking ? '' : 'on'}`}
        aria-pressed={!walking}
        {...press(() => setUi({ walking: !walking }))}
        data-tip={`Pace: ${walking ? 'walking' : 'running'}\nClick to ${walking ? 'run' : 'walk'}`}
      >
        <span className="ability-key">X</span>
        <span className="stance-icon">{walking ? '🚶' : '🏃'}</span>
        <span className="stance-name">{walking ? 'Walk' : 'Run'}</span>
      </button>
    </div>
  );
}
