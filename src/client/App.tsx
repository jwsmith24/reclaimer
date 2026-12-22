import { useEffect, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { installKeyboard, installMouse } from './controller';
import { Hud } from './hud/Hud';
import { installInputKind, installTouch } from './touch';
import { Scene } from './scene/Scene';
import { uiStore, useGame } from './store';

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
          // Phones have very fine screens and small graphics chips.
          dpr={[1, uiStore.get().touch ? 1.5 : 2]}
          camera={{ fov: 60, near: 0.1, far: 400, position: [0, 10, -40] }}
          gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
          onCreated={({ gl }) => {
            gl.shadowMap.type = THREE.PCFSoftShadowMap;
          }}
        >
          {ready && <Scene />}
        </Canvas>
      </div>
      {ready && <Hud />}
    </div>
  );
}
