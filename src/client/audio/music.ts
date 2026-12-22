// Music and ambience. Each place has a piece, which plays through, rests a while
// and comes back. A fight that lasts takes over, with a
// piece for the open, the crypt and the mine, and one for the ogre alone.
import type { EnemyEntity } from '../../core/types';
import { controller } from '../controller';
import { config, gameStore, localPlayer, world } from '../store';
import { audioUrl, getMixer, heardFrom, playLoop, soundSettings, startAudio, type Loop, type Rain } from './sound';

type Piece = 'outpost' | 'forest' | 'crypt' | 'mine' | 'battle' | 'cryptBattle' | 'mineBattle' | 'ogre';
const VOLUME: Record<Piece, number> = { outpost: 0.55, forest: 0.6, crypt: 0.7, mine: 0.75, battle: 0.7, cryptBattle: 0.7, mineBattle: 0.7, ogre: 0.75 };
const FIGHTS: Piece[] = ['battle', 'cryptBattle', 'mineBattle', 'ogre'];

/** A quick kill isn't worth a song, and one that breaks off may start again (ms). */
const FIGHT_LASTS = 2500;
const FIGHT_LINGERS = 4000;
/** Between one playing of a place's piece and the next (ms). */
const REST = [25_000, 60_000];
const TICK = 250;

interface Playing {
  piece: Piece;
  el: HTMLAudioElement;
  gain: GainNode;
}
let playing: Playing | null = null;
/** Where each place's piece was broken off, to carry on from there. */
const leftAt: Partial<Record<Piece, number>> = {};
let restUntil = 0;
/** The place whose piece has finished: somewhere else needn't wait for it. */
let resting: Piece | null = null;
let fightSince: number | null = null;
let fightSeen = -1e9;
let withOgre = false;

function wanted(now: number): Piece {
  const s = gameStore.get()!;
  const foes = Object.values(s.entities).filter(
    (e): e is EnemyEntity => e.type === 'enemy' && e.targetId === s.playerId && e.state !== 'dead' && e.state !== 'reset',
  );
  if (foes.length) {
    fightSince ??= now;
    fightSeen = now;
    withOgre = foes.some((e) => e.enemyType === 'ogre');
  } else if (now - fightSeen > FIGHT_LINGERS) {
    fightSince = null;
    withOgre = false;
  }
  if (withOgre) return 'ogre';
  const below = world.below(controller.pos);
  if (fightSince !== null && fightSeen - fightSince > FIGHT_LASTS) return below ? `${below}Battle` : 'battle';
  return below ?? (world.inOutpost(controller.pos) ? 'outpost' : 'forest');
}

function stop(p: Playing, seconds: number) {
  const { ctx } = getMixer()!;
  p.gain.gain.cancelScheduledValues(ctx.currentTime);
  p.gain.gain.setTargetAtTime(0, ctx.currentTime, seconds / 4);
  leftAt[p.piece] = p.el.ended || FIGHTS.includes(p.piece) ? 0 : p.el.currentTime;
  setTimeout(() => {
    p.el.pause();
    p.el.removeAttribute('src');
    p.el.load();
    p.gain.disconnect();
  }, seconds * 1000);
}

function begin(piece: Piece, fadeIn: number) {
  const { ctx, music } = getMixer()!;
  const el = new Audio(audioUrl(piece));
  el.loop = FIGHTS.includes(piece);
  el.currentTime = leftAt[piece] ?? 0;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.gain.setTargetAtTime(VOLUME[piece], ctx.currentTime, fadeIn / 3);
  ctx.createMediaElementSource(el).connect(gain).connect(music);
  playing = { piece, el, gain };
  el.play().catch((e) => console.warn(`No ${piece} music:`, e));
}

function conduct(now: number) {
  const piece = wanted(now);
  if (playing && playing.piece !== piece) {
    const sudden = FIGHTS.includes(piece);
    stop(playing, sudden ? 1.2 : 4);
    playing = null;
    restUntil = 0;
    begin(piece, sudden ? 0.6 : 4);
  } else if (playing?.el.ended) {
    stop(playing, 0);
    playing = null;
    restUntil = now + REST[0] + Math.random() * (REST[1] - REST[0]);
    resting = piece;
  } else if (!playing && (now > restUntil || resting !== piece)) {
    begin(piece, 4);
  }
}

/** How long each round is, as cut by art/sounds.py (seconds). */
const FIRE_SECONDS = 20;
const RAIN_SECONDS = 30;
const RAIN_VOLUME = 0.9;
/** The rains chosen so far. Each is fetched the first time. */
const rains = new Map<Rain, Loop>();
let raining: Rain = 'off';

function rainOn(t: number) {
  const { rain } = soundSettings();
  if (rain !== 'off' && !rains.has(rain)) rains.set(rain, playLoop(`rain${rain[0].toUpperCase()}${rain.slice(1)}`, RAIN_SECONDS)!);
  // The last one falls on until the next is there to take over.
  if (rain === 'off' || rains.get(rain)!.playing) raining = rain;
  const below = world.below(controller.pos);
  for (const [r, loop] of rains) loop.gain.gain.setTargetAtTime(r === raining && loop.playing && !below ? RAIN_VOLUME : 0, t, 0.5);
}

/** Starts everything. Call it from the click or key press that begins the game. */
export function startSound() {
  if (getMixer() || !startAudio()) return;
  const { ctx } = getMixer()!;
  const fire = playLoop('fire', FIRE_SECONDS)!;
  const campfire = config.zone.structures.find((s) => s.structure === 'campfire')!;
  setInterval(() => {
    if (!localPlayer() || document.hidden) return;
    const t = ctx.currentTime;
    rainOn(t);
    const from = heardFrom(campfire);
    fire.gain.gain.setTargetAtTime(from.volume * 1.1, t, 0.2);
    fire.pan.pan.setTargetAtTime(from.side, t, 0.2);
    conduct(performance.now());
  }, TICK);
}
