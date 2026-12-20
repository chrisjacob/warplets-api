import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { origin, pages } from './catalog.mjs';
import archive from './archive.json' with { type: 'json' };
import rules from '../../platform/studio/standard-v1.json' with { type: 'json' };
import community from '../../platform/studio/community-v2.json' with { type: 'json' };
import participation from '../../platform/studio/participation-v3.json' with { type: 'json' };
import founding from '../../platform/studio/founding-terms-v1.json' with { type: 'json' };
import preview from '../../platform/site/studio/preview-v1.json' with { type: 'json' };
import {launchRate, previewBuy} from '../../platform/studio/launch/quote.mjs';

const format = n => n.toLocaleString('en-US',{maximumFractionDigits:9});
// The selected preview shares the app's integer schedule. The archived
// standard remains the original rounded target, without a deployment claim.
const sol=1_000_000_000n;
const opening=previewBuy({spendLamports:sol,quoteReserveLamports:120n*sol,
  elapsedSeconds:0,schedule:'exact-finish'});
const { presale, liquidity, cards, stake, earn, founder } = rules.allocation;
const rows = [
  ['Presale', presale], ['Permanent initial liquidity', liquidity],
  ['Card rewards', cards], ['Stake rewards', stake], ['Earn or Burn', earn],
];
const baseline = {
  ...rules,
  preview,
  previewOpeningPercent:opening.feePercent,
  previewPenultimatePercent:launchRate(rules.protectionSeconds-1,opening.schedule).feePercent,
  previewFeeSol:Number(opening.feeLamports)/Number(sol),
  previewNetSol:Number(opening.netLamports)/Number(sol),
  fdvMultiple: 100 / presale,
  community: cards + stake + earn,
  allocationTable: ['| Allocation | Share | Tokens |', '| --- | ---: | ---: |',
    ...rows.map(([name,n]) => '| ' + name + ' | ' + n + '% | ' + format(n * rules.supply / 100) + ' |'),
  ].join('\n'),
  levelsTable: ['| Level | Initial Cards |', '| ---: | ---: |',
    ...rules.levels.map((n,i) => '| ' + (i+1) + 'X | ' + n + ' |').reverse(),
  ].join('\n'),
};

// A catalog entry without a reviewed rule version must fail closed.
// Archived editions cannot use the changeable preview schedule or quotes.
const { version, publishing, trust, discovery, walletCooldownDays, earn: competition } = community;
const editions = new Map([
  ['standard-v1', baseline],
  ['community-v2', { ...baseline, version, publishing, trust, discovery, walletCooldownDays, earn: competition }],
]);

function fieldsFor(page) {
  const fields = editions.get(page.version);
  assert(fields && fields.version === page.version, 'Unknown guide version ' + page.version);
  if (page.path.startsWith('/archive/')) {
    assert.equal(page.path, '/archive/' + page.version + '/', 'Wrong archive version');
    assert.equal(page.participation,undefined,'Current participation rules cannot change an archive');
    assert.equal(page.founding,undefined,'Founding terms cannot change an archive');
    return Object.fromEntries(Object.entries(fields).filter(([name]) => !name.startsWith('preview')));
  }
  assert.equal(page.participation,'participation-v3','Missing participation version');
  assert.equal(page.participation,participation.version,'Wrong participation version');
  const {access,presale,stake} = participation;
  assert.equal(page.founding,'founding-terms-v1','Missing founding version');
  assert.equal(page.founding,founding.version,'Wrong founding version');
  return {...fields,access,presale,stake,founding:{caps:founding.caps,
    minimumCents:founding.minExclusiveCents,maximumUsd:founding.maxExclusiveCents/100}};
}

export const brand = {
  'mark.svg':'../platform/site/studio/mark.svg',
  'campaign.webp':'../platform/site/studio/assets/warplet-exponential.webp',
  'BarlowCondensed-BlackItalic.ttf':'../platform/site/studio/assets/BarlowCondensed-BlackItalic-Studio.ttf',
  'OFL.txt':'../platform/site/src/assets/brand/OFL.txt',
};

