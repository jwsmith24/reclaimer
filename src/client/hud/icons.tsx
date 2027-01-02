// Every picture in the HUD, drawn to one look: a 24 by 24 box, worn colors in two or
// three tones, and a dark edge so that it reads on any panel.
import type { ReactNode } from 'react';

const INK = '#1d140c';
const draw = (body: ReactNode) =>
  function Icon() {
    return (
      <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden strokeLinejoin="round" strokeLinecap="round">
        {body}
      </svg>
    );
  };

// ---------------------------------------------------------------- materials

export const WoodIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M3 8 L15 3.5 Q18 3.6 19 6.4 L7.6 12.6 Z" fill="#6d4a2c" />
    <ellipse cx="5" cy="10.4" rx="2.7" ry="3" fill="#c99c62" />
    <path d="M6 15 L18 9 Q21.6 9.6 22 14 L9.4 21 Z" fill="#7d5633" />
    <ellipse cx="7.6" cy="17.8" rx="3.4" ry="3.8" fill="#d8ad72" />
    <ellipse cx="7.6" cy="17.8" rx="1.6" ry="1.9" fill="none" stroke="#8a6236" />
    <path d="M12.5 14.6 L18.5 11.6 M13.5 17 L19.4 13.8 M9 7.6 L14.6 5.4" stroke="#4a3019" fill="none" />
  </g>,
);
export const HeartwoodIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M2.4 13.6 L15.6 5.4 Q21 6 21.8 11.6 L8.8 20.4 Z" fill="#7a3a1a" />
    <ellipse cx="5.8" cy="17" rx="4.2" ry="4.6" fill="#d9772e" />
    <ellipse cx="5.8" cy="17" rx="2.1" ry="2.4" fill="#ffc05a" stroke="#a34c16" />
    <path d="M11 12.4 L18 8 M12 15 L19.6 10" stroke="#ffb14a" fill="none" />
  </g>,
);
export const HerbIcon = draw(
  <g stroke="#22301f" strokeWidth="0.8">
    <path d="M12 22.5 Q11.4 14 12.6 4" fill="none" stroke="#5f7a4c" strokeWidth="1.6" />
    <path d="M12.6 8 Q12 2.6 15.4 1 Q17 5 12.6 8 Z" fill="#c9dcc4" />
    <path d="M12.2 13 Q17 12.8 20 7.4 Q13.6 6.6 12.2 13 Z" fill="#9dbb95" />
    <path d="M12 11.6 Q7.4 11.6 4.6 6 Q11 5.4 12 11.6 Z" fill="#b4cdac" />
    <path d="M11.8 19 Q17.6 19.4 21 14 Q13.8 12.6 11.8 19 Z" fill="#7f9f78" />
    <path d="M11.7 18 Q6 18 3 12.4 Q10 11.6 11.7 18 Z" fill="#93b28b" />
  </g>,
);
export const PeltIcon = draw(
  <g stroke="#2b2622" strokeWidth="0.9">
    <path d="M11 17 Q9.4 20 12 23 Q14.6 20 13 17 Z" fill="#a3a6ab" />
    <path d="M9.6 7 L4 5.4 L1.8 7.6 L3.4 9.4 L7 10.6 Q6 13.6 6.6 15.6 L3 18.4 L4 21 L6.4 20.6 L9.6 17.8 Q12 18.8 14.4 17.8 L17.6 20.6 L20 21 L21 18.4 L17.4 15.6 Q18 13.6 17 10.6 L20.6 9.4 L22.2 7.6 L20 5.4 L14.4 7 Z" fill="#8b8f95" />
    <path d="M12 8 Q14.8 12.6 12 17.4 Q9.2 12.6 12 8 Z" fill="#5f6369" stroke="none" />
    <path d="M8.4 1 L10.4 2.6 H13.6 L15.6 1 L15.8 5 L13.4 9 L12 10 L10.6 9 L8.2 5 Z" fill="#a3a6ab" />
    <path d="M10.2 5.2 L11 5.8 M13.8 5.2 L13 5.8 M12 8.6 V9.2" stroke="#1d140c" strokeWidth="1.2" fill="none" />
  </g>,
);
export const MeatIcon = draw(
  <g stroke="#2c0f0d" strokeWidth="0.9">
    <path d="M3 13 Q2.6 5.6 10 4 Q18 2.4 21 8.4 Q22.6 13.6 17 15.4 Q13.6 16.4 12 19.4 Q8.4 22 5 18.6 Q3.2 16.4 3 13 Z" fill="#d9c3a4" />
    <path d="M5 13 Q5 7.4 10.6 6 Q17 5 19 9 Q20 12.6 15.8 13.6 Q12.2 14.4 10.4 17.4 Q8.2 19 6.4 17 Q5 15.4 5 13 Z" fill="#9c3a31" />
    <circle cx="14.6" cy="9.4" r="1.9" fill="#ead9bd" />
    <path d="M7.4 12.6 Q8.4 9.6 11 8.6 M8.4 15.4 Q9.4 13.2 11.4 12.2" stroke="#cf7d6c" fill="none" />
  </g>,
);
export const RodIcon = draw(
  <g fill="none" strokeLinecap="round">
    <path d="M3 21.4 L20 3" stroke="#23160c" strokeWidth="3" />
    <path d="M3 21.4 L20 3" stroke="#a9794a" strokeWidth="1.5" />
    <path d="M20 3 Q21.6 9 19.6 14.6" stroke="#e8e4d4" strokeWidth="0.9" />
    <circle cx="19.4" cy="16.6" r="2.1" fill="#c8452e" stroke="#2c0f0d" strokeWidth="0.9" />
    <circle cx="8" cy="18.4" r="2" fill="#6b4a2c" stroke="#23160c" strokeWidth="0.9" />
  </g>,
);
const fish = (body: string, belly: string, line: string, size = 1) =>
  draw(
    <g stroke={line} strokeWidth="0.9" transform={`translate(${12 - 12 * size} ${12 - 12 * size}) scale(${size})`}>
      <path d="M6.6 12 L2 7.6 Q3.4 12 2 16.4 Z" fill={body} />
      <path d="M10.4 8 Q13 4.6 15.6 7.4 Z" fill={body} />
      <path d="M5.6 12 Q10 6.2 16 7 Q21 8 22.4 12 Q21 16 16 17 Q10 17.8 5.6 12 Z" fill={body} />
      <path d="M8.4 13.6 Q14 16.8 21.4 13.6 Q19.6 16 16 16.6 Q11.4 17 8.4 13.6 Z" fill={belly} stroke="none" />
      <path d="M17.4 8.6 Q16 12 17.4 15.4" fill="none" />
      <circle cx="19.6" cy="11" r="0.9" fill={line} stroke="none" />
    </g>,
  );
