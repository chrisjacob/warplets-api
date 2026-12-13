import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {checkScripts, generatedAsset, guides, render, publicText, searchPath} from './publication.mjs';
import {pages} from './catalog.mjs';
import rules from '../../platform/studio/standard-v1.json' with {type:'json'};
import {SUPPLY, TOKEN, RESERVES, SOL, DAY, emissionEnd, vested} from '../../platform/studio/economics.mjs';
import {MINT_LIMIT, LEVEL_QUOTAS} from '../../platform/studio/cards/cards.mjs';
import {openingTerms, TOKEN_CAP, maximumRaise} from '../../platform/studio/presale.mjs';
import {launchRate} from '../../platform/studio/launch/quote.mjs';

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
