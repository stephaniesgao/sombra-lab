import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// - publicDir: the pipeline's processed outputs are served as-is (raw downloads are never served).
// Shared refuge parsing and location helpers are included in src/shared.
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE_PATH || '/',
  publicDir: '../data/processed',
  resolve: { alias: { papaparse: here('./node_modules/papaparse/papaparse.js') } },
  server: { port: 5181, fs: { allow: [here('..')] } },
  build: { chunkSizeWarningLimit: 2000 },
  test: { environment: 'node' },
});