export const FishIcon = fish('#8f8c5e', '#dccfa6', '#2a2718');
export const MudwhiskerIcon = draw(
  <g stroke="#1e130b" strokeWidth="0.9">
    <path d="M8 12.4 L1.8 7.4 Q3.6 12.4 1.8 17.4 Z" fill="#5b3f2c" />
    <path d="M5 12.4 Q9 8 13.6 6.8 Q20.6 6 21.8 11.4 Q22 17.6 14.6 18 Q9 17.4 5 12.4 Z" fill="#7a553b" />
    <path d="M9.6 15.4 Q14 18 20 16.2 Q17.6 18.4 14.6 18 Q11.6 17.6 9.6 15.4 Z" fill="#c49a78" stroke="none" />
    <path d="M16 15 Q19 13.4 22 14.6" fill="none" strokeWidth="1.3" />
    <path d="M20.6 14.4 Q23.4 16.4 22.4 20.4 M18.4 15 Q20 18.6 17.8 21.8 M21.4 12.4 Q23.8 11 23 7.8" fill="none" stroke="#3d2a1e" strokeWidth="1.1" />
    <circle cx="17.4" cy="9.8" r="1.7" fill="#e8d9a0" />
    <path d="M15.6 9.2 H19.2" strokeWidth="1.2" />
  </g>,
);
export const MudStewIcon = draw(
  <g stroke="#1c130c" strokeWidth="0.9">
    <path d="M2.4 12.4 H21.6 Q20.8 20.4 12 20.6 Q3.2 20.4 2.4 12.4 Z" fill="#7a5a3a" />
    <ellipse cx="12" cy="12.4" rx="9.6" ry="3" fill="#6a4a2a" />
    <path d="M9 12 Q8.6 6.6 12.4 4.6 L15.8 3 L14.8 6.4 L17.4 8 L13.8 8.6 Q12.6 10 13.4 12.6 Z" fill="#7d5940" />
    <circle cx="6.6" cy="12.4" r="1.1" fill="#a3835c" />
    <circle cx="17.2" cy="12.6" r="1.3" fill="#a3835c" />
  </g>,
);
export const MoonfinIcon = fish('#8fdcf5', '#eefcff', '#1d4a66');
export const CinderbackIcon = fish('#3a2420', '#ff8a3a', '#120a08');
export const SearedFishIcon = fish('#7a3416', '#ffb45e', '#240d06');
export const GrilledFishIcon = fish('#9a5a2a', '#d99a56', '#2e160a');
export const SupperIcon = draw(
  <g stroke="#1c2a33" strokeWidth="0.9">
    <path d="M2.4 12.4 H21.6 Q20.8 20.4 12 20.6 Q3.2 20.4 2.4 12.4 Z" fill="#7a5a3a" />
    <ellipse cx="12" cy="12.4" rx="9.6" ry="3" fill="#c98a45" />
    <path d="M6.6 11.8 Q11 8.4 16 11 L18.4 9.6 L18 13.2 L16 12.4 Q11 14.6 6.6 11.8 Z" fill="#a8ecff" />
    <path d="M8.6 7 Q7.4 5.4 8.8 3.8 M13.4 6.6 Q12.2 5 13.6 3.2" stroke="#d6f6ff" fill="none" />
  </g>,
);
export const RoastIcon = draw(
  <g stroke="#23120a" strokeWidth="0.9">
    <path d="M13.6 13.4 L18.4 18.2 Q18 20.4 19.6 21.2 Q21.4 21.6 21.4 19.6 Q23 18.8 21.6 17.4 Q20 16.6 18.8 17.4 L14.6 12.6 Z" fill="#e6dcc4" />
    <path d="M2.6 8.4 Q3.4 2.4 9.6 2.6 Q16.4 3.4 16.6 10 Q16.4 14.6 12.4 15.2 Q8 15.4 5 13.4 Q2.2 11.4 2.6 8.4 Z" fill="#8a4a22" />
    <path d="M4.6 8.4 Q5.4 4.8 9 4.6" stroke="#d08a4a" strokeWidth="1.5" fill="none" />
    <path d="M7.4 12 L11 6.4 M10.6 13.2 L14 7.8" stroke="#4a2410" strokeWidth="1.3" fill="none" />
  </g>,
);
export const SilkIcon = draw(
  <g fill="none" stroke="#d9dde2" strokeWidth="1">
    <path d="M12 1.6 V22.4 M1.6 12 H22.4 M4.6 4.6 L19.4 19.4 M19.4 4.6 L4.6 19.4" stroke="#98a0a8" />
    <path d="M12 8.4 Q13.6 9.6 14.6 9.4 Q14.4 10.6 15.6 12 Q14.4 13.4 14.6 14.6 Q13.4 14.4 12 15.6 Q10.6 14.4 9.4 14.6 Q9.6 13.4 8.4 12 Q9.6 10.6 9.4 9.4 Q10.6 9.6 12 8.4 Z" />
    <path d="M12 3.6 Q15.4 6.2 18 6 Q17.8 8.6 20.4 12 Q17.8 15.4 18 18 Q15.4 17.8 12 20.4 Q8.6 17.8 6 18 Q6.2 15.4 3.6 12 Q6.2 8.6 6 6 Q8.6 6.2 12 3.6 Z" />
  </g>,
);
export const SatchelIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M6 10 Q5.4 2 12 2 Q18.6 2 18 10" fill="none" stroke="#5a3b22" strokeWidth="2" />
    <path d="M3.4 9.4 H20.6 L21.4 19.4 Q21.4 21.6 19 21.6 H5 Q2.6 21.6 2.6 19.4 Z" fill="#7a5230" />
    <path d="M3.4 8.6 H20.6 L20 14.4 Q12 18.4 4 14.4 Z" fill="#96683e" />
    <rect x="10.2" y="13.6" width="3.6" height="4.6" rx="0.8" fill="#c79a45" />
    <path d="M5.6 13.4 Q12 16.4 18.4 13.4" fill="none" stroke="#c9a36a" strokeDasharray="1.4 1.6" />
  </g>,
);

