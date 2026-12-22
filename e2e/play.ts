import { test as base, expect, type Locator, type Page } from '@playwright/test';
import type { GameState, ItemId, Material, NodeType, PlayerEntity, StructureKind } from '../src/core/types';

type Slot = { item: ItemId; count: number };

/** The parts of the dev handle in controller.ts that the tests reach for. */
interface Handle {
  game: {
    state: GameState;
    handle(intent: object): void;
    placePlayer(p: PlayerEntity, pos: { x: number; z: number }, yaw: number): void;
  };
}
declare global {
  interface Window {
    __reclaimer: Handle;
  }
}

/** A started game, played with a mouse and keys or with a finger, whichever the project has. */
export class Play {
  constructor(
    readonly page: Page,
    readonly touch: boolean,
  ) {}

  /** A real click or tap. It fails if something else is on top. */
  press(target: Locator) {
    return this.touch ? target.tap() : target.click();
  }

  /**
   * A tap that rests before it lifts, which Playwright's own does not. With frames this slow, a button needs
   * that long to act and be gone. Not for the bag, where holding a finger down shows what a thing is instead.
   */
  async rest(target: Locator) {
    await target.tap({ trial: true });
    const box = (await target.boundingBox())!;
    const finger = await this.page.context().newCDPSession(this.page);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await this.page.waitForTimeout(350);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await finger.detach();
  }

  async start(name = '') {
    // Without a graphics card every frame is slow to draw, and drawing flat out starves the page of time to answer.
    await this.page.addInitScript(() => {
      const next = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (draw) => window.setTimeout(() => next(draw), 150);
      window.cancelAnimationFrame = (id) => window.clearTimeout(id);
    });
    await this.page.goto('/');
    await this.page.locator('#player-name').fill(name);
    await this.press(this.page.locator('.intro button'));
    await expect(this.page.locator('.intro')).toHaveCount(0);
  }

  /** Puts these in the bag and the stash, to start a test from. */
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

  /** Stands the hero in front of something, with nothing alive to interrupt, then uses it as a player would. */
  async use(kind: StructureKind | NodeType, verb: string) {
    await this.page.evaluate((kind) => {
      const { game } = window.__reclaimer;
      const all = Object.values(game.state.entities);
      for (const e of all) if (e.type === 'enemy') e.state = 'dead';
      const at = all.find((e) => (e.type === 'structure' && e.structure === kind) || (e.type === 'node' && e.nodeType === kind))!.pos;
      game.placePlayer(game.state.entities['player-1'] as PlayerEntity, { x: at.x, z: at.z + 2 }, Math.PI);
    }, kind);
    const prompt = this.page.locator(this.touch ? '.use-button' : '.action-prompt', { hasText: verb });
    await expect(prompt).toBeVisible();
    if (this.touch) await this.rest(prompt);
    else await this.page.keyboard.press('e');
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

  /** The hero and the stash, as the core has them. */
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
      };
    });
  }
}

export const test = base.extend<{ play: Play }>({
  play: async ({ page, hasTouch }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(new Play(page, !!hasTouch));
    expect(errors, 'errors on the page').toEqual([]);
  },
});
export { expect };
