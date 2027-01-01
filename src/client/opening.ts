// How a new game begins: you walk into the back room of the mage's shop, he takes you on, and opens his gate. When you go
// through it is up to you.
// The game itself knows nothing of this. In it you stand in his shop from the start.
import type { Saying } from '../core/config';
import { controller } from './controller';
import { onGameEvent, setUi, uiStore } from './store';
import { rush, tear } from './audio/sound';

/** You come in while he is busy writing, he says one thing after another, and then there is the way through. */
export type Beat = 'enter' | Saying | 'through';

/** Seconds: you are at the counter by `walk`, he looks up at `looks`, and speaks at `speaks`. */
export const ENTRANCE = { walk: 4.6, looks: 3.6, speaks: 5 };
/** Seconds: the gate opens to his hand at `waves`. Going through it, there is light at the end of it from `dark`, and you are out by `over`. */
export const OPENING = { waves: 1.5, dark: 2.9, over: 3.7 };

let since = 0;
let hush: (() => void) | null = null;

/** Seconds since this part began. */
export const beatTime = () => (performance.now() - since) / 1000;

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function toBeat(opening: Beat | null) {
  if (uiStore.get().opening === opening) return;
  since = performance.now();
  setUi({ opening });
  if (opening === 'gate') tear(0.7, OPENING.waves);
}

/** His shop has loaded, and so you come in. Returns how to call it off. */
export function comeIn() {
  since = performance.now();
  const wait = setTimeout(() => uiStore.get().opening === 'enter' && toBeat('hire'), still() ? 600 : ENTRANCE.speaks * 1000);
  return () => clearTimeout(wait);
}

/** He has said what he had to, or nobody wanted to hear it: now you are on your own two feet in his shop. */
export function takeOver() {
  toBeat(null);
  if (!still()) controller.steppedBackAt = performance.now();
  setUi({ firstTrip: true });
}

// The first time through the gate is a long way down.
onGameEvent((e) => {
  if (e.type !== 'throughGate' || !uiStore.get().firstTrip) return;
  setUi({ firstTrip: false });
  if (still()) return;
  toBeat('through');
  hush = rush(0, OPENING.over);
});

export function comeOut() {
  if (!uiStore.get().opening) return;
  hush?.();
  hush = null;
  toBeat(null);
  controller.arrive();
}
