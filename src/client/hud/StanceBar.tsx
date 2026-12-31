import { controller } from '../controller';
import { localPlayer, setUi, useGame, useUi } from '../store';
import { inCombat } from './Frames';
import { DrawnIcon, RunIcon, ScabbardIcon, WalkIcon } from './icons';
import { press } from './Touch';

/** Two small switches beside the combat log. Each shows the current state, and a click changes it. */
export function StanceBar() {
  const drawn = useUi((u) => u.drawn);
  const walking = useUi((u) => u.walking);
  const fighting = useGame(inCombat);
  const unarmed = useGame((s) => {
    const { equipment, wielding } = localPlayer(s)!;
    return !equipment.mainHand && !equipment.offHand && wielding !== 'bow';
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
        <span className="stance-icon">{walking ? <WalkIcon /> : <RunIcon />}</span>
        <span className="stance-name">{walking ? 'Walk' : 'Run'}</span>
      </button>
    </div>
  );
}
