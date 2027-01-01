// What the mage wants done, one thing after another. Each begins with him asking, face to face, and ends with telling him.
// What he says is in src/config/quests.json.
import type { GameConfig } from './config';
import { stockOf } from './interact';
import { bestPick } from './skills';
import type { GameState, ItemId, Material, PlayerEntity, QuestId } from './types';

/** In this order: each is offered once the one before it is done. A new game begins with the first under way. */
export const QUESTS: QuestId[] = ['bench', 'lens', 'crypt'];

const carries = (p: PlayerEntity, item: ItemId) => p.bag.some((s) => s?.item === item);
const stands = (s: GameState, id: string) => {
  const e = s.entities[id];
  return e?.type === 'structure' && !e.unbuilt;
};

/** Whether what a quest asks for has been done, whoever asked. */
export function isMet(s: GameState, p: PlayerEntity, cfg: GameConfig, q: QuestId): boolean {
  const { takes } = cfg.quests[q];
  if (takes && !takes.every((item) => carries(p, item))) return false;
  return q !== 'bench' || (stands(s, 'workbench') && (p.made.includes('wolfhideJerkin') || !!p.equipment.chest));
}

/** Whether what he is about to ask for has been found already. */
export const hasFound = (p: PlayerEntity, cfg: GameConfig, q: QuestId) => !!cfg.quests[q].takes && carries(p, cfg.quests[q].takes[0]);

/** What there is to talk to the mage about: something done, or else something new. */
export function nextTalk(s: GameState, p: PlayerEntity, cfg: GameConfig): { quest: QuestId; what: 'handIn' | 'offer' } | null {
  const ready = QUESTS.find((q) => s.quests[q] === 'active' && isMet(s, p, cfg, q));
  if (ready) return { quest: ready, what: 'handIn' };
  const fresh = QUESTS.find((q, i) => !s.quests[q] && (!i || s.quests[QUESTS[i - 1]] === 'done'));
  return fresh ? { quest: fresh, what: 'offer' } : null;
}

/** What is being worked on now. */
export const underWay = (s: GameState) => QUESTS.find((q) => s.quests[q] === 'active') ?? null;

/** He brings up his list once he is sending you out for more than one thing. */
export const listOpen = (s: GameState) => !!s.quests.lens;

/** What is on his list that could be given to him in full right now. */
export const fillable = (s: GameState, p: PlayerEntity, cfg: GameConfig): { material: Material; count: number }[] =>
  listOpen(s)
    ? cfg.zone.order.lines.flatMap(({ material, count }) => {
        const left = count - (s.sent[material] ?? 0);
        return left > 0 && stockOf(s, p, material) >= left ? [{ material, count: left }] : [];
      })
    : [];

/** The mage's own pickaxe comes with the errand that needs it. */
export const hasPick = (s: GameState, p: PlayerEntity, cfg: GameConfig) => !!s.quests.lens || !!bestPick(p, cfg);
