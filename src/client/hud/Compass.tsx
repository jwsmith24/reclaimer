import { useEffect, useRef } from 'react';
import { heading, yawTo } from '../../core/world';
import type { Vec2 } from '../../core/types';
import { bearingTo, goalOf } from '../chart';
import { controller } from '../controller';
import { gameStore, localPlayer, world } from '../store';

/** Pixels per degree, and how much of the horizon the strip shows. */
const SCALE = 2.2;
const WIDTH = 330;
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** How far from the middle the mark for where to go may get. Further round than that it waits at the side you should turn to. */
const EDGE = WIDTH * 0.3;
/** Home waits a little nearer the middle, so that the two are never in one place there. */
const HOME_EDGE = WIDTH * 0.22;
const HOME = world.zone.town.wake;

/** Slides a mark to where `to` is on the strip, or to the side it is off to. Hidden without anywhere to point. */
function point(mark: HTMLElement | null, to: Vec2 | null, deg: number, edge: number) {
  if (!mark) return;
  mark.hidden = !to;
  if (!to) return;
  const off = (((heading(yawTo(controller.pos, to)) - deg + 540) % 360) - 180) * SCALE;
  mark.style.transform = `translateX(${(WIDTH / 2 + Math.max(-edge, Math.min(edge, off))).toFixed(1)}px) translateX(-50%)`;
  mark.classList.toggle('aside', Math.abs(off) > edge);
}

/** Three turns of the horizon side by side, so sliding it never runs out. */
const MARKS = Array.from({ length: 72 }, (_, i) => ({ at: (i - 24) * 15, label: i % 3 ? null : POINTS[(i / 3) % 8] }));

/** A strip along the top of the screen showing which way you are looking. */
export function Compass() {
  const strip = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const home = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let last = NaN;
    let out = false;
    let goal = null as ReturnType<typeof goalOf>;
    const look = () => {
      const s = gameStore.get();
      goal = s && goalOf(s);
      const p = s && localPlayer(s);
      // Not while there is none, or you are in it, or somewhere that only a door or the gate leads back from.
      out = !!p && s.flags.campUp && !world.inside(p.pos) && world.zoneAt(p.pos) === 'thornwood' && !world.inCamp(p.pos);
    };
    look();
    const stop = gameStore.subscribe(look);
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const deg = heading(controller.camYaw);
      point(mark.current, goal && bearingTo(goal, controller.pos), deg, EDGE);
      point(home.current, out ? HOME : null, deg, HOME_EDGE);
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
      <div className="compass-home" ref={home} hidden>
        <svg viewBox="0 0 20 20" width="17" height="17">
          <path d="M10 2.2 1.6 9.6h2.5v7.6h4.2v-5h3.4v5h4.2V9.6h2.5z" fill="currentColor" />
        </svg>
      </div>
      <div className="compass-goal" ref={mark} hidden>
        ◆
      </div>
      <div className="compass-needle" />
    </div>
  );
}
