import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  cacheDir: '.vite',
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
