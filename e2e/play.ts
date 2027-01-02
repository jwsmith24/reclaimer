import { expect, type Locator, type Page } from '@playwright/test';
import type { GameConfig } from '../src/core/config';
import type { GameState, ItemId, Material, NodeType, PlayerEntity, StructureKind } from '../src/core/types';

type Slot = { item: ItemId; count: number };

/** The parts of the dev handle in controller.ts that the tests reach for. */
interface Handle {
  game: {
    state: GameState;
    handle(intent: object): void;
    placePlayer(p: PlayerEntity, pos: { x: number; z: number }, yaw: number): void;
    cfg: GameConfig;
  };
  /** Where the client has the hero and the camera, which the tools set directly. */
  controller: typeof import('../src/client/controller').controller;
  focus: { adapts: boolean };
  /** The dark under what stands on the ground. Its version goes up when it has been worked out. */
  contacts: { version: number };
}
declare global {
  interface Window {
    __reclaimer: Handle;
  }
}

/** A started game, played with a mouse and keys or with a finger, whichever the project has. */
export class Play {
  readonly page: Page;
  readonly touch: boolean;

  constructor(page: Page, touch: boolean) {
    this.page = page;
    this.touch = touch;
  }

  /**
   * A real click or tap. It fails if something else is on top. Playwright's own tap lifts at once, but a finger
   * rests for a moment, in which a button can act and be gone, or change before the click arrives.
   */
  async press(target: Locator) {
    if (!this.touch) return target.click();
    await target.tap({ trial: true });
    const box = (await target.boundingBox())!;
    const finger = await this.page.context().newCDPSession(this.page);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await this.page.waitForTimeout(100);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await finger.detach();
  }

