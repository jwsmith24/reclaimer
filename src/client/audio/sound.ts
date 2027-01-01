// The sound engine: loads the recordings, plays effects where they happen, and
// keeps the volume settings. What to play, and when, is in effects.ts and music.ts.
import { useSyncExternalStore } from 'react';
import { forward } from '../../core/world';
import type { Vec2 } from '../../core/types';
import { controller } from '../controller';
import { world } from '../store';
import sprite from './effects.json';

export type EffectId = keyof typeof sprite;

export const audioUrl = (file: string) => `${import.meta.env.BASE_URL}audio/${file}.mp3`;

// --------------------------------------------------------------------------
// Settings, kept from one visit to the next

export interface SoundSettings {
  /** 0 to 1. */
  music: number;
  effects: number;
  muted: boolean;
}

const KEY = 'reclaimer-sound';
const DEFAULTS: SoundSettings = { music: 0.5, effects: 0.5, muted: false };

function stored(): SoundSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SoundSettings>;
    const share = (v: unknown, otherwise: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : otherwise);
    return {
      music: share(s.music, DEFAULTS.music),
      effects: share(s.effects, DEFAULTS.effects),
      muted: s.muted === true,
    };
  } catch {
    // Storage can be blocked, or hold something else.
    return DEFAULTS;
  }
}

let settings = stored();
const listeners = new Set<() => void>();

export function setSound(patch: Partial<SoundSettings>) {
  settings = { ...settings, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Then it lasts until the page closes.
  }
  applyVolume();
  listeners.forEach((l) => l());
}

export const useSound = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => settings,
  );

// --------------------------------------------------------------------------
// The mixer

interface Mixer {
  ctx: AudioContext;
  master: GainNode;
  music: GainNode;
  effects: GainNode;
  /** What is sent here comes back as the echo of a stone room. */
  echo: GainNode;
}
let mixer: Mixer | null = null;
let effects: AudioBuffer | null = null;
/** For the moments that matter. */
const TUNES = ['questStart', 'questDone', 'built', 'ambush', 'victory'] as const;
type Tune = (typeof TUNES)[number];
const tunes = new Map<Tune, AudioBuffer>();
let tuneEnds = 0;

/** Sliders feel even when loudness follows the square. */
const loud = (v: number) => v * v;

function applyVolume() {
  if (!mixer) return;
  const t = mixer.ctx.currentTime;
  mixer.master.gain.setTargetAtTime(settings.muted ? 0 : 1, t, 0.03);
  mixer.music.gain.setTargetAtTime(loud(settings.music), t, 0.03);
  mixer.effects.gain.setTargetAtTime(loud(settings.effects), t, 0.03);
}

/** Two seconds of noise dying away, which is all an echo is. */
function stoneRoom(ctx: AudioContext) {
  const buffer = ctx.createBuffer(2, ctx.sampleRate * 2, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buffer.getChannelData(c);
    let soft = 0;
    for (let i = 0; i < d.length; i++) {
      soft += (Math.random() * 2 - 1 - soft) * 0.35;
      d[i] = soft * (1 - i / d.length) ** 4;
    }
  }
  return buffer;
}

async function fetchSound(ctx: AudioContext, file: string) {
  const r = await fetch(audioUrl(file));
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return ctx.decodeAudioData(await r.arrayBuffer());
}

