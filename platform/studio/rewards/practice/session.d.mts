export const founderSeed:bigint;
export type PracticePosition=Readonly<{
  launch:number;at:number;end:number;day:number;remainingDays:number;
  allocation:bigint;unlocked:bigint;claimedVested:bigint;availableVested:bigint;
  liquid:bigint;staked:bigint;rewardsDue:bigint;rewardsClaimed:bigint;
  founderStake:bigint;founderRewards:bigint;totalStake:bigint;toBurn:bigint;roundingReserve:bigint;
  rules:'participation-v3';founderSeedDisclosed:boolean;
  toTreasury:bigint;treasuryDecision:'pending'|'none';
  simulation:true;executable:false;
}>;
export function tokenAmount(text:string):bigint|null;
export class StakeSession {
  constructor(seeded?:boolean);
  view():PracticePosition;
  advance(days:number):PracticePosition;
  claimVested():PracticePosition;
  stake(amount:bigint):PracticePosition;
  withdraw(amount:bigint):PracticePosition;
  claimRewards():PracticePosition;
}
