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

export function illustrateSale({scenario,extra,outcome,days}) {
  const row=scenarios[integer(scenario,0,scenarios.length-1)];
  return calculate({row,extra,outcome,days});
}

export function illustrateBoundary({example,changed=false,outcome,days}) {
  if (typeof changed!=='boolean') throw TypeError('Expected a boolean change');
  if (example==='withdrawal') return illustrateSale({scenario:3,outcome,days,
    extra:{commit:'2',withdraw:changed?'1.000000001':'1'}});
  if (example!=='transfer') throw RangeError('Unrecognised boundary example');
  return calculate({row:{large:0,small:39},outcome,days,cardCase:true,transferred:changed,
    extra:{commit:'1.000000001',withdraw:'0.000000001'}});
}

function calculate({row,extra,outcome='pending',days=0,cardCase=false,transferred=false}) {
  if (!['pending','launched','recovered'].includes(outcome)) throw RangeError('Unrecognised phase');
  integer(days,0,30);
  const saleId='sample';
  const sale=new Sale({saleId,founding:!cardCase,opensAt:0,observedAt:0,usdMicrosPerSol:100_000_000n});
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
  let serial=0,grossWithdrawn=0n,eligible=allowed;
  const observe=(kind,at,values={})=>{
    const receipt=sale.observe({saleId,eventId:'e'+serial++,kind,at,...values},eligible);
    if (kind==='withdraw') grossWithdrawn-=receipt.delta;
    return receipt;
  };
  for (let i=0;i<row.large+row.small;i++) {
    observe('deposit',0,{wallet:'wallet'+i,amount:i<row.large?100n*SOL:SOL});
  }
  if (cardCase) observe('deposit',0,{wallet:'exit',amount:SOL});
  if (deposit) observe('deposit',cardCase?0:1,{wallet:'extra',amount:deposit});
  if (cardCase) {
    observe('withdraw',1,{wallet:'exit',amount:SOL});
    // The selected wallet relies solely on the earlier Card. Losing it
    // changes eligibility but leaves the right to withdraw or get a refund.
    if (transferred) eligible=wallet=>wallet!=='extra';
  }
  if (withdraw) observe('withdraw',2,{wallet:'extra',amount:withdraw});
  const passed=observe('close',deadline).status==='awaiting-pool';
  const launch=deadline+(outcome==='launched'?60:DAY);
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
  const demand=sale.demand(eligible);
  const at=launch+days*DAY;
  const wallet=deposit?'extra':'wallet0';
  const balance=sale.balance(wallet,at);
  return {ok:true,...demand,passed,withdraw,grossWithdrawn,balance,
    committed:deposit?deposit-withdraw:row.large?100n*SOL:SOL,
    largestBps:concentration(shares[0]??0n),topTenBps:concentration(sum(shares.slice(0,10))),
    lpTokens:demand.accepted?RESERVES.liquidity:0n};
}
