// The single boundary between the game core and the client. Its messages are
// shaped like the WebSocket protocol a Go server will speak later: the client
// sends intents, the core pushes state snapshots and events.
import { Game, TICK_MS } from './game';
import type { ClientMessage, Intent, ServerMessage } from './types';

export interface Channel {
  send(msg: ClientMessage): void;
  subscribe(listener: (msg: ServerMessage) => void): () => void;
  close(): void;
}

/** Runs the core in-process on a fixed 10 Hz tick. */
export function createLocalChannel(game: Game = new Game()): Channel {
  const listeners = new Set<(msg: ServerMessage) => void>();
  const post = (msg: ServerMessage) => listeners.forEach((l) => l(msg));

  const flushEvents = () => {
    const events = game.drainEvents();
    if (events.length) post({ type: 'events', events });
  };
  const flushState = () => post({ type: 'state', state: game.snapshot() });

  const timer = setInterval(() => {
    game.tick();
    flushEvents();
    flushState();
  }, TICK_MS);

  return {
    send(msg) {
      const intent: Intent = msg.intent;
      game.handle(intent);
      flushEvents();
      // Movement is streamed often; everything else should show up at once.
      if (intent.type !== 'move') flushState();
    },
    subscribe(listener) {
      listeners.add(listener);
      listener({ type: 'state', state: game.snapshot() });
      return () => listeners.delete(listener);
    },
    close() {
      clearInterval(timer);
      listeners.clear();
    },
  };
}
