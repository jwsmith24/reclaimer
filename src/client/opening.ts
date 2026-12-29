// How a new game begins: you are taken on in the back room of the mage's shop, he opens his gate, and you go through it.
// The game itself knows nothing of this. In it you stand in front of the gate at camp from the start.
import type { Saying } from '../core/config';
import { controller } from './controller';
import { setUi, uiStore } from './store';
import { play, rush } from './audio/sound';

/** What he says, one thing after another, and then the way through. */
export type Beat = Saying | 'through';

/** Seconds: he has waved his hand by `waves`. Into the gate by `walk`, with the stars coming in from `stars`, the shop gone at `gone`, and out the other side by `over`. */
export const OPENING = { waves: 0.7, stars: 1.5, walk: 1.9, gone: 2.3, dark: 4.6, over: 5.4 };

let since = 0;
let hush: (() => void) | null = null;

/** Seconds since he began on what he is saying now. */
export const beatTime = () => (performance.now() - since) / 1000;

export function toBeat(opening: Beat | null) {
  if (uiStore.get().opening === opening) return;
  since = performance.now();
  setUi({ opening });
  if (opening === 'gate') play('ward', { volume: 0.7, pitch: 0.8, delay: OPENING.waves });
  if (opening === 'through') hush = rush(OPENING.stars, OPENING.over);
}

/** Into the gate, or at once to the far side of it. */
export function goThrough(skip = false) {
  if (skip || matchMedia('(prefers-reduced-motion: reduce)').matches) return comeOut();
  toBeat('through');
}

export function comeOut() {
  if (!uiStore.get().opening) return;
  hush?.();
  hush = null;
  toBeat(null);
  controller.arrive();
}
