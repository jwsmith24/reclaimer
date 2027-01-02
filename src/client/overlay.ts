// Screen-space overlay for nameplates and floating combat text. The renderer
// publishes each entity's rendered world position here every frame, and the
// overlay projects registered HTML elements onto the canvas.
import * as THREE from 'three';
import { config, gameStore, onGameEvent } from './store';
import { isAmmo, isFood, isGear, isMaterial, isRelic, isSupply } from '../core/types';

interface Anchor {
  el: HTMLElement;
  height: number;
}

interface Floater {
  el: HTMLElement;
  pos: THREE.Vector3;
  born: number;
  life: number;
  drift: number;
}

const v = new THREE.Vector3();
/** Half the width of a speech bubble, and a little room beside it, in pixels. */
const SAID_HALF = 123;

export const overlay = {
  positions: new Map<string, THREE.Vector3>(),
  anchors: new Map<string, Anchor>(),
  floaters: [] as Floater[],
  layer: null as HTMLElement | null,

  setPosition(id: string, x: number, y: number, z: number) {
    let p = this.positions.get(id);
    if (!p) this.positions.set(id, (p = new THREE.Vector3()));
    p.set(x, y, z);
  },

  register(id: string, el: HTMLElement | null, height: number) {
    if (el) this.anchors.set(id, { el, height });
    else this.anchors.delete(id);
  },

  spawn(entityId: string, text: string, cls: string, height = 2.2) {
    const base = this.positions.get(entityId);
    if (!this.layer || !base) return;
    const el = document.createElement('div');
    el.className = `fct ${cls}`;
    el.textContent = text;
    // It is put where it belongs on the next frame.
    el.style.visibility = 'hidden';
    this.layer.appendChild(el);
    this.floaters.push({
      el,
      pos: base.clone().add(new THREE.Vector3(0, height, 0)),
      born: performance.now(),
      life: cls.includes('big') ? 1800 : 1300,
      drift: (Math.random() - 0.5) * 40,
    });
  },

  update(camera: THREE.Camera, width: number, height: number) {
    const project = (p: THREE.Vector3, dy: number) => {
      v.set(p.x, p.y + dy, p.z).project(camera);
      return { x: (v.x * 0.5 + 0.5) * width, y: (-v.y * 0.5 + 0.5) * height, visible: v.z < 1 && v.z > -1 };
    };
    for (const [id, a] of this.anchors) {
      const p = this.positions.get(id);
      if (!p) continue;
      const s = project(p, a.height);
      a.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
      a.el.style.visibility = s.visible ? 'visible' : 'hidden';
      // What somebody says stays on a narrow screen for as long as they do.
      const onScreen = s.x > 0 && s.x < width;
      a.el.style.setProperty('--keep', onScreen ? `${(Math.min(Math.max(s.x, SAID_HALF), width - SAID_HALF) - s.x).toFixed(1)}px` : '0px');
    }
    const now = performance.now();
    this.floaters = this.floaters.filter((f) => {
      const t = (now - f.born) / f.life;
      if (t >= 1) {
        f.el.remove();
        return false;
      }
      const s = project(f.pos, 0);
      const rise = t * 60;
      f.el.style.transform = `translate(${(s.x + f.drift * t).toFixed(1)}px, ${(s.y - rise).toFixed(1)}px) translate(-50%, -100%)`;
      f.el.style.opacity = String(t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3);
      f.el.style.visibility = s.visible ? 'visible' : 'hidden';
      return true;
    });
  },
};

const LABEL: Record<string, string> = { wood: 'Wood', ore: 'Iron Ore', herb: 'Herb', redcap: 'Redcap', glowcap: 'Glowcap', pelt: 'Wolf Pelt', meat: 'Wolf Meat', silk: 'Spider Silk', silkRope: 'Silk Rope', blastingPowder: 'Blasting Powder', heartwood: 'Heartwood', darkIron: 'Dark Iron', ember: 'Ember Ore', mudwhisker: 'Mudwhisker', trout: 'Trout', moonfin: 'Moonfin', cinderback: 'Cinderback', ironIngot: 'Iron Ingot', darkIronIngot: 'Dark Iron Ingot', emberIngot: 'Ember Ingot', woodenHandle: 'Wooden Handle', heartwoodHandle: 'Heartwood Handle' };

/**
 * Health regenerates in fractions, so a killing blow or a heal to full can be worth a fraction too.
 * Players only ever see whole numbers, and a hit never reads as 0.
 */
export const hitAmount = (amount: number) => Math.max(1, Math.round(amount));

// Floating combat text from core events.
onGameEvent((e) => {
  const s = gameStore.get();
  if (!s) return;
  const me = s.playerId;
  switch (e.type) {
    case 'damageDealt': {
      const onMe = e.targetId === me;
      const big = !!e.ability && !e.auto && e.amount >= 40;
      const cls = onMe || s.entities[e.targetId]?.type === 'structure' ? 'fct-taken' : e.auto ? 'fct-auto' : 'fct-ability';
      overlay.spawn(e.targetId, onMe ? `-${hitAmount(e.amount)}` : String(hitAmount(e.amount)), big ? `${cls} big` : cls);
      if (onMe && e.ability) overlay.spawn(me, e.ability, 'fct-taken small', 2.7);
      return;
    }
    case 'healed':
      if (Math.round(e.amount) > 0) overlay.spawn(e.targetId, `+${Math.round(e.amount)}`, 'fct-heal');
      return;
    case 'energized':
      overlay.spawn(e.targetId, `+${Math.round(e.amount)} energy`, 'fct-energy');
      return;
    case 'missed':
      overlay.spawn(e.targetId, e.text, 'fct-miss');
      return;
    case 'blocked':
      overlay.spawn(e.targetId, 'Blocked!', 'fct-miss');
      return;
    case 'interrupted':
      overlay.spawn(e.targetId, 'Interrupted!', 'fct-interrupt big', 3.6);
      return;
    case 'itemAdded':
      overlay.spawn(e.entityId, isAmmo(e.item) ? `+${e.count} ${config.items.ammo[e.item].name}` : isSupply(e.item) ? `+${e.count} ${config.items.supplies[e.item].name}` : isMaterial(e.item) ? `+${e.count} ${LABEL[e.item] ?? e.item}` : `+ ${isGear(e.item) ? config.items.gear[e.item].name : (isFood(e.item) ? config.items.food[e.item] : isRelic(e.item) ? config.items.relics[e.item] : config.items.keys[e.item]).name}`, 'fct-loot', 2.5);
      return;
    case 'salvaged':
      Object.entries(e.into).forEach(([m, n], i) => overlay.spawn(s.playerId, `+${n} ${LABEL[m] ?? m}`, 'fct-loot', 2.5 - i * 0.25));
      return;
    case 'blow':
      if (e.lucky && e.entityId === me) overlay.spawn(me, 'Lucky! ×2', 'fct-lucky', 2.6);
      return;
    case 'howl': {
      const who = s.entities[e.entityId];
      overlay.spawn(e.entityId, who?.type === 'enemy' && ['goblin', 'goblinArcher', 'goblinFisher', 'brute'].includes(who.enemyType) ? 'Shrieks for help!' : 'Howls for help!', 'fct-howl', 1.8);
      return;
    }
  }
});
