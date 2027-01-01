// The edge of the clearing the gate opens on, and the goblins' and miners' camps: our own Blender-built models (see art/outpost.py), placed where the zone config puts them.
import { useMemo, useRef } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import * as THREE from 'three';
import { config, useGame, world } from '../store';
import { controller } from '../controller';
import { drawScrap } from '../scrap';
import { clickable, smoothing } from './common';
import { Flames } from './Fire';
import { ForestModel, OwnModel, Windowed } from './Forest';

const h = (x: number, z: number) => world.heightAt(x, z);
const model = (name: string) => `outpost/${name}.glb`;

/** One of these models at a spot relative to its parent. */
export const Prop = ({ name, ...props }: { name: string; scale?: number; burnt?: boolean } & Omit<ThreeElements['mesh'], 'scale'>) => (
  <OwnModel path={model(name)} {...props} />
);

/** One of these models standing on the ground at world x, z. */
export const Placed = ({ x, z, yaw = 0, sink = 0, ...props }: { name: string; x: number; z: number; yaw?: number; sink?: number; scale?: number }) => (
  <Prop position={[x, h(x, z) - sink, z]} rotation={[0, yaw, 0]} {...props} />
);

/**
 * Its models open up around the hero where they block the view, and let clicks through meanwhile. The size is the box
 * to test for clicks: width and depth around the middle, and height from the ground.
 */
export function SeeThrough({ size: [w, height, d], children, ...props }: { size: [number, number, number] } & ThreeElements['group']) {
  const group = useRef<THREE.Group>(null);
  const wasBlocked = useRef(false);
  const tmp = useMemo(() => ({ ray: new THREE.Ray(), to: new THREE.Vector3(), hit: new THREE.Vector3() }), []);
  const box = useMemo(() => new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, height, d / 2)), [w, height, d]);
  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    const { ray, to, hit } = tmp;
    const { x, z } = controller.pos;
    g.worldToLocal(to.set(x, h(x, z) + 1, z));
    g.worldToLocal(ray.origin.copy(camera.position));
    const far = ray.origin.distanceTo(to);
    ray.direction.copy(to).sub(ray.origin).normalize();
    const blocked = box.containsPoint(ray.origin) || (!!ray.intersectBox(box, hit) && hit.distanceTo(ray.origin) < far);
    if (blocked === wasBlocked.current) return;
    wasBlocked.current = blocked;
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.raycast = blocked ? () => {} : THREE.Mesh.prototype.raycast;
    });
  });
  return (
    <group ref={group} {...props}>
      <Windowed.Provider value={true}>{children}</Windowed.Provider>
    </group>
  );
}

/** A tent, which can be seen through when it's in the way. */
export const Tent = ({ name, x, z, yaw, burnt }: { name: 'tent' | 'tent_torn'; x: number; z: number; yaw: number; burnt?: boolean }) => (
  <SeeThrough size={[3.4, 2.4, 4.6]} position={[x, h(x, z), z]} rotation={[0, yaw, 0]}>
    <Prop name={name} burnt={burnt} />
  </SeeThrough>
);

/** Three big ones at the edge of the clearing. */
export function OldPines() {
  const { town } = config.zone;
  return (
    <group>
      {/* The camera can back into these, and their needles would be as wide as the screen. */}
      <Windowed.Provider value={true}>
        {town.trees.map((t) => (
          <ForestModel key={t.x} name="old_pine_b" position={[t.x, h(t.x, t.z) - 0.1, t.z]} rotation={[0, 2, 0]} />
        ))}
      </Windowed.Provider>
    </group>
  );
}

// --------------------------------------------------------------------------
// The abandoned mine camp and the ridge beyond it

/** The miners' strongbox. The lid stands open once the goblin chief's key has turned in it. */
function Strongbox() {
  const { x, z, yaw } = config.zone.strongbox;
  const lid = useRef<THREE.Group>(null);
  const open = useGame((s) => s.flags.strongboxOpened);
  const swing = useRef(open ? 1 : 0);
  useFrame((_, dt) => {
    swing.current += ((open ? 1 : 0) - swing.current) * smoothing(dt, 4);
    lid.current?.rotation.set(-1.85 * swing.current, 0, 0);
  });
  return (
    <group position={[x, h(x, z), z]} rotation={[0, yaw, 0]} {...clickable('strongbox', 'interact')}>
      <Prop name="strongbox" />
      <group ref={lid} position={[0, 0.72, -0.46]}>
        <Prop name="strongbox_lid" />
      </group>
    </group>
  );
}