/** The Bottomless Pack: dark blue, with light getting out from under the flap. */
export const PackIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M8.6 5 Q8.6 1.8 12 1.8 Q15.4 1.8 15.4 5" fill="none" stroke="#5a3b22" strokeWidth="1.8" />
    <path d="M4.4 8 H19.6 L20.6 19.4 Q20.6 22 18 22 H6 Q3.4 22 3.4 19.4 Z" fill="#2b3c66" />
    <path d="M4 6.6 H20 L20 9.6 H4 Z" fill="#bfe6ff" stroke="#7fc4f2" />
    <path d="M4.2 4.4 H19.8 L20.2 7.2 L18.6 15 H5.4 L3.8 7.2 Z" fill="#3a5088" />
    <path d="M12 6.8 L12.9 9.3 L15.4 10.2 L12.9 11.1 L12 13.6 L11.1 11.1 L8.6 10.2 L11.1 9.3 Z" fill="#dcb25a" strokeWidth="0.5" />
    <path d="M7 15 V19 M17 15 V19" stroke="#dcb25a" strokeWidth="2" />
  </g>,
);

// ---------------------------------------------------------------- abilities

const steel = '#cfd6dd';
/** Two crossed blades. */
export const StrikeIcon = draw(
  <g stroke={INK} strokeWidth="0.8">
    <path d="M2.4 2.4 L5.6 2.8 L17.2 14.4 L14.8 16.8 L3 5.4 Z" fill={steel} />
    <path d="M21.6 2.4 L18.4 2.8 L6.8 14.4 L9.2 16.8 L21 5.4 Z" fill="#eef1f4" />
    <path d="M4.6 14.4 L9.6 19.4 M19.4 14.4 L14.4 19.4" stroke="#c79a45" strokeWidth="2.2" />
    <path d="M6 18 L3 21 M18 18 L21 21" stroke="#7a5230" strokeWidth="2.6" />
  </g>,
);
/** A leg, cut behind the knee. */
export const HamstringIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M7.4 1.6 H15.4 Q15.8 7 13.8 11 Q14.4 15 12.8 18.6 L18 20 Q19.4 20.8 19 22.4 H8.6 Q9.4 16.4 8.4 12 Q6.6 7 7.4 1.6 Z" fill="#c79b70" />
    <path d="M8.6 17.6 L13 17.6 L12.8 18.6 L18 20 Q19.4 20.8 19 22.4 H8.6 Z" fill="#8a5f3a" />
    <path d="M1.6 15.6 Q10 13.6 21.8 5.6 Q13.4 15 1.6 15.6 Z" fill="#eef1f4" />
    <path d="M9 13.6 L7.6 16.4 M11.6 12.8 L11.4 15" stroke="#b3372b" strokeWidth="1.5" />
  </g>,
);
/** A blade brought down hard enough to split the ground. */
export const HeavySwingIcon = draw(
  <g stroke={INK} strokeWidth="0.8">
    <path d="M2.4 13.4 Q3.4 4 13 2 Q6.8 6 6.6 13 Z" fill="#e07a48" />
    <path d="M20.4 1.8 L22.4 3.8 L14 16.4 L10.8 18 L11.4 14.4 Z" fill={steel} />
    <path d="M16.6 2.6 L21.8 7.8" stroke="#c79a45" strokeWidth="2" />
    <path d="M10.8 18 L7.6 17.4 L8.8 19.6 L4 20.4 L9 21.4 L10.8 23 L12.6 21.4 L18.6 21.6 L14 19.6 L16.6 16.8 L12.8 18 Z" fill="#e8b04a" />
  </g>,
);
/** An arrow through a boot. */
export const PinningShotIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M7 6 H14 V14 L20 16.6 Q21.6 18 21 20.6 H7 Z" fill="#8a5f3a" />
    <path d="M6.4 20.4 H21.4 V22.4 H6.4 Z" fill="#4a3019" />
    <path d="M6.4 5 H14.6 V8 H6.4 Z" fill="#c79b70" />
    <path d="M22 2 L10.6 15.4" stroke={INK} strokeWidth="3" />
    <path d="M22 2 L10.6 15.4" stroke="#c9a36a" strokeWidth="1.6" />
    <path d="M8.4 18 L9 13.4 L12.6 16.4 Z" fill="#eef1f4" />
    <path d="M19.4 2 L22.6 1.4 L22.2 4.6 L19.4 6.2 L18 5 Z" fill="#eef1f4" />
  </g>,
);
/** An arrow, dead center. */
export const FocusedShotIcon = draw(
  <g>
    <circle cx="14.6" cy="9.4" r="7.6" fill="#e8dcc0" stroke={INK} strokeWidth="0.9" />
    <circle cx="14.6" cy="9.4" r="4.9" fill="#b3372b" />
    <circle cx="14.6" cy="9.4" r="2.2" fill="#e8b04a" />
    <path d="M3 21 L14.2 9.8" stroke={INK} strokeWidth="3" />
    <path d="M3 21 L14.2 9.8" stroke="#c9a36a" strokeWidth="1.6" />
    <path d="M2 18.4 L4.6 15.8 L5.4 18.6 L8.2 19.4 L5.6 22 L2.8 21.2 Z" fill="#eef1f4" stroke={INK} strokeWidth="0.8" />
  </g>,
);
/** A roll of linen. */
export const BandageIcon = draw(
  <g stroke="#3b3022" strokeWidth="0.9">
    <path d="M9 4 H17 Q21.4 4.6 21.4 10 Q21.4 15.4 17 16 H9 Z" fill="#d9ccb0" />
    <path d="M9 16 Q12 18.6 9.6 22 L3 21 Q5.6 18 4.6 12 Z" fill="#c7b896" />
    <ellipse cx="8.6" cy="10" rx="4.4" ry="6" fill="#efe5cd" />
    <ellipse cx="8.6" cy="10" rx="2.2" ry="3.2" fill="none" />
    <path d="M13.4 6.4 H18 M14 9 H20 M14 12 H19.6" stroke="#b3a27e" fill="none" />
    <path d="M5.4 18.8 Q6.8 17.4 6.2 15.6" stroke="#a83a2c" strokeWidth="2" fill="none" />
  </g>,
);
const mushrooms = (cap: string, dark: string, spots: string, stalk: string) =>
  draw(
    <g stroke={INK} strokeWidth="0.9">
      <path d="M16.4 13 Q17.6 18 16.6 21.6 H19.8 Q19.4 17 19.2 13 Z" fill={stalk} />
      <path d="M12.6 14.4 Q13.4 8.8 17.8 8.8 Q22 8.8 22.8 14.4 Q17.6 16 12.6 14.4 Z" fill={dark} />
      <path d="M7.4 11 Q8.8 17 7 22 H12.2 Q11 17 11.6 11 Z" fill={stalk} />
      <path d="M1.4 12.4 Q2.4 3 9.6 3 Q16.8 3 17.6 12.4 Q9.4 15 1.4 12.4 Z" fill={cap} />
      <g fill={spots} stroke="none">
        <circle cx="6.2" cy="8.2" r="1.4" />
        <circle cx="10.8" cy="6" r="1.2" />
        <circle cx="13.4" cy="10" r="1.3" />
        <circle cx="9.2" cy="11.2" r="1" />
      </g>
    </g>,
  );