export function inventory(root) {
  assert.equal(realpathSync(root),resolve(root),'No linked publication directories');
  function files(dir) {
    return readdirSync(dir,{withFileTypes:true}).flatMap(f => {
      assert(!f.isSymbolicLink(),'No linked publication files');
      if (f.isDirectory()) return files(join(dir,f.name)).map(item => f.name + '/' + item);
      assert(f.isFile() && lstatSync(join(dir,f.name)).nlink===1,'Expected a standalone regular publication file');
      return [f.name];
    });
  }
  return files(root).sort();
}

export function generatedAsset(file) {
  return /^_astro\/(?:common|print)\.[\w-]{8}\.css$/.test(file)
    || /^_astro\/(?:ui-core|starlight-toc|(?:Search|(?:Mobile)?TableOfContents)\.astro_astro_type_script_index_0_lang)\.[\w-]{8}\.js$/.test(file)
    || /^pagefind\/(?:index\/en_[\da-f]{7,}\.pf_index|fragment\/en_[\da-f]{7,}\.pf_fragment)$/.test(file);
}

// Pagefind 1.6's index count alone cannot establish which guides will surface.
export function searchPath(compressed) {
  const text = gunzipSync(compressed,{maxOutputLength:1024*1024}).toString('utf8');
  const magic = 'pagefind_dcd';
  assert(text.startsWith(magic),'Unknown Pagefind format');
  const fragment = JSON.parse(text.slice(magic.length));
  publicText(JSON.stringify(fragment));
  assert(fragment.content?.trim(),'Empty search fragment');
  return fragment.url;
}

export function checkScripts(html) {
  const policy = html.match(/<meta http-equiv="content-security-policy" content="([^"]+)"/i)?.[1];
  const scripts = policy?.split(';').map(rule=>rule.trim()).find(rule=>rule.startsWith('script-src '));
  assert(scripts && /^script-src 'self' 'wasm-unsafe-eval'( 'sha256-[\w+/]{43}=')+$/.test(scripts),
    'Expected same-origin scripts, Pagefind WebAssembly and hashed inline scripts');
  for (const [,source] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (!source) continue;
    const digest = createHash('sha256').update(source.replace(/\r\n?/g,'\n')).digest('base64');
    assert(scripts.includes("'sha256-"+digest+"'"),'Review inline script and CSP hash '+digest);
  }
}

