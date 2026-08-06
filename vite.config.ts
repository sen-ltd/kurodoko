import { defineConfig } from 'vite';

export default defineConfig({
  base: '/portfolio/kurodoko/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
