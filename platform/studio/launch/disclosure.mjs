// A synthetic sale only. No wallet, external price, chain clock or authorization.
import {DAY, RESERVES, SOL, SUPPLY, compare, sum} from '../economics.mjs';
import {Sale} from '../sale.mjs';
import {integer} from '../fields.mjs';

export const scenarios=Object.freeze([
  {label:'Mixed commitments',description:'10 wallets commit 100 SOL each and 90 commit 1 SOL each.',large:10,small:90},
  {label:'Minimum raise',description:'40 wallets commit 1 SOL each.',large:0,small:40},
  {label:'Oversubscribed',description:'100 wallets commit 100 SOL each.',large:100,small:0},
  {label:'39 large wallets',description:'39 wallets commit 100 SOL each.',large:39,small:0},
].map(Object.freeze));

export function parseSol(text) {
  if (typeof text!=='string'||!/^\d{1,6}(\.\d{0,9})?$/.test(text)) return null;
  const [whole,fraction='']=text.split('.');
  return BigInt(whole+fraction.padEnd(9,'0'));
}

const error=(field,message)=>({ok:false,field,message,executable:false});
const allowed=()=>true;
const concentration=amount=>Number((amount*10000n+SUPPLY-1n)/SUPPLY);

export function illustrateSale({scenario,extra,outcome='pending',days=0}) {
  const row=scenarios[integer(scenario,0,scenarios.length-1)];
  if (!['pending','launched','recovered'].includes(outcome)) throw RangeError('Unrecognised phase');
  integer(days,0,30);
  const saleId='sample';
  const sale=new Sale({saleId,founding:true,opensAt:0,observedAt:0,usdMicrosPerSol:100_000_000n});
  const {deadline,terms}=sale.terms;
  let deposit=0n,withdraw=0n;
  if (extra!==undefined) {
    deposit=parseSol(extra.commit);
    withdraw=parseSol(extra.withdraw);
    if (deposit===null||deposit<terms.minCommit||deposit>terms.maxCommit)
      return error('commit','Commit 0.1 to 100 SOL with up to nine decimal places.');
    if (withdraw===null||withdraw>deposit)
      return error('withdraw','Enter 0 up to the full commitment with up to nine decimal places.');
    if (withdraw!==deposit&&deposit-withdraw<terms.minCommit)
      return error('withdraw','Leave at least 0.1 SOL or withdraw the full amount.');
  }
  // Every example wallet qualifies while funded. No IP, ownership or risk conclusions.
  let serial=0;
  const observe=(kind,at,values={})=>sale.observe({saleId,eventId:'e'+serial++,kind,at,...values},allowed);
  for (let i=0;i<row.large+row.small;i++) {
    observe('deposit',0,{wallet:'wallet'+i,amount:i<row.large?100n*SOL:SOL});
  }
  if (deposit) observe('deposit',1,{wallet:'extra',amount:deposit});
  if (withdraw) observe('withdraw',2,{wallet:'extra',amount:withdraw});
  const passed=observe('close',deadline).status==='awaiting-pool';
  const launch=deadline+DAY;
  let shares=[];
  if (passed) {
    const {accepted,lpTokens,allocations}=sale.privateSettlement();
    if (outcome==='recovered') observe('recover',launch,{recovered:accepted,noPool:true,finalized:true});
    else {
      shares=allocations.map(a=>a.tokens).sort((a,b)=>compare(b,a));
      if (outcome==='launched') observe('activate',launch,{lpQuote:accepted,lpTokens,finalized:true,
        permanentlyLocked:true,authoritiesRevoked:true});
    }
  }
  const demand=sale.demand(allowed);
  const at=launch+days*DAY;
  const wallet=deposit?'extra':'wallet0';
  const balance=sale.balance(wallet,at);
  return {ok:true,...demand,passed,withdraw,balance,
    committed:deposit?deposit-withdraw:row.large?100n*SOL:SOL,
    largestBps:concentration(shares[0]??0n),topTenBps:concentration(sum(shares.slice(0,10))),
    lpTokens:demand.accepted?RESERVES.liquidity:0n};
}
