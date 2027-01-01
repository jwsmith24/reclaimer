// The Thirsty Flask (art/shop.py): it is held up, fed, and shakes until it has made a potion of what it drank.
import { useMemo, useRef } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { config, gameStore, localPlayer, useGame } from '../store';
import { OwnModel } from './Forest';

/** Of anything in glass: hardly there, but for its edges. */
const GLASS = new THREE.ShaderMaterial({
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

const lathe = (at: [number, number][]) => new THREE.LatheGeometry(at.map(([r, y]) => new THREE.Vector2(r, y)), 28);
/** Wide at the hips, with a long throat and a lip for drinking. */
const PROFILE = lathe([[0, 0.012], [0.07, 0.014], [0.106, 0.04], [0.114, 0.075], [0.1, 0.112], [0.066, 0.142], [0.037, 0.166], [0.03, 0.2], [0.032, 0.232], [0.05, 0.25]]);
const DRINK = lathe([[0, 0.018], [0.066, 0.02], [0.1, 0.044], [0.107, 0.075], [0.098, 0.1], [0, 0.1]]);
const COLOR: Record<string, string> = { healthPotion: '#c4321f', energyPotion: '#e8a91c' };
const FED: Record<string, string> = { herb: '#8fb8a4', redcap: '#c23a28', glowcap: '#46e0b8' };
const PLAIN = new THREE.Color('#3c5a4a');

/** About as tall as a forearm is long, standing on its origin. */
export function Flask({ drink, ...props }: ThreeElements['group'] & { drink?: React.Ref<THREE.Mesh> }) {
  const dark = useGame((s) => localPlayer(s)!.upgrades.includes('darkIronStopper'));
  const color = useMemo(() => new THREE.MeshLambertMaterial({ color: PLAIN, emissive: PLAIN, emissiveIntensity: 0.15 }), []);
  return (
    <group {...props}>
      <group visible={!dark}>
        <OwnModel path="shop/flask.glb" raycast={() => {}} />
      </group>
      <group visible={dark}>
        <OwnModel path="shop/flask_dark.glb" raycast={() => {}} />
      </group>
      <mesh ref={drink} geometry={DRINK} material={color} raycast={() => {}} />
      <mesh geometry={PROFILE} material={GLASS} renderOrder={2} raycast={() => {}} />
    </group>
  );
}

const BITES = 5;
/** In blows: the last of it has gone in by then, and from then on it shakes. */
const FED_BY = 1.2;

/** In the hero's hands. */
export function FlaskAtWork() {
  const flask = useRef<THREE.Group>(null);
  const drink = useRef<THREE.Mesh>(null);
  const bites = useRef<THREE.Group>(null);
  const to = useMemo(() => new THREE.Color(), []);
  useFrame(({ clock }) => {
    const cast = localPlayer(gameStore.get()!)?.cast;
    if (cast?.blows?.kind !== 'brew' || !cast.making || !flask.current || !drink.current) return;
    const t = (Date.now() - cast.startedAt) / 1000 / config.player.swingSeconds;
    const done = Math.min(1, (Date.now() - cast.startedAt) / (cast.endsAt - cast.startedAt));
    const shake = Math.min(1, Math.max(0, t - FED_BY));
    const s = clock.elapsedTime;
    flask.current.rotation.set(Math.sin(s * 31) * 0.16 * shake, 0, Math.sin(s * 23) * 0.2 * shake);
    // It swells before it gives it up.
    flask.current.scale.setScalar(1.12 * (1 + shake * done * 0.12 + Math.sin(s * 17) * 0.03 * shake));
    flask.current.position.y = -0.17 + Math.abs(Math.sin(s * 13)) * 0.03 * shake;
    drink.current.rotation.set(Math.sin(s * 9) * 0.12 * shake, 0, Math.cos(s * 8) * 0.12 * shake);
    const liquid = drink.current.material as THREE.MeshLambertMaterial;
    // It takes on what it was fed, and begins to glow.
    liquid.color.copy(PLAIN).lerp(to.set(COLOR[cast.making] ?? '#ffffff'), Math.min(1, done * 1.3));
    liquid.emissive.copy(liquid.color);
    liquid.emissiveIntensity = 0.12 + 0.35 * shake * done;
    const fed = Object.keys(config.shops.flask.makes.find((m) => m.output === cast.making)?.input ?? {});
    bites.current?.children.forEach((b, i) => {
      // One after another, up out of the hand and down its throat
      const k = (t - (i / BITES) * (FED_BY - 0.5)) / 0.5;
      b.visible = k > 0 && k < 1;
      b.position.set((1 - k) * (i % 2 ? 0.2 : -0.2), Math.sin(k * Math.PI * 0.75) * 0.19 - Math.max(0, k - 0.8) * 0.3, 0.02);
      b.rotation.set(s * 6 + i, s * 4, 0);
      ((b as THREE.Mesh).material as THREE.MeshLambertMaterial).color.set(FED[fed[i % fed.length]] ?? '#ffffff');
    });
  });
  return (
    <>
      <group ref={flask}>
        <Flask drink={drink} />
      </group>
      <group ref={bites}>
        {Array.from({ length: BITES }, (_, i) => (
          <mesh key={i} visible={false}>
            <sphereGeometry args={[0.017, 7, 5]} />
            <meshLambertMaterial />
          </mesh>
        ))}
      </group>
    </>
  );
}
