// Two synthetic accounts. The only liquid credits are claimed vesting and
// paid rewards. A withdrawal moves principal without creating another credit.
import {DAY,TOKEN,emissionEnd,requireAmount,vested} from '../../economics.mjs';
import {integer} from '../../fields.mjs';
import {Pool} from '../pool.mjs';

const launch=Date.UTC(2027,0,1,15)/1000;
const end=emissionEnd(launch);
const allocation=300_000n*TOKEN;
export const founderSeed=200_000n*TOKEN;

// Never round, truncate or parse as a floating point number.
export function tokenAmount(text) {
  if (typeof text!=='string' || !/^\d{1,9}(?:\.\d{1,9})?$/.test(text)) return null;
  const [whole,fraction='']=text.split('.');
  const amount=BigInt(whole)*TOKEN+BigInt(fraction.padEnd(9,'0'));
  return amount>0n?amount:null;
}

export class StakeSession {
  #pool=new Pool('stake',launch);
  #at=launch;
  #claimed=0n;

  constructor(seeded=true) {
    if (typeof seeded!=='boolean') throw TypeError('Choose a sample pool');
    if (seeded) this.#pool.setWeight('founder',founderSeed,launch);
  }

  view() {
    const at=this.#at;
    const participant=this.#pool.position('participant',at);
    const founder=this.#pool.position('founder',at);
    const pool=this.#pool.audit(at);
    const unlocked=vested(allocation,launch,at);
    const liquid=this.#claimed+participant.paid-participant.weight;
    if (liquid<0n || this.#claimed>unlocked) throw Error('Invalid sample balance');
    return Object.freeze({launch,at,end,day:(at-launch)/DAY,remainingDays:(end-at)/DAY,
      allocation,unlocked,claimedVested:this.#claimed,availableVested:unlocked-this.#claimed,
      liquid,staked:participant.weight,rewardsDue:participant.claimable,rewardsClaimed:participant.paid,
      founderStake:founder.weight,founderRewards:founder.claimable,totalStake:pool.weight,
      rules:pool.rules,founderSeedDisclosed:founder.weight>0n,
      toTreasury:pool.toTreasury,treasuryDecision:pool.treasuryDecision,
      toBurn:pool.toBurn,roundingReserve:pool.roundingReserve,simulation:true,executable:false});
  }

  advance(days) {
    this.#at+=integer(days,1,(end-this.#at)/DAY)*DAY;
    return this.view();
  }

  claimVested() {
    const unlocked=vested(allocation,launch,this.#at);
    if (this.#claimed===unlocked) throw RangeError('No vested tokens available');
    this.#claimed=unlocked;
    return this.view();
  }

  stake(amount) {
    const {liquid,staked}=this.view();
    if (this.#at>=end) throw RangeError('Reward period complete');
    if (requireAmount(amount,true)>liquid) throw RangeError('Stake only claimed tokens in the wallet');
    this.#pool.setWeight('participant',staked+amount,this.#at);
    return this.view();
  }

  withdraw(amount) {
    const staked=this.#pool.weight('participant');
    if (requireAmount(amount,true)>staked) throw RangeError('Insufficient stake');
    this.#pool.setWeight('participant',staked-amount,this.#at);
    return this.view();
  }

  claimRewards() {
    const {rewardsDue}=this.view();
    if (!rewardsDue) throw RangeError('No stake rewards available');
    this.#pool.pay('participant',rewardsDue,this.#at);
    return this.view();
  }
}
