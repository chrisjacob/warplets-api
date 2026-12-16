import { brotliCompressSync, constants } from 'node:zlib';
import { relative, resolve } from 'node:path';
import { defineConfig, normalizePath, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Keep the public preview separate from the private operator, VM fixtures,
// optional vendor SDKs and the original application. Review shared imports
// deliberately, including lazy chunks and modules removed by tree shaking.
const shared = new Set([
  'studio/community/outrun.json',
  'site/src/wallet-adapters.ts', 'site/studio/preview-v1.json', 'domain/collections/policy.mjs',
  'security/canonical.mjs', 'server/base58.mjs',
  'earn/supported-post.mjs', 'earn/validation.mjs', 'studio/standard-v1.json', 'studio/community-v2.json', 'studio/participation-v3.json',
  'studio/economics.mjs', 'studio/fields.mjs', 'studio/presale.mjs', 'studio/sale.mjs',
  'studio/launch/disclosure.mjs', 'studio/launch/quote.mjs',
  'studio/launch/protection.mjs', 'studio/launch/rehearse.mjs',
  'studio/market/example.mjs', 'studio/market/market.mjs',
  'studio/rewards/pool.mjs', 'studio/rewards/practice/session.mjs',
]);
const artwork = new Set([
  'assets/warplet-exponential.webp', 'assets/cards-campaign.webp', 'assets/outrun.webp', 'mark.svg',
  'assets/BarlowCondensed-BlackItalic-Studio.ttf',
]);
function browserBoundary(): Plugin {
  let root:string;
  const publicSource=(id:string)=>{
    if (['\0vite/modulepreload-polyfill.js','\0vite/preload-helper.js','\0commonjsHelpers.js'].includes(id)) return true;
    const path=normalizePath(id.replace(/^\0/,''));
    const packagePath=path.split('/node_modules/');
    if (packagePath.length>1) {
      return /^(?:react|react-dom|scheduler|@wallet-standard\/app)\/[\w./-]+\.js(?:\?commonjs-[\w-]+)?$/
        .test(packagePath.at(-1)!);
    }
    const ui=normalizePath(relative(root,path));
    return ui==='index.html'||/^[\w-]+\.(tsx|css)$/.test(ui)||artwork.has(ui)||
      shared.has(normalizePath(relative(resolve(root,'../..'),path)));
  };
  return {
    name:'studio-browser-boundary',
    apply:'build',
    enforce:'post',
    configResolved(config) { root=config.root; },
    generateBundle: {
      order:'post',
      handler(_,bundle) {
        for (const id of this.getModuleIds()) {
          if (this.getModuleInfo(id)?.isExternal||!publicSource(id))
            this.error('Unexpected Studio browser dependency. Review the import before including it.');
        }
        for (const item of Object.values(bundle)) {
          // Catch accidental introduction of transaction APIs or eager wallet
          // discovery. These output checks complement the runtime call tests.
          if(item.type==='chunk'){
            if(/sign(?:AndSend|All)?Transaction|send(?:Raw)?Transaction/.test(item.code))
              this.error('Studio must not include a wallet transaction API.');
            if(/signMessage|wallet-standard:app-ready/.test(item.code) &&
                !(item.isDynamicEntry && item.facadeModuleId?.endsWith('/src/wallet-adapters.ts')))
              this.error('Studio wallet discovery must stay in the optional sign-in module.');
          }
          if (item.fileName==='index.html') continue;
          if (!/^assets\/[A-Za-z0-9_-]+\.(js|css|webp|ttf|svg)$/.test(item.fileName))
            this.error('Unexpected Studio output file.');
          if (item.type==='asset'&&!item.fileName.endsWith('.css')&&
              (!item.originalFileNames.length||item.originalFileNames.some(name=>!artwork.has(normalizePath(name)))))
            this.error('Unexpected Studio public asset.');
        }
      },
    },
  };
}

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
          // Spend the extra second at build time. No per-request compression.
          const source=brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:11}});
          if (source.length<bytes.length) this.emitFile({type:'asset',fileName:item.fileName+'.br',source});
        }
      },
    },
  };
}

export default defineConfig({
  root: 'studio',
  publicDir: false,
  envDir: false,
  envPrefix: [],
  plugins: [react(),browserBoundary(),precompress()],
  build: {
    outDir: '../dist-studio', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0,
    // Combine tiny shared chunks instead of issuing one request per helper.
    // Keep the wallet and simulation boundaries independently tested.
    rollupOptions:{output:{experimentalMinChunkSize:1800}},
  },
});