export const RedcapIcon = mushrooms('#c23a28', '#8f2a1e', '#f3e6cf', '#d8c9a8');
export const GlowcapIcon = mushrooms('#2fbf9f', '#1f8772', '#c8fff0', '#5f9488');
/** A corked bottle of something. */
const bottle = (fill: string, light: string) =>
  draw(
    <g stroke={INK} strokeWidth="0.9">
      <path d="M9.6 6 H14.4 V10 Q19.4 12 19.4 17 Q19.4 22 12 22 Q4.6 22 4.6 17 Q4.6 12 9.6 10 Z" fill="#b9c4c2" />
      <path d="M6 15 H18 Q19 21 12 21 Q5 21 6 15 Z" fill={fill} stroke="none" />
      <path d="M8 17 Q8.4 19 10 19.6" stroke={light} strokeWidth="1.3" fill="none" />
      <rect x="9.9" y="2" width="4.2" height="4.4" rx="0.8" fill="#9a6b42" />
    </g>,
  );
/** Its throat open, and always thirsty. */
export const RopeIcon = draw(
  <g fill="none" stroke="#d9dde2" strokeWidth="2.2">
    <ellipse cx="12" cy="9" rx="8.4" ry="4" />
    <ellipse cx="12" cy="12.4" rx="8.4" ry="4" />
    <ellipse cx="12" cy="15.8" rx="8.4" ry="4" />
    <path d="M12 8.6 L18.6 21.6" stroke="#aab2ba" />
  </g>,
);
export const HookIcon = draw(
  <g fill="none" strokeLinecap="round">
    <path d="M12 12.6 Q9 6 12.4 1.8" stroke="#d9dde2" strokeWidth="1.6" />
    <path d="M12 12 V20.6 M12 20.6 Q4.6 20 4.4 12.8 L7 15 M12 20.6 Q19.4 20 19.6 12.8 L17 15" stroke="#23160c" strokeWidth="4" />
    <path d="M12 12 V20.6 M12 20.6 Q4.6 20 4.4 12.8 L7 15 M12 20.6 Q19.4 20 19.6 12.8 L17 15" stroke="#5d74a8" strokeWidth="2.2" />
  </g>,
);
/** A turned wooden case, corded shut, with its fuse burning. */
export const ChargeIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M5.4 12.4 L13.2 7.6 L18.4 16 L10.6 20.800 Z" fill="#9a6a3a" />
    <path d="M13.2 7.6 Q17.600 7.400 19.200 10 Q20.400 13 18.4 16 Z" fill="#6e4826" />
    <path d="M7.800 10.900 L13 19.300 M10.800 9.100 L16 17.500" stroke="#cbb890" strokeWidth="1.500" />
    <path d="M17.600 10.800 Q19 7 16.400 5.200" stroke="#cbb890" strokeWidth="1.300" fill="none" />
    <circle cx="16" cy="4.200" r="1.900" fill="#ffb040" stroke="none" />
  </g>,
);
/** A sack of it, open at the top. */
export const PowderIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M7.400 8 Q3.200 13 4.400 18.400 Q5 21.400 12 21.400 Q19 21.400 19.600 18.400 Q20.800 13 16.600 8 Z" fill="#a08a62" />
    <path d="M6.600 7.400 Q12 3.400 17.400 7.400 Q12 10.600 6.600 7.400 Z" fill="#1c1c20" />
    <path d="M7.400 9.600 Q12 12.200 16.600 9.600" stroke="#6b4a2c" strokeWidth="1.500" fill="none" />
  </g>,
);
export const FlaskIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M7.8 2.4 Q12 4 16.2 2.4 Q14.4 4.6 14.2 8.6 Q21.4 12 21.4 17 Q21.2 21.6 12 21.6 Q2.8 21.6 2.6 17 Q2.6 12 9.8 8.6 Q9.6 4.6 7.8 2.4 Z" fill="#b9c4c2" />
    <path d="M3.8 15 Q8 13 12 15 T20.2 15 Q21.4 20.6 12 20.6 Q2.6 20.6 3.8 15 Z" fill="#4f9a6c" stroke="none" />
    <circle cx="8.6" cy="17.6" r="1.1" fill="#bff0cf" stroke="none" />
    <circle cx="13.4" cy="18.6" r="0.8" fill="#bff0cf" stroke="none" />
    <path d="M9.4 9 Q12 10.4 14.6 9" stroke="#8a5a30" strokeWidth="2" fill="none" />
  </g>,
);
export const StopperIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M7 11 H17 L15.4 21.4 H8.6 Z" fill="#4d6296" />
    <path d="M4.6 7.4 Q12 4 19.4 7.4 V11.4 Q12 13.6 4.6 11.4 Z" fill="#6f86bd" />
    <circle cx="12" cy="4" r="2.4" fill="none" stroke="#6f86bd" strokeWidth="1.8" />
  </g>,
);
export const HealthPotionIcon = bottle('#c0392b', '#ff9d8c');
export const EnergyPotionIcon = bottle('#e0b02c', '#fff0a8');
export const BootIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M6.6 2 H14.4 L14 11.6 Q15.4 14 20 14.8 Q22.4 15.8 22 18.6 H6 Q7.2 10 6.6 2 Z" fill="#b07a4a" />
    <path d="M6 18.6 H22 V21 H12.6 L11.8 20 H10.4 V21.4 H6 Z" fill="#6a4526" />
    <path d="M6.3 2 H14.7 V5 H6.4 Z" fill="#d3a672" />
    <path d="M10.4 8 L14 8.6 M10.4 10.6 L14 11.2 M12 13.6 L15 12.8" stroke="#f0d6a8" fill="none" />
    <path d="M1.6 8 H4 M1 12 H4 M1.6 16 H3.6" stroke="#e8dcc4" strokeWidth="1.3" />
  </g>,
);
export const FistIcon = draw(
  <g stroke="#3a2415" strokeWidth="0.9" fill="#c99a72">
    <path d="M6 10 H18.4 Q20 13 18.4 16.4 L16.6 19 V22.4 H8 V19 Q4.6 15.4 6 10 Z" />
    <rect x="5.4" y="5.6" width="3.6" height="7" rx="1.7" />
    <rect x="8.8" y="4.6" width="3.6" height="8" rx="1.7" />
    <rect x="12.2" y="5" width="3.6" height="7.6" rx="1.7" />
    <rect x="15.5" y="6.2" width="3.4" height="6.6" rx="1.6" />
    <path d="M5.4 12.4 Q9 10.8 13 13 Q14 15 11.6 15.4 L7.6 15 Q5 15 5.4 12.4 Z" fill="#d8ac86" />
    <rect x="7.6" y="19.4" width="9.4" height="3" fill="#6b4a2b" />
  </g>,
);

