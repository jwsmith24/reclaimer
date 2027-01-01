// The light the mage's lantern gives: whether there is any, and when it last flared.
import { localPlayer, onGameEvent } from '../store';

export const hasLantern = () => !!localPlayer()?.upgrades.includes('lantern');

/** How long a flare takes to die down (ms). */
const FADES = 900;
export const flare = { at: -1e9, radius: 0 };
onGameEvent((e) => {
  if (e.type === 'flashed') Object.assign(flare, { at: performance.now(), radius: e.radius });
});
/** How bright the flare still is, from 1 as it goes off to 0. */
export const flaring = () => Math.max(0, 1 - (performance.now() - flare.at) / FADES) ** 2;
/** How far through it is, from 0 to 1. */
export const flared = () => Math.min(1, (performance.now() - flare.at) / FADES);
