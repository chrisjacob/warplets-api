// Synthetic model only. Deliberately outside the HTTP app and VM's signers.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {DAY,RESERVES} from '../economics.mjs';
import {compare,examples} from '../settlement/cases.mjs';
import {propose} from './propose.mjs';
import {batchLimit,rehearseEscrow} from './model.mjs';

export const opensAt=1_700_000_000;
// Illustrative prior collection. The VM supplies transfer timing only.
export const sampleCard=Object.freeze({collection:'previous',launchIndex:1,latestIndex:2,mintedAt:opensAt-1,level:2});
export const samplePolicy=Object.freeze({saleId:'regular',mint:'testMint',pool:'testPool',
  opensAt,earliestActivation:opensAt+2*DAY,reference:Object.freeze({observedAt:opensAt,usdMicrosPerSol:100_000_000n}),graceSeconds:3600});

// The pool is a hypothesis. Only the VM exercise measures actual program effects.
export function poolFixture(book) {
  const {saleId,mint,pool}=book.policy;
  const {now,accepted}=book.summary();
  return {saleId,mint,pool,lpQuote:accepted,lpTokens:RESERVES.liquidity,presaleTokens:RESERVES.presale,
    permanentlyLocked:true,mintRevoked:true,freezeRevoked:true,tradableAt:now};
}

export function certificate(book) {
  const {positions}=book.summary();
  return propose(Array.from({length:positions},(_,i)=>book.position(i)),book.policy.terms);
}
export function verifyAll(book,limit=batchLimit) {
  const proposal=certificate(book);
  const checker=book.proposeCheck(proposal);
  let offset=0,pages=0;
  for(;;) {
    const result=checker.step(offset,limit);
    pages++;
    if(result.complete)return pages;
    offset=result.next;
  }
}

function exercise(name,rows) {
  const lab=rehearseEscrow({...samplePolicy,saleId:name}),book=lab.public;
  const {deadline}=book.policy;
  const participants=new Map();
  for(const [,wallet,gross,,eligible] of rows.toReversed()) {
    const buyer=eligible==='1'?lab.admit(wallet):lab.admit(wallet,'boundCard',sampleCard);
    buyer.deposit(0,BigInt(gross));
    participants.set(wallet,buyer);
  }
  lab.advance(deadline-1);
  for(const [,wallet,,withdrawn,eligible] of rows) {
    if(withdrawn!=='0')participants.get(wallet).withdraw(1,BigInt(withdrawn));
    if(eligible==='0')lab.transfer('boundCard',wallet,'newHolder');
  }
  lab.advance(deadline);
  for(const [,wallet,,,eligible] of rows)if(eligible==='0') {
    assert.equal(book.summary().phase,'awaiting-cards');
    lab.confirmCardCut({saleId:name,closedAt:deadline,asset:'boundCard',wallet,owner:'newHolder',card:sampleCard,changes:1});
  }
  const success=book.summary().phase==='frozen';
  let pages=0;
  if(success) {
    pages=verifyAll(book);
    assert.equal(book.summary().paidToPool,0n);
    lab.advance(deadline+1);
    lab.atomicOpen(poolFixture(book));
  }
  const start=book.summary();
  const results=[];
  for(const [,wallet,gross,withdrawn] of rows) {
    const {accepted,refund,tokens}=book.allocation(wallet);
    assert.equal(accepted+refund,BigInt(gross)-BigInt(withdrawn));
    const first=book.collect(wallet);
    assert.equal(first.quote,refund);
    assert.equal(first.tokens,0n);
    results.push([name,wallet,accepted,first.quote,tokens]);
  }
  assert.equal(book.summary().held,0n);
  lab.advance(deadline+1+15*DAY);
  const half=results.map(([,wallet,,,tokens])=>{
    const partial=book.collect(wallet);
    assert.equal(partial.quote,0n);
    assert.equal(partial.tokens,tokens/2n);
    return partial.tokens;
  });
  lab.advance(deadline+1+30*DAY);
  for(const [i,row] of results.entries()) {
    const paid=book.collect(row[1]);
    assert.equal(paid.quote,0n);
    assert.equal(half[i]+paid.tokens,row[4]);
    row[4]=half[i]+paid.tokens;
  }
  const final=book.summary();
  assert.equal(final.paidToPool+final.returned,final.principal);
  assert.equal(final.distributed,success?RESERVES.presale:0n);
  const eligibility=new Map(rows.map((_,i)=>book.position(i)).map(row=>[row.wallet,row.eligible]));
  const buyers=results.map(([,wallet,,refund,tokens],i)=>({wallet,deposit:rows[i][2],withdraw:rows[i][3],
    eligible:eligibility.get(wallet),
    refund:String(refund),tokens:String(tokens),half:String(half[i])}));
  const bookPlan={name,open:opensAt,close:deadline,at:deadline+1,buyers,accepted:String(final.paidToPool)};
  return {results,bookPlan,summary:{name,phase:start.phase,positions:start.positions,qualified:start.qualified,
    pages,lpLamports:String(final.paidToPool),refundLamports:String(final.returned),tokenUnits:String(final.distributed)}};
}

export async function replay() {
  const {inputs}=await examples();
  const lines=inputs.trimEnd().split('\n').slice(1).map(row=>row.split('\t'));
  const output=['case\twallet\taccepted_lamports\trefund_lamports\tconditional_token_units'];
  const summaries=[],books=[];
  for(const [name,rows] of Map.groupBy(lines,row=>row[0])) {
    const {results,summary,bookPlan}=exercise(name,rows);
    books.push(bookPlan);
    output.push(...results.map(row=>row.join('\t')));
    summaries.push(summary);
  }
  const data=Buffer.from(output.join('\n')+'\n');
  const report=await compare([data]);
  assert.equal(report.differences,0);
  return {data,summaries,books,result:{...report,sha256:createHash('sha256').update(data).digest('hex'),
    simulation:true,custodyVerified:false,chainVerified:false}};
}

if(import.meta.main) {
  const args=process.argv.slice(2);
  if(args.length&&!(args.length===2&&args[0]==='--output'))throw Error('Optional --output <new-file.tsv>');
  const {data,summaries,result}=await replay();
  if(args.length)writeFileSync(args[1],data,{flag:'wx'});
  for(const summary of summaries)console.log(JSON.stringify(summary));
  console.log(JSON.stringify(result));
}