// ---------------------------------------------------------------- moving

const body = '#d9c7a3';
/** A figure striding, and the same one at a run. */
export const WalkIcon = draw(
  <g fill="none" stroke={body} strokeWidth="2.3">
    <circle cx="12.6" cy="3.6" r="1.6" fill={body} stroke={body} strokeWidth="1" />
    <path d="M12.2 7.6 L11.8 13.4 L15 17 L15.6 22 M11.8 13.4 L10 17.6 L7.6 21.8 M12.2 8 L8.8 10.4 L8.4 13.6 M12.4 8 L14.8 11 L17 12.4" />
  </g>,
);
const running = <path d="M14 7.4 L11 13 L14.8 15.6 L13.6 21 M11 13 L9.4 16.6 L4.4 17.6 M14 7.6 L9.6 7.6 L7.6 10.6 M14 8 L16.6 11 L20 10" />;
export const RunIcon = draw(
  <g fill="none" stroke={body} strokeWidth="2.3">
    <circle cx="16" cy="3.6" r="1.6" fill={body} stroke={body} strokeWidth="1" />
    {running}
  </g>,
);
export const SprintIcon = draw(
  <g fill="none" stroke="#f0c869" strokeWidth="2.3">
    <circle cx="18" cy="3.6" r="1.6" fill="#f0c869" stroke="#f0c869" strokeWidth="1" />
    <g transform="translate(2 0)">{running}</g>
    <path d="M1.4 5.4 H6 M1 9.4 H4.6 M1.4 13.4 H7" stroke="#a88444" strokeWidth="1.3" />
  </g>,
);
/** A straw butt with an arrow in it. */
export const TargetIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <circle cx="11" cy="13" r="9.4" fill="#d3b57e" />
    <circle cx="11" cy="13" r="6.2" fill="#a83a2c" />
    <circle cx="11" cy="13" r="3" fill="#ead9b4" />
    <path d="M11 13 L20 4" stroke="#5a3b22" strokeWidth="1.8" />
    <path d="M17.6 6.4 L18.2 2.6 L21 1 L21 3 L23 3 L21.4 5.8 Z" fill="#e8e2d0" />
  </g>,
);

// ---------------------------------------------------------------- things to use

export const ChestIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M2.6 11 Q2.6 4.4 7 4.4 H17 Q21.4 4.4 21.4 11 Z" fill="#8a5c34" />
    <rect x="2.6" y="11" width="18.8" height="9.6" fill="#6f4828" />
    <path d="M6.4 4.6 V20.6 M17.6 4.6 V20.6 M2.6 11 H21.4" stroke="#8d949c" strokeWidth="1.9" fill="none" />
    <rect x="10" y="9.4" width="4" height="5" rx="0.8" fill="#c79a45" />
    <path d="M12 11.4 V12.8" stroke={INK} strokeWidth="1.2" />
  </g>,
);
export const FlameIcon = draw(
  <g stroke="#4a1c0c" strokeWidth="0.8">
    <path d="M12 1.6 Q12.6 5.6 16 8.6 Q19.6 12 18.4 16 Q17 20 12 20 Q7 20 5.6 16 Q4.8 12.6 7.6 9.6 Q8.4 11.4 9.6 11.6 Q8.8 6 12 1.6 Z" fill="#d9602a" />
    <path d="M12.4 9 Q12.8 11.6 14.6 13.4 Q16 15.6 14.6 17.6 Q13.4 19 12 19 Q9.4 18.8 9 16.4 Q9 14.6 10.4 13.6 Q12.2 12 12.4 9 Z" fill="#f5b845" stroke="none" />
    <path d="M3 22.4 L20.6 18.4 M3.4 18.4 L21 22.4" stroke="#5a3b22" strokeWidth="2.2" />
  </g>,
);
export const DoorIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M3 22.4 V10.4 Q3 1.6 12 1.6 Q21 1.6 21 10.4 V22.4 Z" fill="#77756f" />
    <path d="M6 22.4 V11 Q6 4.6 12 4.6 Q18 4.6 18 11 V22.4 Z" fill="#6a4729" />
    <path d="M10 5 V22 M14 5 V22" stroke="#432a15" fill="none" />
    <path d="M6 10.6 H11 M6 17.6 H11" stroke="#9aa1a8" strokeWidth="1.6" />
    <circle cx="15.8" cy="14.4" r="1.1" fill="#c79a45" />
  </g>,
);
const pickaxe = (head: string) =>
  draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M4 21.8 L2.4 20.2 L15.2 7 L17 8.8 Z" fill="#8a5a32" />
    <path d="M7.6 2.4 Q16.4 2 21.6 16.4 Q18.4 12 15.4 9.8 L14.2 8.6 Q12 5.4 7.6 2.4 Z" fill={head} />
    <rect x="13.4" y="5.4" width="5" height="4.6" rx="0.8" transform="rotate(45 15.9 7.7)" fill="#77808a" />
  </g>,
  );
