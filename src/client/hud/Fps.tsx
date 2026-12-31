import { useEffect, useRef } from 'react';
import { useUi } from '../store';

/** Frames in each reading: about a second and a half of them. */
const FRAMES = 90;
/** A frame that took longer than this (ms) missed its turn on a 60 Hz screen. */
const LATE = 25;

/** How smoothly it is running, in the corner. For ?fps on the end of the address, or from the debug panel. */
export function Fps() {
  const on = useUi((u) => u.fpsShown);
  return on ? <Counter /> : null;
}

function Counter() {
  const rate = useRef<HTMLSpanElement>(null);
  const worst = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let took: number[] = [];
    let last = 0;
    let next = 0;
    const frame = (t: number) => {
      next = requestAnimationFrame(frame);
      if (last) took.push(t - last);
      last = t;
      if (took.length < FRAMES) return;
      const mean = took.reduce((sum, ms) => sum + ms, 0) / took.length;
      rate.current!.textContent = `${Math.round(1000 / mean)} fps, ${took.filter((ms) => ms > LATE).length} late`;
      worst.current!.textContent = `worst ${Math.round(Math.max(...took))} ms`;
      took = [];
    };
    // No frames are drawn while the page is out of sight, and that is not the game being slow.
    const away = () => {
      took = [];
      last = 0;
    };
    next = requestAnimationFrame(frame);
    document.addEventListener('visibilitychange', away);
    return () => {
      cancelAnimationFrame(next);
      document.removeEventListener('visibilitychange', away);
    };
  }, []);
  return (
    <div className="fps">
      <span ref={rate}>… fps</span>
      <span ref={worst} />
    </div>
  );
}
