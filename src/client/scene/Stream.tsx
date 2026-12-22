// The stream that comes up under the stony rise, runs behind the old mill and leaves the forest to the east.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry32 } from '../../core/world';
import { config, useGame, world } from '../store';
import { ForestModel, OwnModel } from './Forest';

const h = (x: number, z: number) => world.heightAt(x, z);
/** Half the width of the surface. The banks hide its edges. */
const HALF = 2.1;

function makeWater() {
  const line = new THREE.CatmullRomCurve3(config.zone.stream.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const length = line.getLength();
  const steps = Math.round(length / 0.6);
  const at: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const p = line.getPointAt(i / steps);
    const d = line.getTangentAt(i / steps);
    const { level } = world.toStream({ x: p.x, z: p.z })!;
    for (let k = 0; k < 5; k++) {
      const w = (k / 2 - 1) * HALF;
      at.push(p.x + d.z * w, level, p.z - d.x * w);
      uv.push(w, (i / steps) * length);
      if (i && k) {
        const n = i * 5 + k;
        index.push(n - 6, n - 5, n - 1, n - 1, n - 5, n);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

const waterMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: { value: 0 } },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec2 vAt; varying vec3 vToEye;
      void main() {
        vAt = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vToEye = cameraPosition - position;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uTime; varying vec2 vAt; varying vec3 vToEye;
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
        float across = abs(vAt.x) / ${HALF.toFixed(2)};
        float t = uTime * 1.1;
        vec2 p = vec2(vAt.x * 3.4 + 0.9 * noise(vec2(vAt.x * 0.8, vAt.y * 0.6 - t * 0.4)), vAt.y * 1.1);
        float ripple = noise(p - vec2(0.0, t)) * 0.5 + noise(p * vec2(2.3, 2.4) + vec2(3.0, -t * 2.1)) * 0.3 + noise(p * vec2(5.1, 4.3) + vec2(9.0, -t * 3.4)) * 0.2;
        float glance = 1.0 - abs(normalize(vToEye).y);
        vec3 deep = vec3(0.012, 0.018, 0.015), sky = vec3(0.13, 0.16, 0.17);
        vec3 c = mix(deep, sky, clamp(0.08 + 0.6 * glance * glance + (ripple - 0.5) * 0.9, 0.0, 1.0));
        // Thin threads of white where it is shallow and quick
        float thread = noise(vec2(vAt.x * 7.0 + 2.0 * noise(p * 0.7), vAt.y * 0.9 - t * 1.3));
        float foam = smoothstep(0.74, 0.92, thread * (0.8 + 0.4 * ripple) + 0.10 * smoothstep(0.35, 0.75, across));
        c = mix(c, vec3(0.34, 0.38, 0.38), foam * 0.5);
        gl_FragColor = vec4(c, 0.88 * (1.0 - smoothstep(0.45, 0.95, across)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });

/** Stones and ferns along both banks, thickest where the water comes up out of the ground. */
function makeBanks() {
  const rand = mulberry32(71);
  const { stream, mill } = config.zone;
  const line = new THREE.CatmullRomCurve3(stream.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const out: { name: string; x: number; z: number; scale: number; yaw: number; sink: number }[] = [];
  const add = (name: string, x: number, z: number, scale: number, sink: number) => out.push({ name, x, z, scale, yaw: rand() * 6.3, sink });
  const [sx, sz] = stream[0];
  for (const [dx, dz, scale] of [[1.4, 1.2, 1.5], [-0.6, 2.0, 1.2], [2.0, -0.7, 1.1], [0.3, 0.5, 0.8]]) add('rock_b', sx + dx, sz + dz, scale, 0.25);
  for (let i = 1; i < 34; i++) {
    const p = line.getPointAt(i / 34);
    const d = line.getTangentAt(i / 34);
    const side = i % 2 ? 1 : -1;
    const w = side * (1.1 + rand() * 1.3);
    const x = p.x + d.z * w;
    const z = p.z - d.x * w;
    // Kept clear round the wheel
    if (Math.hypot(x - mill.wheel.x, z - mill.wheel.z) < 2.6) continue;
    if (rand() < 0.55) add(rand() < 0.5 ? 'rock_a' : 'rock_c', x, z, 0.22 + rand() * 0.4, 0.06);
    else add('fern', p.x + d.z * side * 2.7, p.z - d.x * side * 2.7, 0.9 + rand() * 0.5, 0.05);
  }
  return out;
}

/** It turns once there is a saw for it to drive. */
function MillWheel() {
  const { wheel, yaw } = config.zone.mill;
  const mended = useGame((s) => s.jobs.includes('mill-saw'));
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (mended && ref.current) ref.current.rotation.z += dt * 0.7;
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

export function Stream() {
  const { water, material, banks } = useMemo(() => ({ water: makeWater(), material: waterMaterial(), banks: makeBanks() }), []);
  useFrame((_, dt) => {
    material.uniforms.uTime.value += dt;
  });
  return (
    <group>
      <mesh geometry={water} material={material} raycast={() => null} />
      {banks.map(({ name, x, z, scale, yaw, sink }, i) => (
        <ForestModel key={i} name={name} scale={scale} position={[x, h(x, z) - sink, z]} rotation={[0, yaw, 0]} raycast={() => null} />
      ))}
      <MillWheel />
    </group>
  );
}
