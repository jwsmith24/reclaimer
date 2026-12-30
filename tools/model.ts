// A model by itself, seen from four sides, and what each of its pieces costs. See docs/models.md.
//   npm run model -- hero --show face,hair,clothes,plate
//   npm run model -- hero --show axe                 one piece, filling the picture
//   npm run model -- creatures/ogre --near head      close to a bone, or a piece
//   npm run model -- folk/mage --clip talk           playing a clip from src/client/scene/clips
import { chromium } from '@playwright/test';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';
import type { photograph, Sitting } from './model.page';
import { OUT } from './studio.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { show: { type: 'string' }, near: { type: 'string' }, clip: { type: 'string' } } });
const [model] = positionals;
const file = `public/models/${model}.glb`;
if (!model || !existsSync(file)) {
  const all = readdirSync('public/models', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.glb'));
  throw new Error(`Name a model: ${all.map((f) => f.slice(0, -4)).join(', ')}.`);
}
const server = await createServer({ server: { port: 5201 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 2400, height: 1200 }, baseURL: server.resolvedUrls!.local[0] });
  // The dev server's React plugin wants its hot reloading set up, though nothing here is React.
  const quiet = '<script>window.__vite_plugin_react_preamble_installed__ = true; window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t;</script>';
  await page.route('**/photograph', (r) => r.fulfill({ contentType: 'text/html', body: `<body style="margin: 0">${quiet}</body>` }));
  await page.goto('/photograph');
  const sitting: Sitting = { model, show: values.show?.split(','), near: values.near, clip: values.clip, size: values.clip ? [330, 440] : [520, 760] };
  const { pieces, size } = await page.evaluate(async (sitting) => {
    const at = '/tools/model.page.ts';
    return ((await import(at)) as { photograph: typeof photograph }).photograph(sitting);
  }, sitting);
  await mkdir(OUT, { recursive: true });
  const out = `${OUT}/model-${model.replaceAll('/', '-')}.png`;
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: size[0], height: size[1] } });
  for (const { name, triangles } of pieces) console.log(`${String(triangles).padStart(7)}  ${name}`);
  console.log(`${(statSync(file).size / 1e6).toFixed(1)} MB in all\n${out}`);
} finally {
  await browser.close();
  await server.close();
}
