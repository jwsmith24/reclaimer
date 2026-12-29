// The spiders' nests, which can be burnt (jobs.json): each looks one way until it is done and another way after.
import { useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { JobConfig } from '../../core/config';
import { config, gameStore, localPlayer, onGameEvent, useGame, world } from '../store';
import { clickable } from './common';
import { Flames } from './Fire';
import { OwnModel } from './Forest';

/** How long each burns. */
const BURNS_MS = 9000;

function Job({ job: { id, x, z } }: { job: JobConfig }) {
  const done = useGame((s) => s.jobs.includes(id));
  const doing = useGame((s) => localPlayer(s)?.cast?.targetId === id);
  const [alight, setAlight] = useState(false);
  useEffect(() => {
    let timer = 0;
    const stop = onGameEvent((e) => {
      if (e.type !== 'jobDone' || e.jobId !== id) return;
      setAlight(true);
      timer = window.setTimeout(() => setAlight(false), BURNS_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [id]);
  return (
    <group position={[x, world.heightAt(x, z), z]} {...clickable(id, 'interact')}>
      <OwnModel path={done ? 'mine/nest_burnt.glb' : 'mine/nest.glb'} />
      <mesh position={[0, 0.9, 0]} visible={false}>
        <boxGeometry args={[1.4, 1.8, 1.4]} />
      </mesh>
      <group scale={alight ? [1.7, 1.5, 1.7] : 0.6} visible={alight || doing}>
        <Flames />
      </group>
    </group>
  );
}

/** One light does for all of them. It is always there, dark: every shader is built for a set number of lights, so a new one stops the game. */
function FireLight() {
  const light = useRef<THREE.PointLight>(null);
  const burning = useRef({ id: '', until: 0 });
  useEffect(() => onGameEvent((e) => void (e.type === 'jobDone' && (burning.current = { id: e.jobId, until: performance.now() + BURNS_MS }))), []);
  useFrame(() => {
    const target = localPlayer(gameStore.get()!)?.cast?.targetId;
    const alight = performance.now() < burning.current.until;
    const job = config.jobs.find((j) => j.id === (alight ? burning.current.id : target));
    if (!light.current) return;
    light.current.intensity = job ? (alight ? 30 : 8) : 0;
    if (job) light.current.position.set(job.x, world.heightAt(job.x, job.z) + (alight ? 1.8 : 0.7), job.z);
  });
  return <pointLight ref={light} color="#ff9a40" intensity={0} distance={14} decay={1.6} />;
}

export const Jobs = () => (
  <>
    {config.jobs.map((j) => (
      <Job key={j.id} job={j} />
    ))}
    <FireLight />
  </>
);
