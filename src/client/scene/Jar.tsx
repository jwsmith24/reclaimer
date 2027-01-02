// The camp the mage gives you, in a jar (art/shop.py), and how it comes out of it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { config, gameStore, localPlayer, onGameEvent, useGame, world } from '../store';
import { clickable } from './common';
import { OwnModel } from './Forest';

/** Seconds: each thing takes `flies` to get to its place, the last of them sets out at `last`, and the dome of light is gone by `dome`. */
export const UNPACK = { flies: 1.1, last: 0.9, dome: 2.2 };
let openedAt = -1e9;
onGameEvent((e) => {
  if (e.type === 'campUp') openedAt = performance.now();
});
/** Seconds since the lid came off. */
export const sinceLid = () => (performance.now() - openedAt) / 1000;

/** How far out of the jar something is that is `order` of the way down the list: 0 is still in it, and 1 is where it belongs. */
export function outOfJar(order: number) {
  const k = THREE.MathUtils.clamp((sinceLid() - order * UNPACK.last) / UNPACK.flies, 0, 1);
  return 1 - (1 - k) ** 3;
}

/** Of anything in glass: hardly there, but for its edges. */
export const GLASS = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  vertexShader: `
    varying vec3 vNormal;
    varying vec3 vEye;
    void main() {
      vec4 at = modelViewMatrix * vec4(position, 1.0);
      vNormal = normalize(normalMatrix * normal);
      vEye = normalize(-at.xyz);
      gl_Position = projectionMatrix * at;
    }`,
  fragmentShader: `
    varying vec3 vNormal;
    varying vec3 vEye;
    void main() {
      float rim = pow(1.0 - abs(dot(vNormal, vEye)), 2.5);
      float glint = pow(max(dot(vNormal, normalize(vec3(-0.5, 0.7, 0.6))), 0.0), 90.0) + 0.4 * pow(max(dot(vNormal, normalize(vec3(0.7, 0.2, 0.6))), 0.0), 60.0);
      gl_FragColor = vec4(mix(vec3(0.30, 0.62, 0.62), vec3(0.95), glint), min(1.0, 0.07 + rim * 0.6 + glint));
      #include <colorspace_fragment>
    }`,
});
/** Straight sides, a shoulder, and a wide mouth with a lip for the string to hold on to. */
const PROFILE = new THREE.LatheGeometry(
  ([[0, 0], [0.108, 0.002], [0.12, 0.012], [0.123, 0.03], [0.123, 0.15], [0.118, 0.17], [0.1, 0.186], [0.088, 0.194], [0.086, 0.208], [0.093, 0.214], [0.093, 0.22]] as const).map(([r, y]) => new THREE.Vector2(r, y)),
  36,
);

/** About two fists tall, standing on its origin. The fire in it is burning already. */
export function Jar(props: ThreeElements['group']) {
  const fire = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    fire.current?.scale.set(1, 1.5 + Math.sin(t * 13) * 0.2 + Math.sin(t * 7.3) * 0.2, 1);
  });
  return (
    <group {...props}>
      <OwnModel path="shop/camp_jar.glb" raycast={() => {}} />
      <mesh ref={fire} position={[0.04, 0.1, 0.032]} raycast={() => {}}>
        <coneGeometry args={[0.009, 0.018, 7]} />
        <meshBasicMaterial color="#ffb040" />
      </mesh>
      <mesh geometry={PROFILE} material={GLASS} renderOrder={2} raycast={() => {}} />
    </group>
  );
}