export function publicText(source) {
  assert(!/(?:\b(?:AGENTS|PRODUCT|TOKENOMICS|DECISIONS|FUTURE_IDEAS|10X_[A-Z_]+)\.md|\.env\b|platform\/studio|[a-z]:[\\/]Users[\\/]|\.local[\\/]|app-local\.|node_modules|docs-site\/|\.git\/|\/api\/|-----BEGIN [\w ]*PRIVATE KEY|(?:password|token|secret|api[_-]?key)\s*[:=]\s*["']?[A-Za-z0-9_-]{8}|(?:github_pat_|gh[pousr]_|sk-)[a-z0-9_-]{12}|[1-9A-HJ-NP-Za-km-z]{32,88}\b)/i.test(source),
    'Possible internal content or credential in public text');
}

// Only the explicitly marked numerical slots can expand. No evaluation or imports.
export function render(page, raw) {
  const fields = fieldsFor(page);
  const text = raw.replace(/\r\n/g,'\n').trim().replace(/\{\{([\w.]+)\}\}/g,(_,key) => {
    if (['allocationTable','levelsTable'].includes(key)) return fields[key];
    const value = key.split('.').reduce((obj,k) => obj != null && Object.hasOwn(obj,k) ? obj[k] : undefined,fields);
    assert(Number.isFinite(value),'Unknown public number ' + key);
    return format(value);
  });
  publicText(text);
  const clean = page.file === 'index.mdx' ? text.replace(/<kbd>(Ctrl|K)<\/kbd>/g,'$1') : text;
  assert(!/[<{}]|^(?:import|export|---)\b|!\[|(?:https?:|javascript:|data:|file:|\/\/)/im.test(clean),
    'Only reviewed prose and local links belong in public guides');
  const match = text.match(/^# ([\w .?&-]+)\n\n([\s\S]+)$/);
  assert(match,'Use a plain title and a nonempty body in ' + page.file);
  const [,title,body] = match;
  const document = '---\ntitle: ' + JSON.stringify(title) + '\n---\n\n' + body + '\n';
  const notice = page.path.startsWith('/archive/')
    ? '> Pre-launch guide. Planned rules only. No live sale.'
    : '> Community preview. Planned rules only. No live sale or payout.';
  const markdown = '# ' + title + '\n\n' + notice + '\n\n'
    + clean.split('\n').slice(2).join('\n').replace(/\]\(\//g,'](' + origin + '/') + '\n';
  return { ...page, title, document, markdownBody: markdown };
}

export function guides() {
  assert.equal(rows.reduce((sum,[,n]) => sum+n,founder),100);
  assert.equal(rules.levels.reduce((a,b) => a+b,0),rules.cardCount);
  assert.equal(new Set(pages.map(page => page.path)).size,pages.length);
  assert.deepEqual(inventory('content'),pages.map(p => p.file).sort(),'Only manifest content may be published');
  const entries = pages.map(page => {
    assert(/^(?:index\.mdx|[a-z-]+\/[a-z0-9-]+\.md)$/.test(page.file));
    return render(page,readFileSync('content/'+page.file,'utf8'));
  });
  for (const entry of entries.filter(p => p.path.startsWith('/archive/'))) {
    const hash = createHash('sha256').update(entry.markdownBody).digest('hex');
    assert.equal(hash,archive[entry.path],'Archived text changed. Add a separately reviewed version.');
  }
  for (const path of Object.keys(archive)) assert(entries.some(p => p.path === path),'Archived page missing');
  return entries;
}

// A fixed public projection of the approved catalogue. Avoid timestamps,
// checkout paths or an implicit reference from an archive to current terms.
export function guideManifest(entries) {
  assert.equal(entries.length,pages.length,'Expected the complete public catalogue');
  const guides = pages.map((page,i) => {
    const entry = entries[i];
    for (const key of ['path','markdown','version','participation','founding']) {
      assert.equal(entry[key],page[key],'Manifest must match the approved catalogue');
    }
    const {title,markdownBody} = entry;
    assert(typeof title==='string' && /^[\w .?&-]+$/.test(title) && markdownBody.startsWith('# '+title+'\n\n'),
      'Expected the title of the exported guide');
    publicText(title);
    const archived = page.path.startsWith('/archive/');
    const sha256 = createHash('sha256').update(markdownBody,'utf8').digest('hex');
    if (archived) assert.equal(sha256,archive[page.path],'Unexpected archive checksum');
    const versions = archived ? [page.version] : [page.version,page.participation,page.founding];
    return {title,path:page.path,markdown:page.markdown,versions,archived,sha256};
  });
  return JSON.stringify({schema:'10x.guides.v1',origin,status:'prelaunch',live:false,guides},null,2)+'\n';
}

export function llms(entries) {
  const lines = ['# 10X.meme', '', '> Public pre-launch guides. No live sale. Amounts describe plans or examples.', '',
    '[Guide index with versions and Markdown checksums (JSON)]('+origin+'/guides.json)'];
  let group;
  for (const p of entries) {
    if (group !== p.group) {
      lines.push('','## '+p.group,'');
      group = p.group;
    }
    lines.push('- [' + p.title + '](' + origin + p.markdown + ')');
  }
  return lines.join('\n')+'\n';
}
