import { emitted, emissionEnd, RESERVES, SUPPLY, requireAmount, requireTime } from '../economics.mjs';

import participation from '../participation-v3.json' with {type:'json'};

// The v1 archive projects idle units under its original burn convention.
// Current empty Stake intervals reserve units exclusively for Treasury review.
// This is a liability classification. No account transfer or disposition runs.
export const HISTORICAL_STAKE = '10x.rewards.v1';
export const STAKE_POLICY = Object.freeze({
  version:participation.version, months:participation.stake.months,
  emptyPool:participation.stake.emptyPool, withdrawalLock:participation.stake.withdrawalLock,
  founderSeedDisclosureRequired:true, independentMultisigRequired:true,
  automaticDisposition:false, executable:false
});

// Q128 accounting. Only a distribution change crystallizes index dust. Reads
// and claims never change the index or move another member's rounding boundary.
const Q = 1n << 128n;

export class Pool {
  #category;
  #treasury;
  #launch;
  #end;
  #positions = new Map();
  #active = new Set();
  #total = 0n;
  #settled = 0n;
  #index = 0n;
  #unused = 0n;
  #paid = 0n;
  #last;

  constructor(category, launch, rules=STAKE_POLICY.version) {
    if (!['stake','cards'].includes(category)) throw Error('Invalid pool');
    this.#treasury=category==='stake' && rules!==HISTORICAL_STAKE;
    if (this.#treasury && (rules!==STAKE_POLICY.version || rules!=='participation-v3' ||
      STAKE_POLICY.months!==10 || STAKE_POLICY.emptyPool!=='treasury' || STAKE_POLICY.withdrawalLock!==false))
      throw Error('Unsupported Stake policy');
    this.#category = category;
    this.#last = this.#launch = requireTime(launch);
    this.#end = emissionEnd(launch);
  }

  #projection(at) {
    if (requireTime(at) < this.#last) throw Error('Historical cut requires replay');
    const accrued = emitted(this.#category,this.#launch,at);
    const delta = accrued-this.#settled;
    // With one participant, credit every atom without dividing by its weight.
    return {
      accrued, index:this.#index + (this.#active.size>1 ? delta*Q/this.#total : 0n),
      sole:this.#active.size===1 ? delta*Q : 0n,
      unused:this.#unused + (this.#total===0n ? delta : 0n),
    };
  }

  #scaled(row, view) {
    return row.credit + row.weight*(view.index-row.index) + (row.weight ? view.sole : 0n);
  }

  #checkpoint(at) {
    const p = this.#projection(at);
    if (p.sole) this.#positions.get(this.#active.values().next().value).credit += p.sole;
    this.#index = p.index;
    this.#settled = p.accrued;
    this.#unused = p.unused;
    this.#last = at;
  }

  weight(key) { return this.#positions.get(key)?.weight ?? 0n; }
  get totalWeight() {return this.#total;}

  setWeight(key, amount, at) {
    const weight = requireAmount(amount);
    const previous = this.weight(key);
    if (this.#total-previous+weight > SUPPLY) throw RangeError('Invalid weight');
    if (previous===weight) return;
    this.#checkpoint(at);
    const row=this.#positions.get(key) ?? {credit:0n,weight:0n,index:0n,paid:0n};
    row.credit += row.weight * (this.#index-row.index);
    row.index=this.#index;
    row.weight=weight;
    this.#positions.set(key,row);
    if (weight===0n) this.#active.delete(key);
    else this.#active.add(key);
    this.#total+=weight-previous;
  }

  // At launch, inactive entries drop to zero. Their vested balances stay.
  refresh(weights,at) {
    for (const key of this.#active) if (!weights.has(key)) this.setWeight(key,0n,at);
    for (const [key,units] of weights) this.setWeight(key,units,at);
  }

  position(key,at) {
    const view=this.#projection(at);
    const row=this.#positions.get(key);
    const earned=row ? this.#scaled(row,view)/Q : 0n;
    const paid=row?.paid??0n;
    return {weight:this.#category==='cards' && at>=this.#end ? 0n : row?.weight??0n,earned,paid,claimable:earned-paid};
  }

  pay(key,amount,at) {
    const {claimable}=this.position(key,at);
    if (requireAmount(amount,true)>claimable) throw Error('Insufficient claimable amount');
    this.#positions.get(key).paid+=amount;
    this.#paid+=amount;
    this.#last=at;
  }

  // Explicit, local reconciliation. Never run across the cohort on a public read.
  audit(at) {
    const p=this.#projection(at);
    let earned=0n, paid=0n, total=0n;
    for (const row of this.#positions.values()) {
      const accrued=this.#scaled(row,p)/Q;
      if (row.paid>accrued) throw Error('Overpaid position');
      earned+=accrued;
      paid+=row.paid;
      total+=row.weight;
    }
    const dust=p.accrued-p.unused-earned;
    if (paid!==this.#paid || total!==this.#total || dust<0n) throw Error('Reserve mismatch');
    return {category:this.#category,at,end:this.#end,weight:this.#category==='cards' && at>=this.#end ? 0n : total,reserve:RESERVES[this.#category],
      accrued:p.accrued,future:RESERVES[this.#category]-p.accrued,earned,paid,
      claimable:earned-paid,toBurn:this.#treasury?0n:p.unused,roundingReserve:dust,executable:false,
      ...(this.#treasury?{rules:STAKE_POLICY.version,toTreasury:p.unused,
        treasuryDecision:p.unused>0n?'pending':'none'}:{})};
  }
}
