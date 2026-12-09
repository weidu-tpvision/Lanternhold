import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  cacheDir: '.vite',
  server: {
    watch: {
      ignored: ['**/godot/**'],
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        pathtracer: path.resolve(import.meta.dirname, 'pathtracer.html'),
      },
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
