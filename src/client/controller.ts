// Local player controller: WoW-style keyboard and mouse input, client-side
// movement prediction, and the orbit camera. The core validates every move.
import { forward } from '../core/world';
import type { AbilityId, Vec2 } from '../core/types';
import { config, game, gameStore, localPlayer, onGameEvent, sendIntent, setUi, uiStore, world } from './store';

const TURN_SPEED = 2.6; // radians per second for arrow-key turning
const SEND_INTERVAL = 50;
const DOUBLE_TAP_MS = 300;
const FORWARD_KEYS = ['KeyW', 'ArrowUp'];

export const controller = {
  ready: false,
  pos: { x: 0, z: 0 } as Vec2,
  yaw: 0,
  camYaw: 0,
  camPitch: 0.42,
  camDist: 11,
  moving: false,
  keys: new Set<string>(),
  lmb: false,
  rmb: false,
  dragDist: 0,
  /** A mouse press that started on the 3D view is in progress. Only these drive the camera. */
  pressing: false,
  /** Both buttons were held at some point during the current press. */
  chord: false,
  lastSentAt: 0,
  lastSent: { x: 0, z: 0, yaw: 0 },
  walkPhase: 0,
  /** Movement input this frame (-1..1), for picking run, strafe and backpedal animations. */
  moveFwd: 0,
  moveStrafe: 0,
  sprintingNow: false,
  /** Asked to draw or sheathe, by key or button: draw or sheathe on the next frame. Only for show, so the core never hears of it. */
  sheathePressed: false,
  /** Double-tapped forward and still holding it. The core decides if it actually sprints. */
  sprintRequested: false,
  lastForwardTapAt: 0,
  lastSentSprint: false,

  update(dt: number) {
    const s = gameStore.get();
    const p = localPlayer(s);
    if (!s || !p) return;
    if (!this.ready) {
      this.pos = { ...p.pos };
      this.yaw = p.yaw;
      this.camYaw = p.yaw;
      this.ready = true;
    }
    const k = this.keys;
    const turn = (k.has('ArrowLeft') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0);
    if (turn) this.yaw += turn * TURN_SPEED * dt;
    if (this.rmb) this.yaw = this.camYaw;

    const fwdIn =
      (k.has('KeyW') || k.has('ArrowUp') || (this.lmb && this.rmb) ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const strafeIn = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    this.moving = false;
    this.moveFwd = fwdIn;
    this.moveStrafe = strafeIn;
    this.sprintingNow = false;
    if (fwdIn || strafeIn) {
      const f = forward(this.yaw);
      const right = { x: -Math.cos(this.yaw), z: Math.sin(this.yaw) };
      let vx = f.x * fwdIn + right.x * strafeIn;
      let vz = f.z * fwdIn + right.z * strafeIn;
      const len = Math.hypot(vx, vz);
      vx /= len;
      vz /= len;
      const slow = p.auras.reduce((m, a) => (a.id === 'slow' ? m * (1 - a.magnitude) : m), 1);
      // Predict sprint only once the core confirms it, so energy-outs stay in sync.
      const sprinting = fwdIn > 0 && this.sprintRequested && p.sprinting;
      const speed =
        (uiStore.get().walking && !sprinting ? config.player.walkSpeed : config.player.runSpeed) *
        slow *
        (fwdIn < 0 ? config.player.backpedalMultiplier : 1) *
        (sprinting ? config.player.sprintMultiplier : 1);
      const dynamic = Object.values(s.entities)
        .filter((e) => e.type === 'enemy' && e.state !== 'dead')
        .map((e) => ({ x: e.pos.x, z: e.pos.z, r: e.type === 'enemy' ? config.enemies.types[e.enemyType].radius : 0.5 }));
      const next = world.resolve(
        { x: this.pos.x + vx * speed * dt, z: this.pos.z + vz * speed * dt },
        config.player.radius,
        dynamic,
      );
      this.moving = Math.hypot(next.x - this.pos.x, next.z - this.pos.z) > 0.001;
      this.pos = next;
      this.sprintingNow = sprinting && this.moving;
      if (this.moving) this.walkPhase += dt * (sprinting ? 16 : 10);
    }
    // The camera swings back behind the character while running forward.
    if (!this.lmb && !this.rmb && (fwdIn > 0 || turn)) {
      let d = this.yaw - this.camYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.camYaw += d * Math.min(1, dt * (turn ? 8 : 2.5));
    }
    this.sendMove(fwdIn > 0 && this.sprintRequested);
  },

  sendMove(sprint: boolean) {
    const now = performance.now();
    const ls = this.lastSent;
    const sprintChanged = sprint !== this.lastSentSprint;
    const changed = Math.hypot(ls.x - this.pos.x, ls.z - this.pos.z) > 0.01 || Math.abs(ls.yaw - this.yaw) > 0.01;
    if (!changed && !sprintChanged) return;
    // Throttle while moving, but always send the final resting position and sprint changes.
    if (!sprintChanged && this.moving && now - this.lastSentAt < SEND_INTERVAL) return;
    this.lastSentAt = now;
    this.lastSent = { x: this.pos.x, z: this.pos.z, yaw: this.yaw };
    this.lastSentSprint = sprint;
    sendIntent({ type: 'move', pos: { ...this.pos }, yaw: this.yaw, sprint });
  },
};

onGameEvent((e) => {
  const s = gameStore.get();
  if (e.type !== 'correction' || !s || e.entityId !== s.playerId) return;
  const far = Math.hypot(e.pos.x - controller.pos.x, e.pos.z - controller.pos.z) > 10;
  controller.pos = { ...e.pos };
  controller.lastSent = { x: e.pos.x, z: e.pos.z, yaw: e.yaw };
  if (far) {
    controller.yaw = e.yaw;
    controller.camYaw = e.yaw;
  }
});

// --------------------------------------------------------------------------
// Keyboard

const ABILITY_KEYS: Record<string, AbilityId> = {
  Digit1: 'strike',
  Digit2: 'hamstring',
  Digit3: 'heavySwing',
  Digit4: 'bandage',
  Digit5: 'kick',
  Digit6: 'mercy',
  Digit7: 'shoot',
};

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

export function installKeyboard() {
  const down = (e: KeyboardEvent) => {
    if (isTyping(e)) return;
    if (MOVE_KEYS.has(e.code)) {
      if (FORWARD_KEYS.includes(e.code) && !e.repeat) {
        const now = performance.now();
        if (now - controller.lastForwardTapAt < DOUBLE_TAP_MS) controller.sprintRequested = true;
        controller.lastForwardTapAt = now;
      }
      controller.keys.add(e.code);
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    const ui = uiStore.get();
    switch (e.code) {
      case 'Tab':
        e.preventDefault();
        sendIntent({ type: 'tabTarget' });
        return;
      case 'KeyE':
        sendIntent({ type: 'interact', lootAll: e.shiftKey });
        return;
      case 'Escape':
        if (ui.panel || ui.mapOpen || ui.questsOpen || ui.debugOpen || ui.helpOpen) {
          setUi({ panel: null, mapOpen: false, questsOpen: false, debugOpen: false, helpOpen: false });
          return;
        }
        sendIntent({ type: 'cancel' });
        sendIntent({ type: 'target', targetId: null });
        return;
      case 'KeyZ':
        controller.sheathePressed = true;
        return;
      case 'KeyX':
        setUi({ walking: !ui.walking });
        return;
      case 'KeyM':
        setUi({ mapOpen: !ui.mapOpen, panel: null, questsOpen: false });
        return;
      case 'KeyJ':
        setUi({ questsOpen: !ui.questsOpen, panel: null, mapOpen: false });
        return;
      case 'KeyB':
        setUi({ bagOpen: !ui.bagOpen });
        return;
      case 'KeyH':
        setUi({ helpOpen: !ui.helpOpen });
        return;
      case 'Backquote':
        setUi({ debugOpen: !ui.debugOpen });
        return;
    }
    const ability = ABILITY_KEYS[e.code];
    if (ability) sendIntent({ type: 'cast', ability });
  };
  const up = (e: KeyboardEvent) => {
    controller.keys.delete(e.code);
    if (!FORWARD_KEYS.some((k) => controller.keys.has(k))) controller.sprintRequested = false;
  };
  const blur = () => {
    controller.keys.clear();
    controller.sprintRequested = false;
    controller.lmb = controller.rmb = controller.pressing = false;
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
  };
}

// --------------------------------------------------------------------------
// Mouse: right drag orbits and turns, left drag orbits only, wheel zooms.

export function installMouse(el: HTMLElement) {
  // Button state comes from mouse events, not pointer events: browsers send
  // pointerdown/pointerup only for the first button pressed and the last one
  // released, but mousedown/mouseup fire for every button, chords included.
  // Every event carries the full `buttons` bitmask, so read that each time.
  const sync = (e: MouseEvent) => {
    controller.lmb = (e.buttons & 1) !== 0;
    controller.rmb = (e.buttons & 2) !== 0;
    if (controller.lmb && controller.rmb) controller.chord = true;
    if (!e.buttons) controller.pressing = false;
  };
  const down = (e: MouseEvent) => {
    if (!controller.pressing) {
      // A fresh press: no buttons were held before this one.
      controller.pressing = true;
      controller.dragDist = 0;
      controller.chord = false;
    }
    sync(e);
  };
  const move = (e: MouseEvent) => {
    if (!controller.pressing) return;
    sync(e);
    if (!controller.lmb && !controller.rmb) return;
    controller.dragDist += Math.abs(e.movementX) + Math.abs(e.movementY);
    if (controller.dragDist < 4) return;
    controller.camYaw -= e.movementX * 0.006;
    controller.camPitch = Math.min(1.35, Math.max(-0.25, controller.camPitch + e.movementY * 0.005));
  };
  const up = (e: MouseEvent) => {
    if (controller.pressing) sync(e);
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    controller.camDist = Math.min(30, Math.max(3, controller.camDist * (1 + Math.sign(e.deltaY) * 0.1)));
  };
  const menu = (e: Event) => e.preventDefault();
  // Move and release are tracked on the window so drags survive leaving the canvas.
  el.addEventListener('mousedown', down);
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
  el.addEventListener('wheel', wheel, { passive: false });
  el.addEventListener('contextmenu', menu);
  return () => {
    el.removeEventListener('mousedown', down);
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    el.removeEventListener('wheel', wheel);
    el.removeEventListener('contextmenu', menu);
  };
}

/**
 * True when the last left-button press was a click: not a camera drag, and not
 * part of a both-buttons press (which runs the character forward).
 */
export const wasClick = () => controller.dragDist < 6 && !controller.chord;

// Dev-only handle for scripted playtests and console poking.
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__reclaimer = { controller, store: gameStore, game };
}
