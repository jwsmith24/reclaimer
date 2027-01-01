import { useEffect, useRef } from 'react';
import { heading, yawTo } from '../../core/world';
import { bearingTo, goalOf } from '../chart';
import { controller } from '../controller';
import { gameStore } from '../store';

/** Pixels per degree, and how much of the horizon the strip shows. */
const SCALE = 2.2;
const WIDTH = 330;
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** How far from the middle the mark for where to go may get. Further round than that it waits at the side you should turn to. */
const EDGE = WIDTH * 0.3;

/** Three turns of the horizon side by side, so sliding it never runs out. */
const MARKS = Array.from({ length: 72 }, (_, i) => ({ at: (i - 24) * 15, label: i % 3 ? null : POINTS[(i / 3) % 8] }));

/** A strip along the top of the screen showing which way you are looking. */
export function Compass() {
  const strip = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let last = NaN;
    let goal = null as ReturnType<typeof goalOf>;
    const look = () => {
      const s = gameStore.get();
      goal = s && goalOf(s);
    };
    look();
    const stop = gameStore.subscribe(look);
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const deg = heading(controller.camYaw);
      if (mark.current) {
        const to = goal && bearingTo(goal, controller.pos);
        mark.current.hidden = !to;
        if (to) {
          const off = ((heading(yawTo(controller.pos, to)) - deg + 540) % 360) - 180;
          const x = Math.max(-EDGE, Math.min(EDGE, off * SCALE));
          mark.current.style.transform = `translateX(${(WIDTH / 2 + x).toFixed(1)}px) translateX(-50%)`;
          mark.current.classList.toggle('aside', Math.abs(off * SCALE) > EDGE);
        }
      }
      if (Math.abs(deg - last) < 0.05) return;
      last = deg;
      if (strip.current) strip.current.style.transform = `translateX(${(WIDTH / 2 - deg * SCALE).toFixed(1)}px)`;
      box.current?.setAttribute('aria-label', `Facing ${POINTS[Math.round(deg / 45) % 8]}`);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      stop();
    };
  }, []);
  return (
    <div className="compass" ref={box} role="img" style={{ width: WIDTH }}>
      <div className="compass-strip" ref={strip}>
        {MARKS.map(({ at, label }) => (
          <span key={at} className={label ? (label.length === 1 ? `point ${label}` : 'point minor') : 'tick'} style={{ left: at * SCALE }}>
            {label}
          </span>
        ))}
      </div>
      <div className="compass-goal" ref={mark} hidden>
        ◆
      </div>
      <div className="compass-needle" />
    </div>
  );
}