export const PickaxeIcon = pickaxe(steel);
export const OldPickaxeIcon = pickaxe('#99948a');
export const DarkPickaxeIcon = pickaxe('#4d6296');
/** A hammer over an anvil. */
/** A hide stretched on its frame. */
export const PurseIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M8.6 7.6 Q2.4 12 3 17.4 Q4 21.8 11 21.8 Q18.6 21.8 19 17 Q19 11.8 13.8 7.6 Z" fill="#8a5c34" />
    <path d="M7 2.6 L9.2 4 L11.2 2.2 L13.2 4 L15.6 2.6 L13.8 7.6 H8.6 Z" fill="#a37243" />
    <path d="M8 7.6 H14.6" stroke="#c9a36a" strokeWidth="1.7" />
    <circle cx="18.4" cy="19" r="3.4" fill="#d9a94e" />
    <circle cx="14.4" cy="20.4" r="2.6" fill="#e8c069" />
    <path d="M18.4 17.4 V20.6" stroke="#8a6420" />
  </g>,
);
export const LockIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M7 11 V7.6 Q7 2.6 12 2.6 Q17 2.6 17 7.6 V11" fill="none" stroke="#8d949c" strokeWidth="2.4" />
    <path d="M4 10.4 H20 V18.6 Q20 21.8 12 21.8 Q4 21.8 4 18.6 Z" fill="#77604a" />
    <circle cx="12" cy="14.8" r="1.8" fill={INK} />
    <path d="M12 15 V18.4" stroke={INK} strokeWidth="1.7" />
    <path d="M5.4 12 H18.6" stroke="#a98a68" fill="none" />
  </g>,
);
export const MapIcon = draw(
  <g stroke="#3b2c18" strokeWidth="0.9">
    <path d="M2 5 L8.6 3 L15.4 5.6 L22 3.4 V19 L15.4 21.4 L8.6 18.8 L2 20.8 Z" fill="#dcc89c" />
    <path d="M8.6 3 L15.4 5.6 V21.4 L8.6 18.8 Z" fill="#c2a970" />
    <path d="M4.4 16.4 L7 13.4 L10.6 14.4 L13.4 10.4 L16.4 11" stroke="#7a4a2a" strokeDasharray="1.8 1.8" strokeWidth="1.2" fill="none" />
    <path d="M17 7 L20 10 M20 7 L17 10" stroke="#a83a2c" strokeWidth="1.7" />
  </g>,
);
export const CogIcon = draw(
  <path
    d="M10.4 2 H13.6 L14.2 4.8 L16.4 5.8 L18.8 4.2 L21 6.4 L19.4 8.8 L20 11 L22.6 11.4 V14 L19.8 14.6 L18.8 16.8 L20.4 19 L18.2 21.2 L15.8 19.8 L13.6 20.6 L13 23 H10.8 L10 20.4 L7.8 19.6 L5.6 21 L3.4 18.8 L4.8 16.6 L4 14.4 L1.4 13.8 V10.8 L4 10.4 L5 8.2 L3.4 6 L5.8 3.8 L7.8 5.4 L9.8 4.6 Z M12 8.8 A3.6 3.6 0 1 0 12 16 A3.6 3.6 0 1 0 12 8.8 Z"
    fill="#b9a27a"
    fillRule="evenodd"
    stroke={INK}
    strokeWidth="0.8"
  />,
);

// ---------------------------------------------------------------- gear and keys

/** A lump of rock with copper flecks, matching the ore nodes in the world. */
export function OreIcon() {
  return (
    <svg className="ore-icon" viewBox="0 0 24 24" aria-label="Iron ore">
      <polygon points="4,17 3,11 7,5 14,3 20,7 21,14 17,20 9,21" fill="#7a7570" stroke="#3a3632" strokeWidth="1" />
      <polygon points="7,5 14,3 20,7 13,9" fill="#8f8a84" />
      <polygon points="9,12 12,10 13,13 10,15" fill="#4a5058" />
      <polygon points="15,13 18,12 17,16" fill="#c3ccd6" />
      <polygon points="6,14 8,13 8,16" fill="#7a4a34" />
      <polygon points="12,5 14,6 12,7" fill="#aab4bf" />
    </svg>
  );
}

export function EmberIcon() {
  return (
    <svg className="ore-icon" viewBox="0 0 24 24" aria-label="Ember ore">
      <polygon points="4,17 3,11 7,5 14,3 20,7 21,14 17,20 9,21" fill="#2a1d1a" stroke="#130b09" strokeWidth="1" />
      <polygon points="7,5 14,3 20,7 13,9" fill="#46302a" />
      <path d="M5 13 L9 11 L12 14 L16 11 L20 13 M12 14 L11 19 M9 11 L10 7" fill="none" stroke="#e8641e" strokeWidth="1.7" strokeLinejoin="round" />
      <polygon points="11,13 13,13 12,15.5" fill="#ffc266" />
    </svg>
  );
}

/** A dark cloak with its hem alight. */
export function CloakIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M9 3 Q12 5 15 3 L18 7 L21 20 L18 21.5 L15 20 L12 22 L9 20 L6 21.5 L3 20 L6 7 Z" fill="#3a2422" stroke="#160c0b" strokeWidth="1" />
      <path d="M10 7 L8 19 M14 7 L16 19" fill="none" stroke="#5c3a34" strokeWidth="1" />
      <path d="M3.4 19.6 L6 21 L9 19.5 L12 21.5 L15 19.5 L18 21 L20.6 19.6" fill="none" stroke="#ff8a2e" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="12" cy="4.6" r="1.3" fill="#ffc266" />
    </svg>
  );
}

/** A lump of something like coal, split by a fire that won't go out. */
export function HeartIcon() {
  return (
    <svg className="ore-icon" viewBox="0 0 24 24" aria-hidden>
      <polygon points="8,21 3.5,16 3,9 7.5,3.5 14,2.5 20,6.5 21.5,13.5 18,20 12.5,22" fill="#2b1c1a" stroke="#120908" strokeWidth="1" />
      <polygon points="7.5,3.5 14,2.5 20,6.5 13,8.5" fill="#4a322c" />
      <path d="M7 5 L10.5 10 L7.5 13.5 L10.5 20.5 M10.5 10 L15.5 12 L20.5 9.5 M15.5 12 L15 20.5 M7.5 13.5 L3.5 13" fill="none" stroke="#ff6a1c" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M8.6 7.3 L10.5 10 L7.5 13.5 L9.3 17.7 M10.5 10 L15.5 12 L18 10.8 M15.5 12 L15.2 17" fill="none" stroke="#ffe0a0" strokeWidth="0.9" strokeLinejoin="round" />
    </svg>
  );
}

