// The Thirsty Flask (art/shop.py), which stands in the camp with the other machines. It drinks what you brought, and shakes until it has made a potion of it.
import { useMemo, useRef } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { config, gameStore, localPlayer, useGame } from '../store';
import { Alive } from './Alive';
import { OwnModel } from './Forest';
import { GLASS } from './Jar';

const lathe = (at: [number, number][]) => new THREE.LatheGeometry(at.map(([r, y]) => new THREE.Vector2(r, y)), 28);
/** Wide at the hips, with a long throat and a lip for drinking. */
const PROFILE = lathe([[0, 0.012], [0.07, 0.014], [0.106, 0.04], [0.114, 0.075], [0.1, 0.112], [0.066, 0.142], [0.037, 0.166], [0.03, 0.2], [0.032, 0.232], [0.05, 0.25]]);
const DRINK = lathe([[0, 0.018], [0.066, 0.02], [0.1, 0.044], [0.107, 0.075], [0.098, 0.1], [0, 0.1]]);
const COLOR: Record<string, string> = { healthPotion: '#c4321f', energyPotion: '#e8a91c' };
const FED: Record<string, string> = { herb: '#8fb8a4', redcap: '#c23a28', glowcap: '#46e0b8' };
const PLAIN = new THREE.Color('#3c5a4a');

/** Drawn small, standing on its origin. */
function Flask({ drink, ...props }: ThreeElements['group'] & { drink?: React.Ref<THREE.Mesh> }) {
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

/** It was made to be held, and then it was made again, bigger. */
const BIG = 5.2;
/** Where its stand holds it, and how high up its lip is (meters). */
const STAND = 0.34;
const LIP = STAND + 0.25 * BIG;
const MOUTHFULS = 6;
/** Seconds between one mouthful and the next, and how long each is in the air. */
const EACH = 0.22;
const FLIES = 0.55;

export function ThirstyFlask() {
  const drink = useRef<THREE.Mesh>(null);
  const bites = useRef<THREE.Group>(null);
  const to = useMemo(() => new THREE.Color(), []);
  useFrame(({ clock }, dt) => {
    if (!drink.current) return;
    const s = clock.elapsedTime;
    const cast = localPlayer(gameStore.get()!)?.cast;
    const making = cast?.targetId === 'flask' ? cast.making : undefined;
    const since = making ? (Date.now() - cast!.startedAt) / 1000 : 0;
    const done = making ? Math.min(1, (Date.now() - cast!.startedAt) / (cast!.endsAt - cast!.startedAt)) : 0;
    drink.current.rotation.set(Math.sin(s * (making ? 9 : 1.3)) * (making ? 0.12 : 0.03), 0, Math.cos(s * (making ? 8 : 1.1)) * (making ? 0.12 : 0.03));
    const liquid = drink.current.material as THREE.MeshLambertMaterial;
    // It takes on what it was fed, begins to glow, and goes slowly back to being thirsty.
    if (making) liquid.color.copy(PLAIN).lerp(to.set(COLOR[making] ?? '#ffffff'), Math.min(1, done * 1.3));
    else liquid.color.lerp(PLAIN, Math.min(1, dt * 0.5));
    liquid.emissive.copy(liquid.color);
    liquid.emissiveIntensity = 0.15 + 0.5 * done;
    const fed = Object.keys(config.shops.flask.makes.find((m) => m.output === making)?.input ?? {});
    bites.current?.children.forEach((b, i) => {
      // One after another, from whoever stands before it, over the lip and in
      const k = making ? (since - i * EACH) / FLIES : 0;
      b.visible = k > 0 && k < 1;
      if (!b.visible) return;
      b.position.set((1 - k) * (i % 2 ? 0.14 : -0.14), THREE.MathUtils.lerp(1.05, LIP - 0.15, k) + Math.sin(k * Math.PI) * 0.45, (1 - k) * 1.05);
      b.rotation.set(s * 6 + i, s * 4, 0);
      ((b as THREE.Mesh).material as THREE.MeshLambertMaterial).color.set(FED[fed[i % fed.length]] ?? '#ffffff');
    });
  });
  return (
    <>
      <OwnModel path="shop/flask_stand.glb" />
      <group position={[0, STAND, 0]}>
        <Alive id="flask">
          <Flask drink={drink} scale={BIG} />
        </Alive>
      </group>
      <group ref={bites}>
        {Array.from({ length: MOUTHFULS }, (_, i) => (
          <mesh key={i} visible={false} raycast={() => {}}>
            <sphereGeometry args={[0.055, 8, 6]} />
            <meshLambertMaterial />
          </mesh>
        ))}
      </group>
    </>
  );
}
