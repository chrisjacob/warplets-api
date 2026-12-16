import {useMemo,type ReactNode} from 'react';
import {freshnessMs,standard,type Collectible,type Feed,type Portfolio} from './ecosystem';
import {PreviewProvider} from './portfolio';
import type {Release} from './release-data';
import {isRelease} from './simulation-checks';
import {isPool,type Pool,type Post} from './participate-data';
import {catalogue} from './meme-catalogue';
import './months.css';

// Only the local scenarios construct illustrative balances. Dates are relative
// to today, while launch order, Card IDs and character identities stay fixed.
type HistoryLength=15|60;
type Concept=(typeof catalogue)[number];
const day=86_400_000;
const sol=(n:number)=>String(BigInt(n)*1_000_000_000n);
const monday=(t:number)=>{
  const d=new Date(t);
  return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-(d.getUTCDay()+6)%7);
};
const date=(at:number)=>new Date(at).toISOString().slice(0,10);
const exampleNames=['Orbit Club','Paper Moon','Red Panda','Cosmic Soup','Mint Condition',
  'Small Hours','Crooked Halo','Juno','Dust Bunny','Lucky Cat','Wild Mint','Relay Club'];

// Standalone briefs in the first weeks. Later artists remix characters from
// two topics available that week. Never introduce a future release early.
function excerpt(lead:Concept,guest:Concept,turn:number){
  if(lead===guest)return turn%2?lead.story:lead.prompt;
  switch(turn%6){
    case 0:return lead.prompt;
    case 1:return lead.story;
    case 2:return `My alternate ending for ${lead.name} starts when ${guest.character} arrives. ${lead.prompt}`;
    case 3:return `I put ${lead.character} in the world of ${guest.name}. ${guest.prompt}`;
    case 4:return `A message from ${guest.character} to ${lead.character}. ${lead.prompt}`;
    default:return `${lead.name} × ${guest.name}. What happens if ${lead.character} and ${guest.character} trade jobs for a day?`;
  }
}
function activity(releases:Release[],themes:Concept[],now:number):Post[]{
  const first=monday(releases[releases.length-1].activatedAt!);
  const rows:Post[]=[];
  // A weekly sample from releases still emitting at the time. No real handles,
  // clickable posts or scoring algorithm. The exercise includes provisional results.
  let newest=0;
  for(let at=monday(now-2*day);at>=first;at-=7*day){
    const sampleTime=Math.min(now-2*day,at+7*day-1);
    // One launch per calendar month. Move through the catalogue once and
    // restrict each historic board to the overlapping reward cycles.
    while(newest<releases.length&&releases[newest].activatedAt!>sampleTime)newest++;
    const eligible=themes.slice(newest,newest+standard.rewardMonths);
    const week=(at-first)/(7*day);
    const label=date(at),settled=at+11*day<=now;
    eligible.forEach((lead,j)=>{
      const rank=1+(week+j)%eligible.length;
      const guest=eligible[(j+1+week%Math.max(1,eligible.length-1))%eligible.length];
      rows.push({ticker:lead.ticker,author:exampleNames[(2*week+j)%exampleNames.length],
        excerpt:excerpt(lead,guest,week+j),url:'',rank,score:98-rank*3,
        week:label,settled});
    });
  }
  return rows;
}
function samplePortfolio(releases:Release[],now:number):Portfolio{
  const cards:Collectible[]=[];
  // One keepsake per launch and two matching pairs in recent collections.
  // The Level follows launch order. Only the remaining utility ages.
  const levels=[5,7,6,7,10,3,9,4,8,6,10,2,5,1,4];
  const cardBalances=new Map<string,bigint>();
  const positions=releases.map(({ticker,activatedAt,phase},age)=>{
    const launch=releases.length-1-age;
    const level=levels[launch%levels.length], remaining=Math.max(0,level-age);
    const pair=age===0||age===3;
    for(let i=0;i<(pair?2:1);i++){
      const number=String(1+(41+launch*17+i*306)%standard.cardCount).padStart(3,'0');
      // Show at most three unpaid emissions per Card, each from an overlapping
      // cycle. The position total includes these amounts exactly once.
      const start=Math.max(0,age+1-Math.min(level,3));
      const rewards=releases.slice(start,age+1).map(r=>{
        const amount=BigInt(12+level*16+age+i);
        cardBalances.set(r.ticker,(cardBalances.get(r.ticker)??0n)+amount);
        return {ticker:r.ticker,amount:String(amount)};
      });
      cards.push({id:ticker+' #'+number,collection:ticker,level,active:remaining>0,
        remaining:remaining?remaining+' cycle'+(remaining===1?'':'s')+' left':'Utility complete',
        pairable:pair,rewards});
    }
    const staked=[0,1,3,6,10,14].includes(age)?String(84000+age*8700):'0';
    const vesting=age===0&&now-activatedAt!<standard.vestingDays*day;
    const vested=vesting?Math.floor(60000*(now-activatedAt!)/(standard.vestingDays*day)):0;
    return {ticker,liquid:String(12000+(age*19739)%146900),staked,
      vested:String(vested),unvested:vesting?String(60000-vested):'0',cards:'0',
      stake:staked==='0'?'0':String(258+age*23),earn:phase==='active'&&age%4===1?String(1200+age*30):'0',refund:'0'};
  });
  for(const p of positions)p.cards=String(cardBalances.get(p.ticker)??0n);
  return {positions,cards,highestLevel:Math.max(...cards.filter(c=>c.active).map(c=>c.level)),
    submission:{available:true,eligibleTickers:positions.filter((p,i)=>p.staked!=='0'&&releases[i].phase==='active').map(p=>p.ticker),
      status:'No entry yet today',score:null,rank:null}};
}
// Replay the same illustrative monthly observations in either view. A longer
// history can change today's valuation but cannot erase a previous high.
function sampleMarket(launch:number,age:number){
  const openFdv=540+launch*29;
  let fdv=openFdv,highFdv=openFdv;
  for(let month=0;month<=age;month++){
    fdv=740+(launch*313+month*907+381)%3989;
    highFdv=Math.max(highFdv,fdv);
  }
  return {fdv:sol(fdv),openFdv:sol(openFdv),highFdv:sol(highFdv)};
}
export function monthlySnapshot(collector:boolean,count:HistoryLength,asOf=Date.now()){
  const themes=catalogue.slice(0,count).reverse();
  if(themes.length!==count||themes[count-1].ticker!=='10X'||new Set(themes.map(t=>t.ticker)).size!==count)
    throw Error('Invalid release catalogue');
  const today=new Date(asOf);
  const first=Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),1,15);
  const current=today.getUTCMonth()-(asOf<first?1:0);
  const month=(offset:number)=>Date.UTC(today.getUTCFullYear(),current+offset,1,15);
  const pools:Pool[]=[];
  const releases:Release[]=themes.map(({ticker,name,story},age)=>{
    const activatedAt=month(-age),endsAt=month(standard.rewardMonths-age);
    const active=asOf<endsAt;
    const total=standard.supply*standard.allocation.stake/100;
    const remaining=BigInt(total)*BigInt(Math.max(0,endsAt-asOf))/BigInt(endsAt-activatedAt);
    pools.push({asOf,ticker,endsAt,totalStaked:String((13+age*7%23)*10000000),remainingRewards:String(remaining)});
    return {id:ticker.toLowerCase(),ticker,name,story,spec:standard.version,activatedAt,
      phase:active?'active':'historical',asOf,validUntil:asOf+freshnessMs,
      market:sampleMarket(count-1-age,age)};
  });
  if(!releases.every(isRelease)||!pools.every(isPool))throw Error('Invalid local history');
  // The five-year archive has over 2,000 rows. Build it once on first use,
  // and skip it entirely on routes that only consume releases or balances.
  let archive:Post[]|undefined;
  const feed:Feed={months:true,collector,simulation:true,releases,pools,
    get posts(){return archive??=activity(releases,themes,asOf);}};
  return {feed,balances:samplePortfolio(releases,asOf)};
}
export default function Months({collector,count,children}:{collector:boolean;count:HistoryLength;children:ReactNode}){
  const sample=useMemo(()=>monthlySnapshot(collector,count),[collector,count]);
  return <PreviewProvider {...sample}>{children}</PreviewProvider>;
}
