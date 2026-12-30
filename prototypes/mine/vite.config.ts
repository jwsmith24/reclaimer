import { cpSync, createReadStream, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { MODELS } from './models';

const here = dirname(fileURLToPath(import.meta.url));
const models = join(here, '../../public/models');

export default defineConfig({
  root: here,
  base: './',
  publicDir: false,
  server: { host: true, port: 5180 },
  build: { chunkSizeWarningLimit: 4000 },
  plugins: [
    {
      // Only the few models it uses, rather than all of the game's
      name: 'borrowed-models',
      configureServer(server) {
        server.middlewares.use('/models', (req, res, next) => {
          const name = decodeURIComponent((req.url ?? '').split('?')[0]).slice(1);
          if (!MODELS.includes(name) || !existsSync(join(models, name))) return next();
          createReadStream(join(models, name)).pipe(res);
        });
      },
      closeBundle() {
        for (const m of MODELS) {
          mkdirSync(dirname(join(here, 'dist/models', m)), { recursive: true });
          cpSync(join(models, m), join(here, 'dist/models', m));
        }
      },
    },
  ],
});