/** Browsers stay silent until the player has clicked or pressed something, so call this from there. */
export function startAudio(): Mixer | null {
  if (mixer) return mixer;
  let ctx: AudioContext;
  try {
    ctx = new AudioContext();
  } catch {
    return null; // No sound card, or none allowed: the game plays on in silence.
  }
  const gain = (to: AudioNode) => {
    const g = ctx.createGain();
    g.connect(to);
    return g;
  };
  // Keeps a crowded fight from clipping.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -8;
  limiter.ratio.value = 12;
  limiter.connect(ctx.destination);
  const master = gain(limiter);
  const out = gain(master);
  const room = ctx.createConvolver();
  room.buffer = stoneRoom(ctx);
  room.connect(out);
  mixer = { ctx, master, music: gain(master), effects: out, echo: gain(room) };
  master.gain.value = settings.muted ? 0 : 1;
  mixer.music.gain.value = loud(settings.music);
  out.gain.value = loud(settings.effects);
  void ctx.resume();
  fetchSound(ctx, 'effects').then(
    (b) => (effects = b),
    (e) => console.warn('No sound effects:', e),
  );
  for (const id of TUNES)
    fetchSound(ctx, id).then(
      (b) => tunes.set(id, b),
      (e) => console.warn(`No ${id}:`, e),
    );
  // Quiet while the tab is out of sight.
  document.addEventListener('visibilitychange', () => void (document.hidden ? ctx.suspend() : ctx.resume()));
  return mixer;
}

export const getMixer = () => mixer;

// --------------------------------------------------------------------------
// Playing

/** Full volume within NEAR of the player, and nothing beyond FAR (meters). */
const NEAR = 5;
const FAR = 45;

/** How loud something is from here, and how far to one side, from -1 (left) to 1. */
export function heardFrom(at: Vec2, near = NEAR, far = FAR): { volume: number; side: number } {
  const dx = at.x - controller.pos.x;
  const dz = at.z - controller.pos.z;
  const d = Math.hypot(dx, dz);
  if (d > far) return { volume: 0, side: 0 };
  const f = forward(controller.camYaw);
  const side = d < 0.5 ? 0 : (-f.z * dx + f.x * dz) / d;
  return { volume: (near / Math.max(near, d)) * (1 - d / far), side: side * Math.min(1, d / 8) * 0.75 };
}

export interface PlayOptions {
  /** Where it happens. Left out, it is at the player, or in the HUD. */
  at?: Vec2;
  volume?: number;
  /** 1 as recorded, lower is deeper and slower. */
  pitch?: number;
  /** Seconds from now. */
  delay?: number;
}

const lastTake = new Map<EffectId, number>();
const lastAt = new Map<EffectId, number>();

/** Plays one of the takes of an effect, never the same one twice running, and never quite at the same pitch. */
export function play(id: EffectId, { at, volume = 1, pitch = 1, delay = 0 }: PlayOptions = {}) {
  if (!mixer || !effects || mixer.ctx.state !== 'running') return;
  const { ctx } = mixer;
  const when = ctx.currentTime + delay;
  // The same thing twice in one moment only sounds louder.
  if (Math.abs(when - (lastAt.get(id) ?? -1)) < 0.05) return;
  const from = at ? heardFrom(at) : { volume: 1, side: 0 };
  if (from.volume * volume < 0.004) return;
  lastAt.set(id, when);

  const takes = sprite[id];
  let n = Math.floor(Math.random() * takes.length);
  if (n === lastTake.get(id)) n = (n + 1) % takes.length;
  lastTake.set(id, n);
  const [start, length] = takes[n];

  const source = ctx.createBufferSource();
  source.buffer = effects;
  source.playbackRate.value = pitch * (0.95 + Math.random() * 0.1);
  const g = ctx.createGain();
  g.gain.value = volume * from.volume;
  const pan = ctx.createStereoPanner();
  pan.pan.value = from.side;
  source.connect(g).connect(pan).connect(mixer.effects);
  if (world.below(controller.pos)) pan.connect(mixer.echo);
  // The gap between effects is wider than this, so a decoder that starts late still plays all of it.
  source.start(when, start - 0.01, length + 0.06);
  source.onended = () => pan.disconnect();
}

/**
 * Something very heavy putting its foot down in a cave. It carries through all of it: from far off there is more
 * echo to it than step, and from nearby it is mostly felt.
 */
