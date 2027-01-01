// What one of the goblin scouts drew, in charcoal on a bit of hide. The same lines are on the scrap lying in their camp
// and on the one held up to the screen. There isn't a word on it, and nothing in the game says what it means.

/** Ragged all round, with a bite out of the bottom where the charcoal went through. */
export const EDGE = 'M22 14 L70 20 L118 10 L176 19 L231 11 L290 20 L342 12 L380 24 L374 78 L384 130 L375 196 L386 262 L376 330 L383 398 L374 452 L380 505 L330 498 L300 506 L286 488 L268 504 L214 500 L160 508 L112 499 L60 507 L18 497 L26 440 L15 380 L25 310 L14 240 L24 170 L13 96 Z';

/** One stroke each, and how thick. North is up, as it is on any map, though nobody told the goblin that. */
export const STROKES: [path: string, width: number][] = [
  // The stream, and two tents by a fire beside it
  ['M40 352 Q58 340 72 354 T106 352 T138 362', 3], ['M36 368 Q56 356 72 370 T108 368 T142 378', 3],
  ['M222 462 L244 420 L270 464 M244 420 L246 462', 4], ['M290 470 L310 432 L334 468 M310 432 L309 468', 4],
  ['M272 480 L290 476 M274 475 L289 482 M281 474 Q274 462 281 452 Q290 464 282 474', 3],
  // Three of them, all ears, with their arms full
  ['M188 436 a8 8 0 1 0 .1 0 M180 442 L168 436 M196 442 L208 435 M188 452 L188 474 L180 488 M188 474 L196 487 M188 460 L202 454', 3],
  ['M196 392 a7 7 0 1 0 .1 0 M189 398 L178 392 M203 398 L214 391 M196 406 L197 426 L189 438 M197 426 L205 437 M196 413 L210 406', 3],
  ['M214 344 a7 7 0 1 0 .1 0 M207 350 L197 344 M221 350 L232 343 M214 358 L214 377 L206 389 M214 377 L222 388 M214 365 L228 359', 3],
  // What they are carrying shines
  ['M207 448 l8 0 l0 8 l-8 0 Z M220 444 l5 -5 M221 452 l7 0', 2.5], ['M214 400 l8 4 l-7 5 Z M226 397 l5 -5 M227 405 l7 0', 2.5],
  ['M233 356 a5 5 0 1 0 .1 0 M242 352 l5 -5 M243 361 l7 0', 2.5],
  // Feet, going one way
  ['M224 326 l3 -8 M234 318 l3 -8 M226 304 l2 -8 M236 296 l2 -8 M224 282 l1 -8 M234 274 l1 -8 M220 260 l0 -8 M230 252 l0 -8', 4],
  // The hill, the way in with its props, and pines
  ['M22 214 Q60 150 104 128 Q150 62 206 70 Q262 64 304 122 Q350 146 378 200', 4],
  ['M112 214 L116 158 L168 156 L172 214 M108 158 L176 154 M122 168 L160 206 M128 164 L164 196 M118 184 L146 212', 4],
  ['M44 262 L44 232 M30 250 L44 226 L58 250 M33 238 L44 216 L55 238', 3], ['M344 286 L344 254 M329 274 L344 248 L359 274 M333 260 L344 238 L355 260', 3],
  // The big one, with what hangs round his neck, and the box behind him
  ['M238 118 a22 20 0 1 0 .1 0 M217 130 L186 116 L219 146 M259 130 L290 114 L257 146', 5],
  ['M220 120 L222 98 L231 112 L239 94 L246 112 L256 98 L257 120', 4], ['M229 134 l5 3 M248 134 l-5 3 M228 147 L234 151 L239 146 L244 151 L250 146', 3.5],
  ['M224 158 L208 222 L270 222 L253 158 M218 222 L216 244 M258 222 L261 244 M221 166 L192 190 M256 166 L284 186', 5],
  ['M228 160 Q239 184 250 160 M239 174 L239 198 M239 191 l7 0 M239 198 l7 0 M239 166 a5 5 0 1 0 .1 0', 3],
  ['M292 190 L338 186 L340 220 L294 224 Z M292 203 L339 199 M314 200 l6 0 l0 8 l-6 0 Z', 4],
  // And in the box
  ['M316 158 a10 10 0 1 0 .1 0 M316 150 L316 138 M330 156 L340 146 M302 156 L292 146 M333 168 L346 168 M299 168 L287 168', 3],
];
/** Under the way in there was something else, until somebody went over and over it. */
export const SCRIBBLE = 'M92 246 L196 232 L88 262 L204 244 L84 276 L200 260 L96 290 L206 270 L90 302 L196 288 L100 312 L190 300 L110 236 L172 312 L128 232 L150 316 L94 268 L186 240 L120 308 L202 256 L98 250 L180 306 L142 230 L106 300 L198 278 L116 244';
/** Where it went through. */
export const TORN = 'M132 262 L148 256 L158 270 L150 290 L138 282 Z';
export const WIDE = 400;
export const TALL = 520;
const CHARCOAL = '#1d1714';
const HIDE = '#b3966a';

/** The same thing, for the one on the stump. */
export function drawScrap(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  [c.width, c.height] = [WIDE, TALL];
  const g = c.getContext('2d')!;
  g.fillStyle = HIDE;
  g.fill(new Path2D(EDGE));
  g.strokeStyle = CHARCOAL;
  g.lineCap = g.lineJoin = 'round';
  for (const [path, width] of [...STROKES, [SCRIBBLE, 7] as const]) {
    g.lineWidth = width;
    g.stroke(new Path2D(path));
  }
  g.globalCompositeOperation = 'destination-out';
  g.fill(new Path2D(TORN));
  return c;
}
