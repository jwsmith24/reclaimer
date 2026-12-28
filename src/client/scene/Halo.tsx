// The soft glow around what gives off light: fires, lit windows, lanterns and glowcaps. Each is one sheet that faces the
// camera and only adds light. Bloom over the whole picture would do the same for far more work, and would change the
// mist and the attack warnings with it.
import { useLayoutEffect, useMemo, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { standing } from './Forest';
import { LIT, SURFACE } from './surfaces';

const shared = { uTime: { value: 0 }, uMist: { value: new THREE.Vector2(1e5, 2e5) } };

function haloMaterial(color: string, strength: number, flicker: number) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uColor: { value: new THREE.Color(color).multiplyScalar(strength) }, uFlicker: { value: flicker } },
    vertexShader: /* glsl */ `
      uniform float uTime, uFlicker;
      uniform vec2 uMist;
      varying vec2 vAt;
      varying float vBright;
      void main() {
        vAt = position.xy * 2.0;
        mat4 place = modelMatrix;
        #ifdef USE_INSTANCING
          place = modelMatrix * instanceMatrix;
        #endif
        float size = length(place[0].xyz);
        vec4 mv = viewMatrix * vec4(place[3].xyz, 1.0);
        float away = -mv.z;
        float phase = place[3].x * 1.7 + place[3].z * 2.3;
        vBright = 1.0 + uFlicker * (sin(uTime * 13.0 + phase) + sin(uTime * 7.3 + phase * 1.6));
        // Gone in the mist, and when the camera is right up against it
        vBright *= (1.0 - smoothstep(uMist.x, uMist.y, away)) * smoothstep(0.8, 3.0, away);
        // It is as deep in the picture as a spot a little in front of what glows, so walls and logs next to that don't cut it off.
        vec4 front = projectionMatrix * vec4(mv.xy, min(mv.z + size * 0.35, -0.2), 1.0);
        gl_Position = projectionMatrix * vec4(mv.xy + position.xy * size, mv.z, 1.0);
        gl_Position.z = front.z / front.w * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vAt;
      varying float vBright;
      void main() {
        float d = max(0.0, 1.0 - length(vAt));
        gl_FragColor = vec4(uColor * vBright * d * d * (0.35 + 0.65 * d), 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

const KINDS = {
  fire: haloMaterial('#ff7a26', 0.12, 0.06),
  window: haloMaterial('#ff9a3c', 0.16, 0),
  fungus: haloMaterial('#3fd8bc', 0.14, 0),
};
const sheet = new THREE.PlaneGeometry(1, 1);
const unseen = () => null;

/** Keeps every halo in step with the clock and the mist. */
function useMist() {
  useFrame(({ clock, scene }) => {
    shared.uTime.value = clock.elapsedTime;
    if (scene.fog instanceof THREE.Fog) shared.uMist.value.set(scene.fog.near, scene.fog.far * 1.1);
  });
}

/** One halo, `size` meters across. */
export function Halo({ kind, size, y = 0 }: { kind: keyof typeof KINDS; size: number; y?: number }) {
  return <mesh geometry={sheet} material={KINDS[kind]} position={[0, y, 0]} scale={size} frustumCulled={false} renderOrder={5} raycast={unseen} />;
}

/** The middle of every lit pane and lantern in a model, and how wide each is. */
function panes(geometry: THREE.BufferGeometry): { at: THREE.Vector3; wide: number }[] {
  const kind = geometry.getAttribute(SURFACE);
  if (!kind) return [];
  const pos = geometry.getAttribute('position');
  const found: THREE.Box3[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i < kind.count; i++) {
    if (Math.round(kind.getX(i)) !== LIT) continue;
    p.fromBufferAttribute(pos, i);
    // Two windows are never as close as this, nor one as wide.
    const box = found.find((b) => b.getCenter(new THREE.Vector3()).distanceTo(p) < 0.75);
    if (box) box.expandByPoint(p);
    else found.push(new THREE.Box3(p.clone(), p.clone()));
  }
  return found.map((b) => ({ at: b.getCenter(new THREE.Vector3()), wide: b.getSize(p).length() }));
}

/** Halos for everything lit in the town's models, found once they are all in place, and drawn at once. */
export function WindowHalos() {
  const { scene } = useThree();
  const [spots, setSpots] = useState<THREE.Matrix4[]>([]);
  useMist();
  useLayoutEffect(() => {
    const above = scene.getObjectByName('above')!;
    above.updateWorldMatrix(true, true);
    const size = new THREE.Vector3();
    setSpots(
      standing(above, ['road']).flatMap((mesh) =>
        panes(mesh.geometry).map(({ at, wide }) => new THREE.Matrix4().makeScale(...size.setScalar(0.7 + wide * 1.5).toArray()).setPosition(at.applyMatrix4(mesh.matrixWorld))),
      ),
    );
  }, [scene]);
  const mesh = useMemo(() => {
    if (!spots.length) return null;
    const m = new THREE.InstancedMesh(sheet, KINDS.window, spots.length);
    spots.forEach((s, i) => m.setMatrixAt(i, s));
    m.frustumCulled = false;
    m.renderOrder = 5;
    m.raycast = unseen;
    return m;
  }, [spots]);
  return mesh && <primitive object={mesh} />;
}