/** What the scouts have been drawing, on a stump by their fire, until you pick it up. */
function ScrapOfPaper() {
  const { x, z } = config.zone.note;
  const taken = useGame((s) => s.flags.scoutNote);
  const paper = useMemo(() => {
    const g = new THREE.PlaneGeometry(0.5, 0.65, 6, 6).rotateX(-Math.PI / 2);
    // It has been rolled up, and the corners remember.
    const at = g.attributes.position;
    for (let i = 0; i < at.count; i++) at.setY(i, 0.07 * Math.abs(at.getX(i) / 0.25) ** 3 + 0.03 * Math.abs(at.getZ(i) / 0.325) ** 3);
    g.computeVertexNormals();
    const map = new THREE.CanvasTexture(drawScrap());
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return { g, m: new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide }) };
  }, []);
  return (
    <group position={[x, h(x, z), z]}>
      <ForestModel name="old_stump" scale={0.42} rotation={[0, 1, 0]} />
      {!taken && <mesh geometry={paper.g} material={paper.m} position={[0, 0.44, 0]} rotation={[0, 2.5, 0]} castShadow {...clickable('note', 'interact')} />}
    </group>
  );
}

/** Where goblins live, and what they leave lying about. */
export function GoblinCamps() {
  return config.zone.camps.map(({ id, fire, tents, totem }) => (
    <group key={id}>
      <group position={[fire.x, h(fire.x, fire.z), fire.z]}>
        <Prop name="road_camp" castShadow={false} />
        <group scale={[1, 0.6, 1]}>
          <Flames />
        </group>
        <pointLight position={[0, 1.4, 0]} color="#ff9a40" intensity={16} distance={12} decay={1.6} />
      </group>
      {tents.map((t, i) => (
        <Tent key={i} name="tent_torn" {...t} />
      ))}
      {totem && <Placed name="totem" {...totem} />}
      {id === 'clearing' && <ScrapOfPaper />}
      <Placed name="bones" x={fire.x + 2.6} z={fire.z - 2.4} yaw={1} />
      <Placed name="bones" x={fire.x - 3.4} z={fire.z + 1.6} yaw={3.4} scale={0.8} />
      <Placed name="crate_open" x={fire.x + 3.6} z={fire.z + 3.4} yaw={0.4} />
    </group>
  ));
}

export function MineCamp() {
  const c = config.zone.camp;
  const r = config.zone.ridge;
  const ogreDefeated = useGame((s) => s.flags.ogreDefeated);
  return (
    <group>
      {/* The old mine, dug into the north edge */}
      <Placed name="mine" x={c.x - 4} z={149} yaw={Math.PI} sink={0.15} />
      <Placed name="spoil" x={c.x + 5} z={c.z + 17} yaw={0.5} sink={0.1} />
      <Placed name="bones" x={c.x - 6.5} z={c.z - 1.5} yaw={0.6} />
      <Placed name="bones" x={c.x + 1.5} z={c.z + 2} yaw={2.4} scale={0.85} />
      <Placed name="crate" x={c.x - 9.5} z={c.z + 2.5} />
      <Placed name="crate_open" x={c.x + 12} z={c.z + 2} yaw={0.7} />
      <Placed name="crate_open" x={c.x - 12} z={c.z + 2} yaw={1.4} />
      <Placed name="barrel" x={c.x + 11} z={c.z + 3.2} />
      <Strongbox />
      {/* Rockfall at the ridge pass */}
      {[[-3, 2], [0, 4], [3, 1], [5, 5], [-1, 7], [2, 8]].map(([dx, dz], i) => (
        <ForestModel
          key={i}
          name={i % 2 ? 'rock_a' : 'rock_b'}
          scale={1.6 + (i % 3) * 0.5}
          position={[r.x + dx, h(r.x + dx, r.z + dz) - 0.2, r.z + dz]}
          rotation={[0, i * 1.3, 0]}
        />
      ))}
      <group position={[r.x - 4, h(r.x - 4, r.z - 3), r.z - 3]} rotation={[0, -0.7, 0]}>
        {ogreDefeated && <Prop name="signpost" />}
      </group>
    </group>
  );
}
