// For tests that begin after the opening: Pell seen, something made at the forge, and the contract for the mine in hand.
import type { Game } from './game';

export function pastOpening({ state }: Pick<Game, 'state'>) {
  state.told.push('pell-hello', 'pell-ready');
  for (const q of state.quests) {
    if (q.id === 'mine') q.status = 'active';
    if (q.id !== 'gear') continue;
    q.status = 'done';
    for (const s of q.steps) s.have = s.need;
  }
}
