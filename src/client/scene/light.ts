// The light the Everburning Lantern gives: whether there is any, and where it comes from.
import * as THREE from 'three';
import { localPlayer } from '../store';

export const hasLantern = () => !!localPlayer()?.upgrades.includes('lantern');
/** Where it is floating (CarriedLantern.tsx). */
export const lanternAt = new THREE.Vector3();
