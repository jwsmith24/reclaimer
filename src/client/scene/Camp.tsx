// Your camp, wherever you have tipped it out (src/core/camp.ts), and how it gets out of its vase and back in.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { partOf, type Camp as Place } from '../../core/camp';
import { onGameEvent, useGame, world } from '../store';
import { clickable } from './common';
import { Flames } from './Fire';
import { OwnModel } from './Forest';
import { SeeThrough } from './Town';
import { Vase } from './Vase';

/** Seconds: each thing takes `flies` to land, and the last sets out at `last`. Going back is quicker. */
const OUT = { flies: 0.75, last: 0.55 };
const BACK = { flies: 0.4, last: 0.25 };
let moved = { at: -1e9, up: true };
onGameEvent((e) => {
  if (e.type === 'camp') moved = { at: performance.now(), up: e.up };
});

/** How much of something is out, when it is `order` of the way down the list. */
function outOf(order: number) {
  const t = (performance.now() - moved.at) / 1000;
  const { flies, last } = moved.up ? OUT : BACK;
  const k = THREE.MathUtils.clamp((t - order * last) / flies, 0, 1);
  return moved.up ? k : 1 - k;
}

const ORDER = { chest: 0, tent: 0.45, fire: 1 };

export function Camp() {
  // Only when it is somewhere else, and not with every tick
  const where = useGame((s) => (s.camp ? JSON.stringify(s.camp) : ''));
  const last = useRef('');
  if (where) last.current = where;
  // Still there while it goes back in
  const camp = useMemo(() => (last.current ? (JSON.parse(last.current) as Place) : null), [last.current]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = useRef<THREE.Group>(null);
  const things = useRef<Partial<Record<keyof typeof ORDER | 'vase', THREE.Group | null>>>({});
  const light = useRef<THREE.PointLight>(null);
  const spots = useMemo(() => {
    const on = ({ x, z }: { x: number; z: number }) => new THREE.Vector3(x, world.heightAt(x, z), z);
    const c = camp ?? { pos: { x: 0, z: 40 }, yaw: 0, wake: { x: 0, z: 38 } };
    // The vase lies where it was tipped out, between you and the fire.
    const [fx, fz] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    const mouth = on({ x: c.pos.x - fx * 1.05 - fz * 0.55, z: c.pos.z - fz * 1.05 + fx * 0.55 });
    return { yaw: c.yaw, mouth, fire: on(partOf(c, 'fire')), tent: on(partOf(c, 'tent')), chest: on(partOf(c, 'chest')) };
  }, [camp]);
  useFrame(({ clock }) => {
    const shown = !!where || outOf(0) > 0 || outOf(1) > 0;
    all.current!.visible = shown && !!camp;
    for (const name of ['chest', 'tent', 'fire'] as const) {
      const g = things.current[name];
      if (!g) continue;
      const k = outOf(ORDER[name]);
      const e = 1 - (1 - k) ** 3;
      g.position.lerpVectors(spots.mouth, spots[name], e);
      g.position.y += Math.sin(k * Math.PI) * 1.1;
      // A little too big as it lands, and then right
      g.scale.setScalar(Math.max(0.001, e * (1 + 0.14 * Math.sin(k * Math.PI))));
    }
    const t = clock.elapsedTime;
    if (light.current) light.current.intensity = shown && camp ? outOf(1) * 15 * (1 + Math.sin(t * 13) * 0.06 + Math.sin(t * 7.3) * 0.08) : 0;
  });
  return (
    <>
      {/* There all along, so that nothing stops for new shaders when it is wanted. */}
      <pointLight ref={light} position={[spots.fire.x, spots.fire.y + 1.3, spots.fire.z]} color="#ff9a40" intensity={0} distance={11} decay={1.6} />
      <group ref={all} visible={false}>
        <group ref={(g) => void (things.current.tent = g)} rotation={[0, spots.yaw + Math.PI, 0]}>
          <SeeThrough size={[3.4, 2.4, 4.6]} position={[0, 0, 0]}>
            <OwnModel path="outpost/tent.glb" />
          </SeeThrough>
        </group>
        <group ref={(g) => void (things.current.chest = g)} rotation={[0, spots.yaw + Math.PI + 0.5, 0]} {...clickable('camp-chest', 'interact')}>
          <OwnModel path="outpost/chest.glb" scale={0.85} />
        </group>
        <group ref={(g) => void (things.current.fire = g)} {...clickable('camp-fire', 'interact')}>
          <OwnModel path="outpost/campfire.glb" />
          <group position={[0, 0.1, 0]} scale={[0.8, 0.6, 0.8]}>
            <Flames />
          </group>
        </group>
        <Vase position={[spots.mouth.x, spots.mouth.y + 0.09, spots.mouth.z]} rotation={[Math.PI / 2, 0, -spots.yaw - 0.3, 'YXZ']} />
      </group>
    </>
  );
}
