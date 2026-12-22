// Touch controls: the left half of the view is a thumbstick wherever the thumb
// lands, the right half turns the camera, two fingers there zoom, and a tap
// selects, uses or walks to whatever is under it.
import { zoomBy, controller, look } from './controller';
import { uiStore, setUi } from './store';

/** How far the thumb travels for a full push, and how far before it is a drag at all (CSS pixels). */
export const STICK_REACH = 48;
const DRAG_START = 10;
const TAP_MS = 350;
const LOOK_SPEED = 0.008;

interface Finger {
  x: number;
  y: number;
  startX: number;
  startY: number;
  at: number;
  side: 'move' | 'look';
  dragged: boolean;
}

/** The thumbstick on screen. The HUD puts its element here, and it is moved without a render. */
export const stickView: { show(at: { x: number; y: number; dx: number; dy: number } | null): void } = { show: () => {} };

/** Whether fingers or a mouse are in use is only ever a guess, so it follows the last press. */
export function installInputKind() {
  const down = (e: PointerEvent) => {
    const touch = e.pointerType === 'touch';
    if (uiStore.get().touch !== touch) setUi({ touch });
  };
  window.addEventListener('pointerdown', down, { capture: true });
  return () => window.removeEventListener('pointerdown', down, { capture: true });
}

export function installTouch(el: HTMLElement) {
  const fingers = new Map<number, Finger>();
  const on = (side: Finger['side']) => [...fingers.values()].filter((f) => f.side === side);
  const spread = () => {
    const [a, b] = on('look');
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const down = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    // A second finger on the left looks around, since the first is steering.
    const side = e.clientX < window.innerWidth / 2 && !on('move').length ? 'move' : 'look';
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, at: performance.now(), side, dragged: false });
    el.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const before = spread();
    const mx = e.clientX - f.x;
    const my = e.clientY - f.y;
    f.x = e.clientX;
    f.y = e.clientY;
    const dx = f.x - f.startX;
    const dy = f.y - f.startY;
    if (!f.dragged && Math.hypot(dx, dy) < DRAG_START) return;
    f.dragged = true;
    if (f.side === 'move') {
      const push = Math.min(1, STICK_REACH / Math.hypot(dx, dy));
      controller.stick = { x: dx, y: -dy };
      stickView.show({ x: f.startX, y: f.startY, dx: dx * push, dy: dy * push });
    } else if (before) zoomBy(before / Math.max(1, spread()));
    else {
      controller.looking = true;
      look(mx * LOOK_SPEED, my * LOOK_SPEED * 0.8);
    }
  };
  const lift = (f: Finger) => {
    if (f.side === 'move') {
      controller.stick = null;
      controller.sprintRequested = false;
      stickView.show(null);
    } else if (!on('look').length) controller.looking = false;
  };
  const up = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    fingers.delete(e.pointerId);
    if (f.dragged) return lift(f);
    if (e.type === 'pointercancel' || performance.now() - f.at > TAP_MS) return;
    // Browsers send no click for a tap made while another finger is down, so taps make their own.
    controller.dragDist = 0;
    controller.chord = false;
    el.querySelector('canvas')?.dispatchEvent(new MouseEvent('click', { clientX: f.x, clientY: f.y, bubbles: true }));
  };
  const clear = () => {
    const held = [...fingers.values()];
    fingers.clear();
    held.forEach(lift);
  };
  // Stops the browser's own click and mouse events, which would repeat ours, and its gestures.
  const own = (e: Event) => e.preventDefault();
  // With touch, only our own taps count: a browser's click here was meant for a button that has just gone.
  const stray = (e: MouseEvent) => {
    if (e.isTrusted && uiStore.get().touch) e.stopPropagation();
  };
  el.addEventListener('click', stray, { capture: true });
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('touchstart', own, { passive: false });
  document.addEventListener('gesturestart', own);
  window.addEventListener('blur', clear);
  return () => {
    el.removeEventListener('click', stray, { capture: true });
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.removeEventListener('touchstart', own);
    document.removeEventListener('gesturestart', own);
    window.removeEventListener('blur', clear);
  };
}
