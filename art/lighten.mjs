// A lighter version of a body for seeing it from further off: the same points with fewer triangles between them.
// Each piece `x` gets a second mesh `x_far` that shares its points and bones, so it costs little to download.
import { MeshoptSimplifier } from 'meshoptimizer';

/** What share of the triangles to keep, and how far the shape may stray for it, as a share of its size. */
const KEEP = 0.25;
const STRAY = 0.012;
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
    const index = Uint32Array.from(prim.getIndices().getArray());
    full += index.length / 3;
    if (index.length / 3 < WORTH) {
      far += index.length / 3;
      continue;
    }
    const at = floats(prim.getAttribute('POSITION'), 3);
    // Colors are painted on the points, so they have to be kept as carefully as the shape.
    const normal = floats(prim.getAttribute('NORMAL'), 3);
    const color = floats(prim.getAttribute('COLOR_0'), 3);
    const looks = new Float32Array((at.length / 3) * 6);
    for (let i = 0; i < at.length / 3; i++) {
      looks.set(normal.subarray(i * 3, i * 3 + 3), i * 6);
      looks.set(color.subarray(i * 3, i * 3 + 3), i * 6 + 3);
    }
    // Merged across a seam, a piece would wear a bit of the relief from somewhere else.
    const seams = !!prim.getAttribute('TEXCOORD_0');
    const target = Math.floor((index.length * KEEP) / 3) * 3;
    const [fewer] = MeshoptSimplifier.simplifyWithAttributes(index, at, 3, looks, 6, [0.3, 0.3, 0.3, 1, 1, 1], null, target, STRAY, seams ? [] : ['Permissive']);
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

function floats(accessor, size) {
  const out = new Float32Array(accessor.getCount() * size);
  const one = [];
  for (let i = 0; i < accessor.getCount(); i++) out.set(accessor.getElement(i, one).slice(0, size), i * size);
  return out;
}
