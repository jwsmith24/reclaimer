// Which sound goes with what. Most follow the core's events; the rest watch for
// changes in the state (someone noticing you, a bow being drawn, work going on).
import type { BuildingId, EnemyType, Entity, GameEvent } from '../../core/types';
import { isGear } from '../../core/types';
import { controller } from '../controller';
import { config, gameStore, localPlayer, onGameEvent, uiStore, world } from '../store';
import { play, playTune, type EffectId } from './sound';

const { kick, shoot, heavySwing } = config.abilities.abilities;
/** From the start of a blow until it lands, as the hero's swings are timed (seconds). */
const LANDS = 0.15;

const entity = (id: string | null): Entity | undefined => (id ? gameStore.get()?.entities[id] : undefined);

const VOICE: Record<EnemyType, number> = { wolf: 0.7, goblin: 0.6, goblinArcher: 0.55, brute: 0.85, zombie: 0.65, spider: 0.6, ogre: 1 };
function voice(e: Entity | undefined, says: 'Growl' | 'Bite' | 'Hurt' | 'Die', delay = 0) {
  if (e?.type !== 'enemy') return;
  // A brute has a goblin's voice, from further down.
  const brute = e.enemyType === 'brute';
  play(`${brute || e.enemyType === 'goblinArcher' ? 'goblin' : e.enemyType}${says}` as EffectId, { at: e.pos, volume: VOICE[e.enemyType], pitch: brute ? 0.72 : e.enemyType === 'goblinArcher' ? 1.12 : 1, delay });
}

const METAL = /iron|Axe|Blade|Shield/;
let choppedAt = -1e9;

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
      if (e.ability === shoot.name) play('arrowHit', { at, volume: 0.7 });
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
      return e.ward ? play('ward', { volume: 0.6, delay: 0.06 }) : play('block', { volume: 0.75, delay: 0.06 });
    case 'missed':
      if (e.sourceId === me) play('swing', { volume: 0.4 });
      // An arrow that found nobody
      else if (e.targetId === me && entity(e.sourceId)?.type === 'enemy') play('arrowHit', { volume: 0.35, pitch: 0.8 });
      return;
    case 'castStarted':
      return voice(entity(e.entityId), 'Growl');
    case 'interrupted':
      return voice(entity(e.targetId), 'Hurt', LANDS);
    case 'shot':
      if (e.sourceId !== me) return play('loose', { at: entity(e.sourceId)?.pos, volume: 0.8, pitch: 1.12 });
      return play('loose', { volume: 0.7 });
    case 'howl': {
      const who = entity(e.entityId);
      if (who?.type === 'enemy' && who.enemyType === 'wolf') play('wolfHowl', { at: who.pos, volume: 0.9 });
      else voice(who, 'Growl');
      return;
    }
    case 'died':
      if (e.entityId === me) play('kick', { volume: 0.9, pitch: 0.7 });
      else voice(entity(e.entityId), 'Die', LANDS);
      if (e.entityId === 'ogre') playTune('victory');
      return;
    case 'warded':
      return play('heal', { volume: 0.7 });
    case 'ate':
      return play('heal', { volume: 0.4 });
    case 'itemAdded':
      if (e.item === 'wood' && performance.now() - choppedAt < 1500) play('treeFall', { volume: 0.7 });
      return play(e.item === 'ore' || isGear(e.item) ? 'coins' : 'take', { volume: 0.35 });
    case 'equipped':
      if (e.slot === 'mainHand' && e.item) return play('draw', { volume: 0.4 });
      return play(e.item && METAL.test(e.item) ? 'wearMetal' : 'wearCloth', { volume: 0.45 });
    case 'error':
      return play('no', { volume: 0.3 });
    case 'openPanel':
      return play(e.panel === 'stash' ? 'chest' : e.panel === 'loot' ? 'take' : e.panel === 'plot' ? 'latch' : 'page', { volume: 0.4 });
    case 'rumorAdded':
      return play('page', { volume: 0.4 });
    case 'jobDone':
      return play(config.jobs.find((j) => j.id === e.jobId)!.look === 'nest' ? 'slam' : 'latch', { volume: 0.6 });
    case 'questStarted':
      return playTune('questStart', { volume: 0.7, over: true });
    case 'turnedIn':
      return playTune('questDone');
    case 'built':
      return playTune('built');
    case 'ambushed':
      return playTune('ambush');
    case 'questCompleted':
      // Getting your own pack back is nothing to blow a horn about.
      return config.quests.some((q) => q.id === e.questId) ? playTune('questDone') : play('done', { volume: 0.5 });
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
  if (ui.questsOpen !== was.questsOpen) play(ui.questsOpen ? 'book' : 'page', { volume: 0.4 });
  if (ui.drawn !== was.drawn) {
    const p = localPlayer();
    if (!p || p.cast?.ability === 'shoot') return;
    if (p.equipment.mainHand) play(ui.drawn ? 'draw' : 'sheathe', { volume: 0.5, delay: ui.drawn ? 0.15 : 0.45 });
  }
});