export function DarkIronIcon() {
  return (
    <svg className="ore-icon" viewBox="0 0 24 24" aria-label="Dark iron">
      <polygon points="4,17 3,11 7,5 14,3 20,7 21,14 17,20 9,21" fill="#2c3348" stroke="#12151f" strokeWidth="1" />
      <polygon points="7,5 14,3 20,7 13,9" fill="#434d6b" />
      <polygon points="9,12 12,10 13,13 10,15" fill="#7fb0ff" />
      <polygon points="15,13 18,12 17,16" fill="#a9cbff" />
      <polygon points="6,14 8,13 8,16" fill="#5d7fc4" />
      <polygon points="12,5 14,6 12,7" fill="#8fb8ff" />
    </svg>
  );
}

/** A gold disc with a blue stone, on its chain. */
export function WaystoneIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 2 Q6 10 12 11.5 Q18 10 20 2" fill="none" stroke="#c79a45" strokeWidth="1.4" />
      <circle cx="12" cy="16" r="6.2" fill="#c79a45" stroke="#6b4c1a" strokeWidth="1" />
      <ellipse cx="12" cy="16" rx="3" ry="3.7" fill="#4fc6e6" stroke="#1c4a5a" strokeWidth="0.8" />
      <ellipse cx="11" cy="14.6" rx="0.9" ry="1.2" fill="#dcf8ff" />
    </svg>
  );
}

/** A strung bow with an arrow across it. */
export function BowIcon({ wood = '#8a5a32' }: { wood?: string }) {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M5 2 Q21 3 22 19" fill="none" stroke={wood} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M5 2 L22 19" stroke="#ded8c4" strokeWidth="0.9" />
      <path d="M5 19 L17.5 6.5" stroke="#c9a36a" strokeWidth="1.5" />
      <polygon points="20,4 18.6,8.2 15.8,5.4" fill="#c3ccd6" />
      <path d="M4 17 L4 20 L7 20" fill="none" stroke="#e8e2d0" strokeWidth="1.4" />
    </svg>
  );
}

export function ArrowIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 20 L18 6" stroke="#b98f5a" strokeWidth="1.8" />
      <polygon points="22,2 20,8.4 15.6,4" fill="#c3ccd6" stroke="#5d6875" strokeWidth="0.7" />
      <path d="M2.5 17 L6 13.5 M5 19 L8.5 15.5 M7 21.5 L10.5 18" stroke="#e8e2d0" strokeWidth="1.6" />
    </svg>
  );
}

/** A simple sword glyph tinted per material, so wood and iron read apart at a glance. */
export function SwordIcon({ blade, edge }: { blade: string; edge: string }) {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <polygon points="19,2 22,2 22,5 10,17 7,14" fill={blade} stroke={edge} strokeWidth="0.8" />
      <rect x="4.5" y="13.5" width="7" height="2.2" rx="0.6" transform="rotate(45 8 14.6)" fill="#6b4a2b" />
      <rect x="3" y="17" width="2.4" height="5" rx="0.8" transform="rotate(45 4.2 19.5)" fill="#4a3020" />
    </svg>
  );
}

/** A sleeveless fur jerkin. */
export function JerkinIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M8 3 L5 5 L4 11 L6 12 L6 21 L18 21 L18 12 L20 11 L19 5 L16 3 L14 6 L10 6 Z" fill="#8a8d92" stroke="#4a4038" strokeWidth="1" />
      <path d="M10 6 L12 12 L14 6" fill="none" stroke="#5a4a38" strokeWidth="1" />
      <rect x="6" y="14" width="12" height="1.6" fill="#6b4a2b" />
    </svg>
  );
}

/** Plate cuirass. */
export function PlateIcon({ metal = '#c3ccd6', edge = '#7d8896', glow }: { metal?: string; edge?: string; glow?: string }) {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M7 3 L3 6 L4 11 L6 11 L6 17 L12 21 L18 17 L18 11 L20 11 L21 6 L17 3 L14 5 L10 5 Z" fill={metal} stroke="#3d4550" strokeWidth="1" />
      <path d="M12 5 L12 21 M6 12 Q12 15 18 12" fill="none" stroke={edge} strokeWidth="1" />
      {glow && <path d="M8 7 L10 10 L9 13 L11 17 M16 7 L14 11 L16 14" fill="none" stroke={glow} strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}

export function ShieldIcon({ wood = '#6b4a2b', rim = '#aab4c0', boss = '#dfe6ef', glow }: { wood?: string; rim?: string; boss?: string; glow?: string }) {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="9.5" fill={wood} stroke={rim} strokeWidth="2.4" />
      <path d="M12 3 L12 21 M3 12 L21 12" stroke={rim} strokeWidth="1.6" />
      {glow && <path d="M6 8 L9 9 M15 6 L16 9 M17 15 L15 17 M8 16 L9 18" fill="none" stroke={glow} strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" />}
      <circle cx="12" cy="12" r="3" fill={boss} stroke="#7d8896" strokeWidth="0.8" />
    </svg>
  );
}

export function AxeIcon({ haft = '#8a5a32', head = '#dfe6ef' }: { haft?: string; head?: string }) {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <rect x="11" y="2" width="2.4" height="21" rx="1" transform="rotate(35 12 12)" fill={haft} />
      <path d="M13 3 L20 7 Q22 13 17 16 Q15 12 10 9 Z" fill={head} stroke="#7d8896" strokeWidth="1" />
    </svg>
  );
}

