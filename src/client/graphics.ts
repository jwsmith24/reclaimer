// Whether the 3D view is drawn with everything it has. Phones start without, and anyone can switch it in the menu.
import { useSyncExternalStore } from 'react';
import { uiStore } from './store';

const KEY = 'reclaimer.graphics';

function stored(): boolean {
  try {
    const s = localStorage.getItem(KEY);
    if (s) return s === 'high';
  } catch {
    // Storage can be blocked.
  }
  return !uiStore.get().touch;
}

let high = stored();
const listeners = new Set<() => void>();

/** Reflections on the ground and the outpost, shadow in the corners, glow around fires, and graded color. */
export const isHigh = () => high;

export function setHigh(on: boolean) {
  high = on;
  try {
    localStorage.setItem(KEY, on ? 'high' : 'low');
  } catch {
    // Then it lasts until the page closes.
  }
  listeners.forEach((l) => l());
}

export const useHigh = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, isHigh);
