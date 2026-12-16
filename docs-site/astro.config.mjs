import { defineConfig } from 'astro/config';
import { realpathSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import starlight from '@astrojs/starlight';
import { groups, origin } from './scripts/catalog.mjs';
import { headers } from './scripts/headers.mjs';

export default defineConfig({
  site: origin,
  output: 'static',
  trailingSlash: 'always',
  prefetch: false,
  markdown: { syntaxHighlight: false },
  vite: { preview: { headers } },
  security: {
    csp: {
      directives: ["default-src 'self'", "worker-src 'self' blob:", "img-src 'self' data:"],
      styleDirective: { resources: [
        { kind: 'element', resource: "'self'" },
        { kind: 'attribute', resource: "'unsafe-inline'" },
      ] },
      scriptDirective: {
        resources: ["'self'", "'wasm-unsafe-eval'"], // Pagefind search
        // Starlight 0.43.3 inlines these outside Astro's module pipeline.
        // Check the emitted scripts before updating these hashes.
        hashes: [
          'sha256-CucRf0bf0xYD/oKdMuRRn1yhi9AJeUlkP4LSbkp47Ls=', // theme boot
          'sha256-yiTapURQAzVYqJIJXL03Gepg/022hHZUVvS4f8isCN8=', // theme selection
          'sha256-f/zAUE74ucc3JYp4r4QQvkJofoQdkOIhHYK+jeZ6eko=', // keyboard shortcut
          'sha256-wX2yOADeV+NMngflD5uYi3vl50SHC4sfM1EmylVjlX4=', // sidebar state
          'sha256-7eCV4jtsr4t4knb3c4FCRPeu7GGZeOUGE3XvWix0XOQ=', // scroll restoration
        ],
      },
    },
  },
  devToolbar: { enabled: false },
  publicDir: './.generated/public',
  integrations: [
    starlight({
      title: '10X.meme Docs',
      description: 'Explore Social, Memes, Cards, Stake, Earn and the planned launch rules on 10X.meme. Pre-launch edition.',
      favicon: '/mark.svg',
      expressiveCode: false,
      head: [{ tag: 'link', attrs: {
        rel: 'preload', as: 'font', type: 'font/ttf', crossorigin: 'anonymous',
        href: '/BarlowCondensed-BlackItalic.ttf',
      } }],
      sidebar: groups.map(([label, items], i) => ({
        label, collapsed: i > 1, items: items.map(slug => slug === 'index' ? {link:'/', label:'What is 10X?'} : {slug}),
      })),
      components: {
        SiteTitle: './src/SiteTitle.astro',
        PageTitle: './src/PageTitle.astro',
      },
      customCss: ['./src/brand.css'],
    }),
    {
      name: '10x-search-assets',
      hooks: {
        'astro:build:done': ({ dir }) => {
          // Starlight bundles the search UI itself. Pagefind also writes
          // standalone UI kits that this site never loads.
          const search = new URL('pagefind/',dir);
          if (realpathSync(search)!==resolve('dist/pagefind')) throw new Error('Unexpected Pagefind path');
          for (const file of ['component-ui.css','component-ui.js','highlight.js','modular-ui.css','modular-ui.js','ui.css','ui.js']) {
            unlinkSync(new URL('pagefind-'+file,search));
          }
        },
      },
    },
  ],
});
