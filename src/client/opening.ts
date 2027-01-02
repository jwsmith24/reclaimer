// How a new game begins: you walk into the back room of the mage's shop, you talk, and he opens his gate. When you go
// through it is up to you.
// The game itself knows nothing of this. In it you stand in his shop from the start.
import type { Saying } from '../core/config';
import { controller } from './controller';
import { gameStore, localPlayer, onGameEvent, setUi, uiStore } from './store';
import { rush, tear } from './audio/sound';

/** You come in while he is busy writing, you talk, and then there is the way through. */
export type Beat = Saying | 'through';

/** Seconds: he speaks at `speaks`, without looking up, looks up at `looks`, and you are at the counter by `walk`. */
export const ENTRANCE = { speaks: 0.9, looks: 3, walk: 3.8 };
/** Seconds: the gate opens to his hand at `waves`. Going through it, there is light at the end of it from `dark`, and you are out by `over`. */
export const OPENING = { waves: 1.5, dark: 2.9, over: 3.7 };
/** Seconds into the way through before anything cuts it short: whoever walked into it is often still pressing the key. */
const UNMISSED = 1.2;

let since = 0;
let hush: (() => void) | null = null;

/** Seconds since this part began. */
export const beatTime = () => (performance.now() - since) / 1000;

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function toBeat(opening: Beat | null) {
  // The gate only opens once, but anything else he says he says afresh.
  if (uiStore.get().opening === opening && (!opening || opening === 'gate' || opening === 'through')) return;
  since = performance.now();
  setUi({ opening });
  if (opening === 'gate') tear(0.7, OPENING.waves);
}

/** His shop has loaded, and so you come in. */
export function comeIn() {
  since = performance.now();
}

/** He has said what he had to, or nobody wanted to hear it: now you are on your own two feet in his shop. */
export function takeOver() {
  toBeat(null);
  if (!still()) controller.steppedBackAt = performance.now();
}

/** Nobody has been through the gate yet who still has the camp in its jar. It holds after the page has been closed and opened again, too. Whoever the wolves sent back knows the way. */
const firstTrip = () => !gameStore.get()!.flags.campUp && !localPlayer()!.deaths;

// The first time through the gate is a long way down.
let pressedAt = 0;
onGameEvent((e) => {
  if (e.type !== 'throughGate' || e.to !== 'thornwood' || !firstTrip()) return;
  if (still()) return;
  pressedAt = 0;
  toBeat('through');
  hush = rush(0, OPENING.over);
});

// Only something pressed on purpose, and not at once, cuts it short. Keys that are merely held down don't.
for (const kind of ['keydown', 'pointerdown'] as const)
  window.addEventListener(kind, (e) => {
    if (uiStore.get().opening === 'through' && beatTime() > UNMISSED && !(e as KeyboardEvent).repeat) pressedAt = performance.now();
  }, { capture: true });
export const wantsOut = () => pressedAt > 0;

export function comeOut() {
  if (!uiStore.get().opening) return;
  hush?.();
  hush = null;
  toBeat(null);
  controller.arrive();
}
