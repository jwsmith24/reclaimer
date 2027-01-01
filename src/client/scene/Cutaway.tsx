// The mage's shop has walls and a ceiling, and the camera is often on the far side of one. Whatever is between it and
// the room is left out of the picture: the ceiling slides down as the camera rises, and each wall as it backs out through it.
import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { config } from '../store';
import { controller } from '../controller';
import { useGltf } from './assets';
import { forestMaterial, geometryOf } from './Forest';

const { room } = config.zone.shop;
/** The middle of the room, and how far from it the faces of the walls are (art/shop.py). */
const MID = { x: (room.minX + room.maxX) / 2, z: 600 };
const WALLS = { x: 5.6, north: 4.6, south: 4.4 };
/** How deep what stands along each wall is, which goes with it. */
const DEEP = { x: 1.25, north: 0.6, south: 0.55 };

/** In GLSL: `cutAway(at)`, whether a point in the world is in the way. */
export const CUT = `
  bool cutAway(vec3 at) {
    vec3 cam = cameraPosition - vec3(${MID.x.toFixed(1)}, 0.0, ${MID.z.toFixed(1)});
    vec3 p = at - vec3(${MID.x.toFixed(1)}, 0.0, ${MID.z.toFixed(1)});
    if (p.y > mix(4.8, 2.7, smoothstep(2.9, 4.1, cam.y))) return true;
    if (p.y < 0.1) return false;
    float out_ = smoothstep(${(WALLS.x - 0.9).toFixed(2)}, ${(WALLS.x - 0.1).toFixed(2)}, abs(cam.x));
    if (out_ > 0.0 && p.x * sign(cam.x) > ${(WALLS.x + 0.1).toFixed(2)} - ${(DEEP.x + 0.1).toFixed(2)} * out_ * step(0.0, cam.x) - 0.25 * out_ * step(cam.x, 0.0)) return true;
    out_ = smoothstep(${(WALLS.north - 0.9).toFixed(2)}, ${(WALLS.north - 0.1).toFixed(2)}, cam.z);
    if (out_ > 0.0 && p.z > ${(WALLS.north + 0.1).toFixed(2)} - ${(DEEP.north + 0.1).toFixed(2)} * out_) return true;
    out_ = smoothstep(${(WALLS.south - 0.9).toFixed(2)}, ${(WALLS.south - 0.1).toFixed(2)}, -cam.z);
    return out_ > 0.0 && -p.z > ${(WALLS.south + 0.1).toFixed(2)} - ${(DEEP.south + 0.1).toFixed(2)} * out_;
  }`;

/** The same for something at `x` along the wall with the fire, that can't be cut by halves. */
export const hidden = (camera: THREE.Vector3, x: number) => x > MID.x + 4 && camera.x - MID.x > WALLS.x - 0.5;

const hero = { value: new THREE.Vector3(0, 0, -1) };

/** What the room and whatever is built into it are drawn with. It also opens up round the hero, as everything does. */
function made(lit: boolean) {
  const m = forestMaterial(0, false, 0, 0, true);
  const compile = m.onBeforeCompile;
  m.onBeforeCompile = (s, gl) => {
    compile(s, gl);
    s.uniforms.uHero = hero;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStands;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStands = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vStands;\nuniform vec3 uHero;\n${CUT}`).replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      if (cutAway(vStands)) discard;
      vec3 seenAt = -vViewPosition;
      float along = dot(seenAt, uHero) / dot(uHero, uHero);
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (along < 0.93 && vStands.y > 0.7 && distance(seenAt, uHero * along) < 0.8 + 0.6 * grain) discard;`,
    );
  };
  m.customProgramCacheKey = () => 'cutaway';
  if (lit) m.emissive.set('#ffe9a0').multiplyScalar(0.1);
  m.userData = { lit, twin: () => (lit ? PLAIN : LIT) };
  return m;
}
const PLAIN: THREE.Material = made(false);
const LIT: THREE.Material = made(true);

/** One of our own models, as part of the room. */
export function Cutaway({ path }: { path: string }) {
  return <mesh geometry={geometryOf(useGltf(path))} material={PLAIN} />;
}

/** Keeps track of the hero for it. While a new game is beginning there is none to be seen. */
export function CutRound({ round }: { round: boolean }) {
  useFrame(({ camera }) => {
    if (round) hero.value.set(controller.pos.x, 1, controller.pos.z).applyMatrix4(camera.matrixWorldInverse);
    else hero.value.set(0, 1e5, -1);
  });
  return null;
}

/** What shines by itself is brightest in the middle, so that it looks round. */
const SHINE = {
  vertexShader: `
    varying vec3 vShine;
    varying float vFacing;
    varying vec3 vStands;
    void main() {
      vShine = color.rgb;
      vStands = (modelMatrix * vec4(position, 1.0)).xyz;
      vec4 at = modelViewMatrix * vec4(position, 1.0);
      vFacing = abs(dot(normalize(normalMatrix * normal), normalize(at.xyz)));
      gl_Position = projectionMatrix * at;
    }`,
  fragmentShader: `
    varying vec3 vShine;
    varying float vFacing;
    varying vec3 vStands;
    ${CUT}
    void main() {
      if (cutAway(vStands)) discard;
      gl_FragColor = vec4(vShine * (0.2 + 0.7 * vFacing * vFacing * vFacing), 1.0);
      #include <colorspace_fragment>
    }`,
};

export function Shining({ path }: { path: string }) {
  const geometry = geometryOf(useGltf(path));
  const shine = useMemo(() => new THREE.ShaderMaterial({ ...SHINE, vertexColors: true }), []);
  useEffect(() => () => shine.dispose(), [shine]);
  return <mesh geometry={geometry} material={shine} raycast={() => {}} />;
}
