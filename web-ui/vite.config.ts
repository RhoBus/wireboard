import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

const API = process.env.WIREBOARD_PORT ?? '4317';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@schema': fileURLToPath(new URL('../server/schema.ts', import.meta.url)) } },
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: { '/api': `http://127.0.0.1:${API}`, '/ws': { target: `ws://127.0.0.1:${API}`, ws: true } },
  },
  build: { outDir: '../dist/web', emptyOutDir: true },
});
