import { lazy, Suspense, useEffect, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { installKeyboard, installMouse } from './controller';
import { Hud } from './hud/Hud';
import { installInputKind, installTouch } from './touch';
import { preloadModels } from './scene/assets';
import { FINEST, MIST_END, steady } from './scene/common';
import { useGame } from './store';

// The models, and the code that draws and moves them, come down side by side.
preloadModels();
const scene = import('./scene/Scene');
const Scene = lazy(() => scene.then((m) => ({ default: m.Scene })));

export function App() {
  const ready = useGame((s) => !!s);
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => installKeyboard(), []);
  useEffect(() => installInputKind(), []);
  useEffect(() => (viewport.current ? installTouch(viewport.current) : undefined), []);
  useEffect(() => (viewport.current ? installMouse(viewport.current) : undefined), []);
  return (
    <div className="app">
      <div className="viewport" ref={viewport}>
        <Canvas
          shadows
          dpr={FINEST}
          camera={{ fov: 60, near: 0.1, far: MIST_END + 2, position: [0, 10, -40] }}
          gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
          onCreated={({ gl, clock }) => {
            steady(clock);
            gl.shadowMap.type = THREE.PCFSoftShadowMap;
          }}
        >
          <Suspense fallback={null}>{ready && <Scene />}</Suspense>
        </Canvas>
      </div>
      {ready && <Hud />}
    </div>
  );
}
