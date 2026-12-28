import { expect, type Locator, type Page } from '@playwright/test';
import type { GameConfig } from '../src/core/config';
import type { GameState, ItemId, Material, NodeType, PlayerEntity, StructureKind } from '../src/core/types';

type PersonId = 'pell' | 'wick' | 'bess' | 'joss' | 'edda' | 'anna' | 'nessa';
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
  controller: object;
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
   * drawing is nearly all of the time a test takes.
   */
  async skipDrawing() {
    await this.page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype;
      gl.drawElements = gl.drawArrays = gl.drawElementsInstanced = gl.drawArraysInstanced = () => {};
    });
  }

  /** Begins a new game, in town and with the contract for the mine in hand, unless it is about the road there or about Pell. */
  async start(name = '', from: 'town' | 'pell' | 'road' = 'town') {
    await this.page.goto('/');
    await this.begin(name);
    if (from === 'road') return;
    await this.page.evaluate(() => window.__reclaimer.game.handle({ type: 'skipRoad', entityId: 'player-1' }));
    // Until the page has caught up, it holds the hero to the wagon.
    await expect(this.page.locator('.skip-ride')).toHaveCount(0);
    if (from === 'pell') return;
    await this.page.evaluate(() => {
      const { state } = window.__reclaimer.game;
      state.told.push('pell-hello', 'pell-ready');
      state.quests.find((q) => q.id === 'gear')!.status = 'done';
      state.quests.find((q) => q.id === 'mine')!.status = 'active';
    });
    await expect(this.page.locator('.quest-tracker')).toContainText('Clear the Mine');
  }

  /** Takes the contract, from the opening screen. */
  async begin(name = '') {
    await this.page.locator('#player-name').fill(name);
    await this.press(this.page.locator('.intro-sign button'));
    await expect(this.page.locator('.intro')).toHaveCount(0);
  }

  /** Closes the game and opens it again, then goes on from what was saved. */
  async comeBack() {
    await this.page.reload();
    await this.press(this.page.getByRole('button', { name: 'Continue' }));
    await expect(this.page.locator('.intro')).toHaveCount(0);
  }

  /** Puts these in the bag and the chest, and gold in the purse, to start a test from. */
  give(bag: Slot[], stash: Partial<Record<Material, number>> = {}, gold?: number) {
    return this.page.evaluate(
      ([bag, stash, gold]) => {
        const { state } = window.__reclaimer.game;
        const p = state.entities['player-1'] as PlayerEntity;
        p.bag = p.bag.map((_, i) => bag[i] ?? null);
        Object.assign(state.stash, stash);
        if (gold !== undefined) p.gold = gold;
      },
      [bag, stash, gold] as const,
    );
  }

  /** Stands the hero in front of something, given its kind or its id, with nothing alive to interrupt, then uses it as a player would. */
  async use(kind: StructureKind | NodeType | PersonId | 'goblin-totem' | 'nest-hall', verb: string) {
    const to = await this.page.evaluate((kind) => {
      const { game } = window.__reclaimer;
      const all = Object.values(game.state.entities);
      for (const e of all) if (e.type === 'enemy') e.state = 'dead';
      const at = all.find((e) => e.id === kind || (e.type === 'structure' && e.structure === kind) || (e.type === 'node' && e.nodeType === kind))!;
      const { pos } = at;
      // Close to people, who may be at work in the middle of something else to use.
      const away = at.type === 'structure' && at.structure === 'person' ? 1.6 : 2;
      // Bess has the fire on that side of her.
      const side = kind === 'bess' ? -1 : 1;
      game.placePlayer(game.state.entities['player-1'] as PlayerEntity, { x: pos.x, z: pos.z + away * side }, side > 0 ? Math.PI : 0);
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

  /** The hero and the chest, as the core has them. */
  state() {
    return this.page.evaluate(() => {
      const { state } = window.__reclaimer.game;
      const p = state.entities['player-1'] as PlayerEntity;
      return {
        bag: p.bag.filter((s) => s !== null).map((s) => `${s.item} ${s.count}`),
        mainHand: p.equipment.mainHand,
        gold: p.gold,
        hp: p.hp,
        maxHp: p.maxHp,
        stash: { ...state.stash },
      };
    });
  }
}
