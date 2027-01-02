// Which sound goes with what. Most follow the core's events; the rest watch for
// changes in the state (someone noticing you, a bow being drawn, work going on).
import type { EnemyEntity, EnemyType, Entity, GameEvent, Vec2 } from '../../core/types';
import { CAST } from '../scene/cast';
import { isGear } from '../../core/types';
import { controller } from '../controller';
import { config, gameStore, localPlayer, onGameEvent, uiStore, world } from '../store';
import { fallMs } from '../scene/fall';
import { bite, play, playTune, splash, tear, thud, type EffectId } from './sound';

const { kick, shoot, pinningShot, focusedShot, heavySwing } = config.abilities.abilities;
/** From the start of a blow until it lands, as the hero's swings are timed (seconds). */
const LANDS = 0.15;

/** Lava is slower than water, and sounds it. */
const thick = (at: Vec2) => (world.toLava(at) < 0 ? 0.5 : 1);
const entity = (id: string | null): Entity | undefined => (id ? gameStore.get()?.entities[id] : undefined);

const VOICE: Record<EnemyType, number> = { wolf: 0.7, goblin: 0.6, goblinArcher: 0.55, goblinFisher: 0.6, brute: 0.85, goblinChief: 1, shaman: 0.75, spider: 0.6, woodSpider: 0.5, flamingSkeleton: 0.7, ogre: 1, magmaGolem: 1 };
function voice(e: Entity | undefined, says: 'Growl' | 'Bite' | 'Hurt' | 'Die', delay = 0) {
  if (e?.type !== 'enemy') return;
  // A brute has a goblin's voice, from further down.
  const chief = e.enemyType === 'goblinChief';
  const brute = chief || e.enemyType === 'brute';
  // The burning dead have a voice of their own.
  const burning = e.enemyType === 'flamingSkeleton';
  // And the golem like the ogre, if the ogre were made of rock
  const golem = e.enemyType === 'magmaGolem';
  const shaman = e.enemyType === 'shaman';
  const kind = golem ? 'ogre' : brute || shaman || e.enemyType === 'goblinArcher' || e.enemyType === 'goblinFisher' ? 'goblin' : e.enemyType === 'woodSpider' ? 'spider' : burning ? 'zombie' : e.enemyType;
  play(`${kind}${says}` as EffectId, { at: e.pos, volume: VOICE[e.enemyType], pitch: shaman ? 0.84 : golem ? 0.66 : chief ? 0.6 : brute ? 0.72 : burning ? 0.78 : e.enemyType === 'goblinArcher' ? 1.12 : 1, delay });
}

const METAL = /iron|ember(?!ward)|Axe|Blade|Shield/;

