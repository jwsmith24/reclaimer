// Local player controller: WoW-style keyboard and mouse input, client-side
// movement prediction, and the orbit camera. The core validates every move.
import { beltAt, shiftOf } from '../core/machines';
import { atHand, autoTarget, radiusOf, treeGap } from '../core/interact';
import { angleDiff, dist, forward, yawTo } from '../core/world';
import type { AbilityId, EnemyEntity, GameState, PlayerEntity, Vec2 } from '../core/types';
import { ABILITY_ORDER } from '../core/types';
import { debugging, config, game, gameStore, localPlayer, openFlask, onGameEvent, sendIntent, setUi, uiStore, world } from './store';

const TURN_SPEED = 2.6; // radians per second for arrow-key turning
const SEND_INTERVAL = 50;
const DOUBLE_TAP_MS = 300;
/** How fast the hero comes round to where a thumb or a tap sends them (radians per second). */
const SWING_ROUND = 13;
/** Give up on a tapped destination after this long without getting nearer. */
const STUCK_MS = 1500;
/** Ways to try around something in the path, in radians off the straight line, nearest first. */
const DETOURS = [0, 0.4, 0.8, 1.2, 1.6, 2];
const FORWARD_KEYS = ['KeyW', 'ArrowUp'];

/** Somewhere a tap has sent the hero: a spot, perhaps with something to do there, or a thing to use or fight once in reach. */
export type Goal = { at: Vec2; within?: number; then?: () => void } | { id: string; act: 'interact' | 'attack' } | { tree: number };

const livingTarget = (s: GameState, p: PlayerEntity): EnemyEntity | null => {
  const t = p.targetId ? s.entities[p.targetId] : undefined;
  return t?.type === 'enemy' && t.state !== 'dead' ? t : null;
};

/** What the hero is busy with, to turn to. */
function workAt(s: GameState, p: PlayerEntity): Vec2 | null {
  const c = p.cast;
  if (c?.fishing) return c.fishing.at;
  // A door, a lid, the gate
  const opened = c?.kind === 'gather' && c.targetId ? s.entities[c.targetId] : undefined;
  if (opened?.type === 'structure' && !c!.blows) return opened.pos;
  if (!c?.blows) return null;
  if (c.treeIndex !== undefined) return world.trees[c.treeIndex];
  const made = c.making && config.zone.structures.find((x) => x.id === c.targetId)?.work?.face;
  return made || (c.targetId ? (s.entities[c.targetId]?.pos ?? null) : null);
}

/** How far back the camera is as you take over, just in front of the gate. */
const NEAR_GATE = 4.8;
/** The seconds at which each part of the arrival comes. `walk` is how long it takes. */
export const ARRIVAL = { opens: 0.9, steps: 2.2, walk: 4, turn: 4.2, shuts: 5, over: 7.4 };