const DOME = {
  vertexShader: `
    varying vec3 vNormal;
    varying vec3 vEye;
    varying float vUp;
    void main() {
      vec4 at = modelViewMatrix * vec4(position, 1.0);
      vNormal = normalize(normalMatrix * normal);
      vEye = normalize(-at.xyz);
      vUp = position.y;
      gl_Position = projectionMatrix * at;
    }`,
  fragmentShader: `
    uniform float uLeft;
    varying vec3 vNormal;
    varying vec3 vEye;
    varying float vUp;
    void main() {
      float rim = pow(1.0 - abs(dot(vNormal, vEye)), 2.0);
      float foot = smoothstep(0.16, 0.0, vUp);
      gl_FragColor = vec4(mix(vec3(0.35, 0.85, 0.95), vec3(1.0, 0.85, 0.5), foot), (rim * 0.5 + foot * 0.6 + 0.05) * uLeft);
      #include <colorspace_fragment>
    }`,
};

const SPOT = new THREE.Vector3(config.zone.jar.x, world.heightAt(config.zone.jar.x, config.zone.jar.z), config.zone.jar.z);
/** Where it all comes from. */
export const MOUTH = SPOT.clone().setY(SPOT.y + 0.35);
const BIG = 1.7;

/** A ring of light where there is room for a camp. You put the jar down in it and take the lid off: a dome of light goes out over the clearing, and the camp comes with it. */
export function CampInAJar() {
  const up = useGame((s) => s.flags.campUp);
  // Whoever comes back to a camp that is up has no more use for any of this. Behind the title it is up too, until a new game begins.
  const [over, setOver] = useState(up);
  useEffect(() => {
    if (!up) return setOver(false);
    const t = setTimeout(() => setOver(true), Math.max(0, UNPACK.dome + 0.5 - sinceLid()) * 1000);
    return () => clearTimeout(t);
  }, [up]);
  return over ? null : <Opening />;
}

function Opening() {
  const jar = useRef<THREE.Group>(null);
  const dome = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const light = useMemo(() => new THREE.ShaderMaterial({ ...DOME, uniforms: { uLeft: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), []);
  useEffect(() => () => light.dispose(), [light]);
  useFrame(({ clock }) => {
    const [b, d, r] = [jar.current, dome.current, ring.current];
    if (!b || !d || !r) return;
    const s = gameStore.get()!;
    const cast = localPlayer(s)?.cast;
    const now = cast?.targetId === 'jar';
    const t = sinceLid();
    const spot = s.entities.jar;
    r.visible = spot.type === 'structure' && !spot.spent;
    r.scale.setScalar(1 + Math.sin(clock.elapsedTime * 2.2) * 0.04);
    (r.material as THREE.MeshBasicMaterial).opacity = now ? 0.9 : 0.5 + Math.sin(clock.elapsedTime * 2.2) * 0.2;
    b.visible = now || t < UNPACK.last;
    if (now) {
      // It can't wait to get out.
      const k = Math.min(1, (Date.now() - cast.startedAt) / (config.zone.jar.seconds * 1000));
      b.rotation.set(Math.sin(performance.now() / 23) * 0.09 * k * k, 0.6, Math.cos(performance.now() / 19) * 0.09 * k * k);
      b.scale.setScalar(BIG * Math.min(1, k * 8));
    } else b.scale.setScalar(BIG * Math.max(0.001, 1 - (t / UNPACK.last) ** 2));
    d.visible = t < UNPACK.dome;
    if (!d.visible) return;
    const out = 1 - (1 - Math.min(1, t / UNPACK.dome)) ** 3;
    d.scale.set(16 * out, 9 * out, 16 * out);
    light.uniforms.uLeft.value = (1 - t / UNPACK.dome) ** 1.5;
  });
  return (
    <group position={SPOT}>
      <Jar ref={jar} visible={false} />
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]} raycast={() => {}}>
        <ringGeometry args={[0.78, 0.9, 48]} />
        <meshBasicMaterial color="#ffd98a" transparent opacity={0.6} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      {/* Unseen, to click on */}
      <mesh position={[0, 0.3, 0]} visible={false} {...clickable('jar', 'interact')}>
        <cylinderGeometry args={[1, 1, 0.8, 12]} />
      </mesh>
      <mesh ref={dome} material={light} visible={false} renderOrder={5} raycast={() => {}}>
        <sphereGeometry args={[1, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
    </group>
  );
}
