import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {checkScripts, generatedAsset, guides, render, publicText, searchPath} from './publication.mjs';
import {pages} from './catalog.mjs';
import rules from '../../platform/studio/standard-v1.json' with {type:'json'};
import {SUPPLY, TOKEN, RESERVES, SOL, DAY, emissionEnd, vested} from '../../platform/studio/economics.mjs';
import {MINT_LIMIT, LEVEL_QUOTAS} from '../../platform/studio/cards/cards.mjs';
import {openingTerms, TOKEN_CAP, maximumRaise} from '../../platform/studio/presale.mjs';
import {launchRate} from '../../platform/studio/launch/quote.mjs';

test('Historical sources remain byte-identical after normalising checkout line endings',()=>{
  const digest = file => createHash('sha256').update(readFileSync(file,'utf8').replaceAll('\r\n','\n')).digest('hex');
  assert.equal(digest('content/archive/standard-v1.md'),'29c33033e56b4d05b15188bfbcabcbb055ebd481f1dadbc86bb28320207359e9');
  assert.equal(digest('../platform/studio/standard-v1.json'),'8865e061a34d63f6d5dd35ee3b27b3fef633374e9183ea7a1775848159edd8d4');
  const archive = guides().find(p => p.slug==='archive/standard-v1');
  assert.equal(archive.version,'standard-v1');
  assert.equal(createHash('sha256').update(archive.markdownBody).digest('hex'),
    '05487896810a82b052dd5e0137779f672aaa35e8fa2a10058cfce6e2588685b7');
  for (const key of ['previewOpeningPercent','preview.foundingTargetHours','publishing.tags']) {
    assert.throws(()=>render(archive, '# Test\n\n{{'+key+'}}'), /Unknown public number/);
  }
  for (const version of [undefined, 'unknown']) {
    assert.throws(()=>render({...pages[0],version},'# Test\n\nPlain prose'), /Unknown guide version/);
  }
});

test('Published allocations, reserves, vesting and emission periods match the local model',()=>{
  assert.equal(rules.version,'standard-v1');
  assert.equal(BigInt(rules.supply)*TOKEN,SUPPLY);
  for (const [key,value] of Object.entries(RESERVES)) {
    assert.equal(SUPPLY*BigInt(rules.allocation[key])/100n,value);
  }
  assert.equal(rules.allocation.founder,0);
  assert.equal(vested(SUPPLY,0,rules.vestingDays*DAY-1)<SUPPLY,true);
  assert.equal(vested(SUPPLY,0,rules.vestingDays*DAY),SUPPLY);
  assert.equal(emissionEnd(0),Date.UTC(1970,rules.rewardMonths,1)/1000);
  assert.deepEqual(rules.levels,LEVEL_QUOTAS);
  assert.equal(rules.mintLimit,MINT_LIMIT);
});

test('Planned sale terms and target fee schedule match the offline calculations',()=>{
  const terms = openingTerms(1_000_000n,0);
  assert.deepEqual(rules.commitmentUsd.map(v=>BigInt(v)*SOL),[terms.minCommit,terms.maxCommit]);
  assert.deepEqual(rules.raiseUsd.map(v=>BigInt(v)*SOL),[terms.minRaise,terms.maxRaise]);
  assert.equal(TOKEN_CAP,SUPPLY*BigInt(rules.capPercent)/100n);
  const commits = Array(rules.minWallets).fill(terms.maxCommit);
  assert.equal(maximumRaise(commits,terms.maxRaise),terms.maxRaise);
  assert.equal(maximumRaise(commits.slice(1),terms.maxRaise),0n);
  assert.equal(launchRate(0).feePercent,rules.openingFeePercent);
  assert.equal(launchRate(0).remainingSeconds,rules.protectionSeconds);
  assert.equal(launchRate(rules.protectionSeconds).feePercent,rules.normalFeePercent);
});

test('Opening example uses the exact preview, including the last protected second and whole SOL split',()=>{
  const entries=guides();
  const fees=entries.find(p=>p.slug==='standard/fees');
  const protection=entries.find(p=>p.slug==='memes/protection');
  for (const text of [fees.markdownBody,fees.document,protection.markdownBody,protection.document]) {
    assert(text.includes('89.999992%') && text.includes('90%') && text.includes('1%'));
  }
  assert.match(fees.markdownBody,/0\.89999992 SOL.*0\.10000008 SOL/);
  assert.match(protection.document,/1\.9888888%/);
  for(let t=0;t<=rules.protectionSeconds;t++) {
    const rate=launchRate(t,'exact-finish');
    assert.equal(rate.feeNumerator,899_999_920n-9_888_888n*BigInt(t));
    assert.equal(rate.feeDenominator,1_000_000_000n);
  }
  assert.equal(launchRate(90,'exact-finish').feePercent,rules.normalFeePercent);
  assert(!entries.find(p=>p.slug==='archive/standard-v1').document.includes('89.999992%'));
});