export function thud(at: Vec2, volume: number) {
  if (!mixer || !effects || mixer.ctx.state !== 'running') return;
  const from = heardFrom(at, 16, 95);
  const loud = volume * from.volume;
  if (loud < 0.004) return;
  const { ctx, echo } = mixer;
  const when = ctx.currentTime;
  const pan = ctx.createStereoPanner();
  pan.pan.value = from.side;
  pan.connect(mixer.effects);
  const wet = ctx.createGain();
  wet.gain.value = 1.2 + 1.6 * (1 - from.volume);
  pan.connect(wet).connect(echo);
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(88, when);
  o.frequency.exponentialRampToValueAtTime(34, when + 0.22);
  const deep = ctx.createGain();
  deep.gain.setValueAtTime(0.0001, when);
  deep.gain.exponentialRampToValueAtTime(loud, when + 0.012);
  deep.gain.exponentialRampToValueAtTime(0.0001, when + 0.5);
  o.connect(deep).connect(pan);
  o.start(when);
  o.stop(when + 0.52);
  // The stone giving way a little under it. Walls and distance take the edge off.
  const takes = sprite.slam;
  const [start, length] = takes[Math.floor(Math.random() * takes.length)];
  const source = ctx.createBufferSource();
  source.buffer = effects;
  source.playbackRate.value = 0.62 + Math.random() * 0.06;
  const dull = ctx.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.value = 350 + 1500 * from.volume;
  const g = ctx.createGain();
  g.gain.value = loud * 0.8;
  source.connect(dull).connect(g).connect(pan);
  source.start(when, start - 0.01, length + 0.06);
  source.onended = () => {
    pan.disconnect();
    wet.disconnect();
  };
}

/** An axe going deep into a trunk: felt as much as heard, with nothing in it that rings. */
export function bite(volume: number) {
  if (!mixer || mixer.ctx.state !== 'running') return;
  const { ctx, effects } = mixer;
  const when = ctx.currentTime;
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(150, when);
  o.frequency.exponentialRampToValueAtTime(48, when + 0.13);
  const deep = ctx.createGain();
  deep.gain.setValueAtTime(volume * 0.75, when);
  deep.gain.exponentialRampToValueAtTime(0.0001, when + 0.24);
  o.connect(deep).connect(effects);
  o.start(when);
  o.stop(when + 0.26);
  // The fibers tearing: a few dull cracks, close together
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    const t = i / ctx.sampleRate;
    const crack = [0, 0.028, 0.05, 0.09].reduce((n, at) => n + (t >= at ? Math.exp(-(t - at) * 130) : 0), 0);
    d[i] = (Math.random() * 2 - 1) * crack;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const dull = ctx.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.value = 1100;
  const loud = ctx.createGain();
  loud.gain.value = volume * 0.5;
  source.connect(dull).connect(loud).connect(effects);
  source.start(when);
}

/** Water closing over something, made out of noise: a slap, and then bubbles rising in it. */
export function splash(volume: number, delay = 0) {
  if (!mixer || mixer.ctx.state !== 'running') return;
  const { ctx } = mixer;
  const when = ctx.currentTime + delay;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 0.8;
  band.frequency.setValueAtTime(1500, when);
  band.frequency.exponentialRampToValueAtTime(420, when + 0.4);
  const g = ctx.createGain();
  g.gain.value = volume * 0.5;
  source.connect(band).connect(g).connect(mixer.effects);
  source.start(when);
  for (let i = 0; i < 3; i++) {
    const at = when + 0.05 + i * 0.07;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(320 + i * 90, at);
    o.frequency.exponentialRampToValueAtTime(760 + i * 120, at + 0.06);
    const loud = ctx.createGain();
    loud.gain.setValueAtTime(volume * 0.08, at);
    loud.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
    o.connect(loud).connect(mixer.effects);
    o.start(at);
    o.stop(at + 0.08);
  }
  source.onended = () => g.disconnect();
}

/** The gate tearing open, `delay` seconds from now: air drawn in through it, over something deep that swells and dies away. */
export function tear(volume: number, delay = 0) {
  if (mixer?.ctx.state === 'running') tearInto(mixer.ctx, mixer.effects, mixer.ctx.currentTime + delay, volume);
}

