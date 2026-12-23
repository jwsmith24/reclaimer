// The streams: one falls from the ridge and ends in a pond in the woods, and the other runs through town and turns the mill.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry32 } from '../../core/world';
import type { Stream } from '../../core/world';
import { config, world } from '../store';
import { ForestModel, OwnModel } from './Forest';

const h = (x: number, z: number) => world.groundAt(x, z);
/** Half the width of the surface. The banks hide its edges. */
const HALF = 2.1;

function makeWater({ points: stream, pond }: Stream) {
  const at: number[] = [];
  const uv: number[] = [];
  /** How near the edge, how steeply it falls, and how still it lies. */
  const how: number[] = [];
  const index: number[] = [];
  let along = 0;
  stream.forEach((p, i) => {
    const [a, b] = [stream[Math.max(0, i - 1)], stream[Math.min(stream.length - 1, i + 1)]];
    const gap = Math.hypot(b.x - a.x, b.z - a.z);
    const d = { x: (b.x - a.x) / gap, z: (b.z - a.z) / gap };
    if (i) along += Math.hypot(p.x - a.x, p.z - a.z);
    for (let k = 0; k < 5; k++) {
      const w = (k / 2 - 1) * HALF;
      at.push(p.x + d.z * w, p.level, p.z - d.x * w);
      uv.push(w, along);
      // It gives way to the pond's own surface at the shore.
      const inPond = !pond ? 0 : Math.min(1, Math.max(0, (pond.r + 1 - Math.hypot(p.x - pond.x, p.z - pond.z)) / 1.5));
      how.push(Math.max(Math.abs(w) / HALF, inPond), Math.min(1, Math.max(0, ((a.level - b.level) / gap - 0.12) / 0.4)), 0);
      if (i && k) {
        const n = i * 5 + k;
        index.push(n - 6, n - 5, n - 1, n - 1, n - 5, n);
      }
    }
  });
  if (pond) {
    const first = at.length / 3;
    const { level } = stream[stream.length - 1];
    const ROUND = 36;
    for (let r = 0; r <= 4; r++) {
      const reach = [0, 0.5, 1, 1 + HALF / 2 / pond.r, 1 + HALF / pond.r][r] * pond.r;
      for (let k = 0; k <= ROUND; k++) {
        const [x, z] = [Math.cos((k / ROUND) * Math.PI * 2) * reach, Math.sin((k / ROUND) * Math.PI * 2) * reach];
        at.push(pond.x + x, level + 0.004, pond.z + z);
        uv.push(x, z);
        how.push(Math.max(0, reach - pond.r) / HALF, 0, 1);
        if (r && k) {
          const n = first + r * (ROUND + 1) + k;
          index.push(n - ROUND - 2, n - 1, n - ROUND - 1, n - ROUND - 1, n - 1, n);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('how', new THREE.Float32BufferAttribute(how, 3));
  g.setIndex(index);
  return g;
}

const waterMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: { value: 0 } },
    vertexShader: `
      #include <fog_pars_vertex>
      attribute vec3 how;
      varying vec2 vAt; varying vec3 vToEye; varying vec3 vHow;
      void main() {
        vAt = uv; vHow = how;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vToEye = cameraPosition - position;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uTime; varying vec2 vAt; varying vec3 vToEye; varying vec3 vHow;
      #include <common>
      #include <fog_pars_fragment>
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        // Faster in the middle, and drawn out along the way it runs
        float across = vHow.x, falls = vHow.y, still = vHow.z;
        float t = uTime * 1.1;
        vec2 p = vec2(vAt.x * 3.4 + 0.9 * noise(vec2(vAt.x * 0.8, vAt.y * 0.6 - t * 0.4)), vAt.y * 1.1);
        float ripple = noise(p - vec2(0.0, t)) * 0.5 + noise(p * vec2(2.3, 2.4) + vec2(3.0, -t * 2.1)) * 0.3 + noise(p * vec2(5.1, 4.3) + vec2(9.0, -t * 3.4)) * 0.2;
        // On the pond it only stirs, every way at once
        float stir = noise(vAt * 1.3 + vec2(t * 0.16, t * 0.1)) * 0.55 + noise(vAt * 2.9 - vec2(t * 0.12, -t * 0.2)) * 0.45;
        ripple = mix(ripple, 0.5 + (stir - 0.5) * 0.45, still);
        float glance = 1.0 - abs(normalize(vToEye).y);
        vec3 deep = vec3(0.012, 0.018, 0.015), sky = vec3(0.13, 0.16, 0.17);
        vec3 c = mix(deep, sky, clamp(0.08 + 0.6 * glance * glance + (ripple - 0.5) * 0.9, 0.0, 1.0));
        // Thin threads of white where it is shallow and quick
        float thread = noise(vec2(vAt.x * 7.0 + 2.0 * noise(p * 0.7), vAt.y * 0.9 - t * 1.3));
        float foam = smoothstep(0.74, 0.92, thread * (0.8 + 0.4 * ripple) + 0.10 * smoothstep(0.35, 0.75, across)) * (1.0 - still);
        // White water where it comes down the hillside
        float white = noise(vec2(vAt.x * 5.0, vAt.y * 0.8 - t * 2.6)) * 0.6 + noise(vec2(vAt.x * 11.0, vAt.y * 1.7 - t * 4.2)) * 0.4;
        foam = max(foam, falls * smoothstep(0.25, 0.7, white));
        c = mix(c, vec3(0.34, 0.38, 0.38), foam * mix(0.5, 0.9, falls));
        gl_FragColor = vec4(c, 0.88 * (1.0 - smoothstep(0.45, 0.95, across)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Or Three.js draws it twice, and looks for its shaders again each time.
    forceSinglePass: true,
    fog: true,
  });

/** Stones and ferns along both banks, boulders where the water falls, and rushes round the pond. */
function makeBanks({ points: stream, pond }: Stream) {
  const rand = mulberry32(71);
  const { mill, town } = config.zone;
  const out: { name: string; x: number; z: number; scale: number; yaw: number; sink: number }[] = [];
  const add = (name: string, x: number, z: number, scale: number, sink: number) => out.push({ name, x, z, scale, yaw: rand() * 6.3, sink });
  for (let i = 2; i < stream.length - 1; i += 2) {
    const [a, p, b] = [stream[i - 1], stream[i], stream[i + 1]];
    const gap = Math.hypot(b.x - a.x, b.z - a.z);
    const d = { x: (b.x - a.x) / gap, z: (b.z - a.z) / gap };
    const falls = (a.level - b.level) / gap > 0.2;
    const side = i % 4 ? 1 : -1;
    const beside = (w: number) => [p.x + d.z * w * side, p.z - d.x * w * side] as const;
    // Kept clear round the wheel and under the bridge
    if (Math.hypot(p.x - mill.wheel.x, p.z - mill.wheel.z) < 4 || Math.abs(p.z - town.bridge.z) < 4 || (pond && Math.hypot(p.x - pond.x, p.z - pond.z) < pond.r + 1)) continue;
    if (falls) {
      add('rock_b', ...beside(1.9 + rand() * 0.7), 0.7 + rand() * 0.7, 0.25);
      add(rand() < 0.5 ? 'rock_a' : 'rock_c', ...beside(-1.6 - rand() * 0.6), 0.5 + rand() * 0.6, 0.15);
      if (rand() < 0.4) add('rock_c', ...beside(rand() - 0.5), 0.4 + rand() * 0.3, 0.05);
    } else if (rand() < 0.5) add(rand() < 0.5 ? 'rock_a' : 'rock_c', ...beside(1.1 + rand() * 1.3), 0.22 + rand() * 0.4, 0.06);
    else add('fern', ...beside(2.7), 0.9 + rand() * 0.5, 0.05);
  }
  for (let k = 0; pond && k < 54; k++) {
    const a = rand() * Math.PI * 2;
    // In beds, with open shore between them
    const bed = Math.sin(a * 3 + 1) > -0.1;
    const reach = pond.r + (bed ? 0.7 + rand() * 1.1 : 1.5 + rand() * 1.4);
    const [x, z] = [pond.x + Math.cos(a) * reach, pond.z + Math.sin(a) * reach];
    if (stream.some((p, i) => i < stream.length - 6 && Math.hypot(p.x - x, p.z - z) < 1.6)) continue;
    if (bed) add('grass', x, z, 1.7 + rand() * 0.9, 0.05);
    else if (k % 2) add(k % 4 === 1 ? 'rock_a' : 'rock_c', x, z, 0.3 + rand() * 0.5, 0.08);
    else add('fern', pond.x + Math.cos(a) * (reach + 1.2), pond.z + Math.sin(a) * (reach + 1.2), 0.9 + rand() * 0.5, 0.05);
  }
  return out;
}

function MillWheel() {
  const { wheel, yaw } = config.zone.mill;
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.z += dt * 0.9;
  });
  const { level } = world.toStream(wheel)!;
  return (
    <group position={[wheel.x, level + 1.35, wheel.z]} rotation={[0, yaw, 0]}>
      <group ref={ref}>
        <OwnModel path="outpost/mill_wheel.glb" />
      </group>
      <OwnModel path="outpost/mill_wheel_frame.glb" />
    </group>
  );
}

export function Streams() {
  const { waters, material, banks } = useMemo(() => ({ waters: world.streams.map(makeWater), material: waterMaterial(), banks: world.streams.flatMap(makeBanks) }), []);
  useFrame((_, dt) => {
    material.uniforms.uTime.value += dt;
  });
  return (
    <group>
      {waters.map((water, i) => (
        <mesh key={i} geometry={water} material={material} raycast={() => null} />
      ))}
      {banks.map(({ name, x, z, scale, yaw, sink }, i) => (
        <ForestModel key={i} name={name} scale={scale} position={[x, h(x, z) - sink, z]} rotation={[0, yaw, 0]} raycast={() => null} />
      ))}
      <MillWheel />
    </group>
  );
}