test('Card accrual, current-owner claims, costs and wallet permissions stay separate',()=>{
  const entries=guides();
  const cards=entries.find(p=>p.slug==='cards/rewards').markdownBody;
  assert.match(cards,/claim on demand/);
  assert.match(cards,/earlier owner can claim before transferring/);
  assert.match(cards,/fee payer has yet to be confirmed/);
  assert.match(cards,/person claiming pays the network fee.*failed transaction/);
  assert.match(cards,/set up a token account.*record your claim.*upfront balance required.*net SOL spent/);
  const wallet=entries.find(p=>p.slug==='start/wallet').markdownBody;
  assert.match(wallet,/lookup never calls a smart contract/);
  assert.match(wallet,/Approve transaction.*preview does not offer this action/);
});

test('Founding notice and Card timing remain preview examples separate from the standard',()=>{
  const entries=guides();
  const text=slug=>entries.find(p=>p.slug===slug).markdownBody;
  assert.match(text('memes/commitments'),/72-hour target.*24 hours’ notice.*fresh notice/);
  assert.match(text('memes/commitments'),/within 60 minutes.*full commitment becomes refundable/);
  assert.match(text('cards/collecting'),/12 hours after a successful meme launch/);
  assert.match(text('cards/utility'),/failed launch or skipped month does not use up a cycle/);
  assert.match(text('memes/eligibility'),/Active Cards from previous collections/);
  assert.doesNotMatch(text('archive/standard-v1'),/72-hour target/);
});

test('Earn defaults are labelled as initial parameters, never an automatic change in scoring',()=>{
  assert.deepEqual(rules.earn,{stakeUsd:10,quality:20,rankingInfluence:1,dailyLimit:1,winners:100,pointsFloor:10000});
  const entries = guides();
  assert.match(entries.find(p=>p.slug==='earn/scoring').document,/20 out of 100/);
  assert.match(entries.find(p=>p.slug==='earn/rewards').document,/10,000 points/);
  assert(entries.some(p=>p.slug==='archive/'+rules.version));
});

test('Publication rejects internal references, private data, code, imports, remote URLs and unknown parameters',()=>{
  for(const bad of ['FUTURE_IDEAS.md','docs/10X_HANDOVER.md','AGENTS.md','platform/studio',
    '-----BEGIN PRIVATE KEY-----','secret = abcdef123456','ghp_'+'x'.repeat(36),'C:\\Users\\someone']) {
    assert.throws(()=>publicText(bad));
  }
  for(const bad of ['<script>alert(1)</script>','{process.env}','{{unknown}}','import File from "/file"',
    '![image](/img)','[example](https://example.org)','[x](javascript:alert(1))']) {
    assert.throws(()=>render(pages[0],'# Guide\n\n'+bad));
  }
});

test('Public address lookup remains independent of optional holder sign-in',()=>{
  const entries=guides();
  for(const id of ['start/wallet','start/first-steps']) {
    const page=entries.find(p=>p.slug===id).document;
    assert.match(page,/Check address.*Eligibility/);
    assert.match(page,/My holder rank/);
    assert.match(page,/holder ranking is available/);
    assert.match(page,/Show wallets/);
  }
});

test('Only fingerprinted Starlight bundles and expected index assets extend the manifest',()=>{
  assert(generatedAsset('_astro/common.2-UscDCs.css'));
  assert(generatedAsset('pagefind/fragment/en_2a1dd75.pf_fragment'));
  for (const name of ['_astro/common.css','_astro/local.12345678.js','_astro/print.12345678.js',
    'pagefind/extra.js','pagefind/draft.css','pagefind/fragment/en_private.pf_fragment']) {
    assert(!generatedAsset(name),name);
  }
});

test('Compressed search results are subject to the public text checks',()=>{
  const fragment = content => gzipSync('pagefind_dcd'+JSON.stringify({url:'/start/wallet/',content}));
  assert.equal(searchPath(fragment('Connect a wallet')),'/start/wallet/');
  assert.throws(()=>searchPath(fragment('AGENTS.md')),/internal content/);
  assert.throws(()=>searchPath(fragment('')),/Empty search/);
  assert.throws(()=>searchPath(gzipSync('{}')),/Unknown Pagefind format/);
});

test('Build rejects unsafe script policies and uncovered inline code',()=>{
  const meta = '<meta http-equiv="content-security-policy" content="script-src \'self\' \'wasm-unsafe-eval\' \'sha256-LXEWQrcmsEQBYnyp+6wy9chTD7GQPMTbAiWHF5IaSIE=\'">';
  checkScripts(meta+'<script>x</script>');
  assert.throws(()=>checkScripts(meta+'<script>extra</script>'),/Review inline script/);
  assert.throws(()=>checkScripts(meta.replace('wasm-unsafe-eval','unsafe-inline')),/Expected same-origin/);
});

test('Guide covers session rechecks, wallet recovery actions and expired estimates',()=>{
  const entries = guides();
  assert.match(entries.find(p=>p.slug==='start/wallet').document,/hides personal information.*Check again.*Retry ranking/);
  assert.match(entries.find(p=>p.slug==='stake/rates').document,/stale.*hides estimated rates/);
});
