// A trial: the outpost on a clear evening, with the sun low behind the trees. Open the game with ?golden to see it.
import * as THREE from 'three';

export const golden = typeof location !== 'undefined' && new URLSearchParams(location.search).has('golden');

/** Towards the sun: low, beyond the gate. */
export const SUN_WAY = new THREE.Vector3(0.10, 0.36, 1).normalize();

/** The sky by direction. Mist takes the same color, so that the forest melts into it. */
export const EVENING = `
  vec3 evening(vec3 way, vec3 sun) {
    float up = max(way.y, 0.0);
    float near = max(dot(way, sun), 0.0);
    vec3 sky = mix(vec3(0.40, 0.33, 0.36), vec3(0.12, 0.22, 0.42), smoothstep(0.0, 0.50, up));
    sky += vec3(1.00, 0.50, 0.17) * pow(near, 9.0) * 0.70;
    sky += vec3(1.7, 1.05, 0.45) * pow(near, 60.0);
    return sky + vec3(9.0, 6.5, 3.6) * smoothstep(0.9990, 0.9996, near);
  }`;
