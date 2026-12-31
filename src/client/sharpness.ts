// Draws the world a little coarser when this machine can't keep up, and finer again when it can.

/** How much of full resolution each step down has, along each side. */
const STEPS = [1, 0.85, 0.7, 0.55];
/** Fewer pixels to a CSS pixel than this and the hero is a smudge. */
const FLOOR = 0.7;
/** How many frames each judgment is made on. */
const FRAMES = 45;
/** How many of them may be slow without it counting. */
const HITCHES = 6;
/** Milliseconds a frame: slower than the first is too slow, and quicker than the second leaves room for more. */
const SLOW = 19.5;
const QUICK = 17.5;
/** How much quicker (as a share) a step down has to make things to be worth it. */
const WORTH = 0.05;
/** How many good judgments in a row it takes to go back up a step. Each time that turns out badly it takes twice as many. */
const PATIENCE = 6;
/** How many judgments to wait, the first time, before trying a step down again that was no help. */
const REST = 8;

export class Sharpness {
  private readonly levels: number[];
  private step = 0;
  private times: number[] = [];
  /** What a frame took just before the last step down, until that has been judged. */
  private before: number | null = null;
  /** The step above has just been taken back up, and is on trial. */
  private trial = false;
  private good = 0;
  private patience = PATIENCE;
  /**
   * Judgments to sit out, since a step down was no help: it isn't the pixels that are slow, or the screen itself runs no
   * faster, as on a phone saving power. That can change, and just after loading everything is slow, so it is tried again,
   * each time after twice as long.
   */
  private rest = 0;
  private resting = REST;

  constructor(most: number) {
    this.levels = STEPS.map((s) => s * most).filter((r, i) => !i || r >= FLOOR);
  }

  /** Pixels to a CSS pixel. */
  get ratio() {
    return this.levels[this.step];
  }

  /** Called with how long each frame took. */
  frame(ms: number) {
    this.times.push(ms);
    if (this.times.length < FRAMES) return;
    // All but the slowest, so that a hitch now and then counts for nothing. The middle one alone would not do: where every
    // other frame comes late it looks perfect, and the game stutters.
    const most = this.times.sort((a, b) => a - b).slice(0, FRAMES - HITCHES);
    const usual = most.reduce((sum, ms) => sum + ms, 0) / most.length;
    this.times = [];
    this.judge(usual);
  }

  private judge(ms: number) {
    if (this.before !== null) {
      const helped = ms < this.before * (1 - WORTH);
      this.before = null;
      if (!helped) {
        this.step--;
        this.rest = this.resting;
        this.resting *= 2;
        return;
      }
    }
    if (ms > SLOW) {
      if (this.trial) this.patience *= 2;
      this.trial = false;
      this.good = 0;
      if (this.rest-- > 0 || this.step === this.levels.length - 1) return;
      this.before = ms;
      this.step++;
      return;
    }
    this.trial = false;
    if (ms > QUICK) this.good = 0;
    else if (this.step && ++this.good >= this.patience) {
      this.good = 0;
      this.step--;
      this.trial = true;
    }
  }
}
