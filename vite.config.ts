import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `pnpm dev` runs this next to `wrangler dev`, which serves the API on port 8787.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
