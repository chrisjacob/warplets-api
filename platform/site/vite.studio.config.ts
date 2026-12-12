import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: 'studio',
  publicDir: false,
  plugins: [react()],
  build: { outDir: '../dist-studio', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0 },
});
