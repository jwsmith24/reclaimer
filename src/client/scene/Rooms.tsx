// What every place under the ground shares: rooms whose walls get out of the camera's way, and a
// little light that goes with the player.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clickGround } from './common';
import { controller } from '../controller';
import { world } from '../store';
import { hasLantern, lanternAt } from './light';
import { useGltf } from './assets';
import { forestMaterial, geometryOf } from './Forest';

export function Rooms({ path, x, z = 0 }: { path: string; x: number; z?: number }) {
  const gltf = useGltf(path);
  /** Where the hero is, as the camera sees it. */
  const hero = useMemo(() => ({ value: new THREE.Vector3(0, 0, -1) }), []);
  const ground = useMemo(() => ({ value: 0 }), []);
  const { geometry, material } = useMemo(() => {
    const material = forestMaterial(0, false, 0, 0, true);
    // Walls show only from inside, so the camera can stand behind them and look in.
    material.side = THREE.FrontSide;
    // Any wall that still comes between the camera and the hero opens up around them.
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = (s, gl) => {
      compile(s, gl);
      s.uniforms.uHero = hero;
      s.uniforms.uGround = ground;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uHero;\nuniform float uGround;').replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        vec3 at = -vViewPosition;
        vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
        float upright = 1.0 - abs(dot(normalize(vNormal), up));
        // Stones seen from behind the wall they belong to
        if (upright > 0.3 && dot(vNormal, vViewPosition) < 0.0) discard;
        if (upright > 0.3 || cameraPosition.y + dot(at, up) - uGround > 0.5) {
          float along = dot(at, uHero) / dot(uHero, uHero);
          float gap = distance(at, uHero * along);
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (along < 0.93 && gap < 1.1 + 0.9 * grain) discard;
        }`,
      );
    };
    material.customProgramCacheKey = () => 'rooms';
    return { geometry: geometryOf(gltf), material };
  }, [gltf, hero, ground]);
  useFrame(({ camera }) => {
    ground.value = world.heightAt(controller.pos.x, controller.pos.z);
    hero.value.set(controller.pos.x, ground.value + 1, controller.pos.z).applyMatrix4(camera.matrixWorldInverse);
  });
  return <mesh geometry={geometry} material={material} position={[x, 0, z]} />;
}

/** Unseen: clicking bare floor clears the target, as it does outside. */
export function BareFloor({ x, z, size }: { x: number; z: number; size: [number, number] }) {
  return (
    <mesh position={[x, 0, z]} rotation={[-Math.PI / 2, 0, 0]} visible={false} onClick={clickGround}>
      <planeGeometry args={size} />
    </mesh>
  );
}

/** Underground there is hardly more than what gets in through your own eyes, until you have the lantern. */
export function CarriedLight() {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const l = light.current;
    if (!l) return;
    const t = clock.elapsedTime;
    const lit = hasLantern();
    if (lit) l.position.copy(lanternAt);
    else l.position.set(controller.pos.x, 2.6, controller.pos.z);
    l.color.set(lit ? '#ffc27a' : '#8fa3b8');
    l.distance = lit ? 19 : 6;
    l.intensity = lit ? 15 * (1 + 0.04 * Math.sin(t * 9) + 0.05 * Math.sin(t * 5.3)) : 5;
  });
  return <pointLight ref={light} decay={1} />;
}

/** A little light that goes with you, so a fight is never lost in the dark. */
export function Lantern({ bright = 6, reach = 10 }: { bright?: number; reach?: number }) {
  const light = useRef<THREE.PointLight>(null);
  useFrame(() => {
    light.current?.position.set(controller.pos.x - Math.sin(controller.yaw) * 0.6, 3, controller.pos.z - Math.cos(controller.yaw) * 0.6);
  });
  return <pointLight ref={light} color="#ffd2a0" intensity={bright} distance={reach} decay={1} />;
}
