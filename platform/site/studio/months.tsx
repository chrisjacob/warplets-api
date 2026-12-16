import {useState,type ReactNode} from 'react';
import {freshnessMs,PreviewProvider,standard,type Collectible,type Feed,type Portfolio} from './ecosystem';
import type {Release} from './release-data';
import {isRelease} from './simulation-checks';
import {isPool,type Pool,type Post} from './participate-data';
import './months.css';

// This catalogue is bundled separately and never sent to an identity or trading endpoint.
// Order is launch order, beginning with the founding release. All amounts are examples.
const themes=[
  ['10X','10X Everything','A purple astronaut with one question. What would you do if you could think ten times bigger?'],
  ['YOLK','Sunny Side Up','The breakfast club that meets before the first candle. Bring coffee.'],
  ['WISP','Ghost Mode','An invisible community for the people who read every post and never reply.'],
  ['DRIP','Rain Check','One drop at a time, this little cloud turned a dry season into a dance floor.'],
  ['ZAP','Static Shock','A tiny bolt of energy for everyone who still has 87 tabs open.'],
  ['PEARL','Deep Thinker','A patient treasure from the quietest corner of the ocean.'],
  ['LOAF','Bread Winners','Good things take time to rise. The bakery is open around the clock.'],
  ['PICO','Pocket Pilot','A very small bird with big plans for the horizon.'],
  ['RING','Outer Circle','Saturn has a new neighbour and it brought its own sound system.'],
  ['LAVA','Slow Burn','The planet’s most patient volcano finally has something to say.'],
  ['BYTE','Bit by Bit','A pocket console that saves every tiny victory. No extra lives needed.'],
  ['BLOB','Liquid Lunch','A perfectly round little jelly that refuses to fit in a square box.'],
  ['FLUX','Current Mood','Two magnetic poles, one irresistible pull. Take a little chaos with you.'],
  ['PUFF','Cloud Nine','A daydream that escaped the group chat and floated into orbit.'],
  ['NOVA','Supernova','A star that slept through the big bang is making up for lost time.'],
];
const day=86_400_000;
const sol=(n:number)=>String(BigInt(n)*1_000_000_000n);
const monday=(t:number)=>{
  const d=new Date(t);
  return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-(d.getUTCDay()+6)%7);
};
const date=(at:number)=>new Date(at).toISOString().slice(0,10);
const exampleNames=['Orbit Club','Paper Moon','Red Panda','Cosmic Soup','Mint Condition',
  'Small Hours','Crooked Halo','Juno','Dust Bunny','Lucky Cat'];
const caption=['The entire story in six frames.','A postcard from launch day.','A sketch I made on the train.',
  'My stop-motion remake, built from sticky notes.','A tiny city on the edge of a coin.',
  'The moment before the lights come on.','One take, three chords and a broken synth.'];
function activity(releases:Release[],pools:Pool[],now:number):Post[]{
  const first=monday(releases[releases.length-1].activatedAt!);
  const rows:Post[]=[];
  // A weekly sample from releases still emitting at the time. No real handles,
  // clickable posts or scoring algorithm. The exercise includes provisional results.
  for(let at=monday(now-2*day),i=0;at>=first;at-=7*day,i++){
    const sampleTime=Math.min(now-2*day,at+7*day-1);
    const eligible=releases.filter((r,j)=>r.activatedAt!<=sampleTime&&sampleTime<pools[j].endsAt);
    eligible.forEach((r,j)=>{
      const rank=1+(i+j)%eligible.length;
      rows.push({ticker:r.ticker,author:exampleNames[(i+j)%exampleNames.length],
        excerpt:r.name+' — '+caption[(j+2*i)%caption.length],url:'',rank,score:98-rank*3,
        week:date(at),settled:at+11*day<=now});
    });
  }
  return rows;
}
function samplePortfolio(releases:Release[],now:number):Portfolio{
  const cards:Collectible[]=[];
  const levels=[4,1,5,2,10,6,8,4,9,3,10,7,6,7,5];
  const positions=releases.map(({ticker,activatedAt},age)=>{
    const level=levels[age], remaining=Math.max(0,level-age);
    const pair=age===0||age===3;
    for(let i=0;i<(pair?2:1);i++){
      const number=String(42+age*17+i*306).padStart(3,'0');
      // Examples of still-unclaimed accrual from overlapping cycles only.
      const rewards=releases.flatMap((r,j)=>j<=age&&age-j<level&&age-j<3?
        [{ticker:r.ticker,amount:String(12+level*16+age+i)}]:[]);
      cards.push({id:ticker+' #'+number,collection:ticker,level,active:remaining>0,
        remaining:remaining?remaining+' cycle'+(remaining===1?'':'s')+' left':'Utility complete',
        pairable:pair,rewards});
    }
    const staked=[0,1,3,6,10,14].includes(age)?String(84000+age*8700):'0';
    const vesting=age===0&&now-activatedAt!<standard.vestingDays*day;
    const vested=vesting?Math.floor(60000*(now-activatedAt!)/(standard.vestingDays*day)):0;
    return {ticker,liquid:String(12000+(age*19739)%146900),staked,
      vested:String(vested),unvested:vesting?String(60000-vested):'0',cards:'0',
      stake:staked==='0'?'0':String(258+age*23),earn:age%4===1?String(1200+age*30):'0',refund:'0'};
  });
  // A Card's per-token balances are a breakdown of the position, never additive.
  for(const c of cards)for(const reward of c.rewards){
    const p=positions.find(p=>p.ticker===reward.ticker)!;
    p.cards=String(BigInt(p.cards)+BigInt(reward.amount));
  }
  return {positions,cards,highestLevel:Math.max(...cards.filter(c=>c.active).map(c=>c.level)),
    submission:{available:true,eligibleTickers:positions.filter((p,i)=>p.staked!=='0'&&releases[i].phase==='active').map(p=>p.ticker),
      status:'No entry yet today',score:null,rank:null}};
}
function snapshot(collector:boolean){
  const asOf=Date.now(),today=new Date(asOf);
  const first=Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),1,15);
  const current=today.getUTCMonth()-(asOf<first?1:0);
  const month=(offset:number)=>Date.UTC(today.getUTCFullYear(),current+offset,1,15);
  const pools:Pool[]=[];
  const releases:Release[]=themes.slice().reverse().map(([ticker,name,story],age)=>{
    const activatedAt=month(-age),endsAt=month(standard.rewardMonths-age);
    const active=asOf<endsAt;
    const fdv=740+(age*907+381)%3989;
    const total=standard.supply*standard.allocation.stake/100;
    const remaining=BigInt(total)*BigInt(Math.max(0,endsAt-asOf))/BigInt(endsAt-activatedAt);
    pools.push({asOf,ticker,endsAt,totalStaked:String((13+age*7%23)*10000000),remainingRewards:String(remaining)});
    return {id:ticker.toLowerCase(),ticker,name,story,spec:standard.version,activatedAt,
      phase:active?'active':'historical',asOf,validUntil:asOf+freshnessMs,
      market:{fdv:sol(fdv),openFdv:sol(540+age*29),highFdv:sol(fdv+1380+age*33)}};
  });
  if(!releases.every(isRelease)||!pools.every(isPool))throw Error('Invalid local history');
  const feed:Feed={months:true,collector,simulation:true,releases,pools,posts:activity(releases,pools,asOf)};
  return {feed,balances:samplePortfolio(releases,asOf)};
}
export default function Months({collector,children}:{collector:boolean;children:ReactNode}){
  const [sample]=useState(()=>snapshot(collector));
  return <PreviewProvider {...sample}>{children}</PreviewProvider>;
}
