// Draws the world a little coarser when this machine can't keep up, and finer again when it can.

/** How much of full resolution each step down has, along each side. */
const STEPS = [1, 0.85, 0.7, 0.55];
/** Fewer pixels to a CSS pixel than this and the hero is a smudge. */
const FLOOR = 0.7;
/** How many frames each judgment is made on. */
const FRAMES = 45;
/** Milliseconds a frame: slower than the first is too slow, and quicker than the second leaves room for more. */
const SLOW = 26;
const QUICK = 18.5;
/** How much quicker (as a share) a step down has to make things to be worth it. */
const WORTH = 0.07;
/** How many good judgments in a row it takes to go back up a step. Each time that turns out badly it takes twice as many. */
const PATIENCE = 6;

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
  /** It isn't the pixels that are slow, or the screen itself runs no faster: a phone saving power shows 30 frames a second. */
  private pointless = false;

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
    // The middle one, so that a hitch now and then counts for nothing
    const usual = this.times.sort((a, b) => a - b)[FRAMES >> 1];
    this.times = [];
    this.judge(usual);
  }

  private judge(ms: number) {
    if (this.before !== null) {
      const helped = ms < this.before * (1 - WORTH);
      this.before = null;
      if (!helped) {
        this.step--;
        this.pointless = true;
        return;
      }
    }
    if (ms > SLOW) {
      if (this.trial) this.patience *= 2;
      this.trial = false;
      this.good = 0;
      if (this.pointless || this.step === this.levels.length - 1) return;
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
