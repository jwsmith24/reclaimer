// How far the story has got. Nobody hands it out: it goes by what you have, so it can be done in any order.
import { hasLens, stockOf } from './interact';
import type { GameState, PlayerEntity } from './types';

/** What there is to do next: make a frame, find the lens, make the lantern of them, get dark iron from the goblins' altar, make a hook of that, and then cross the chasm and get past the ogre. What the Foreman had in him goes in the forge. */
export type Stage = 'frame' | 'lens' | 'lantern' | 'lair' | 'hook' | 'chasm' | 'beyond' | 'heart' | 'great';

/** The tier at which the Auto-forge is the great forge. */
export const GREAT = 4;

export function stageOf(s: GameState, p: PlayerEntity): Stage {
  if (s.forgeTier >= GREAT) return 'great';
  if (p.bag.some((x) => x?.item === 'foundryHeart')) return 'heart';
  if (p.upgrades.includes('lantern')) {
    if (s.flags.ogreDefeated) return 'beyond';
    if (p.upgrades.includes('grapplingHook')) return 'chasm';
    const { queue, ready } = s.smelter;
    return stockOf(s, p, 'darkIron') + stockOf(s, p, 'darkIronIngot') + queue.darkIronIngot + ready.darkIronIngot >= HOOK_TAKES ? 'hook' : 'lair';
  }
  if (!p.bag.some((x) => x?.item === 'lanternFrame')) return 'frame';
  return hasLens(p) ? 'lantern' : 'lens';
}

/** Dark iron, one lump to an ingot (shops.json). */
const HOOK_TAKES = 2;
