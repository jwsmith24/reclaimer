// The dark where things meet the ground. Their own undersides are darkened by the art scripts; this is the ground's side
// of it. Worked out once from whatever stands there, as a picture of the whole map that the ground is multiplied by.
import * as THREE from 'three';

/** The ground that is drawn, in meters. It reaches further north than south, so `middle` is where its center is along z. */
export const MAP = { width: 240, depth: 315, middle: 29.5 };

/** How wide one pixel is, in meters. */
const PIXEL = 240 / 1024;
const COLS = Math.round(MAP.width / PIXEL);
const ROWS = Math.round(MAP.depth / PIXEL);
/** Anything higher off the ground than this leaves no mark on it (meters). */
const REACH = 0.6;
/** How dark it gets right against something, from 0 to 1. */
const DARKEST = 0.62;
/** How many pixels it spreads each way, twice over. */
const SPREAD = 2;
/** The most time to spend without a break, in milliseconds. */
const SPELL = 10;

export const contacts = new THREE.DataTexture(new Uint8Array(COLS * ROWS), COLS, ROWS, THREE.RedFormat);
contacts.magFilter = THREE.LinearFilter;
contacts.minFilter = THREE.LinearMipmapLinearFilter;
contacts.generateMipmaps = true;
contacts.unpackAlignment = 1;

const colOf = (x: number) => Math.floor((x + MAP.width / 2) / PIXEL);
/** The first row is the far north, as it is on the ground's own coordinates. */
const rowOf = (z: number) => Math.floor((MAP.middle + MAP.depth / 2 - z) / PIXEL);

/** Something round, such as a trunk. */
export interface Round {
  x: number;
  z: number;
  r: number;
}

/** Spreads each value over its neighbors along one direction. */
function smear(from: Float32Array, to: Float32Array, step: number, line: number, start: number) {
  let sum = 0;
  const get = (i: number) => (i < 0 || i >= line ? 0 : from[start + i * step]);
  for (let i = 0; i < SPREAD; i++) sum += get(i);
  for (let i = 0; i < line; i++) {
    sum += get(i + SPREAD) - get(i - SPREAD - 1);
    to[start + i * step] = sum / (SPREAD * 2 + 1);
  }
}

/** Marks where these models and trunks touch the ground, in short spells so that nothing stops for it. */
export async function layContacts(meshes: THREE.Mesh[], rounds: Round[], groundAt: (x: number, z: number) => number) {
  let since = performance.now();
  const tired = () => performance.now() - since > SPELL;
  const rest = async () => {
    await new Promise((done) => setTimeout(done));
    since = performance.now();
  };
  const mark = new Float32Array(COLS * ROWS);
  const heights = new Float32Array(COLS * ROWS).fill(NaN);
  /** How high above the ground a point is. */
  const above = (p: THREE.Vector3) => {
    const [i, j] = [colOf(p.x), rowOf(p.z)];
    if (i < 0 || j < 0 || i >= COLS || j >= ROWS) return Infinity;
    const k = j * COLS + i;
    if (Number.isNaN(heights[k])) heights[k] = groundAt(p.x, p.z);
    return p.y - heights[k];
  };
  const touch = (x: number, z: number, height: number) => {
    const [i, j] = [colOf(x), rowOf(z)];
    if (height > REACH || i < 0 || j < 0 || i >= COLS || j >= ROWS) return;
    const k = j * COLS + i;
    mark[k] = Math.max(mark[k], 1 - Math.max(0, height) / REACH);
  };

  for (const { x, z, r } of rounds) {
    for (let j = rowOf(z + r); j <= rowOf(z - r); j++) {
      for (let i = colOf(x - r); i <= colOf(x + r); i++) {
        const [px, pz] = [(i + 0.5) * PIXEL - MAP.width / 2, MAP.middle + MAP.depth / 2 - (j + 0.5) * PIXEL];
        if (Math.hypot(px - x, pz - z) <= r) touch(px, pz, 0);
      }
    }
  }

  const matrix = new THREE.Matrix4();
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const { position } = mesh.geometry.attributes;
    const index = mesh.geometry.index!;
    const many = mesh instanceof THREE.InstancedMesh ? mesh : null;
    const points = Array.from({ length: position.count }, () => new THREE.Vector3());
    const high = new Float32Array(position.count);
    for (let n = 0; n < (many?.count ?? 1); n++) {
      matrix.copy(mesh.matrixWorld);
      if (many) matrix.multiply(many.getMatrixAt(n, new THREE.Matrix4()) ?? new THREE.Matrix4());
      for (let i = 0; i < position.count; i++) {
        if (i % 256 === 0 && tired()) await rest();
        high[i] = above(points[i].fromBufferAttribute(position, i).applyMatrix4(matrix));
      }
      // Along the edges, since a wall is often one face from the ground to the eaves
      for (let i = 0; i < index.count; i += 3) {
        if (i % 768 === 0 && tired()) await rest();
        for (let e = 0; e < 3; e++) {
          const [a, b] = [index.getX(i + e), index.getX(i + ((e + 1) % 3))];
          if (Math.min(high[a], high[b]) > REACH || !Number.isFinite(high[a] + high[b])) continue;
          const [p, q] = [points[a], points[b]];
          const steps = Math.ceil(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) / PIXEL) || 1;
          for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            touch(p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t, high[a] + (high[b] - high[a]) * t);
          }
        }
      }
    }
  }

  const other = new Float32Array(COLS * ROWS);
  for (let twice = 0; twice < 2; twice++) {
    for (let j = 0; j < ROWS; j++) {
      if (j % 16 === 0 && tired()) await rest();
      smear(mark, other, 1, COLS, j * COLS);
    }
    for (let i = 0; i < COLS; i++) {
      if (i % 16 === 0 && tired()) await rest();
      smear(other, mark, COLS, ROWS, i);
    }
  }
  const data = contacts.image.data as Uint8Array;
  // Next to a wall only half of what is around is wall, and next to a post far less.
  for (let k = 0; k < mark.length; k++) data[k] = 255 * DARKEST * Math.min(1, mark[k] * 2.4);
  contacts.needsUpdate = true;
}
