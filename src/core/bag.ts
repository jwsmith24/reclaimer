import { isFood, isMaterial, isRelic, type BagSlot, type ItemId, type PlayerEntity } from './types';

/** Materials, relics and food stack, the quiver or a bag slot holds three stacks' worth of arrows, heartwood and dark iron are heavy, and nothing else stacks at all. */
export const stackCap = (item: ItemId, stackSize: number) => (item === 'arrow' ? stackSize * 3 : item === 'heartwood' ? Math.ceil(stackSize / 5) : item === 'darkIron' ? Math.ceil(stackSize / 2) : isMaterial(item) || isRelic(item) || isFood(item) ? stackSize : 1);

/** How many of `item` fit in the bag. */
export function bagSpaceFor(bag: (BagSlot | null)[], item: ItemId, stackSize: number): number {
  const max = stackCap(item, stackSize);
  let space = 0;
  for (const s of bag) {
    if (!s) space += max;
    else if (s.item === item) space += max - s.count;
  }
  return space;
}

/** Adds up to `count`, topping up existing stacks first. Returns the number added. */
export function bagAdd(bag: (BagSlot | null)[], item: ItemId, count: number, stackSize: number): number {
  const max = stackCap(item, stackSize);
  let left = count;
  for (const s of bag) {
    if (left <= 0) break;
    if (s && s.item === item && s.count < max) {
      const n = Math.min(max - s.count, left);
      s.count += n;
      left -= n;
    }
  }
  for (let i = 0; i < bag.length && left > 0; i++) {
    if (!bag[i]) {
      const n = Math.min(max, left);
      bag[i] = { item, count: n };
      left -= n;
    }
  }
  return count - left;
}

export function bagCount(bag: (BagSlot | null)[], item: ItemId): number {
  return bag.reduce((n, s) => n + (s && s.item === item ? s.count : 0), 0);
}

/** Removes up to `count`. Returns the number removed. */
export function bagRemove(bag: (BagSlot | null)[], item: ItemId, count: number): number {
  let left = count;
  for (let i = bag.length - 1; i >= 0 && left > 0; i--) {
    const s = bag[i];
    if (s && s.item === item) {
      const n = Math.min(s.count, left);
      s.count -= n;
      left -= n;
      if (s.count === 0) bag[i] = null;
    }
  }
  return count - left;
}

type Carrier = Pick<PlayerEntity, 'bag' | 'quiver'>;

export const arrowsOf = (p: Carrier) => p.quiver + bagCount(p.bag, 'arrow');

/** How many of `item` someone can still pick up. */
export const spaceFor = (p: Carrier, item: ItemId, stackSize: number) =>
  bagSpaceFor(p.bag, item, stackSize) + (item === 'arrow' ? stackCap(item, stackSize) - p.quiver : 0);

/** Puts up to `count` away: arrows in the quiver until it is full, everything else in the bag. Returns the number added. */
export function stow(p: Carrier, item: ItemId, count: number, stackSize: number): number {
  const quivered = item === 'arrow' ? Math.min(count, stackCap(item, stackSize) - p.quiver) : 0;
  p.quiver += quivered;
  return quivered + bagAdd(p.bag, item, count - quivered, stackSize);
}

export function bagIsEmpty(bag: (BagSlot | null)[]): boolean {
  return bag.every((s) => !s);
}
