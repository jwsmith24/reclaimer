// Bess's wagon, which is also her shop, and its two mules. They are there once she is. The models are in art/outpost.py
// and art/creatures.py.
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { config, useGame, world } from '../store';
import { clickable, smoothing, view } from './common';
import { useRig, type Rig } from './creatures';
import { contactShadow } from './Entities';
import { OwnModel } from './Forest';
import { SeeThrough } from './Town';

const { wagon } = config.zone.town;
const WHEEL = 0.69;
/** How far ahead of the middle of the wagon the mules stand. */
const TEAM = 3.35;

/** Stands, nods, and flicks its ears. */
function poseMule(r: Rig, time: number) {
  r.turn('neck', 0.02 * Math.sin(time * 0.9), 0.12 * Math.sin(time * 0.37));
  r.turn('head', 0, 0, 0.05 * Math.sin(time * 0.7));
  r.turn('tail1', 0.12 + 0.05 * Math.sin(time * 1.7), 0, 0.22 * Math.sin(time * 2.1) * (0.3 + 0.7 * Math.max(0, Math.sin(time * 0.6))));
  for (const [side, s] of [['l', 1], ['r', -1]] as const) {
    const flick = Math.max(0, Math.sin(time * 1.3 + s)) ** 12;
    r.turn(`ear_${side}`, 0.35 * flick, 0, -s * 0.25 * flick);
  }
}

function Mule({ side, seed }: { side: number; seed: number }) {
  const rig = useRig('creatures/mule.glb');
  const shadow = useMemo(contactShadow, []);
  const x = wagon.x + Math.cos(wagon.yaw) * side + Math.sin(wagon.yaw) * TEAM;
  const z = wagon.z - Math.sin(wagon.yaw) * side + Math.cos(wagon.yaw) * TEAM;
  const y = world.heightAt(x, z);
  useFrame(({ clock }, dt) => {
    const seen = view.sees(x, y + 0.9, z, 1.8);
    rig.show(seen, seen || view.seesShadow(x, y + 0.9, z, 1.8));
    rig.detail(view.distance(x, y + 0.9, z));
    if (!seen) return;
    poseMule(rig, clock.elapsedTime + seed * 7);
    rig.settle(smoothing(dt, 18));
  });
  return (
    <group position={[x, y, z]} rotation={[0, wagon.yaw, 0]}>
      <primitive object={rig.root} />
      <primitive object={shadow} position={[0, 0.03, 0]} scale={[1.2, 1, 2.6]} />
    </group>
  );
}

export function Wagon() {
  const here = useGame((s) => !!s.entities.wagon);
  if (!here) return null;
  return (
    <>
      <SeeThrough size={[2.4, 3, 4.6]} position={[wagon.x, world.heightAt(wagon.x, wagon.z), wagon.z]} rotation={[0, wagon.yaw, 0]} {...clickable('wagon', 'interact')}>
        <OwnModel path="outpost/road_wagon.glb" />
        {[-1.15, 1.15].flatMap((z) => [-0.98, 0.98].map((x) => (
          <group key={`${x} ${z}`} position={[x, WHEEL, z]}>
            <OwnModel path="outpost/road_wheel.glb" />
          </group>
        )))}
      </SeeThrough>
      <Mule side={-0.52} seed={0.1} />
      <Mule side={0.52} seed={0.62} />
    </>
  );
}
