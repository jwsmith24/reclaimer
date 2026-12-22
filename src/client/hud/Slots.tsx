// Stacks that are moved about by hand: dragged from slot to slot, in the bag and between it and the stash.
import { useEffect, useRef, type PointerEvent as SlotPress } from 'react';
import { stackCap } from '../../core/bag';
import { isGear, isMaterial, type BagSlot, type StackPlace } from '../../core/types';
import { config, sendIntent, setUi, uiStore, useUi } from '../store';
import { MAT_ICON } from './Frames';

export type Amount = 'stack' | 'half' | 'one';

/** How much of what is there an amount comes to. The stash holds any number of one thing, but it leaves by the stack. */
export function amountOf({ item, count }: BagSlot, amount: Amount) {
  const stack = Math.min(count, stackCap(item, config.player.stackSize));
  return amount === 'one' ? 1 : amount === 'half' ? Math.ceil(stack / 2) : stack;
}

/** How far a press has to move before it is a drag, in pixels. */
const SLOP = 7;

const slotAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-slot]') ?? null;

function drop(from: StackPlace, { item }: BagSlot, count: number, onto: string) {
  if (onto !== 'worn') return sendIntent({ type: 'moveStack', from, to: isMaterial(onto as BagSlot['item']) ? (onto as StackPlace) : Number(onto), count });
  if (typeof from === 'number' && (isGear(item) || item === 'arrow')) sendIntent({ type: 'equip', bagIndex: from });
}

let pressed: AbortController | undefined;

function press(e: SlotPress, from: StackPlace, stack: BagSlot, amount: Amount, onRightClick?: () => void) {
  if (e.button !== 0 && e.button !== 2) return;
  // One at a time: a second finger changes nothing.
  if (uiStore.get().held) return;
  pressed?.abort();
  const { signal } = (pressed = new AbortController());
  const { pointerId, clientX, clientY, button } = e;
  const count = amountOf(stack, button === 2 ? 'half' : amount);
  let over: HTMLElement | null = null;
  const finish = () => {
    pressed?.abort();
    over?.classList.remove('over');
    setUi({ held: null });
  };
  const listen = (type: 'pointermove' | 'pointerup' | 'pointercancel', on: (ev: PointerEvent) => void) =>
    window.addEventListener(type, (ev) => ev.pointerId === pointerId && on(ev), { signal });
  // Else the browser takes it for the flick of a scroll, and the next tap only stops that.
  window.addEventListener('touchmove', (ev) => ev.cancelable && ev.preventDefault(), { signal, passive: false });
  listen('pointermove', (ev) => {
    if (!uiStore.get().held) {
      if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) < SLOP) return;
      setUi({ held: { from, item: stack.item, count, x: ev.clientX, y: ev.clientY } });
    }
    const at = slotAt(ev.clientX, ev.clientY);
    if (at === over) return;
    over?.classList.remove('over');
    (over = at)?.classList.add('over');
  });
  listen('pointercancel', finish);
  listen('pointerup', (ev) => {
    const dragged = !!uiStore.get().held;
    const onto = slotAt(ev.clientX, ev.clientY)?.dataset.slot;
    finish();
    if (!dragged) return button === 2 ? onRightClick?.() : undefined;
    // Letting go is not also a click on what is underneath.
    const stop = (c: MouseEvent) => c.stopPropagation();
    window.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', stop, true));
    if (onto !== undefined) drop(from, stack, count, onto);
  });
}

/** What makes an element a slot: things can be dropped on it, and what is in it dragged off. */
export const slotProps = (place: StackPlace, stack: BagSlot | null, { amount = 'stack', onRightClick }: { amount?: Amount; onRightClick?: () => void } = {}) => ({
  'data-slot': place,
  'data-full': stack ? '' : undefined,
  onPointerDown: stack ? (e: SlotPress) => press(e, place, stack, amount, onRightClick) : undefined,
  onContextMenu: (e: { preventDefault(): void }) => e.preventDefault(),
});

/** What is being dragged, under the finger or the cursor. */
export function HeldStack() {
  const held = useUi((u) => u.held);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!held) return;
    const follow = (e: PointerEvent) => {
      if (ref.current) ref.current.style.translate = `${e.clientX}px ${e.clientY}px`;
    };
    window.addEventListener('pointermove', follow);
    return () => window.removeEventListener('pointermove', follow);
  }, [held]);
  if (!held) return null;
  return (
    <div ref={ref} className="held-stack" style={{ translate: `${held.x}px ${held.y}px` }}>
      <span className="slot-icon">{MAT_ICON[held.item]}</span>
      {held.count > 1 && <span className="slot-count">{held.count}</span>}
    </div>
  );
}
