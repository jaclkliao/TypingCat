import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: { index: resolve('index.html'), obs: resolve('obs.html'), control: resolve('control.html') } } },
  server: { port: 5173, strictPort: true },
});
