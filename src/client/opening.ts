// How a new game begins: you walk into the back room of the mage's shop, he takes you on, gives you a camp in a bottle
// and opens his gate, and you go through it.
// The game itself knows nothing of this. In it you stand in front of the gate at camp from the start.
import type { Saying } from '../core/config';
import { controller } from './controller';
import { setUi, uiStore } from './store';
import { play, rush } from './audio/sound';

/** You come in while he is busy writing, he says one thing after another, and then there is the way through. */
export type Beat = 'enter' | Saying | 'through';

/** Seconds: you are at the counter by `walk`, he looks up at `looks`, and speaks at `speaks`. */
export const ENTRANCE = { walk: 4.6, looks: 3.6, speaks: 5 };
/** Seconds: the gate opens to his hand at `waves`. Into it by `walk`, with the stars coming in from `stars`, the shop gone at `gone`, and out the other side by `over`. */
export const OPENING = { waves: 1.5, stars: 1.7, walk: 2.2, gone: 2.6, dark: 5, over: 5.8 };

let since = 0;
let hush: (() => void) | null = null;

/** Seconds since this part began. */
export const beatTime = () => (performance.now() - since) / 1000;

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function toBeat(opening: Beat | null) {
  if (uiStore.get().opening === opening) return;
  since = performance.now();
  setUi({ opening });
  if (opening === 'gate') play('ward', { volume: 0.7, pitch: 0.8, delay: OPENING.waves });
  if (opening === 'bottle') play('take', { volume: 0.4, delay: 0.8 });
  if (opening === 'through') hush = rush(OPENING.stars, OPENING.over);
}

/** His shop has loaded, and so you come in. Returns how to call it off. */
export function comeIn() {
  since = performance.now();
  const wait = setTimeout(() => uiStore.get().opening === 'enter' && toBeat('hire'), still() ? 600 : ENTRANCE.speaks * 1000);
  return () => clearTimeout(wait);
}

/** Into the gate, or at once to the far side of it. */
export function goThrough(skip = false) {
  if (skip || still()) return comeOut();
  toBeat('through');
}

export function comeOut() {
  if (!uiStore.get().opening) return;
  hush?.();
  hush = null;
  toBeat(null);
  controller.arrive();
}
