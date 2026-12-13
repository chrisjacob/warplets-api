// One zero-fee Pro Rata sale, unchanged net buyer commitments, no external payments.
// https://docs.meteora.ag/helper-products/presale-vault/formulas
// https://docs.meteora.ag/developer-guides/presale-vault/program/instructions
// Only observed.tsv was measured in the VM (one registry). The partition proof
// is arithmetic, not a test of additional program configurations, FCFS, Fixed
// Price, independent sales, permissioning, vesting, or token registry weights.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {RESERVES,SOL,min,requireAmount,sum} from '../../economics.mjs';
import {examples} from '../../settlement/cases.mjs';
import {natural} from '../../settlement/format.mjs';

// D = all net deposits, Q = overflow. A registry with total g > 0 refunds
// floor(floor(Q*g/D)*x/g) <= Q*x/D for a piece x of one wallet's deposit.
// Sum this inequality over all its pieces. The left side is integral, hence
// at most floor(Q*walletDeposit/D). One registry attains that upper bound.
// Allowing a wallet in several registries only enlarges the search space.
export function quoteBounds(deposits,creatorQuote,registries=5) {
  assert.ok(Number.isInteger(registries)&&registries>=1&&registries<=5);
  assert.ok(Array.isArray(deposits)&&deposits.length>0);
  for(const d of deposits)requireAmount(d,true);
  const total=sum(deposits);
  assert.ok(requireAmount(creatorQuote)<=total);
  const overflow=total-creatorQuote;
  const maximum=deposits.map(d=>overflow*d/total);
  const minimumDust=overflow-sum(maximum);
  // For G funded registries and N positive wallet-registry balances, the
  // registry floors lose at most G-1 lamports. The buyer floors lose at
  // most sum(n_g-1) = N-G more. Empty registries need no division.
  const ceiling=k=>creatorQuote===0n?0n:min(overflow,BigInt(deposits.length)*BigInt(k)-1n);
  return {maximum,minimumDust,unsplitDustCeiling:ceiling(1),splitDustCeiling:ceiling(registries)};
}

function assess(rows,creatorQuote) {
  const {maximum,...dust}=quoteBounds(rows.map(r=>r.net),creatorQuote);
  const wallets=rows.map(({wallet,required},i)=>({
    wallet,required,maximum:maximum[i],shortfall:required>maximum[i]?required-maximum[i]:0n,
  }));
  const short=wallets.filter(r=>r.shortfall>0n);
  return {creatorQuote,...dust,wallets,shortCount:short.length,shortTotal:sum(short.map(r=>r.shortfall))};
}

function pinnedRows(data,sha256) {
  assert.equal(createHash('sha256').update(data).digest('hex'),sha256);
  return data.toString().trimEnd().split('\n').slice(1).map(line=>line.split('\t'));
}

export async function registryAudit() {
  const {inputs,expected}=await examples();
  const orders=pinnedRows(inputs,'e57d69281bad90da08f1c77eda223427a6e61d635737c0e234031086f10aa55b');
  const approved=pinnedRows(expected,'630690ab2f172244dd86ad8181043167ee49398e084316a251b5b158d8aeef4e');
  const measured=pinnedRows(readFileSync(new URL('observed.tsv',import.meta.url)),
    '91223794ea1e1f3160727d6e308a67c3d305e76250869721b72bcef9a6be8413');
  assert.equal(orders.length,approved.length);
  assert.equal(orders.length,measured.length);
  const books=new Map();
  for(const [i,[name,wallet,gross,withdrawn,eligible]] of orders.entries()) {
    const net=natural(gross)-natural(withdrawn);
    for(const row of [approved[i],measured[i]]) {
      assert.deepEqual(row.slice(0,2),[name,wallet]);
      assert.equal(natural(row[2])+natural(row[3]),net);
    }
    if(!books.has(name))books.set(name,[]);
    books.get(name).push({wallet,net,eligible,accepted:natural(approved[i][2]),required:natural(approved[i][3]),
      refund:natural(measured[i][3]),tokens:natural(measured[i][4])});
  }
  const results={};
  for(const [name,rows] of books) {
    const total=sum(rows.map(r=>r.net));
    const target=sum(rows.map(r=>r.accepted));
    // Below the native floor the failed-sale rule returns all deposits.
    const completed=total>=40n*SOL;
    const configured=assess(rows,completed?min(total,400n*SOL):0n);
    for(const [i,row] of rows.entries()) {
      assert.equal(row.refund,configured.wallets[i].maximum);
      assert.equal(row.tokens,completed?RESERVES.presale*row.net/total:0n);
    }
    assert.equal(total-configured.creatorQuote-sum(rows.map(r=>r.refund)),configured.minimumDust);
    // Grant an ideal hindsight cap for successful books only. The creator
    // must receive exactly the approved raise without external transfers.
    // A failed Studio sale instead requires full recovery for every buyer.
    results[name]={total,target,completed,configured,atTarget:target?assess(rows,target):null};
  }
  // These two sales present identical net deposit data but opposite required
  // outcomes. A threshold on the total alone must treat them identically.
  const visible=rows=>rows.map(({wallet,net})=>[wallet,net]);
  const lost=books.get('lostAccess'),exact=books.get('exactFloor');
  assert.deepEqual(visible(lost),visible(exact));
  assert.notDeepEqual(lost.map(r=>r.eligible),exact.map(r=>r.eligible));
  assert.equal(results.lostAccess.target,0n);
  assert.equal(results.exactFloor.target,40n*SOL);
  return {scope:'documented zero-fee Pro Rata arithmetic',executable:false,results};
}

if(import.meta.main) {
  const {scope,results}=await registryAudit();
  console.log(scope,'· 1–5 registries · lamports · one registry measured');
  for(const [name,{target,configured,atTarget}] of Object.entries(results)) {
    for(const [scenario,report] of [['configured',configured],['hypothetical',atTarget]]) {
      if(!report)continue;
      const {wallets,...summary}=report;
      const witness=wallets.find(w=>w.shortfall>0n);
      console.log(JSON.stringify({name,scenario,target,...summary,witness},
        (_,value)=>typeof value==='bigint'?String(value):value));
    }
  }
}
