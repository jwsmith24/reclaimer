import { setUi } from '../store';
import { EDGE, PICTURES, type PictureId, TALL, WIDE } from '../scrap';

/** Something a goblin drew, held up to look at. A click anywhere puts it away. */
export function Scrap({ of }: { of: PictureId }) {
  const { name, strokes, dark, torn } = PICTURES[of];
  return (
    <div className="scrap" role="dialog" aria-label={name} onPointerDown={(e) => e.stopPropagation()} onClick={() => setUi({ panel: null })}>
      <svg viewBox={`0 0 ${WIDE} ${TALL}`} role="img" aria-label="A charcoal drawing">
        <defs>
          {/* Charcoal doesn't keep to a clean line, nor hide to one color. */}
          <filter id="scrap-rough" x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="3" seed="4" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="5" />
          </filter>
          <filter id="scrap-hide" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.013 0.02" numOctaves="5" seed="9" />
            <feColorMatrix values="0 0 0 0 0.24  0 0 0 0 0.13  0 0 0 0 0.05  1.5 0 0 0 -0.42" />
            <feComposite in2="SourceGraphic" operator="in" />
          </filter>
          <clipPath id="scrap-edge">
            <path d={EDGE} />
          </clipPath>
          <mask id="scrap-torn">
            <rect width={WIDE} height={TALL} fill="#fff" />
            <path d={torn} fill="#000" />
          </mask>
          <radialGradient id="scrap-worn" cx="50%" cy="45%" r="70%">
            <stop offset="0.5" stopColor="#3a2410" stopOpacity="0" />
            <stop offset="1" stopColor="#2a1708" stopOpacity="0.6" />
          </radialGradient>
        </defs>
        <g mask="url(#scrap-torn)">
          <g filter="url(#scrap-rough)">
            <path d={EDGE} fill="#c2a577" />
            <path d={EDGE} fill="url(#scrap-worn)" stroke="#5c4023" strokeWidth="2" />
          </g>
          <path d={EDGE} fill="#000" filter="url(#scrap-hide)" />
          <path d="M14 262 L386 250 M204 12 L196 506" stroke="#4a3018" strokeOpacity="0.35" strokeWidth="2" />
          <g clipPath="url(#scrap-edge)">
            <g filter="url(#scrap-rough)" fill="none" stroke="#1d1714" strokeLinecap="round" strokeLinejoin="round">
              {strokes.map(([d, width]) => (
                <path key={d} d={d} strokeWidth={width} strokeOpacity="0.86" />
              ))}
              <path d={dark} strokeWidth="7" strokeOpacity="0.9" />
            </g>
          </g>
        </g>
      </svg>
      <button className="close" aria-label="Close">
        ×
      </button>
    </div>
  );
}
