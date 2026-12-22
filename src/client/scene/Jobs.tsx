// Things to be put right (jobs.json): each looks one way until it is done and another way after.
import { useEffect, useState } from 'react';
import type { JobConfig } from '../../core/config';
import { config, onGameEvent, useGame, world } from '../store';
import { clickable } from './common';
import { Flames } from './Fire';
import { OwnModel } from './Forest';

const LOOKS: Record<JobConfig['look'], [before: string, after: string]> = {
  nest: ['mine/nest.glb', 'mine/nest_burnt.glb'],
  prop: ['mine/prop_cracked.glb', 'mine/prop_new.glb'],
  cart: ['outpost/mine_cart.glb', 'outpost/mine_cart_mended.glb'],
  totem: ['outpost/totem.glb', 'outpost/totem_burnt.glb'],
  trunk: ['outpost/windfall.glb', 'outpost/windfall_cut.glb'],
  roof: ['outpost/mill_holed.glb', 'outpost/mill_sound.glb'],
  saw: ['outpost/mill_saw_broken.glb', 'outpost/mill_saw.glb'],
};
/** What is put right by burning it, and for how long it burns. */
const BURNT: JobConfig['look'][] = ['nest', 'totem'];
const BURNS_MS = 9000;

function Job({ job }: { job: JobConfig }) {
  const { id, x, z, yaw = 0, look } = job;
  const done = useGame((s) => s.jobs.includes(id));
  const doing = useGame((s) => {
    const p = s.entities[s.playerId];
    return p.type === 'player' && p.cast?.targetId === id;
  });
  const [alight, setAlight] = useState(false);
  useEffect(() => {
    let timer = 0;
    const stop = onGameEvent((e) => {
      if (e.type !== 'jobDone' || e.jobId !== id || !BURNT.includes(look)) return;
      setAlight(true);
      timer = window.setTimeout(() => setAlight(false), BURNS_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [id, look]);
  const fire = BURNT.includes(look) && (alight || doing);
  return (
    <group position={[x, world.heightAt(x, z), z]} rotation={[0, yaw, 0]} {...clickable(id, 'interact')}>
      <OwnModel path={LOOKS[look][+done]} />
      <mesh position={[0, 0.9, 0]} visible={false}>
        <boxGeometry args={[1.4, 1.8, 1.4]} />
      </mesh>
      {fire && (
        <group scale={alight ? [1.7, 1.5, 1.7] : 0.6}>
          <Flames />
          <pointLight position={[0, 1.2, 0]} color="#ff9a40" intensity={alight ? 30 : 8} distance={14} decay={1.6} />
        </group>
      )}
    </group>
  );
}

export const Jobs = ({ place }: { place: JobConfig['place'] }) => config.jobs.filter((j) => j.place === place).map((j) => <Job key={j.id} job={j} />);