onGameEvent((e: GameEvent) => {
  const s = gameStore.get();
  if (!s) return;
  const me = s.playerId;
  switch (e.type) {
    case 'damageDealt': {
      const to = entity(e.targetId);
      if (e.targetId === me) {
        const from = entity(e.sourceId);
        // A special's own crash comes when its cast ends, below.
        if (!e.ability && Math.random() < 0.7) voice(from, 'Bite');
        if (from?.type === 'enemy' && from.enemyType === 'goblinArcher' && e.ability) play('arrowHit', { volume: 0.7 });
        play('hurt', { volume: 0.6, delay: 0.1 });
        return;
      }
      const at = to?.pos;
      if (e.ability === shoot.name || e.ability === pinningShot.name) play('arrowHit', { at, volume: 0.7 });
      else if (e.ability === focusedShot.name) play('arrowHit', { at, volume: 0.9, pitch: 0.85 });
      else if (e.ability === kick.name) play('kick', { at, volume: 0.8, delay: LANDS });
      else {
        const heavy = e.ability === heavySwing.name;
        play('swing', { volume: heavy ? 0.6 : 0.4, pitch: heavy ? 0.8 : 1 });
        play('hit', { at, volume: heavy ? 0.9 : e.auto ? 0.5 : 0.7, pitch: heavy ? 0.85 : 1, delay: heavy ? 0.08 : LANDS });
      }
      if (to?.type === 'enemy' && to.state !== 'dead' && Math.random() < (e.auto ? 0.4 : 0.75)) voice(to, 'Hurt', LANDS + 0.05);
      return;
    }
    case 'blocked':
      voice(entity(e.sourceId), 'Bite');
      return play('block', { volume: 0.75, delay: 0.06 });
    case 'missed':
      if (e.sourceId === me) play('swing', { volume: 0.4 });
      // An arrow that found nobody
      else if (e.targetId === me && entity(e.sourceId)?.type === 'enemy') play('arrowHit', { volume: 0.35, pitch: 0.8 });
      return;
    case 'swapped':
      return play(e.to === 'bow' ? 'nock' : 'draw', { volume: 0.5 });
    case 'castStarted':
      return voice(entity(e.entityId), 'Growl');
    case 'interrupted':
      return voice(entity(e.targetId), 'Hurt', LANDS);
    case 'shot':
      if (e.sourceId !== me) return play('loose', { at: entity(e.sourceId)?.pos, volume: 0.8, pitch: 1.12 });
      return play('loose', { volume: 0.7 });
    case 'fuse':
      return play('nock', { at: e.at, volume: 0.9, pitch: 0.7 });
    case 'blast':
      return play('slam', { at: e.at, volume: 1, pitch: 0.7 });
    case 'machine':
      return e.what === 'press' ? play('slam', { at: e.at, volume: 0.9, pitch: 0.55 }) : play('swing', { at: e.at, volume: 1, pitch: 0.35 });
    case 'howl': {
      const who = entity(e.entityId);
      if (who?.type === 'enemy' && who.enemyType === 'wolf') play('wolfHowl', { at: who.pos, volume: 0.9 });
      else voice(who, 'Growl');
      return;
    }
    case 'died':
      if (e.entityId === me) play('kick', { volume: 0.9, pitch: 0.7 });
      else voice(entity(e.entityId), 'Die', LANDS);
      if (e.entityId === 'ogre' || e.entityId === 'magma-golem' || e.entityId === 'mine-chief' || e.entityId === 'shaman') playTune('victory');
      return;
    case 'energized':
    case 'ate':
      return play('heal', { volume: 0.4 });
    case 'itemAdded':
      return play(e.item === 'ore' || e.item === 'darkIron' || e.item === 'ember' || isGear(e.item) ? 'coins' : 'take', { volume: 0.35 });
    case 'equipped':
      if (e.slot === 'mainHand' && e.item) return play('draw', { volume: 0.4 });
      return play(e.item && METAL.test(e.item) ? 'wearMetal' : 'wearCloth', { volume: 0.45 });
    case 'error':
      return play('no', { volume: 0.3 });
    case 'openPanel':
      return play(e.panel === 'stash' ? 'chest' : e.panel === 'loot' ? 'take' : 'page', { volume: 0.4 });
    case 'jobDone':
      return play('slam', { volume: 0.6 });
    case 'throughGate':
      return tear(0.6);
    case 'made':
      if (e.item === 'lantern') playTune('questDone', { over: true });
      // Iron is what all the digging was for.
      if (METAL.test(e.item)) playTune('built');
      return play('done', { volume: 0.4 });
    case 'blow': {
      const last = e.left === 0 ? 1.15 : 1;
      if (e.kind === 'forge') {
        // And once more, lightly, as it bounces
        if (e.left) play('smith', { volume: 0.16, pitch: 1.4, delay: config.player.swingSeconds / 3 });
        return play('smith', { volume: 0.4 });
      }
      if (e.kind === 'brew') return splash(e.left ? 0.35 : 0.8);
      if (e.kind === 'stitch') {
        // A needle going through hide, and through, and through
        for (let i = 0; i < 4; i++) play('stepDirt', { volume: 0.4, pitch: 1.9, delay: i * 0.095 });
        return;
      }
      if (e.kind === 'turn') {
        for (let i = 0; i < 3; i++) play('chop', { volume: 0.22, pitch: 1.7 + i * 0.12, delay: i * 0.13 });
        return;
      }
      if (e.lucky && e.kind === 'chop') {
        // Right through: a deep bite into the trunk, and the wood giving way
        bite(0.9);
        play('chop', { volume: 0.75, pitch: 0.7 });
        return play('chop', { volume: 0.35, pitch: 1.15, delay: 0.07 });
      }
      if (e.lucky) play('done', { volume: 0.3, pitch: 1.4 });
      return play(e.kind, { volume: 0.6 * last, pitch: 0.94 + Math.random() * 0.12 });
    }
    case 'felled': {
      if (!e.wood) return play('slam', { volume: 0.4, pitch: 1.7 });
      const old = e.treeIndex !== undefined;
      play('treeFall', { volume: old ? 0.9 : 0.6, pitch: old ? 0.85 : 1.1 });
      return play('slam', { volume: old ? 0.8 : 0.35, pitch: old ? 0.8 : 1.3, delay: fallMs(old) / 1000 });
    }
    case 'skillUp':
      return playTune('questStart', { volume: 0.6, over: true });
    case 'cooked':
      return splash(0.6);
    case 'campUp':
      play('ward', { volume: 0.6, pitch: 1.3 });
      return playTune('questDone', { over: true });
    case 'built':
    case 'upgraded':
      return playTune('questDone', { volume: 0.6, over: true });
    case 'collected':
      return play('coins', { volume: 0.5 });
    case 'waystone':
      return play('ward', { volume: 0.7, pitch: 0.8 });
    case 'lineCast':
      play('swing', { volume: 0.35, pitch: 1.35, delay: CAST.lets - 0.15 });
      return play('plop', { volume: 0.5, pitch: thick(e.at), delay: CAST.lands });
    case 'fishBit':
      return play('tug', { volume: 0.7, pitch: thick(e.at) });
    case 'reeledIn':
      if (e.item === 'chest') play('chest', { volume: 0.55, pitch: 1.3, delay: 0.6 });
      return play('landed', { volume: 0.75, pitch: thick(e.at) * (0.95 + Math.random() * 0.1) });
    case 'salvaged':
      return play(e.shop === 'forge' ? 'smith' : 'hammer', { volume: 0.4 });
    case 'travelled':
      return play('door', { volume: 0.7 });
  }
});

