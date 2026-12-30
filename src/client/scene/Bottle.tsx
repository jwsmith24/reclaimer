// The camp the mage gives you, in a bottle (art/shop.py), and how it comes out of it.
import { useMemo, useRef } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { controller } from '../controller';
import { config, gameStore, localPlayer, onGameEvent, world } from '../store';
import { OwnModel } from './Forest';

/** Seconds: each thing takes `flies` to get to its place, the last of them sets out at `last`, and the dome of light is gone by `dome`. */
export const UNPACK = { flies: 1.1, last: 0.9, dome: 2.2 };
/** And to go back: the last of it sets out at `last`, and takes `flies`. */
const PACK = { flies: 0.75, last: 0.55 };
let openedAt = -1e9;
let packedAt = -1e9;
/** Where the bottle was put down, measured from the camp's own clearing. */
export const mouth = new THREE.Vector3();
/** Seconds since the cork came out. */
export const sinceCork = () => (performance.now() - openedAt) / 1000;

/** How much of something that is `order` of the way down the list is still out, from 1 to 0, while the camp goes back in. */
export const stillOut = (order: number) => 1 - Math.min(1, Math.max(0, ((performance.now() - packedAt) / 1000 - order * PACK.last) / PACK.flies));

/** On the ground, an arm's length away and to one side, where you can see it past yourself. */
function putDown() {
  const { x, z, yaw } = { ...controller.pos, yaw: controller.yaw + 0.75 };
  const [bx, bz] = [x + Math.sin(yaw) * 1.1, z + Math.cos(yaw) * 1.1];
  const by = world.shiftAt(controller.pos);
  mouth.set(bx - by.x, world.heightAt(bx, bz), bz - by.z);
}
onGameEvent((e) => {
  if (e.type === 'campPacked') {
    packedAt = performance.now();
    openedAt = -1e9;
  }
  if (e.type !== 'campUp') return;
  packedAt = -1e9;
  openedAt = performance.now();
});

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
const PROFILE = new THREE.LatheGeometry(
  ([[0, 0], [0.07, 0.002], [0.1, 0.03], [0.117, 0.08], [0.112, 0.128], [0.085, 0.172], [0.05, 0.197], [0.034, 0.214], [0.033, 0.246], [0.039, 0.252]] as const).map(([r, y]) => new THREE.Vector2(r, y)),
  28,
);

/** About a hand and a half tall, standing on its origin. The fire in it is burning already. */
export function Bottle(props: ThreeElements['group']) {
  const fire = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    fire.current?.scale.set(1, 1.5 + Math.sin(t * 13) * 0.2 + Math.sin(t * 7.3) * 0.2, 1);
  });
  return (
    <group {...props}>
      <OwnModel path="shop/bottle.glb" />
      <mesh ref={fire} position={[0.04, 0.1, 0.032]}>
        <coneGeometry args={[0.009, 0.018, 7]} />
        <meshBasicMaterial color="#ffb040" />
      </mesh>
      <mesh geometry={PROFILE} material={GLASS} renderOrder={2} />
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

/** You put it down and pull the cork. A dome of light goes out over the clearing, and the camp comes with it. */
export function CampInABottle() {
  const bottle = useRef<THREE.Group>(null);
  const dome = useRef<THREE.Mesh>(null);
  const light = useMemo(() => new THREE.ShaderMaterial({ ...DOME, uniforms: { uLeft: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), []);
  const fire = config.zone.structures.find((s) => s.structure === 'campfire')!;
  const pulling = useRef(false);
  useFrame(() => {
    const [b, d] = [bottle.current, dome.current];
    if (!b || !d) return;
    const cast = localPlayer(gameStore.get()!)?.cast;
    const now = cast?.targetId === 'campfire';
    if (now && !pulling.current) putDown();
    pulling.current = now;
    const t = sinceCork();
    // The other way about, it stands there until everything is back in.
    const filling = (performance.now() - packedAt) / 1000 / (PACK.last + PACK.flies);
    b.visible = now || t < UNPACK.last || filling < 1.25;
    if (now) {
      // It can't wait to get out.
      const k = Math.min(1, (Date.now() - cast.startedAt) / (config.zone.bottle.seconds * 1000));
      b.position.copy(mouth);
      b.rotation.set(Math.sin(performance.now() / 23) * 0.09 * k, 0, Math.cos(performance.now() / 19) * 0.09 * k);
      b.scale.setScalar(1.5);
    } else if (filling < 1.25) b.scale.setScalar(1.5 * (1 + 0.12 * Math.abs(Math.sin(filling * 14)) * Math.max(0, 1 - filling)));
    else b.scale.setScalar(1.5 * Math.max(0.001, 1 - (t / UNPACK.last) ** 2));
    d.visible = t < UNPACK.dome;
    if (!d.visible) return;
    const out = 1 - (1 - Math.min(1, t / UNPACK.dome)) ** 3;
    d.position.lerpVectors(mouth, d.position.set(fire.x, world.heightAt(fire.x, fire.z), fire.z), out);
    d.scale.set(16 * out, 9 * out, 16 * out);
    light.uniforms.uLeft.value = (1 - t / UNPACK.dome) ** 1.5;
  });
  return (
    <>
      <Bottle ref={bottle} visible={false} />
      <mesh ref={dome} material={light} visible={false} renderOrder={5} raycast={() => {}}>
        <sphereGeometry args={[1, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
    </>
  );
}