  /** Drags one thing onto another, by the middle. */
  async drag(from: Locator, to: Locator) {
    const [a, b] = await Promise.all([from, to].map(async (l) => (await l.boundingBox())!));
    const steps = [0, 0.2, 0.6, 1].map((t) => ({ x: a.x + a.width / 2 + (b.x + b.width / 2 - a.x - a.width / 2) * t, y: a.y + a.height / 2 + (b.y + b.height / 2 - a.y - a.height / 2) * t }));
    if (!this.touch) {
      const { mouse } = this.page;
      await mouse.move(steps[0].x, steps[0].y);
      await mouse.down();
      for (const p of steps) await mouse.move(p.x, p.y);
      return mouse.up();
    }
    const finger = await this.page.context().newCDPSession(this.page);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [steps[0]] });
    for (const p of steps) await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await finger.detach();
  }

  /**
   * Leaves the 3D view blank. Everything else still runs, taps on the world included. Without a graphics card,
   * drawing is nearly all of the time a test takes. Getting ready to draw takes a good part of what is left, so the
   * shaders are swapped for the shortest there are, and pictures don't go to the graphics card.
   */
  async skipDrawing() {
    await this.page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype;
      gl.drawElements = gl.drawArrays = gl.drawElementsInstanced = gl.drawArraysInstanced = () => {};
      gl.texImage2D = gl.texSubImage2D = gl.compressedTexSubImage2D = gl.generateMipmap = gl.clear = () => {};
      const { shaderSource } = gl;
      gl.shaderSource = function (shader, source) {
        const main = this.getShaderParameter(shader, this.SHADER_TYPE) === this.VERTEX_SHADER ? 'void main() { gl_Position = vec4(0); }' : 'out lowp vec4 color; void main() { color = vec4(0); }';
        shaderSource.call(this, shader, source.startsWith('#version 300 es') ? `#version 300 es\n${main}` : source);
      };
    });
  }

  /** Begins a new game in the artificer's shop, with the camp up and every machine in it awake, unless it is about how that comes about. */
  async start(name = '', from: 'built' | 'cold' = 'built') {
    await this.page.goto('/');
    await this.wake();
    await this.begin(name);
    if (from === 'built') await this.page.evaluate(() => void (window.__reclaimer.game.handle({ type: 'debug', entityId: 'player-1', action: { kind: 'buildShop' } })));
  }

  /** The first press, which lets the music start. */
  async wake() {
    await this.press(this.page.locator('.intro-start'));
  }

  /** From the title: into the shop, and a name for the mage. */
  async begin(name = '') {
    await this.press(this.page.getByRole('button', { name: 'New Game' }));
    await this.takeOn(name);
  }

  /** From the door of the shop to working there. */
  async takeOn(name = '') {
    await this.press(this.page.locator('.intro .reply').first());
    await this.page.locator('#player-name').fill(name);
    await this.press(this.page.getByRole('button', { name: 'Skip' }));
    await expect(this.page.locator('.intro')).toHaveCount(0);
  }

  /** Gets what is in the way of the camp out of it: the wolves, or the trees, all but so many. */
  async clear(what: 'wolf' | 'tree', but = 0) {
    await this.page.evaluate(([what, but]) => {
      const game = window.__reclaimer.game as unknown as { state: GameState; handle: Handle['game']['handle']; finishGather(p: PlayerEntity, id: string): void };
      const me = game.state.entities['player-1'] as PlayerEntity;
      const ids = Object.keys(game.state.entities).filter((id) => id.startsWith(`jar-${what}-`));
      for (const id of ids.slice(0, ids.length - but)) {
        if (what === 'tree') game.finishGather(me, id);
        else {
          me.targetId = id;
          game.handle({ type: 'debug', entityId: me.id, action: { kind: 'killTarget' } });
        }
      }
    }, [what, but] as const);
  }

  /** Something in the open machine, by exactly what it is called: there is an Iron Blade in every Dark Iron Blade. */
  ware(name: string) {
    return this.modal.locator('.ware').filter({ has: this.page.locator('.ware-name').getByText(name, { exact: true }) });
  }

  /** Picks something in the open machine and makes it. */
  async make(name: string) {
    await this.press(this.ware(name));
    await this.press(this.modal.getByRole('button', { name: new RegExp(`^(Make|Brew) ${name}`) }));
  }

  /** Closes the game and opens it again, then goes on from what was saved. */
  async comeBack() {
    await this.page.reload();
    await this.wake();
    await this.press(this.page.getByRole('button', { name: 'Continue' }));
    await expect(this.page.locator('.intro')).toHaveCount(0);
  }

  /** Puts these in the bag and the chest, to start a test from. */
  give(bag: Slot[], stash: Partial<Record<Material, number>> = {}) {
    return this.page.evaluate(
      ([bag, stash]) => {
        const { state } = window.__reclaimer.game;
        const p = state.entities['player-1'] as PlayerEntity;
        p.bag = p.bag.map((_, i) => bag[i] ?? null);
        Object.assign(state.stash, stash);
      },
      [bag, stash] as const,
    );
  }

  /** Stands the hero in front of something, given its kind or its id, with nothing alive to interrupt, then uses it as a player would. */
  async use(kind: StructureKind | NodeType | 'smelter' | 'forge' | 'stitcher' | 'lathe' | 'flask' | 'nest-hall' | 'bag-1' | 'shop-gate' | 'foundry-gate', verb: string) {
    const to = await this.page.evaluate((kind) => {
      const { game } = window.__reclaimer;
      const all = Object.values(game.state.entities);
      // The two in the clearing are for the test to deal with: see `clear`.
      for (const e of all) if (e.type === 'enemy' && !e.id.startsWith('jar-')) e.state = 'dead';
      const at = all.find((e) => e.id === kind || (e.type === 'structure' && e.structure === kind) || (e.type === 'node' && e.nodeType === kind))!;
      const { pos } = at;
      const { shop, structures } = game.cfg.zone;
      // In the shop and the camp, things are used from in front of them.
      const yaw = at.id === 'mage' ? shop.mage.yaw : at.id === 'shop-gate' ? shop.gate.yaw : structures.find((s) => s.id === at.id)?.yaw;
      const to = yaw === undefined ? 0 : yaw;
      const off = yaw === undefined ? 2 : 1.4;
      game.placePlayer(game.state.entities['player-1'] as PlayerEntity, { x: pos.x + Math.sin(to) * off, z: pos.z + Math.cos(to) * off }, to + Math.PI);
      return { ...game.state.entities['player-1'].pos };
    }, kind);
    // Until the page has caught up it still thinks, and says, that the hero is where he was, next to somebody else.
    await this.page.waitForFunction((to) => {
      const { game, controller } = window.__reclaimer;
      const { pos } = game.state.entities['player-1'];
      const seen = (controller as { pos: typeof pos }).pos;
      // Give or take being pushed clear of whatever it is.
      return Math.hypot(pos.x - to.x, pos.z - to.z) < 1.2 && Math.hypot(pos.x - seen.x, pos.z - seen.z) < 0.2;
    }, to);
    const prompt = this.page.locator(this.touch ? '.use-button' : '.action-prompt', { hasText: verb });
    await expect(prompt).toBeVisible();
    if (this.touch) await this.press(prompt);
    else await this.page.keyboard.press('e');
  }

  /** Stands the hero somewhere, as if they had walked there. */
  stand(x: number, z: number) {
    return this.page.evaluate(
      ({ x, z }) => {
        const { game } = window.__reclaimer;
        game.placePlayer(game.state.entities['player-1'] as PlayerEntity, { x, z }, 0);
      },
      { x, z },
    );
  }

  /** Presses a button in whatever is open. */
  say(name: string | RegExp) {
    return this.press(this.modal.getByRole('button', { name, exact: typeof name === 'string' }));
  }

  /** Answers the mage, one thing after another. */
  async answer(...names: string[]) {
    for (const name of names) await this.press(this.page.locator('.dialogue').getByRole('button', { name }));
  }

  get modal() {
    return this.page.locator('.modal');
  }

  closeModal() {
    return this.press(this.modal.locator('.close'));
  }

  /** The bag is always out on a desktop, and behind a button on a phone. */
  async openBag() {
    if (this.touch) await this.press(this.page.getByRole('button', { name: 'Bag' }));
  }

  /** Gives this much practice at everything. */
  practise(xp: number) {
    return this.page.evaluate((xp) => {
      const p = window.__reclaimer.game.state.entities['player-1'] as PlayerEntity;
      for (const k of Object.keys(p.xp) as (keyof typeof p.xp)[]) p.xp[k] = xp;
    }, xp);
  }

  /** The hero and the chest, as the core has them. */
  state() {
    return this.page.evaluate(() => {
      const { state } = window.__reclaimer.game;
      const p = state.entities['player-1'] as PlayerEntity;
      return {
        bag: p.bag.filter((s) => s !== null).map((s) => `${s.item} ${s.count}`),
        mainHand: p.equipment.mainHand,
        hp: p.hp,
        maxHp: p.maxHp,
        stash: { ...state.stash },
        chest: p.equipment.chest,
      };
    });
  }
}