let ui = uiStore.get();
uiStore.subscribe(() => {
  const was = ui;
  ui = uiStore.get();
  if (ui.bagOpen !== was.bagOpen) play('take', { volume: 0.3 });
  if (ui.mapOpen !== was.mapOpen) play('page', { volume: 0.4 });
  if (ui.drawn !== was.drawn) {
    const p = localPlayer();
    if (!p || p.wielding === 'bow') return;
    if (p.equipment.mainHand) play(ui.drawn ? 'draw' : 'sheathe', { volume: 0.5, delay: ui.drawn ? 0.15 : 0.45 });
  }
});

// --------------------------------------------------------------------------
// Watching the state, which changes ten times a second

const idle = new Set<string>();
/** Who is winding up a special. */
const winding = new Set<string>();
let castAt = 0;
/** War drums, when goblins come at you out of their camp. Often enough to dread, and no more. */
let drumsAt = -Infinity;
const DRUMS_EVERY = 5 * 60_000;

function watch() {
  const s = gameStore.get();
  const p = localPlayer(s);
  if (!s || !p) return;
  for (const e of Object.values(s.entities)) {
    if (e.type !== 'enemy') continue;
    if (e.state === 'idle') idle.add(e.id);
    else if (idle.delete(e.id) && e.state === 'chase') {
      voice(e, 'Growl');
      if (config.zone.camps.some((c) => c.id === e.packId) && performance.now() - drumsAt > DRUMS_EVERY) {
        drumsAt = performance.now();
        playTune('ambush');
      }
    }
    if (e.cast) winding.add(e.id);
    // The same test the ogre's own animation uses: a cast that ends without a stagger has landed.
    else if (winding.delete(e.id) && s.now >= e.staggeredUntil && (e.state === 'attack' || e.state === 'chase')) play('slam', { at: e.pos, volume: 1 });
  }
  if (p.cast && p.cast.startedAt !== castAt) {
    castAt = p.cast.startedAt;
    if (p.cast.ability === 'shoot' || p.cast.ability === 'focusedShot') {
      const seconds = (p.cast.endsAt - p.cast.startedAt) / 1000;
      play('nock', { volume: 0.4, delay: seconds * 0.4 });
      play('bowDraw', { volume: 0.45, delay: seconds * 0.55 });
    } else if (p.cast.ability === 'waystone') play('ward', { volume: 0.4, pitch: 0.6 });
    else if (p.cast.ability === 'bandage') play('bandage', { volume: 0.5 });
  }
}
gameStore.subscribe(watch);

// --------------------------------------------------------------------------
// Called by the hero's and the creatures' animation, on the frame a foot or a tool comes down

export function footstep(how: 'walk' | 'run' | 'sprint') {
  const ground = world.below(controller.pos) || world.zoneAt(controller.pos) === 'foundry' ? 'stepStone' : world.inTown(controller.pos) ? 'stepDirt' : 'stepGrass';
  play(ground, { volume: how === 'walk' ? 0.16 : how === 'run' ? 0.24 : 0.32 });
}

export const picking = () => play('pick', { volume: 0.4 });

/** The golem has machines to be heard over. The ogre has the whole of the mine to himself, and in a fight there is enough else to hear. */
export const heavyStep = (e: EnemyEntity) => (e.enemyType === 'ogre' ? thud(e.pos, e.state === 'idle' ? 1.5 : 0.6) : play('slam', { at: e.pos, volume: 0.22, pitch: 1.15 }));
