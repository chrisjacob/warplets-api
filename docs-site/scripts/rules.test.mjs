import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {checkScripts, generatedAsset, guides, render, publicText, searchPath} from './publication.mjs';
import {pages} from './catalog.mjs';
import participation from '../../platform/studio/participation-v3.json' with {type:'json'};
import founding from '../../platform/studio/founding-terms-v1.json' with {type:'json'};
import preview from '../../platform/site/studio/preview-v1.json' with {type:'json'};
import community from '../../platform/studio/community-v2.json' with {type:'json'};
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

test('Founding Card terms apply only to current guides and do not change regular mints or presale rights',()=>{
  assert.deepEqual(founding,{version:'founding-terms-v1',currency:'SOL',minExclusiveCents:50,maxExclusiveCents:1000,
    buyerPaysFees:true,caps:[1,3,5],manualPresale:true,unsoldRemain:true,allowlist:true,presaleAccess:false,mintedOnlyReveal:true});
  const entries=guides();
  for(const page of entries){
    if(page.path.startsWith('/archive/')){
      assert.equal(page.founding,undefined);
      assert.throws(()=>render({...page,founding:founding.version},'# Test\n\nPreview'),/archive/);
      assert.throws(()=>render(page,'# Test\n\n{{founding.caps.0}}'),/Unknown public number/);
    }else{
      assert.equal(page.founding,founding.version);
      for(const change of [undefined,'unknown'])assert.throws(()=>render({...page,founding:change},'# Test\n\nPreview'),/founding version/);
      assert.doesNotMatch(page.markdownBody,/first (planned )?financial event.*presale|US\$1 target|[Rr]efund terms.*undecided/);
    }
  }
  for(const output of ['document','markdownBody']){
    const text=slug=>entries.find(p=>p.slug===slug)[output];
    const terms=text('cards/collecting');
    assert.match(terms,/founder can open the token presale while Cards remain unsold.*no automatic entry/);
    assert.match(terms,/Listed wallets start with 1 mint.*lifetime total to 3, then 5/);
    assert.match(terms,/fixed SOL price.*more than 50 US cents and less than US\$10 before fees.*buyer pays transaction fees/);
    assert.match(terms,/Only minted Cards would be revealed/);
    assert.match(terms,/stay available to mint.*Unminted Cards earn nothing/);
    assert.match(terms,/never launches.*can trade it.*no active benefits/);
    assert.match(terms,/regular plan allows 10 lifetime primary mints/);
    assert.match(text('resources/history'),/presale can open while Cards remain unsold/);
    assert.match(text('resources/faq'),/you keep your Card and can trade it/);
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

test('Participation rules apply only to current guides and agree with the separate schedule',()=>{
  assert.equal(participation.version,'participation-v3');
  assert.deepEqual(participation.presale,{sameCardReturn:true,uncertainCut:'cancel',
    targetHours:72,noticeHours:24,backstopYears:1,recoveryMinutes:60});
  const {targetHours,noticeHours,recoveryMinutes}=participation.presale;
  assert.deepEqual([targetHours,noticeHours,recoveryMinutes],[
    preview.foundingTargetHours,preview.minimumNoticeHours,preview.openingWindowMinutes]);
  const entries=guides();
  for(const page of entries){
    if(page.path.startsWith('/archive/')){
      assert.equal(page.participation,undefined);
      assert.throws(()=>render({...page,participation:participation.version},'# Test\n\nPreview'),/archive/);
      for(const key of ['access.minimumAge','presale.targetHours','stake.months'])
        assert.throws(()=>render(page,'# Test\n\n{{'+key+'}}'),/Unknown public number/);
    }else{
      assert.equal(page.participation,participation.version);
      for(const change of [undefined,'unknown'])
        assert.throws(()=>render({...page,participation:change},'# Test\n\nPreview'),/participation version/);
    }
  }
});

test('Funding, return of the same Card, unresolved ownership and uncertain opening have distinct outcomes',()=>{
  const entries=guides();
  for(const output of ['document','markdownBody']){
    const text=slug=>entries.find(p=>p.slug===slug)[output];
    const card=text('memes/eligibility');
    assert.match(card,/same active Card.*every funding increase.*48-hour cutoff/);
    assert.match(card,/cannot qualify a second buyer.*cannot substitute a different Card/);
    assert.match(card,/regain the same Card.*qualify again.*cutoff check/);
    assert.match(card,/independently verified holder place remains valid/);
    assert.match(text('cards/markets'),/cannot qualify a second buyer/);
    const close=text('memes/commitments');
    assert.match(close,/fresh notice of at least 24 hours/);
    assert.match(close,/announced instant.*one second.*fresh notice/);
    assert.match(close,/12:59:59 is in time.*13:00:00 is late/);
    assert.match(close,/late check cannot extend it.*recovery of funds/);
    assert.match(close,/hard deadline 1 year after it opens/);
    assert.match(close,/original cutoff.*cannot be verified.*cancelled.*no extension or rollover/);
    assert.match(close,/opening is uncertain.*frozen.*confirmation that no opening occurred/);
    assert.match(close,/remaining principal.*prior withdrawals and refunds/);
    assert.match(close,/committing 5 SOL.*withdrawing 2 SOL.*3 SOL.*2\.5 SOL.*0\.5 SOL/);
  }
});

test('Empty staking intervals, Earn burns, accrued rewards and current discovery stay separate',()=>{
  assert.deepEqual(participation.stake,{months:10,emptyPool:'treasury',withdrawalLock:false,discovery:true});
  assert.equal(participation.stake.months,rules.rewardMonths);
  assert.equal(emissionEnd(Date.UTC(2026,3,30,15)/1000),Date.UTC(2027,1,28,15)/1000);
  const entries=guides();
  const text=slug=>entries.find(p=>p.slug===slug).markdownBody;
  for(const id of ['standard/tokenomics','stake/staking','cards/rewards','earn/participation'])
    assert.match(text(id),/10 UTC calendar months/);
  assert.match(text('standard/tokenomics'),/first and last periods are prorated/);
  assert.match(text('stake/staking'),/seed stake.*disclosed separately/);
  assert.match(text('stake/staking'),/10X Treasury.*hold, burn or sell.*No burn or sale is automatic.*already earned/);
  assert.match(text('stake/staking'),/keep your 20.*Treasury receives 5/);
  assert.match(text('resources/distributions'),/independent approvals.*multisignature/);
  assert.match(text('earn/burn'),/Unallocated units are designated for burning/);
  assert.match(text('earn/burn'),/Card emissions go to burn/);
  assert.match(text('social/discovery'),/future For You recommendations only.*withdraw part or all.*any time/);
  assert.match(text('stake/unstaking'),/keep rewards earned before the withdrawal/);
});

test('Intended adult audience and both planned sign-in options remain preview only',()=>{
  assert.deepEqual(participation.access,{minimumAge:18,scope:'global',methods:['google','email']});
  const entries=guides();
  const text=slug=>entries.find(p=>p.slug===slug).document;
  assert.match(text('index'),/adults aged 18 and over.*No public registration/);
  assert.match(text('safety/terms'),/18 and over.*worldwide.*United States.*United Kingdom.*Australia.*subject to review/);
  assert.match(text('safety/terms'),/Public registration remains closed/);
  assert.match(text('safety/privacy'),/10X account with verified email or Google sign-in.*simulated/);
  assert.match(text('start/first-steps'),/10X account.*verified email and Google sign-in.*simulates both methods.*fictional alias/);
  assert.match(text('start/first-steps'),/Sign in.*shortcut uses email.*Username.*at least 18.*Continue.*Confirm code/);
  assert.match(text('start/first-steps'),/Social.*New post.*Create profile or sign in.*Continue with Google.*Continue with email.*Confirm code/);
  assert.match(text('start/wallet'),/When a lookup is available.*Check address.*unavailable lookup leaves your eligibility unknown/);
  assert.match(text('safety/privacy'),/Recovery signs out your other sessions.*Recover an existing profile and sign out other sessions.*original sign-in method.*Confirm code/);
});

test('Founding notice and Card timing stay separate from the historical standard',()=>{
  const entries=guides();
  const text=slug=>entries.find(p=>p.slug===slug).markdownBody;
  assert.match(text('memes/commitments'),/72-hour target.*24 hours’ notice.*fresh notice/);
  assert.match(text('memes/commitments'),/within 60 minutes.*full remaining commitment becomes refundable.*withdrawals and prior refunds/);
  assert.match(text('memes/commitments'),/confirmed ineligible.*no tokens.*remaining commitment is refundable/);
  assert.match(text('memes/commitments'),/whole lamports.*smallest units.*largest fractional remainders.*ascending ASCII/);
  assert.match(text('cards/collecting'),/12 hours after a successful meme launch/);
  assert.match(text('cards/utility'),/failed launch or skipped month does not use up a cycle/);
  assert.match(text('memes/eligibility'),/Active Cards from previous collections/);
  assert.doesNotMatch(text('archive/standard-v1'),/72-hour target/);
});

test('The historical Earn defaults stay in the archive without leaking into the current edition',()=>{
  assert.deepEqual(rules.earn,{stakeUsd:10,quality:20,rankingInfluence:1,dailyLimit:1,winners:100,pointsFloor:10000});
  const entries = guides();
  const archive = entries.find(p=>p.slug==='archive/'+rules.version);
  assert.match(archive.document,/20 out of 100/);
  assert.match(archive.document,/at least \$10 at both submission and settlement/);
  const active = entries.filter(p=>!p.path.startsWith('/archive/'));
  for (const page of active) {
    assert.equal(page.version,'community-v2');
    assert.doesNotMatch(page.document,/20 out of 100|one (?:post|submission) per wallet|two-day maturation|settlement stake requirement|qualifying stake|both supported platforms|five sections|full Card influence/i);
    for (const key of ['stakeUsd','dailyLimit']) {
      assert.throws(()=>render(page,'# Guide\n\n{{earn.'+key+'}}'),/Unknown public number/);
    }
  }
});

test('The catalogue is navigable and clearly separate from official launch history',()=>{
  const entries=guides();
  const text=slug=>entries.find(p=>p.slug===slug).markdownBody;
  assert.match(text('start/first-steps'),/First launch.*15 months.*60 months.*profile, posts and current Earn results stay separate/);
  assert.match(text('memes/releases'),/15 months.*60 months.*Gallery.*List.*character.*Community posts.*Create a post/);
  assert.match(text('cards/collecting'),/15- or 60-month view.*View Cards.*Legacy Collection/);
  assert.match(text('earn/claims'),/Earn.*Claims.*Reward history.*15- or 60-month view.*Past weeks/);
  assert.match(text('resources/history'),/no verified production launches/);
  assert.match(text('resources/history'),/fictional release sequence.*Neither is an official calendar/);
  assert.match(text('stake/rates'),/does not collect fresh data/);
  assert.doesNotMatch(text('archive/standard-v1'),/Graveyard Shift|60 months/);
});

test('Six destinations share one composer and an optional wallet boundary',()=>{
  const entries = guides();
  const text = slug=>entries.find(p=>p.slug===slug).markdownBody;
  assert.deepEqual(community.nav,['Home','Social','Memes','Cards','Stake','Earn']);
  const rows=text('index').split('\n').filter(line=>line.startsWith('| ')).slice(2);
  assert.equal(rows.length,community.nav.length);
  community.nav.forEach((name,i)=>assert(rows[i].includes(name)));
  assert.match(text('start/first-steps'),/verified email and Google sign-in/);
  assert.match(text('start/wallet'),/cannot hide these details.*linked/);
  assert.match(text('start/wallet'),/7-day cooldown/);
  assert.match(text('social/publishing'),/500 characters.*10,000.*4 images/);
  assert.match(text('social/publishing'),/15 minutes from first publication/);
  assert.match(text('social/publishing'),/same tab.*three unfinished posts.*accept the CC0 notice again/);
  assert.match(text('social/publishing'),/Refreshing the tab.*ending the session can clear these drafts/);
  assert.match(text('social/publishing'),/1–3 relevant Meme tags/);
  assert.match(text('social/cc0'),/copy, change, share or sell/);
  assert.match(text('social/cc0'),/no remix opt-out/);
  assert.match(text('social/responses'),/its own assessment|qualify for Earn independently/);
  assert.match(text('social/moderation'),/no.*appeals over taste/);
  assert.match(text('social/notifications'),/sends no emails or push messages/);
  assert.match(text('earn/submit'),/same composer/);
  assert.match(text('earn/eligibility'),/No minimum stake applies/);
});

test('Trust allowances and current verified stake have separate uses',()=>{
  const entries = guides();
  const text = slug=>entries.find(p=>p.slug===slug).document;
  assert.deepEqual(community.trust.tiers,[[0,'Normie',3],[25,'Fren',5],[50,'Based',7],[75,'Chad',10],[100,'GigaChad',10]]);
  for (const [,name,limit] of community.trust.tiers) assert(text('social/streaks').includes('| '+name+' | '+limit+' |'));
  assert.deepEqual(community.trust.maxima,[15,15,25,15,10,5,5,10]);
  assert.match(text('social/streaks'),/first qualifying post of each UTC calendar month/);
  assert.match(text('social/streaks'),/oldest available protection/);
  assert.match(text('social/streaks'),/3, 7, 10, 30, 100, 365 and 1,000 days/);
  assert.deepEqual(community.discovery.tiers,[[0,1],[10,1.05],[100,1.1],[1000,1.15],[10000,1.2],[100000,1.25]]);
  for (const [value,weight] of community.discovery.tiers) {
    assert(text('social/discovery').includes('| $'+value.toLocaleString('en-US')+' | '+weight+'× |'));
  }
  assert.match(text('social/discovery'),/current verified quantity.*7-day time-weighted/);
  assert.match(text('social/discovery'),/\$700.*1.10×.*exit.*1×/);
  assert.match(text('stake/unstaking'),/cannot disqualify an Earn post/);
  assert.match(text('cards/markets'),/weekly Earn assignment/);
});

test('Community scoring, per-post snapshots and expiry rules agree with the week example',()=>{
  const entries=guides();
  const text = slug=>entries.find(p=>p.slug===slug).document;
  const {weights} = community.earn;
  assert.deepEqual(weights,[20,30,20,15,10,5]);
  assert.deepEqual([...text('earn/scoring').matchAll(/\| (\d+) \|$/gm)].map(m=>Number(m[1])), weights);
  assert.match(text('earn/scoring'),/20 out of 70/);
  assert.match(text('earn/scoring'),/first 100 distinct eligible signed-in viewers/);
  assert.match(text('earn/scoring'),/Card influence on rank is 0/);
  assert.match(text('earn/participation'),/Every post gets 24 hours/);
  assert.match(text('earn/multipliers'),/rank score of 95.*Top 100.*800 winning points/);
  assert.match(text('earn/multipliers'),/Monday 00:00 UTC reset/);
  assert.match(text('earn/rewards'),/10,000 points/);
  assert.match(text('earn/rewards'),/8,000 A.*2,000 B.*6.4%/);
  assert.match(text('earn/claims'),/100 days from its own settlement/);
  assert.match(text('earn/claims'),/48 hours and 24 hours.*60 hours/);
  assert.match(text('earn/claims'),/Select individual awards/);
  assert.match(text('earn/claims'),/atomic transaction/);
  assert.match(text('earn/burn'),/Treasury may hold, burn or sell/);
  assert.match(text('earn/burn'),/no minimum burn/);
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
