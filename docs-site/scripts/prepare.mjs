import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { brand, guideManifest, guides, inventory, llms } from './publication.mjs';
import { assetHeaders } from './headers.mjs';

// Never copy the repo, an arbitrary /public folder or a Markdown directory.
const entries = guides();
const outputs = new Map([['public/llms.txt',llms(entries)]]);
outputs.set('public/guides.json',guideManifest(entries));
outputs.set('public/_headers',assetHeaders);
for (const entry of entries) {
  outputs.set('docs/'+entry.file,entry.document);
  outputs.set('public'+entry.markdown,entry.markdownBody);
}
for (const [name,path] of Object.entries(brand)) {
  assert.equal(realpathSync(path),resolve(path));
  outputs.set('public/'+name,readFileSync(path));
}
assert(!existsSync('src/pages'),'Starlight must be the only page source');
// Refuse linked paths before Astro cleans a previous output directory.
if (existsSync('dist')) inventory('dist');
if (existsSync('.generated')) {
  for (const previous of inventory('.generated')) assert(outputs.has(previous),'Unexpected generated file '+previous);
}
for (const [name,content] of outputs) {
  const output = '.generated/'+name;
  mkdirSync(dirname(output),{recursive:true});
  writeFileSync(output,content);
}
console.log('Prepared %d explicitly public guides', entries.length);
