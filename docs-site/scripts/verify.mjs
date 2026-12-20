import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { origin } from './catalog.mjs';
import { brand, checkScripts, generatedAsset, guideManifest, guides, inventory, llms, publicText, searchPath } from './publication.mjs';
import { assetHeaders } from './headers.mjs';
import archive from './archive.json' with {type:'json'};
import baseline from '../../platform/studio/standard-v1.json' with {type:'json'};

const guidesToVerify = guides();
const output = new Set(inventory('dist'));
const get = path => readFileSync('dist/'+path,'utf8');
const expected = new Set(['404.html','sitemap-index.xml','sitemap-0.xml','llms.txt','guides.json','_headers',...Object.keys(brand),
  'pagefind/pagefind-entry.json','pagefind/pagefind.js','pagefind/pagefind-worker.js','pagefind/wasm.en.pagefind',
  'pagefind/wasm.unknown.pagefind']);
const html = new Map([['/404/',get('404.html')]]);
const routes = new Set(['/404/']);
for (const p of guidesToVerify) {
  const file = p.path.slice(1) + 'index.html';
  const md = p.markdown.slice(1);
  expected.add(file);
  expected.add(md);
  html.set(p.path,get(file));
  routes.add(p.path);
  assert.equal(get(md),p.markdownBody,'Stale Markdown for '+p.path);
  assert(html.get(p.path).includes('href="'+p.markdown+'"'),'Missing Markdown link on '+p.path);
  assert(html.get(p.path).includes('data-rule-version="'+p.version+'"'),'Missing rule version on '+p.path);
  if (p.participation) {
    assert(html.get(p.path).includes('data-founding-version="'+p.founding+'"'),'Missing founding version on '+p.path);
    assert(html.get(p.path).includes('data-participation-version="'+p.participation+'"'),
      'Missing participation version on '+p.path);
  } else {
    assert(!html.get(p.path).includes('data-founding-version='),'Unexpected founding version on '+p.path);
    assert(!html.get(p.path).includes('data-participation-version='),'Unexpected participation version on '+p.path);
  }
  if (p.path.startsWith('/archive/')) {
    const hash = createHash('sha256').update(p.markdownBody).digest('hex');
    assert.equal(hash,archive[p.path],'Archived text changed. Add a separately reviewed version.');
  }
}
for (const path of Object.keys(archive)) assert(routes.has(path),'Archived page missing');
assert.equal(get('llms.txt'),llms(guidesToVerify));
assert.equal(get('guides.json'),guideManifest(guidesToVerify),'Outdated or unexpected guide manifest');
const manifest = JSON.parse(get('guides.json'));
assert.equal(get('_headers'),assetHeaders);
const { en } = JSON.parse(get('pagefind/pagefind-entry.json')).languages;
assert.equal(en.page_count,guidesToVerify.length);
assert.match(en.hash,/^en_[\da-f]+$/);
expected.add('pagefind/pagefind.'+en.hash+'.pf_meta');
const indexed = [];
for (const path of expected) assert(output.has(path),'Missing public file '+path);
for (const file of output) {
  assert(expected.has(file) || generatedAsset(file),'Unapproved output path '+file);
  if (file.endsWith('.pf_fragment')) indexed.push(searchPath(readFileSync('dist/'+file)));
  if (/\.(?:html|md|js|css|xml|txt|svg|json)$/.test(file)) {
    // The public tokenomics guide has the same basename as an internal spec.
    const text = get(file).replaceAll('/markdown/standard/tokenomics.md','');
    // Catch accidental inclusion of internal files even in metadata or JS.
    assert(!/\.env\b|(?:PRODUCT|AGENTS|TOKENOMICS|FUTURE_IDEAS|DECISIONS|10X_[A-Z_]+)\.md|[A-Z]:[\\/]Users[\\/]|platform\/studio|-----BEGIN [\w ]*PRIVATE KEY|(?:github_pat_|gh[pousr]_|sk-)[a-z0-9_-]{12}/i.test(text),
      'Potential private data in '+file);
    if (file.endsWith('.html')) publicText(text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<[^>]*>/g,' '));
  }
}
assert.deepEqual(indexed.sort(),guidesToVerify.map(p=>p.path).sort(),'Search must cover exactly the public guides');
for (const [name,path] of Object.entries(brand)) {
  assert.deepEqual(readFileSync('dist/'+name),readFileSync(path),'Unexpected asset '+name);
}

let count = 0;
function checkLink(from,target) {
  const {origin:host,pathname,hash,search} = new URL(target,origin+from);
  assert.equal(host,origin,'Unexpected external link from '+from);
  assert(!search && (routes.has(pathname)||output.has(pathname.slice(1))), 'Broken link '+from+' → '+target);
  if (hash) assert(html.get(pathname)?.includes('id="'+decodeURIComponent(hash.slice(1))+'"'),'Broken anchor on '+from+' → '+target);
  count++;
}
for (const [path,document] of html) {
  checkScripts(document);
  for (const [,target] of document.matchAll(/\b(?:href|src)="([^"]+)"/g)) checkLink(path,target);
}
for (const file of output) {
  if (file.endsWith('.md')||file==='llms.txt') {
    for (const [,target] of get(file).matchAll(/\]\(([^)]+)\)/g)) checkLink('/'+file,target);
  }
}
for (const entry of manifest.guides) {
  checkLink('/guides.json',entry.path);
  checkLink('/guides.json',entry.markdown);
  const bytes = readFileSync('dist'+entry.markdown);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256,'Export checksum mismatch for '+entry.path);
}
let appLinks = 0;
const studio = '../platform/site/studio/';
function* studioViews(dir = '') {
  for (const item of readdirSync(studio+dir,{withFileTypes:true})) {
    if (item.isSymbolicLink()) continue;
    if (item.isDirectory()) yield* studioViews(dir+item.name+'/');
    else if (item.isFile() && item.name.endsWith('.tsx')) yield dir+item.name;
  }
}
for (const filename of studioViews()) {
  const source = readFileSync(studio+filename,'utf8');
  for (const [,arg] of source.matchAll(/(?<!function )\bdoc\(([^)]+)\)/g)) {
    const links = arg === "'/archive/'+r.spec+'/'" ? ['/archive/'+baseline.version+'/']
      : [...arg.matchAll(/['"](\/[^"']*)['"]/g)].map(match => match[1]);
    assert(links.length,'Review dynamic doc link in '+filename);
    for(const path of links) {
      checkLink('/',path);
      appLinks++;
    }
  }
}
assert(appLinks>0,'No links from Studio');
console.log('Verified %d guides, %d links (%d from Studio), %d public files and the archive.',guidesToVerify.length,count,appLinks,output.size);
