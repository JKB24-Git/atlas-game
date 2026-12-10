import { defineConfig } from 'vite';

// Relative base so the build works from any folder, e.g. GitHub Pages /atlas-game/.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
  },
});
