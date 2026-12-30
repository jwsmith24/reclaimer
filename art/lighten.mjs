// A lighter version of a body for seeing it from further off: the same points with fewer triangles between them.
// Each piece `x` gets a second mesh `x_far` that shares its points and bones, so it costs little to download.
import { MeshoptSimplifier } from 'meshoptimizer';

/** What share of the triangles to keep, and how far the shape may stray for it, as a share of its size. */
const KEEP = 0.25;
/** The same for one with a relief, which shows much of what the triangles would. */
const KEEP_RELIEF = 0.15;
const STRAY = 0.012;
/** Cloth thinner than this, as a share of the height, is one layer from afar. Two would show through each other. */
const THIN = 0.006;
/** Where "gloss" comes in `SURFACES` in art/kit.py. Eyes are, and they are what one sees of a wolf at night. */
const GLOSS = 6;
/** Pieces smaller than this are left as they are. */
const WORTH = 300;

/** Adds them to a model. Does nothing if it has no bones, or has them already. Returns how many triangles it had, and has from afar. */
export async function lighten(doc) {
  await MeshoptSimplifier.ready;
  const root = doc.getRoot();
  const nodes = root.listNodes().filter((n) => n.getSkin() && n.getMesh());
  if (nodes.some((n) => n.getName().endsWith('_far'))) return null;
  let [full, far] = [0, 0];
  for (const node of nodes) {
    const [prim] = node.getMesh().listPrimitives();
    let index = Uint32Array.from(prim.getIndices().getArray());
    full += index.length / 3;
    if (index.length / 3 < WORTH) {
      far += index.length / 3;
      continue;
    }
    const at = floats(prim.getAttribute('POSITION'), 3);
    // Colors are painted on the points, so they have to be kept as carefully as the shape.
    const normal = floats(prim.getAttribute('NORMAL'), 3);
    const color = floats(prim.getAttribute('COLOR_0'), 3);
    index = outside(index, at, normal, color);
    // And so has where they are in the relief, or a piece would wear a bit of it from somewhere else.
    const uv = prim.getAttribute('TEXCOORD_0') && floats(prim.getAttribute('TEXCOORD_0'), 2);
    const size = uv ? 8 : 6;
    const looks = new Float32Array((at.length / 3) * size);
    for (let i = 0; i < at.length / 3; i++) {
      looks.set(normal.subarray(i * 3, i * 3 + 3), i * size);
      looks.set(color.subarray(i * 3, i * 3 + 3), i * size + 3);
      if (uv) looks.set(uv.subarray(i * 2, i * 2 + 2), i * size + 6);
    }
    const surface = prim.getAttribute('_SURFACE') && floats(prim.getAttribute('_SURFACE'), 1);
    const held = surface && Uint8Array.from(surface, (s) => (Math.round(s) === GLOSS ? 1 : 0));
    const target = Math.floor((index.length * (uv ? KEEP_RELIEF : KEEP)) / 3) * 3;
    const [fewer] = MeshoptSimplifier.simplifyWithAttributes(index, at, 3, looks, size, uv ? [0.3, 0.3, 0.3, 1, 1, 1, 6, 6] : [0.3, 0.3, 0.3, 1, 1, 1], held, target, STRAY, ['Permissive']);
    far += fewer.length / 3;
    const accessor = doc.createAccessor().setType('SCALAR').setArray(at.length / 3 > 65535 ? fewer : Uint16Array.from(fewer)).setBuffer(root.listBuffers()[0]);
    const light = prim.clone().setIndices(accessor);
    const mesh = doc.createMesh(`${node.getName()}_far`).addPrimitive(light);
    const twin = doc.createNode(`${node.getName()}_far`).setMesh(mesh).setSkin(node.getSkin()).setMatrix(node.getMatrix());
    const parent = node.getParentNode();
    if (parent) parent.addChild(twin);
    else root.listScenes()[0].addChild(twin);
  }
  return [full, far];
}

/** Leaves out the underside of thin things: points with a lighter one just across from them, facing the other way. */
function outside(index, at, normal, color) {
  const count = at.length / 3;
  let [low, high] = [Infinity, -Infinity];
  for (let i = 0; i < count; i++) [low, high] = [Math.min(low, at[i * 3 + 1]), Math.max(high, at[i * 3 + 1])];
  const thin = (high - low) * THIN;
  const cell = (i, k, d = 0) => Math.floor(at[i * 3 + k] / thin) + d;
  const cells = new Map();
  for (let i = 0; i < count; i++) {
    const key = `${cell(i, 0)},${cell(i, 1)},${cell(i, 2)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(i);
  }
  const apart = (i, j) => Math.hypot(at[i * 3] - at[j * 3], at[i * 3 + 1] - at[j * 3 + 1], at[i * 3 + 2] - at[j * 3 + 2]);
  const facing = (i, j) => normal[i * 3] * normal[j * 3] + normal[i * 3 + 1] * normal[j * 3 + 1] + normal[i * 3 + 2] * normal[j * 3 + 2];
  const light = (i) => color[i * 3] + color[i * 3 + 1] + color[i * 3 + 2];
  const under = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    for (let d = 0; d < 27 && !under[i]; d++) {
      const near = cells.get(`${cell(i, 0, (d % 3) - 1)},${cell(i, 1, (Math.floor(d / 3) % 3) - 1)},${cell(i, 2, Math.floor(d / 9) - 1)}`) ?? [];
      if (near.some((j) => apart(i, j) < thin && facing(i, j) < -0.97 && light(i) < light(j) * 0.75)) under[i] = 1;
    }
  }
  const kept = [];
  for (let t = 0; t < index.length; t += 3) if (!(under[index[t]] && under[index[t + 1]] && under[index[t + 2]])) kept.push(index[t], index[t + 1], index[t + 2]);
  return Uint32Array.from(kept);
}

function floats(accessor, size) {
  const out = new Float32Array(accessor.getCount() * size);
  const one = [];
  for (let i = 0; i < accessor.getCount(); i++) out.set(accessor.getElement(i, one).slice(0, size), i * size);
  return out;
}
