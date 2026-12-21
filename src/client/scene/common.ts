import type { ThreeEvent } from '@react-three/fiber';
import { useGame, sendIntent, setUi, gameStore } from '../store';
import { wasClick } from '../controller';
import type { Entity } from '../../core/types';

/** Comma-joined ids of entities of one type. Strings compare by value, so this only re-renders on add/remove. */
export function useEntityIds(type: Entity['type']): string[] {
  const joined = useGame((s) =>
    Object.values(s.entities)
      .filter((e) => e.type === type)
      .map((e) => e.id)
      .join(','),
  );
  return joined ? joined.split(',') : [];
}

export const smoothing = (dt: number, rate = 12) => 1 - Math.exp(-dt * rate);

/** When an entity last took a click, so a decor tree behind it in the same click stays quiet. */
export let entityClickAt = -1e9;

/** Pointer handlers shared by everything clickable in the world. */
export function clickable(id: string, kind: 'target' | 'interact') {
  return {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.button !== 0 || !wasClick()) return;
      const e2 = gameStore.get()?.entities[id];
      entityClickAt = performance.now();
      // Corpses are looted rather than targeted (with every corpse nearby); shift-click takes it all.
      if (e2?.type === 'enemy' && e2.state === 'dead') {
        sendIntent({ type: 'interact', targetId: id, lootAll: e.nativeEvent.shiftKey });
      } else if (kind === 'target') sendIntent({ type: 'target', targetId: id });
      else sendIntent({ type: 'interact', targetId: id });
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setUi({ hoverId: id });
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      setUi({ hoverId: null });
      document.body.style.cursor = '';
    },
  };
}

export const COLORS = {
  grass: '#5d7a3a',
  grassDark: '#41592a',
  dirt: '#7a6244',
  road: '#8a7352',
  stone: '#7d7a72',
  wood: '#6b4a2b',
  woodLight: '#9a7246',
  pine: '#2f5a33',
  pineLight: '#3d7040',
  player: '#3f7fd8',
  wolf: '#8a8d92',
  ogre: '#6f7a4a',
};
