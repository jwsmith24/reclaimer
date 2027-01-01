// Keeps progress in this browser: a moment after anything worth keeping, every few
// seconds regardless, and on the way out. What a save holds is in core/save.ts.
import { readSave, type Save, type SaveProblem } from '../core/save';
import type { GameEvent } from '../core/types';
import { config, createStore, game, onGameEvent } from './store';

const KEY = 'reclaimer.save';
/** Where a save goes that this version can't read, rather than being written over. */
const ASIDE = 'reclaimer.save.unread';
/** Which tab's turn it is to save. The last one to begin takes it. */
const OWNER = 'reclaimer.save.tab';
const ME = crypto.randomUUID();
const EVERY_MS = 5000;
const SOON_MS = 300;
const WORTH_KEEPING = new Set<GameEvent['type']>(['itemAdded', 'salvaged', 'equipped', 'notice', 'built', 'sent', 'orderFilled', 'questStarted', 'questDone', 'waystone', 'skillUp', 'made', 'jobDone', 'died', 'ate', 'travelled']);

/** `elsewhere`: another tab has taken over, and this one no longer saves. `failed`: the browser won't store anything. */
export type SaveStatus = 'waiting' | 'on' | 'elsewhere' | 'failed';
export const saveStatus = createStore<SaveStatus>('waiting');

/** What is saved here, if anything. */
export function storedSave(): Save | SaveProblem | null {
  let text: string | null = null;
  try {
    text = localStorage.getItem(KEY);
    return text === null ? null : readSave(JSON.parse(text), config);
  } catch {
    return text === null ? null : 'unreadable';
  }
}

function write() {
  if (saveStatus.get() !== 'on' && saveStatus.get() !== 'failed') return;
  try {
    if ((localStorage.getItem(OWNER) ?? ME) !== ME) return saveStatus.set('elsewhere');
    localStorage.setItem(KEY, JSON.stringify(game.save()));
    if (saveStatus.get() !== 'on') saveStatus.set('on');
  } catch {
    if (saveStatus.get() !== 'failed') saveStatus.set('failed');
  }
}

/** Begins from a save, or anew, and keeps progress from here on. */
export function play(from: Save | null) {
  if (typeof storedSave() === 'string') {
    try {
      localStorage.setItem(ASIDE, localStorage.getItem(KEY)!);
    } catch {
      // There is no room to keep it.
    }
  }
  if (from) game.load(from);
  saveStatus.set('on');
  try {
    localStorage.setItem(OWNER, ME);
  } catch {
    // write() says so.
  }
  write();

  let soon = 0;
  onGameEvent((e) => {
    if (!WORTH_KEEPING.has(e.type)) return;
    clearTimeout(soon);
    soon = window.setTimeout(write, SOON_MS);
  });
  setInterval(write, EVERY_MS);
  // A phone may never come back to a page it has put away.
  document.addEventListener('visibilitychange', () => document.hidden && write());
  window.addEventListener('pagehide', write);
  // Only other tabs' writes are heard here.
  window.addEventListener('storage', (e) => {
    if (e.key === OWNER && e.newValue) saveStatus.set('elsewhere');
  });
}

/** How far a save has come, in a few words. */
export function describeSave(s: Save): string {
  const done = [s.built.includes('forge') ? 'Forge built' : s.built.includes('workbench') ? 'Workbench repaired' : 'Just taken on', Object.values(s.sent).some((n) => n) && `${Object.values(s.sent).reduce((a, n) => a + n, 0)} of ${config.zone.order.lines.reduce((a, l) => a + l.count, 0)} brought to the mage`, s.hero.upgrades.includes('lantern') && 'lantern', s.flags.ogreDefeated && 'ogre defeated'].filter((x) => x !== false);
  return done.join(', ');
}

export function savedWhen(s: Save, now = Date.now()): string {
  const minutes = Math.floor((now - s.savedAt) / 60_000);
  if (minutes < 1) return 'moments ago';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return new Date(s.savedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}
