import type { BagSlot, Material } from './types';

/** How many of `item` fit in the bag. */
export function bagSpaceFor(bag: (BagSlot | null)[], item: Material, stackSize: number): number {
  let space = 0;
  for (const s of bag) {
    if (!s) space += stackSize;
    else if (s.item === item) space += stackSize - s.count;
  }
  return space;
}

/** Adds up to `count`, topping up existing stacks first. Returns the number added. */
export function bagAdd(bag: (BagSlot | null)[], item: Material, count: number, stackSize: number): number {
  let left = count;
  for (const s of bag) {
    if (left <= 0) break;
    if (s && s.item === item && s.count < stackSize) {
      const n = Math.min(stackSize - s.count, left);
      s.count += n;
      left -= n;
    }
  }
  for (let i = 0; i < bag.length && left > 0; i++) {
    if (!bag[i]) {
      const n = Math.min(stackSize, left);
      bag[i] = { item, count: n };
      left -= n;
    }
  }
  return count - left;
}

export function bagCount(bag: (BagSlot | null)[], item: Material): number {
  return bag.reduce((n, s) => n + (s && s.item === item ? s.count : 0), 0);
}

/** Removes up to `count`. Returns the number removed. */
export function bagRemove(bag: (BagSlot | null)[], item: Material, count: number): number {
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

export function bagIsEmpty(bag: (BagSlot | null)[]): boolean {
  return bag.every((s) => !s);
}
