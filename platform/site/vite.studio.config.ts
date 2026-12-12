import { brotliCompressSync, constants } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Only immutable public assets. Compress the final bytes once, offline.
function precompress(): Plugin {
  return {
    name: 'studio-precompress',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        for (const item of Object.values(bundle)) {
          if (!/^assets\/[A-Za-z0-9_-]+\.(js|css|ttf)$/.test(item.fileName)) continue;
          const bytes=Buffer.from(item.type==='chunk'?item.code:item.source);
          const source=brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:8}});
          if (source.length<bytes.length) this.emitFile({type:'asset',fileName:item.fileName+'.br',source});
        }
      },
    },
  };
}

export default defineConfig({
  root: 'studio',
  publicDir: false,
  plugins: [react(),precompress()],
  build: { outDir: '../dist-studio', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0 },
});
