// Compresses the models the art scripts wrote, for a smaller download, and gives those with bones a lighter version
// for further off (lighten.mjs). Run it after any of them:
//
//     npm run pack-models
//
// Positions stay 32-bit floats, since the skeletons and placements are worked out from them.
// Models already packed are left alone.
import fs from 'node:fs';
import path from 'node:path';
import { Logger, NodeIO, VertexLayout } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { reorder } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { lighten } from './lighten.mjs';

const root = path.join(import.meta.dirname, '../public/models');
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.WARN))
  .setVertexLayout(VertexLayout.SEPARATE)
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

let [before, after, packed] = [0, 0, 0];
for (const file of fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.glb'))) {
  const at = path.join(root, file);
  const doc = await io.read(at);
  if (doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === EXTMeshoptCompression.EXTENSION_NAME)) {
    if (!doc.getRoot().listSkins().length || !(await lighten(doc))) continue;
  } else {
    doc.setLogger(new Logger(Logger.Verbosity.WARN));
    await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }));
    await lighten(doc);
  }
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  before += fs.statSync(at).size;
  await io.write(at, doc);
  after += fs.statSync(at).size;
  packed++;
}
console.log(`Packed ${packed} models: ${(before / 1e6).toFixed(1)} MB to ${(after / 1e6).toFixed(1)} MB`);
