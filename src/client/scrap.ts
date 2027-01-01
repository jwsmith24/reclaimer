// What one of the goblin scouts drew, in charcoal on a bit of hide. The same lines are on the scrap lying in their camp
// and on the one held up to the screen. Under it is the one from the strongbox. There isn't a word on either, and nothing in the game says what they mean.

/** Ragged all round, with a bite out of the bottom where the charcoal went through. */
export const EDGE = 'M22 14 L70 20 L118 10 L176 19 L231 11 L290 20 L342 12 L380 24 L374 78 L384 130 L375 196 L386 262 L376 330 L383 398 L374 452 L380 505 L330 498 L300 506 L286 488 L268 504 L214 500 L160 508 L112 499 L60 507 L18 497 L26 440 L15 380 L25 310 L14 240 L24 170 L13 96 Z';

/** One stroke each, and how thick. North is up, as it is on any map, though nobody told the goblin that. */
const STROKES: [path: string, width: number][] = [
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
const SCRIBBLE = 'M92 246 L196 232 L88 262 L204 244 L84 276 L200 260 L96 290 L206 270 L90 302 L196 288 L100 312 L190 300 L110 236 L172 312 L128 232 L150 316 L94 268 L186 240 L120 308 L202 256 L98 250 L180 306 L142 230 L106 300 L198 278 L116 244';
/** Where it went through. */
const TORN = 'M132 262 L148 256 L158 270 L150 290 L138 282 Z';

/** From the strongbox: what is over the chasm, and what is done about it. */
const OGRE: [path: string, width: number][] = [
  // Head, with its horns and its little eyes and its teeth, and no neck to speak of
  ['M160 74 Q158 34 200 30 Q244 32 242 76 Q240 104 200 106 Q162 104 160 74 Z', 6], ['M166 50 Q142 42 138 14 Q158 22 178 36 M236 50 Q260 42 266 14 Q244 22 224 36', 5],
  ['M178 64 l12 6 M224 64 l-12 6 M182 72 a3 3 0 1 0 .1 0 M220 72 a3 3 0 1 0 .1 0', 5], ['M174 88 L182 80 L188 92 L196 82 L203 93 L211 82 L218 92 L226 80 L230 88', 4],
  // Shoulders, belly, and legs like trees
  ['M166 96 Q104 96 88 142 Q80 178 92 214 M236 96 Q298 96 314 142 Q318 156 318 168', 7], ['M124 146 Q112 206 138 232 Q200 250 264 232 Q290 206 278 146', 7],
  ['M92 214 Q78 222 84 236 Q98 244 108 232 Q112 218 104 210 M112 138 Q116 176 106 210', 6], ['M142 234 L138 270 L180 270 L188 242 M214 242 L222 270 L264 270 L260 234', 7],
  // What it carries
  ['M318 168 L306 184 L322 196 L336 180 Z M322 170 L340 74 Q352 44 370 62 Q380 84 364 106 L336 182', 6], ['M350 72 l-12 -8 M368 78 l13 -3 M352 96 l-13 2', 4],
  // All that is left of whoever went over
  ['M40 226 l26 10 M38 222 a4 4 0 1 0 .1 0 M68 233 a4 4 0 1 0 .1 0 M44 262 l24 -12 M42 260 a4 4 0 1 0 .1 0 M70 247 a4 4 0 1 0 .1 0', 3.5],
  ['M34 176 a11 10 0 1 0 .1 0 M28 184 l4 3 M37 184 l4 3 M26 178 l-10 -6 M43 178 l10 -6 M31 196 l0 7 M36 196 l0 7', 3], ['M344 236 a11 10 0 1 0 .1 0 M338 244 l4 3 M347 244 l4 3 M336 238 l-10 -6 M353 238 l10 -6 M341 256 l0 7 M346 256 l0 7', 3],
  ['M284 262 l24 6 M282 259 a4 4 0 1 0 .1 0 M310 265 a4 4 0 1 0 .1 0 M350 212 l20 -10 M108 264 l18 -6', 3.5],
  // The edge on either side of the drop, and how far down it goes
  ['M16 284 L52 278 L78 290 L118 280 L160 288 L206 279 L248 290 L292 281 L334 290 L384 280', 5], ['M18 352 L58 344 L96 356 L140 345 L184 355 L226 346 L270 357 L316 346 L382 354', 5],
  ['M34 288 L30 344 M48 288 L46 340 M62 292 L60 340 M76 296 L78 346 M92 292 L90 348 M108 288 L108 344 M124 288 L122 342 M140 292 L142 338 M156 294 L154 342 M172 292 L172 346 M188 288 L190 346 M204 286 L202 344 M220 290 L220 340 M236 292 L238 340 M252 296 L250 344 M268 292 L268 350 M284 290 L286 346 M300 290 L298 344 M316 292 L318 340 M332 296 L330 340 M348 294 L348 344 M364 290 L366 346', 6],
  ['M30 300 L74 334 M70 300 L120 336 M112 296 L168 336 M160 300 L216 338 M206 296 L262 340 M256 300 L312 338 M300 300 L366 340', 6],
  // An altar, with candles on it
  ['M132 412 L270 408 L276 426 L128 430 Z M144 430 L140 486 L264 484 L258 428', 5], ['M146 410 L146 396 L154 396 L154 410 M150 392 q-5 -7 0 -14 q5 7 0 14 M250 408 L250 393 L258 393 L258 408 M254 389 q-5 -7 0 -14 q5 7 0 14', 3],
  // Behind it, as well behind it as they can get: ears, eyes, and fingers over the edge
  ['M88 440 a14 13 0 1 0 .1 0 M75 450 L54 438 L76 458 M101 450 L118 438 L101 458 M82 450 a2 2 0 1 0 .1 0 M93 450 a2 2 0 1 0 .1 0 M83 462 q5 -5 10 0 M88 468 L88 490 L80 504 M88 490 L97 503 M88 474 L76 462 M88 474 L101 464', 3.5],
  ['M320 436 a14 13 0 1 0 .1 0 M307 446 L288 434 L307 454 M333 446 L354 432 L333 454 M314 446 a2 2 0 1 0 .1 0 M325 446 a2 2 0 1 0 .1 0 M315 458 q5 -5 10 0 M320 464 L320 486 L311 500 M320 486 L329 499 M320 470 L308 459 M320 470 L333 460', 3.5],
  ['M52 474 a10 9 0 1 0 .1 0 M43 481 L29 474 L43 487 M61 481 L74 473 L61 487 M48 481 l0 2 M56 481 l0 2 M52 493 L52 504', 3], ['M354 470 a10 9 0 1 0 .1 0 M345 477 L332 470 L345 483 M363 477 L376 469 L363 483 M350 477 l0 2 M358 477 l0 2 M354 489 L354 500', 3],
];
/** Whatever it is that the altar is built round. */
const DARK = 'M176 448 L226 444 L172 456 L230 452 L170 464 L232 460 L172 472 L230 468 L176 480 L226 476 M180 446 L176 480 M190 444 L188 482 M200 442 L200 482 M212 442 L212 482 M222 444 L226 480';

/** What can be held up to look at, by the panel it is in. */
export const PICTURES = {
  note: { name: 'Scrap of paper', strokes: STROKES, dark: SCRIBBLE, torn: TORN },
  drawing: { name: 'Goblin drawing', strokes: OGRE, dark: DARK, torn: '' },
} as const;
export type PictureId = keyof typeof PICTURES;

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
