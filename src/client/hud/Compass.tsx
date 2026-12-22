import { useEffect, useRef } from 'react';
import { heading } from '../../core/world';
import { controller } from '../controller';

/** Pixels per degree, and how much of the horizon the strip shows. */
const SCALE = 2.2;
const WIDTH = 330;
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** Three turns of the horizon side by side, so sliding it never runs out. */
const MARKS = Array.from({ length: 72 }, (_, i) => ({ at: (i - 24) * 15, label: i % 3 ? null : POINTS[(i / 3) % 8] }));

/** A strip along the top of the screen showing which way you are looking. */
export function Compass() {
  const strip = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let last = NaN;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const deg = heading(controller.camYaw);
      if (Math.abs(deg - last) < 0.05) return;
      last = deg;
      if (strip.current) strip.current.style.transform = `translateX(${(WIDTH / 2 - deg * SCALE).toFixed(1)}px)`;
      box.current?.setAttribute('aria-label', `Facing ${POINTS[Math.round(deg / 45) % 8]}`);
    };
    loop();
    return () => cancelAnimationFrame(raf);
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
      <div className="compass-needle" />
    </div>
  );
}