/** It takes about as long as the rift does to open, and then as long again to settle. Nothing in it rings. */
export function tearInto(ctx: BaseAudioContext, out: AudioNode, when: number, volume: number) {
  const [peak, end] = [when + 0.65, when + 2.1];
  const all = ctx.createGain();
  all.gain.value = volume;
  all.connect(out);
  const swell = (loud: number) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(loud, peak);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    g.connect(all);
    return g;
  };
  // A different noise in each ear, so that it is wide
  const buffer = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * 2.1), ctx.sampleRate);
  for (const ear of [0, 1]) {
    const d = buffer.getChannelData(ear);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const air = ctx.createBufferSource();
  air.buffer = buffer;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 0.9;
  band.frequency.setValueAtTime(160, when);
  band.frequency.exponentialRampToValueAtTime(850, peak);
  band.frequency.exponentialRampToValueAtTime(220, end);
  air.connect(band).connect(swell(1.5));
  air.start(when);
  // Two notes too close together to tell apart, which makes them throb
  const deep = swell(0.09);
  for (const hz of [82, 85.5]) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(hz * 0.6, when);
    o.frequency.exponentialRampToValueAtTime(hz, peak);
    o.frequency.exponentialRampToValueAtTime(hz * 0.75, end);
    o.connect(deep);
    o.start(when);
    o.stop(end);
  }
  air.onended = () => all.disconnect();
}

/** Wind going past faster and faster, from one moment to another, in seconds. Gives back a way to cut it short. */
export function rush(from: number, until: number) {
  if (!mixer || mixer.ctx.state !== 'running') return () => {};
  const { ctx } = mixer;
  const [start, end] = [ctx.currentTime + from, ctx.currentTime + until];
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.1;
  band.frequency.setValueAtTime(180, start);
  band.frequency.exponentialRampToValueAtTime(1100, end);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(0.32, start + 0.5);
  g.gain.linearRampToValueAtTime(0.5, end - 0.5);
  g.gain.linearRampToValueAtTime(0, end);
  source.connect(band).connect(g).connect(mixer.effects);
  source.start(start);
  source.stop(end);
  source.onended = () => g.disconnect();
  return () => source.stop();
}

/**
 * The music makes way for one of these, and only one plays at a time: two things worth a fanfare in one moment get the first.
 * With `over` it is a small sound that plays over whatever else there is.
 */
export function playTune(id: Tune, { volume = 0.9, over = false } = {}) {
  const buffer = tunes.get(id);
  if (!mixer || !buffer || mixer.ctx.state !== 'running') return;
  const { ctx, music } = mixer;
  if (!over && ctx.currentTime < tuneEnds) return;
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  const g = ctx.createGain();
  g.gain.value = volume;
  s.connect(g).connect(mixer.effects);
  s.start();
  if (!over) {
    tuneEnds = ctx.currentTime + buffer.duration;
    music.gain.setTargetAtTime(loud(settings.music) * 0.25, ctx.currentTime, 0.08);
  }
  s.onended = () => {
    g.disconnect();
    if (!over) music.gain.setTargetAtTime(loud(settings.music), ctx.currentTime, 0.5);
  };
}

/** Something that never stops, like the rain. Its volume follows `gain`. */
export function playLoop(file: string, seconds: number): { gain: GainNode; pan: StereoPannerNode } | null {
  if (!mixer) return null;
  const { ctx } = mixer;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const pan = ctx.createStereoPanner();
  gain.connect(pan).connect(mixer.effects);
  fetchSound(ctx, file).then(
    (buffer) => {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      // The file runs on past both ends of the loop, so the join never falls in a decoder's padding.
      s.loopStart = 0.2;
      s.loopEnd = 0.2 + seconds;
      s.connect(gain);
      s.start(0, 0.2);
    },
    (e) => console.warn(`No ${file}:`, e),
  );
  return { gain, pan };
}
