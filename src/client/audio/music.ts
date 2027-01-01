// Music and ambience. Each place has a piece, which goes round for as long
// as you are there. A fight that lasts takes over, with a
// piece for the open, the crypt and the mine, and one for the ogre and the golem.
import type { EnemyEntity } from '../../core/types';
import { controller } from '../controller';
import { config, gameStore, localPlayer, uiStore, world } from '../store';
import { audioUrl, getMixer, heardFrom, playLoop, startAudio } from './sound';

type Piece = 'town' | 'forest' | 'crypt' | 'mine' | 'battle' | 'cryptBattle' | 'mineBattle' | 'ogre';
const VOLUME: Record<Piece, number> = { town: 0.55, forest: 0.6, crypt: 0.7, mine: 0.75, battle: 0.7, cryptBattle: 0.7, mineBattle: 0.7, ogre: 0.75 };
const FIGHTS: Piece[] = ['battle', 'cryptBattle', 'mineBattle', 'ogre'];

/** A quick kill isn't worth a song, and one that breaks off may start again (ms). */
const FIGHT_LASTS = 2500;
const FIGHT_LINGERS = 4000;
const TICK = 250;

interface Playing {
  piece: Piece;
  el: HTMLAudioElement;
  gain: GainNode;
}
let playing: Playing | null = null;
/** Where each place's piece was broken off, to carry on from there. */
const leftAt: Partial<Record<Piece, number>> = {};
let fightSince: number | null = null;
let fightSeen = -1e9;
let withOgre = false;

function wanted(now: number): Piece {
  if (uiStore.get().opening) return 'town';
  const s = gameStore.get()!;
  const foes = Object.values(s.entities).filter(
    (e): e is EnemyEntity => e.type === 'enemy' && e.targetId === s.playerId && e.state !== 'dead' && e.state !== 'reset',
  );
  if (foes.length) {
    fightSince ??= now;
    fightSeen = now;
    withOgre = foes.some((e) => e.enemyType === 'ogre' || e.enemyType === 'magmaGolem');
  } else if (now - fightSeen > FIGHT_LINGERS) {
    fightSince = null;
    withOgre = false;
  }
  if (withOgre) return 'ogre';
  const under = world.below(controller.pos);
  // The lair has the piece that was written for the tombs it is in.
  const below = under === 'lair' ? 'crypt' : under;
  if (fightSince !== null && fightSeen - fightSince > FIGHT_LASTS) return below ? `${below}Battle` : 'battle';
  // The volcano has no music of its own yet.
  return below ?? (world.inTown(controller.pos) ? 'town' : world.zoneAt(controller.pos) === 'volcano' ? 'mine' : 'forest');
}

function stop(p: Playing, seconds: number) {
  const { ctx } = getMixer()!;
  p.gain.gain.cancelScheduledValues(ctx.currentTime);
  p.gain.gain.setTargetAtTime(0, ctx.currentTime, seconds / 4);
  leftAt[p.piece] = FIGHTS.includes(p.piece) ? 0 : p.el.currentTime;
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
  el.loop = true;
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
  if (playing?.piece === piece) return;
  const sudden = FIGHTS.includes(piece);
  if (playing) stop(playing, sudden ? 1.2 : 4);
  begin(piece, sudden ? 0.6 : 4);
}

/** How long each round is, as cut by art/sounds.py (seconds). */
const FIRE_SECONDS = 20;
const RAIN_SECONDS = 30;
const RAIN_VOLUME = 0.9;

/** Starts everything. Call it from the click or key press that begins the game. */
export function startSound() {
  if (getMixer() || !startAudio()) return;
  const { ctx } = getMixer()!;
  const rain = playLoop('rain', RAIN_SECONDS)!;
  const fire = playLoop('fire', FIRE_SECONDS)!;
  const hearth = config.zone.structures.find((s) => s.structure === 'campfire')!;
  setInterval(() => {
    if (!localPlayer() || document.hidden) return;
    const t = ctx.currentTime;
    rain.gain.gain.setTargetAtTime(world.inside(controller.pos) || world.zoneAt(controller.pos) === 'volcano' ? 0 : RAIN_VOLUME, t, 0.5);
    const from = heardFrom(hearth);
    fire.gain.gain.setTargetAtTime(world.inCamp(controller.pos) ? from.volume * 0.8 : 0, t, 0.2);
    fire.pan.pan.setTargetAtTime(from.side, t, 0.2);
    conduct(performance.now());
  }, TICK);
}
