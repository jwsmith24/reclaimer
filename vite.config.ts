import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Only BASE_PATH is read; this avoids pulling in all of @types/node.
declare const process: { env: Record<string, string | undefined> };

export default defineConfig({
  // GitHub Pages serves the site from /<repo>/; the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  server: { host: true, port: 5173 },
});
