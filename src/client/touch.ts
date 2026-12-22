// Touch controls: a tap selects, uses or walks to whatever is under it, a finger
// held on the view has the hero run toward it, and two turn and zoom the camera.
import { controller, look, zoomBy } from './controller';
import { setUi, uiStore } from './store';

/** A finger that moves this far (CSS pixels) or stays this long is held, not a tap. */
const DRAG_START = 10;
const HOLD_MS = 250;
const LOOK_SPEED = 0.008;

interface Finger {
  x: number;
  y: number;
  startX: number;
  startY: number;
}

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
  /** What the fingers on the view are doing. After looking, a finger left behind does nothing until it lifts. */
  let doing: 'none' | 'maybeTap' | 'steer' | 'look' = 'none';
  let holding = 0;
  const pair = () => {
    const [a, b] = fingers.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  const learned = () => {
    if (!uiStore.get().steered) setUi({ steered: true });
  };
  const steer = (f: Finger) => {
    clearTimeout(holding);
    doing = 'steer';
    controller.finger = f;
    learned();
  };
  const stop = () => {
    clearTimeout(holding);
    if (doing === 'steer') controller.sprintRequested = false;
    controller.finger = null;
  };

  const down = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' || fingers.size === 2) return;
    const f = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY };
    fingers.set(e.pointerId, f);
    el.setPointerCapture(e.pointerId);
    if (fingers.size === 2) {
      stop();
      doing = 'look';
      controller.looking = true;
    } else {
      doing = 'maybeTap';
      holding = window.setTimeout(() => steer(f), HOLD_MS);
    }
  };
  const move = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const before = fingers.size === 2 ? pair() : null;
    f.x = e.clientX;
    f.y = e.clientY;
    if (before) {
      const after = pair();
      look((after.x - before.x) * LOOK_SPEED, (after.y - before.y) * LOOK_SPEED * 0.8);
      zoomBy(before.spread / after.spread);
    } else if (doing === 'maybeTap' && Math.hypot(f.x - f.startX, f.y - f.startY) >= DRAG_START) steer(f);
  };
  const up = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    fingers.delete(e.pointerId);
    const tapped = doing === 'maybeTap' && e.type === 'pointerup';
    stop();
    if (!fingers.size) {
      doing = 'none';
      controller.looking = false;
    }
    if (!tapped) return;
    learned();
    // Browsers send no click for a tap made while another finger is down, so taps make their own.
    controller.dragDist = 0;
    controller.chord = false;
    el.querySelector('canvas')?.dispatchEvent(new MouseEvent('click', { clientX: f.x, clientY: f.y, bubbles: true }));
  };
  const clear = () => {
    stop();
    fingers.clear();
    doing = 'none';
    controller.looking = false;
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
