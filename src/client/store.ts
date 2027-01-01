// Client-side view of the game: the latest snapshot from the core, an event
// bus, and local UI state. The HUD and renderer read from here and only ever
// change the game by sending intents through the channel.
import type { Beat } from './opening';
import { useSyncExternalStore } from 'react';
import { createLocalChannel, type Channel } from '../core/channel';
import { Game } from '../core/game';
import type { DebugAction, GameEvent, GameState, Intent, ItemId, PanelId, PlayerEntity, StackPlace } from '../core/types';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type LocalIntent = DistributiveOmit<Intent, 'entityId'>;

export function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T | ((v: T) => T)) {
      value = typeof next === 'function' ? (next as (v: T) => T)(value) : next;
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

// The core runs in-process for the prototype. The game instance is also kept
// so the renderer can share the static World geometry (not game state).
export const game = new Game();
export const world = game.world;
export const config = game.cfg;
const channel: Channel = createLocalChannel(game);

export const gameStore = createStore<GameState | null>(null);
const eventListeners = new Set<(e: GameEvent) => void>();

channel.subscribe((msg) => {
  if (msg.type === 'state') gameStore.set(msg.state);
  else msg.events.forEach((e) => eventListeners.forEach((l) => l(e)));
});

export function onGameEvent(l: (e: GameEvent) => void) {
  eventListeners.add(l);
  return () => {
    eventListeners.delete(l);
  };
}

export function sendIntent(intent: LocalIntent) {
  const s = gameStore.get();
  if (!s) return;
  channel.send({ type: 'intent', intent: { ...intent, entityId: s.playerId } as Intent });
}

const asked = new URLSearchParams(location.search);
/** The debug panel is only there for those who ask for it, with ?debug on the end of the address. */
export const debugging = asked.has('debug');
export const sendDebug = (action: DebugAction) => sendIntent({ type: 'debug', action });

export function useGame<T>(select: (s: GameState) => T): T {
  return useSyncExternalStore(gameStore.subscribe, () => select(gameStore.get()!));
}

export function localPlayer(s: GameState | null = gameStore.get()): PlayerEntity | undefined {
  const e = s?.entities[s.playerId];
  return e && e.type === 'player' ? e : undefined;
}

// --------------------------------------------------------------------------
// UI-only state

export interface UiState {
  panel: { kind: PanelId; structureId: string; sourceIds?: string[] } | null;
  bagOpen: boolean;
  mapOpen: boolean;
  skillsOpen: boolean;
  debugOpen: boolean;
  /** The frame counter: on from the start with ?fps on the end of the address, or switched on in the debug panel. */
  fpsShown: boolean;
  helpOpen: boolean;
  /** Played with fingers rather than a mouse. */
  touch: boolean;
  /** What the mage is saying, in his shop at the very start, or that you are on your way through his gate. */
  opening: Beat | null;
  /** You have just been taken on, and the gate stands open for you to go through for the first time. */
  firstTrip: boolean;
  /** What he is holding out to you. */
  shows: 'pickaxe' | null;
  /** When he began on what he is saying now. */
  saidAt: number;
  /** His shop has loaded. */
  shopReady: boolean;
  /** Stepping out of the gate, right after that. */
  arriving: boolean;
  /** Moving at a walk rather than a run. Sprinting overrides it. */
  walking: boolean;
  /** Weapon in hand, or on its way there. The hero's model decides; this is for the HUD. */
  drawn: boolean;
  /** A stack being dragged from one slot to another. */
  held: { from: StackPlace; item: ItemId; count: number; x: number; y: number } | null;
  hoverId: string | null;
  /** A decor tree under the cursor (index into world.trees). */
  hoverTree: number | null;
}

/** Best guess before the first press: a phone or tablet has no mouse to hover with. */
const touchFirst = window.matchMedia('(hover: none) and (pointer: coarse)').matches;

export const uiStore = createStore<UiState>({
  panel: null,
  bagOpen: !touchFirst,
  mapOpen: false,
  skillsOpen: false,
  debugOpen: false,
  fpsShown: asked.has('fps'),
  helpOpen: !touchFirst,
  touch: touchFirst,
  opening: null,
  firstTrip: false,
  shows: null,
  saidAt: -1e9,
  shopReady: false,
  arriving: false,
  walking: false,
  drawn: false,
  held: null,
  hoverId: null,
  hoverTree: null,
});

export function useUi<T>(select: (s: UiState) => T): T {
  return useSyncExternalStore(uiStore.subscribe, () => select(uiStore.get()));
}

export const setUi = (patch: Partial<UiState>) => uiStore.set((s) => ({ ...s, ...patch }));

onGameEvent((e) => {
  if (e.type === 'openPanel') setUi({ panel: { kind: e.panel, structureId: e.structureId, sourceIds: e.sourceIds }, mapOpen: false, skillsOpen: false });
});

/** The flask is in your bag, so it is opened from there rather than by walking up to it. */
export function openFlask() {
  if (localPlayer(gameStore.get()!)?.upgrades.includes('thirstyFlask')) setUi({ panel: { kind: 'shop', structureId: 'flask' }, mapOpen: false, skillsOpen: false, bagOpen: uiStore.get().touch ? false : uiStore.get().bagOpen });
}