export function HelmetIcon({ metal = '#c3ccd6', band = '#8d98a5', glow }: { metal?: string; band?: string; glow?: string }) {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 14 Q4 4 12 4 Q20 4 20 14 L20 19 L15 19 L15 14 L9 14 L9 19 L4 19 Z" fill={metal} stroke="#3d4550" strokeWidth="1" />
      <rect x="11" y="4" width="2" height="13" fill={band} />
      <rect x="3.5" y="12" width="17" height="2.2" fill={band} />
      {glow && <path d="M7 7 L8.5 9.5 M16 6.5 L15 9.5 L17 11 M6 15 L7 17.5 M17 15 L18 17.5" fill="none" stroke={glow} strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}

/** A bent belt buckle, green and brown with age. */
export function BuckleIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M5 6 L18 4.5 L20 17.5 L6.5 19.5 Z" fill="none" stroke="#8a5a3c" strokeWidth="3.4" strokeLinejoin="round" />
      <path d="M5 6 L18 4.5 M20 17.5 L13 18.5" stroke="#6f8a6c" strokeWidth="1.5" />
      <path d="M5.8 13 L20.5 10.5" stroke="#a9764e" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function KeyIcon() {
  return (
    <svg viewBox="0 0 24 24" className="sword-icon">
      <g fill="none" stroke="#a9834a" strokeWidth="2.6" strokeLinecap="round">
        <circle cx="7.5" cy="7.5" r="4" />
        <path d="M10.5 10.5 L20 20 M16.5 16.5 L19 14 M19.5 19.5 L22 17" />
      </g>
    </svg>
  );
}

export function DrawnIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <polygon points="19.5,1.5 22.5,1.5 22.5,4.5 10,17 7,14" fill="#dfe5eb" stroke="#59636d" strokeWidth="0.8" />
      <rect x="3.9" y="14.4" width="9" height="2" rx="0.6" transform="rotate(45 8.4 15.4)" fill="#d9a94e" />
      <rect x="4.2" y="16.6" width="2.2" height="5.2" rx="0.8" transform="rotate(45 5.3 19.2)" fill="#a8743f" />
    </svg>
  );
}

export function ScabbardIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <polygon points="15,5.6 18.4,9 7.2,20.2 2.8,21.2 3.8,16.8" fill="#8a5a34" stroke="#2e1c10" strokeWidth="0.8" />
      <polygon points="15,5.6 18.4,9 16.6,10.8 13.2,7.4" fill="#b08a4a" />
      <rect x="14" y="5.6" width="7" height="1.8" rx="0.6" transform="rotate(45 17.5 6.5)" fill="#c9cdd2" />
      <rect x="18.9" y="1.6" width="2" height="4.6" rx="0.8" transform="rotate(45 19.9 3.9)" fill="#8a5a34" />
    </svg>
  );
}
export const HammerIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M10.6 9.4 L13.6 9.4 L14 22 L10.2 22 Z" fill="#7d5633" />
    <path d="M4 3.4 L17 3.4 Q20.6 4 21.4 7.4 L17 8.2 L17 9.8 L4 9.8 Z" fill="#9aa0a6" />
    <path d="M5.4 5 L16 5" stroke="#d3d8dc" fill="none" />
  </g>,
);

export const CloverIcon = draw(
  <g stroke={INK} strokeWidth="0.9">
    <path d="M12 13 Q12.4 18 15.4 21.4" fill="none" stroke="#3f6a2c" strokeWidth="1.8" />
    <path d="M12 12 C6 13 3 9.6 5.4 7.6 C7 6.2 9 7.6 12 12 Z" fill="#5f9a3e" />
    <path d="M12 12 C18 13 21 9.6 18.6 7.6 C17 6.2 15 7.6 12 12 Z" fill="#6fae48" />
    <path d="M12 12 C8.6 7 9.4 3 12 4.6 C14.6 3 15.4 7 12 12 Z" fill="#86c45a" />
    <path d="M12 12 C9 13 7.4 18 10 17.6 C12 17.4 12.4 15 12 12 Z" fill="#4f8434" />
  </g>,
);

export function LensIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="7.5" fill="#c9a45a" opacity="0.45" />
      <circle cx="12" cy="12" r="7.5" fill="none" stroke="#a9834a" strokeWidth="2.6" />
      <path d="M8.5 11 A4.5 4.5 0 0 1 12 7.8" fill="none" stroke="#fff2cf" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M19 9.5 L22 8.6 M19 14.5 L22 15.4" stroke="#a9834a" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}



/** The same lantern before there is anything in it. */
export function LanternFrameIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M8.5 6 A3.5 3.5 0 0 1 15.5 6" fill="none" stroke="#8d8577" strokeWidth="1.7" />
      <path d="M8 7.5 H16 M7 19.5 H17 M8.5 7.5 L7.8 19 M15.5 7.5 L16.2 19 M12 7.5 V19" fill="none" stroke="#9aa0a6" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function LanternIcon() {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M8.5 6 A3.5 3.5 0 0 1 15.5 6" fill="none" stroke="#8d8577" strokeWidth="1.7" />
      <path d="M7 6.5 H17 L16 9 H8 Z M6.5 19 H17.5 V21.5 H6.5 Z" fill="#6f675b" />
      <rect x="8" y="9" width="8" height="10" fill="#ffb845" opacity="0.5" />
      <path d="M12 10.5 C14.6 13.4 14.2 17 12 17 C9.8 17 9.4 13.4 12 10.5" fill="#ffe9a8" />
      <path d="M8 9 V19 M16 9 V19" stroke="#6f675b" strokeWidth="1.6" />
    </svg>
  );
}

/** A cast bar, end on. */
export function IngotIcon({ top, side, end }: { top: string; side: string; end: string }) {
  return (
    <svg className="ore-icon" viewBox="0 0 24 24" aria-hidden>
      <polygon points="3,13 9,6 21,9 16,16" fill={top} stroke="#15171c" strokeWidth="0.9" strokeLinejoin="round" />
      <polygon points="3,13 16,16 17,20 2,17" fill={side} stroke="#15171c" strokeWidth="0.9" strokeLinejoin="round" />
      <polygon points="16,16 21,9 22.5,13 17,20" fill={end} stroke="#15171c" strokeWidth="0.9" strokeLinejoin="round" />
    </svg>
  );
}

/** Turned wood, for a blade or an axe to go on. */
export function HandleIcon({ wood, light }: { wood: string; light: string }) {
  return (
    <svg className="sword-icon" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 18 L17 5 Q20 3 21 5 Q21 7 19 8 L7 21 Q5 22 4 21 Q3 20 4 18 Z" fill={wood} stroke="#2e1d10" strokeWidth="1" />
      <path d="M6 18.5 L18.5 6" stroke={light} strokeWidth="1.1" />
    </svg>
  );
}