// --------------------------------------------------------------------------
// Watching the state, which changes ten times a second

const idle = new Set<string>();
/** Who is winding up a special. */
const winding = new Set<string>();
let castAt = 0;
let nextBlowAt: Partial<Record<BuildingId, number>> = {};

function watch() {
  const s = gameStore.get();
  const p = localPlayer(s);
  if (!s || !p) return;
  for (const e of Object.values(s.entities)) {
    if (e.type !== 'enemy') continue;
    if (e.state === 'idle') idle.add(e.id);
    else if (idle.delete(e.id) && e.state === 'chase') voice(e, 'Growl');
    if (e.cast) winding.add(e.id);
    // The same test the ogre's own animation uses: a cast that ends without a stagger has landed.
    else if (winding.delete(e.id) && s.now >= e.staggeredUntil && (e.state === 'attack' || e.state === 'chase')) play('slam', { at: e.pos, volume: 1 });
  }
  if (p.cast && p.cast.startedAt !== castAt) {
    castAt = p.cast.startedAt;
    if (p.cast.ability === 'shoot') {
      const seconds = (p.cast.endsAt - p.cast.startedAt) / 1000;
      play('nock', { volume: 0.4, delay: seconds * 0.4 });
      play('bowDraw', { volume: 0.45, delay: seconds * 0.55 });
    } else if (p.cast.ability === 'bandage') play('bandage', { volume: 0.5 });
  }
  // Building work, and the smith at the anvil
  for (const id of Object.keys(s.buildings) as BuildingId[]) {
    const { construction, queue } = s.buildings[id];
    const at = s.entities[`plot-${id}`]?.pos;
    if (!at || (!construction && !queue.length) || s.now < (nextBlowAt[id] ?? 0)) continue;
    play(construction ? 'hammer' : id !== 'forge' ? 'chop' : queue[0].output.startsWith('wolfhide') ? 'sew' : 'smith', { at, volume: construction ? 0.5 : 0.3 });
    // Two or three quick ones, then a pause to look for the next nail.
    nextBlowAt[id] = s.now + (Math.random() < 0.7 ? 420 : 1500) * (construction ? 1 : 2.2);
  }
}
gameStore.subscribe(watch);

// --------------------------------------------------------------------------
// Called by the hero's and the creatures' animation, on the frame a foot or a tool comes down

export function footstep(how: 'walk' | 'run' | 'sprint') {
  const ground = world.below(controller.pos) ? 'stepStone' : world.inOutpost(controller.pos) ? 'stepDirt' : 'stepGrass';
  play(ground, { volume: how === 'walk' ? 0.16 : how === 'run' ? 0.24 : 0.32 });
}

export function toolBlow(kind: 'chop' | 'mine' | 'pick') {
  if (kind === 'chop') choppedAt = performance.now();
  play(kind, { volume: kind === 'pick' ? 0.4 : 0.6 });
}

export const heavyStep = (at: { x: number; z: number }) => play('slam', { at, volume: 0.22, pitch: 1.15 });

export const minersBlow = (at: { x: number; z: number }) => play('mine', { at, volume: 0.4, pitch: 0.95 });

export const axeBlow = (at: { x: number; z: number }) => play('chop', { at, volume: 0.4, pitch: 0.95 });

export const anvilBlow = (at: { x: number; z: number }) => play('mine', { at, volume: 0.35, pitch: 1.35 });