export const controller = {
  /** When the camera set out from your own eyes to behind your back, as a new game begins. */
  steppedBackAt: -1e9,
  ready: false,
  pos: { x: 0, z: 0 } as Vec2,
  yaw: 0,
  camYaw: 0,
  camPitch: 0.42,
  camDist: 11,
  moving: false,
  /** Whether a belt is taking you along. */
  carried: false,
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
  /** The thumbstick, right and up positive, while a thumb is on it. Only its direction counts. */
  stick: null as { x: number; y: number } | null,
  /** A finger is turning the camera. */
  looking: false,
  /** When a new game began, until the hero has come out of the gate. */
  arrivedAt: null as number | null,
  /** Fresh out of the gate, the camera stays on this side of it until there is room to draw back. */
  closeIn: false,
  goal: null as Goal | null,
  goalNearest: Infinity,
  goalNearedAt: 0,
  /** Which way round the last obstacle we went, so as not to dither in front of it. */
  goalSide: 1,
  /** What to do once the core knows we have stopped, since moving would interrupt it. */
  onArrival: null as (() => void) | null,

  goTo(goal: Goal) {
    // With a line out, a tap anywhere pulls it in.
    if (localPlayer()?.cast?.fishing) return sendIntent({ type: 'interact' });
    this.goal = goal;
    this.goalNearest = Infinity;
    this.goalNearedAt = performance.now();
    this.onArrival = null;
  },

  toggleSprint() {
    if (localPlayer()?.sprinting) this.sprintRequested = false;
    else {
      // The core only starts a sprint on a fresh request, so end any that ran out of energy.
      if (this.lastSentSprint) this.sendMove(false);
      this.sprintRequested = true;
    }
  },

  /** An ability from a button. With no mouse to turn with, a finger also turns the hero to the enemy. */
  cast(ability: AbilityId) {
    const s = gameStore.get();
    const p = localPlayer(s);
    const ab = config.abilities.abilities[ability];
    if (s && p && uiStore.get().touch) {
      if (ab.castTime && !ab.castWhileMoving) this.goal = null;
      const t = ab.needsTarget && (livingTarget(s, p) ?? autoTarget(s.entities, config, this.pos, this.yaw, ab.range ?? config.player.meleeRange));
      if (t) {
        this.yaw = yawTo(this.pos, t.pos);
        this.lastSentAt = 0;
        this.sendMove(this.lastSentSprint);
      }
    }
    sendIntent({ type: 'cast', ability });
  },

  /** The heading nearest to `course` with nothing in the way for the next few steps. */
  wayAround(course: number, ahead: number) {
    const clear = (yaw: number) =>
      [0.5, 1].every((f) => {
        const to = { x: this.pos.x + Math.sin(yaw) * ahead * f, z: this.pos.z + Math.cos(yaw) * ahead * f };
        return dist(world.resolve(to, config.player.radius), to) < 0.02;
      });
    for (const off of DETOURS)
      for (const side of [this.goalSide, -this.goalSide])
        if (clear(course + off * side)) {
          if (off) this.goalSide = side;
          return course + off * side;
        }
    return course;
  },

  /** The way to the goal, or null on arriving or giving up. */
  courseToGoal(s: GameState): number | null {
    const g = this.goal;
    if (!g) return null;
    let at: Vec2;
    let left: number;
    let arrived = () => {};
    if ('at' in g) {
      at = g.at;
      left = dist(this.pos, at) - (g.within ?? 0.2);
      if (g.then) arrived = g.then;
    } else if ('tree' in g) {
      at = world.trees[g.tree];
      left = treeGap(world, config, g.tree, this.pos) - config.player.interactRange + 1;
      arrived = () => sendIntent({ type: 'interact', treeIndex: g.tree });
    } else {
      const t = s.entities[g.id];
      if (!t || (g.act === 'attack' && t.type === 'enemy' && t.state === 'dead')) {
        this.goal = null;
        return null;
      }
      at = t.pos;
      const reach = g.act === 'attack' ? config.player.meleeRange : config.player.interactRange;
      left = dist(this.pos, at) - radiusOf(t, config) - config.player.radius - reach + 1;
      if (g.act === 'interact') arrived = () => sendIntent({ type: 'interact', targetId: g.id });
    }
    const now = performance.now();
    if (left < this.goalNearest - 0.2) {
      this.goalNearest = left;
      this.goalNearedAt = now;
    }
    if (left > 0 && now - this.goalNearedAt < STUCK_MS) return this.wayAround(yawTo(this.pos, at), Math.min(1.4, dist(this.pos, at)));
    this.goal = null;
    // Something to do is worth trying from as near as we got.
    if (left <= 0 || 'at' in g) this.onArrival = arrived;
    return null;
  },

  /** The end of the gate that is where you are. */
  gate() {
    const { shop, gate } = config.zone;
    if (world.inShop(this.pos)) return shop.gate;
    const by = world.shiftAt(this.pos);
    return { ...gate, x: gate.x + by.x, z: gate.z + by.z };
  },

  /** Somewhere new, you are seen to step out of the gate. The core has you standing in front of it already. */
  arrive() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.arrivedAt = performance.now();
    setUi({ arriving: true });
  },

  endArrival() {
    if (this.arrivedAt === null) return;
    this.arrivedAt = null;
    this.pos = { ...localPlayer()!.pos };
    const { yaw } = this.gate();
    Object.assign(this, { yaw, camYaw: yaw, camPitch: 0.42, camDist: NEAR_GATE, closeIn: true, moving: false });
    setUi({ arriving: false });
  },

  /** Out of the gate, with the camera on you, and then round behind you. */
  playArrival(p: PlayerEntity, dt: number) {
    const t = (performance.now() - this.arrivedAt!) / 1000;
    const gate = this.gate();
    const out = Math.min(1, Math.max(0, (t - ARRIVAL.steps) / ARRIVAL.walk));
    const from = { x: gate.x - Math.sin(gate.yaw) * 0.5, z: gate.z - Math.cos(gate.yaw) * 0.5 };
    this.pos = { x: from.x + (p.pos.x - from.x) * out, z: from.z + (p.pos.z - from.z) * out };
    this.yaw = gate.yaw;
    this.moving = out > 0 && out < 1;
    this.moveFwd = +this.moving;
    if (this.moving) this.walkPhase += dt * 6;
    const round = Math.min(1, Math.max(0, (t - ARRIVAL.turn) / (ARRIVAL.over - ARRIVAL.turn)));
    const k = round * round * (3 - 2 * round);
    this.camYaw = gate.yaw + (Math.PI - 0.35) * (1 - k);
    this.camPitch = 0.1 + 0.32 * k;
    this.camDist = 7 + (NEAR_GATE - 7) * k;
    if (t > ARRIVAL.over || this.keys.size || this.stick || this.pressing) this.endArrival();
  },

  update(dt: number) {
    const s = gameStore.get();
    const p = localPlayer(s);
    if (!s || !p) return;
    if (this.arrivedAt !== null) return this.playArrival(p, dt);
    if (this.closeIn) {
      this.camDist = Math.min(11, Math.max(this.camDist, dist(this.pos, this.gate()) - 0.7));
      this.closeIn = this.camDist < 11;
    }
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

    let fwdIn =
      (k.has('KeyW') || k.has('ArrowUp') || (this.lmb && this.rmb) ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let strafeIn = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    let course: number | null = null;
    if (fwdIn || strafeIn || turn) this.goal = null;
    else if (this.stick) {
      this.goal = null;
      course = this.camYaw - Math.atan2(this.stick.x, this.stick.y);
    } else course = this.courseToGoal(s);
    const foe = uiStore.get().touch ? livingTarget(s, p) : null;
    // Keep facing the enemy through a swing, and when standing near one. Otherwise face the way we go.
    const swinging = p.cast?.kind === 'cast' && config.abilities.abilities[p.cast.ability as AbilityId]?.needsTarget;
    const facing = foe && (swinging || (course === null && !fwdIn && !strafeIn && dist(this.pos, foe.pos) < 8)) ? yawTo(this.pos, foe.pos) : course;
    const work = facing === null && !fwdIn && !strafeIn && !turn && !this.rmb && workAt(s, p);
    if (work) this.yaw += angleDiff(this.yaw, yawTo(this.pos, work)) * Math.min(1, dt * 12);
    if (facing !== null) this.yaw += Math.max(-SWING_ROUND * dt, Math.min(SWING_ROUND * dt, angleDiff(this.yaw, facing)));
    if (course !== null) {
      const off = facing === course ? 0 : course - this.yaw;
      fwdIn = Math.round(Math.cos(off));
      strafeIn = Math.round(-Math.sin(off));
    }
    this.moving = false;
    this.moveFwd = fwdIn;
    this.moveStrafe = strafeIn;
    this.sprintingNow = false;
    if (fwdIn || strafeIn) {
      const f = forward(this.yaw);
      const right = { x: -Math.cos(this.yaw), z: Math.sin(this.yaw) };
      let vx = course !== null ? Math.sin(course) : f.x * fwdIn + right.x * strafeIn;
      let vz = course !== null ? Math.cos(course) : f.z * fwdIn + right.z * strafeIn;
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
    // The belts in the foundry take along whoever stands on them.
    this.carried = false;
    if (world.zoneAt(this.pos) === 'foundry') {
      const { shift, crater, machines } = config.zone.foundry;
      const belt = beltAt({ x: this.pos.x - crater.x - shift.x, z: this.pos.z - crater.z - shift.z }, machines, shiftOf(s));
      if (belt) {
        this.carried = true;
        this.pos = world.resolve({ x: this.pos.x + belt.x * dt, z: this.pos.z + belt.z * dt }, config.player.radius);
      }
    }
    // The camera swings back behind the character while running forward.
    if (course !== null || (foe && facing !== null)) {
      // With a thumbstick it follows less the more you come toward it, or running back would spin it.
      const d = angleDiff(this.camYaw, facing!);
      if (!this.looking) this.camYaw += d * Math.min(1, dt * 0.9 * (1 + Math.cos(d)));
    } else if (!this.lmb && !this.rmb && (fwdIn > 0 || turn)) {
      let d = this.yaw - this.camYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.camYaw += d * Math.min(1, dt * (turn ? 8 : 2.5));
    }
    this.sendMove(fwdIn > 0 && this.sprintRequested);
    if (this.onArrival) {
      this.onArrival();
      this.onArrival = null;
    }
  },

  sendMove(sprint: boolean) {
    const now = performance.now();
    const ls = this.lastSent;
    const sprintChanged = sprint !== this.lastSentSprint;
    const changed = Math.hypot(ls.x - this.pos.x, ls.z - this.pos.z) > 0.01 || Math.abs(ls.yaw - this.yaw) > 0.01;
    if (!changed && !sprintChanged) return;
    // Throttle while moving, but send the final resting position at once, or it would interrupt whatever is begun there, and sprint changes.
    if (!sprintChanged && (this.moving || this.carried) && now - this.lastSentAt < SEND_INTERVAL) return;
    this.lastSentAt = now;
    this.lastSent = { x: this.pos.x, z: this.pos.z, yaw: this.yaw };
    this.lastSentSprint = sprint;
    sendIntent({ type: 'move', pos: { ...this.pos }, yaw: this.yaw, sprint });
  },
};

onGameEvent((e) => {
  const s = gameStore.get();
  if (e.type !== 'correction' || !s || e.entityId !== s.playerId) return;
  controller.endArrival();
  controller.closeIn = false;
  const far = Math.hypot(e.pos.x - controller.pos.x, e.pos.z - controller.pos.z) > 10;
  controller.pos = { ...e.pos };
  controller.lastSent = { x: e.pos.x, z: e.pos.z, yaw: e.yaw };
  if (far) {
    controller.goal = null;
    controller.yaw = e.yaw;
    controller.camYaw = e.yaw;
  }
});

// Wherever you come out, you look the way you face.
onGameEvent((e) => {
  // The correction just before said which way that is. The state isn't here yet.
  if (e.type === 'travelled' && e.entityId === gameStore.get()?.playerId) controller.yaw = controller.camYaw = controller.lastSent.yaw;
});

const seen = new Set<string>();
// Out of the mage's gate. The first time anywhere it is worth watching, and after that you have been there before.
// A new game sees to its own first time (opening.ts).
onGameEvent((e) => {
  if (e.type !== 'throughGate' || e.entityId !== gameStore.get()?.playerId) return;
  const fresh = e.to === 'foundry' && !seen.has(e.to);
  seen.add(e.to);
  if (fresh) controller.arrive();
  else closeUp();
});

/** You stand just in front of the gate, and the camera with you, until you walk away from it. */
const closeUp = () => Object.assign(controller, { camDist: Math.min(controller.camDist, NEAR_GATE), closeIn: true });
onGameEvent((e) => {
  if (e.type === 'waystone' && e.home && e.entityId === gameStore.get()?.playerId) closeUp();
});

// --------------------------------------------------------------------------
// Keyboard

/** The ability on a key. Some share one, and which it is depends on the weapon that is out. */
function abilityOn(code: string): AbilityId | undefined {
  const p = localPlayer();
  const key = /^(?:Digit|Key)(.)$/.exec(code)?.[1];
  return p && key ? ABILITY_ORDER.find((id) => config.abilities.abilities[id].key === key && atHand(p, id, config)) : undefined;
}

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
        // The first thing there is to say
        if (ui.panel?.kind === 'talk') return document.querySelector<HTMLElement>('.dialogue .primary')?.click();
        sendIntent({ type: 'interact', lootAll: e.shiftKey });
        return;
      case 'Escape':
        if (ui.panel || ui.mapOpen || ui.skillsOpen || ui.debugOpen || ui.helpOpen) {
          setUi({ panel: null, mapOpen: false, skillsOpen: false, debugOpen: false, helpOpen: false });
          return;
        }
        sendIntent({ type: 'cancel' });
        sendIntent({ type: 'target', targetId: null });
        return;
      case 'KeyR':
        sendIntent({ type: 'setCharge' });
        return;
      case 'KeyQ':
        sendIntent({ type: 'swapWeapon' });
        return;
      case 'KeyZ':
        controller.sheathePressed = true;
        return;
      case 'KeyX':
        setUi({ walking: !ui.walking });
        return;
      case 'KeyM':
        setUi({ mapOpen: !ui.mapOpen, panel: null, skillsOpen: false });
        return;
      case 'KeyK':
        setUi({ skillsOpen: !ui.skillsOpen, panel: null, mapOpen: false });
        return;
      case 'KeyB':
        setUi({ bagOpen: !ui.bagOpen });
        return;
      case 'KeyF':
        openFlask();
        return;
      case 'KeyH':
        setUi({ helpOpen: !ui.helpOpen });
        return;
      case 'Backquote':
        if (debugging) setUi({ debugOpen: !ui.debugOpen });
        return;
    }
    const ability = abilityOn(e.code);
    if (ability) controller.cast(ability);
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

/** Turns the camera by a drag, in radians. */
export function look(across: number, down: number) {
  controller.camYaw -= across;
  controller.camPitch = Math.min(1.35, Math.max(-0.25, controller.camPitch + down));
}

export function zoomBy(factor: number) {
  controller.closeIn = false;
  controller.camDist = Math.min(30, Math.max(3, controller.camDist * factor));
}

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
    look(e.movementX * 0.006, e.movementY * 0.005);
  };
  const up = (e: MouseEvent) => {
    if (controller.pressing) sync(e);
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    zoomBy(1 + Math.sign(e.deltaY) * 0.1);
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
