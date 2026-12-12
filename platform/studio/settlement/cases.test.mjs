import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compare,examples} from './cases.mjs';

const {inputs,expected}=await examples();
const sha=text=>createHash('sha256').update(text).digest('hex');
const parse=text=>text.trimEnd().split('\n').slice(1).map(row=>row.split('\t'));
const run=text=>compare([Buffer.from(text)]);
const changed=expected.replace('3000000000\t97000000000','2999999999\t97000000001')
  .replace('3000000000\t97000000000','3000000001\t96999999999');

test('published eight-case inputs and expected outputs agree with exact wallet and sale invariants',()=>{
  assert.equal(sha(inputs),'e57d69281bad90da08f1c77eda223427a6e61d635737c0e234031086f10aa55b');
  assert.equal(sha(expected),'630690ab2f172244dd86ad8181043167ee49398e084316a251b5b158d8aeef4e');
  const totals={},bids=parse(inputs);
  assert.equal(bids.length,379);
  for(const [i,[name,wallet,a,r,u]] of parse(expected).entries()){
    const [scenario,buyer,gross,withdrawn,eligible]=bids[i];
    assert.deepEqual([name,wallet],[scenario,buyer]);
    assert.equal(BigInt(a)+BigInt(r),BigInt(gross)-BigInt(withdrawn));
    assert.ok(BigInt(u)<=10_000_000_000_000_000n);
    if(eligible==='0')assert.equal(a+u,'00');
    const row=totals[name]??=[0n,0n];
    row[0]+=BigInt(a);
    row[1]+=BigInt(u);
  }
  const lp=n=>[BigInt(n)*1_000_000_000n,n?400_000_000_000_000_000n:0n];
  assert.deepEqual(totals,{mixed:lp(120),rounding:lp(400),tooFew:lp(0),lostAccess:lp(0),
    exactFloor:lp(40),belowFloor:lp(0),withdrawExact:lp(40),withdrawOneMore:lp(0)});
  assert.ok(inputs.includes('withdrawOneMore\tw040\t2000000000\t1000000001\t1\n'));
});

test('valid outputs accept Windows and Unix line endings and arbitrary byte splits',async()=>{
  for(const text of [expected,expected.replaceAll('\n','\r\n')]){
    const result=await compare([text.slice(0,20),text.slice(20,134),text.slice(134)].map(s=>Buffer.from(s)));
    assert.deepEqual(result,{scope:'synthetic arithmetic only',cases:8,walletRows:379,differences:0,
      first:undefined,executable:false});
  }
});

test('one lamport shifted between buyers preserves totals but produces two differences',async()=>{
  const report=await run(changed);
  assert.equal(report.differences,2);
  assert.deepEqual(report.first,{scenario:'mixed',wallet:'w001',column:'accepted_lamports'});
  const dust=expected.replace('999999999\t0\n','999999998\t0\n');
  assert.equal((await run(dust)).first.column,'refund_lamports');
});

test('substituting just the two recorded native outcomes differs at all 80 boundary wallets',async()=>{
  // meteora/boundary/README.md. The quote retained per buyer includes any
  // residual dust. These are output fixtures, without an SDK or network call.
  const sample=expected.split('\n').map(line=>{
    const [scenario,wallet]=line.split('\t');
    if(!['withdrawExact','withdrawOneMore'].includes(scenario))return line;
    const exact=scenario==='withdrawExact',last=wallet==='w040';
    const net=last?(exact?1_000_000_000n:999_999_999n):100_000_000_000n;
    const refund=last?(exact?897_462_189n:897_462_188n):89_746_218_918n;
    const tokens=last?(exact?102_537_810_817_739n:102_537_810_715_227n):
      (exact?10_253_781_081_773_904n:10_253_781_081_776_532n);
    return [scenario,wallet,net-refund,refund,tokens].join('\t');
  }).join('\n');
  const report=await run(sample);
  assert.equal(report.differences,80);
  assert.equal(report.first.scenario,'withdrawExact');
});

test('invalid, missing, duplicate, extra and oversized rows never pass as a comparison',async()=>{
  const parts=expected.split('\n');
  for(const invalid of [inputs,expected.slice(0,-1),parts.slice(0,-2).join('\n')+'\n',
    expected.replace(parts[2],parts[1]),expected+parts[1]+'\n',expected.replace('\t3000000000','\t03000000000'),
    expected.replace('\t3000000000','\t18446744073709551616'),expected+'x'.repeat(321)]) {
    await assert.rejects(run(invalid));
  }
});

test('CLI writes new files only and distinguishes differences from missing evidence',t=>{
  const dir=mkdtempSync(join(tmpdir(),'10x-examples-'));
  const tool=fileURLToPath(new URL('./cases.mjs',import.meta.url));
  const file=join(dir,'output.tsv');
  t.after(()=>{unlinkSync(file);rmdirSync(dir);});
  const invoke=mode=>spawnSync(process.execPath,[tool,mode,file],{encoding:'utf8'});
  assert.equal(invoke('check').status,2);
  assert.equal(invoke('expected').status,0);
  assert.equal(invoke('inputs').status,2);
  assert.equal(readFileSync(file,'utf8'),expected);
  assert.equal(invoke('check').status,0);
  writeFileSync(file,changed);
  const different=invoke('check');
  assert.equal(different.status,1);
  assert.equal(JSON.parse(different.stdout).differences,2);
});
