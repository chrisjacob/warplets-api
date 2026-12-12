// Offline comparison of synthetic close amounts. Exact agreement cannot
// establish enforcement, authority, liquidity, delivery or chain finality.
import {createHash} from 'node:crypto';
import {createReadStream,writeFileSync} from 'node:fs';
import {SOL} from '../economics.mjs';
import {SOURCE,check,encode,lines,natural} from './format.mjs';
import {propose} from './propose.mjs';
import {verify} from './verify.mjs';

const inputHeader='case\twallet\tdeposit_lamports\twithdrawn_lamports\teligible_at_close';
const resultHeader='case\twallet\taccepted_lamports\trefund_lamports\tconditional_token_units';
const sha=body=>createHash('sha256').update(body).digest('hex');

// Shared synthetic inputs only. The reviewed results are computed separately
// by the ledger verifier. Both byte streams are pinned in cases.test.mjs.
export function books() {
  const bids=(...groups)=>groups.flatMap(([count,sol,eligible=true])=>
    Array.from({length:count},()=>({committed:BigInt(sol)*SOL,eligible})))
    .map((row,i)=>({...row,wallet:'w'+String(i+1).padStart(3,'0')}));
  const examples=[
    ['mixed',bids([10,100],[90,1])],
    ['rounding',bids([41,10])],
    ['tooFew',bids([39,2])],
    ['lostAccess',bids([39,1],[1,1,false])],
    ['exactFloor',bids([40,1])],
    ['belowFloor',bids([39,1])],
  ];
  for(const [name,extra] of [['withdrawExact',0n],['withdrawOneMore',1n]]) {
    const entries=Array.from({length:40},(_,i)=>({
      wallet:'w'+String(i+1).padStart(3,'0'),eligible:true,
      committed:i===39?SOL-extra:100n*SOL,withdrawn:i===39?SOL+extra:0n,
    }));
    examples.push([name,entries]);
  }
  return examples;
}

// Freeze both the canonical integer reference and the input byte sequence.
// The verifier checks the producer against the original synthetic ledger.
export async function examples() {
  const inputs=[inputHeader+'\n'],expected=[resultHeader+'\n'];
  const cases=books();
  for(const [name,entries] of cases) {
    const rows=[encode([SOURCE,name,'close',1_700_000_000,100_000_000])];
    for(const {wallet,committed,eligible,withdrawn=0n} of entries) {
      inputs.push(encode([name,wallet,committed+withdrawn,withdrawn,Number(eligible)]));
      rows.push(encode([wallet,committed,Number(eligible)]));
    }
    const ledger=Buffer.from(rows.join(''));
    const proposal=Buffer.from(await propose([ledger]));
    const reviewed=await verify([proposal],sha(ledger));
    check(reviewed.sale===name&&reviewed.count===entries.length,'Unexpected reference');
    for await(const row of lines([proposal])) {
      if(row.length===9)continue;
      expected.push(encode([name,row[0],...row.slice(3)]));
    }
  }
  check(inputs.length===expected.length,'Incomplete reference');
  return {inputs:inputs.join(''),expected:expected.join(''),cases:cases.length,walletRows:inputs.length-1};
}

export async function compare(buffers) {
  const {expected,cases,walletRows}=await examples();
  const reference=expected.trimEnd().split('\n');
  let index=0,differences=0,first;
  for await(const row of lines(buffers)) {
    check(index<reference.length,'Unexpected extra row');
    const last=row.at(-1);
    if(last.endsWith('\r'))row[row.length-1]=last.slice(0,-1);
    const wanted=reference[index++].split('\t');
    if(index===1) {
      check(row.join('\t')===resultHeader,'Invalid result header');
      continue;
    }
    check(row.length===5&&row[0]===wanted[0]&&row[1]===wanted[1],'Missing or out-of-order row at line '+index);
    for(const amount of row.slice(2))natural(amount);
    const field=row.findIndex((v,i)=>v!==wanted[i]);
    if(field>=0) {
      differences++;
      first??={scenario:wanted[0],wallet:wanted[1],column:resultHeader.split('\t')[field]};
    }
  }
  check(index===reference.length,'Missing result rows');
  return {scope:'synthetic arithmetic only',cases,walletRows,differences,first,executable:false};
}

if(import.meta.main) {
  try {
    const [mode,file,...extra]=process.argv.slice(2);
    check(['inputs','expected','check'].includes(mode)&&file&&!extra.length,'Expected inputs|expected|check and one file');
    if(mode==='check') {
      const result=await compare(createReadStream(file));
      console.log(JSON.stringify(result));
      if(result.differences)process.exitCode=1;
    } else {
      const data=(await examples())[mode];
      writeFileSync(file,data,{flag:'wx'});
      console.log(mode,sha(data));
    }
  } catch(error) {
    console.error(error.code??error.message);
    process.exitCode=2;
  }
}
