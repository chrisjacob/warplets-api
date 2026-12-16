// Offline policy. Nothing here requests a price, a provider token or wallet access.
import cfg from '../community-v2.json' with {type:'json'};
import outrun from './outrun.json' with {type:'json'};
import memes from './memes.json' with {type:'json'};
import {createHash} from 'node:crypto';
export const DAY=86_400_000;
export const date=at=>new Date(at).toISOString().slice(0,10);
export const start=at=>Math.floor(at/DAY)*DAY;
export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export class Refusal extends Error {}
export function insist(ok,reason){ if(!ok)throw new Refusal(reason); }

export const topics={
  '10x':['10X Everything','Big ideas','What becomes ordinary if everything gets ten times better?'],
  yolk:['Sunny Side Up','Food science','What grows in a kitchen on Mars?'],
  wisp:['Ghost Mode','Privacy','Imagine a city with an off switch.'],
  drip:['Rain Check','Climate','How would you bring a river back?'],
  zap:['Static Shock','Clean energy','What could you power with a storm?'],
  pearl:['Deep Thinker','Oceans','What does a whale call a submarine?'],
  loaf:['Bread Winners','Materials','Build a home out of something that grows.'],
  pico:['Pocket Pilot','Robotics',outrun.title],
  ring:['Outer Circle','Space','Invent a sport for the Moon.'],
  lava:['Slow Burn','Geology','What would you build one kilometre underground?'],
  byte:['Bit by Bit','Computing','Where does a computer fit next?'],
  blob:['Liquid Lunch','Biology','Imagine a living instrument.'],
  flux:['Current Mood','Physics','Design a commute without friction.'],
  puff:['Cloud Nine','Flight','Imagine a park above the clouds.'],
  nova:['Supernova','Astronomy','Write a postcard from another star.']
};
// Keep the original topic keys stable for existing posts, replies and receipts.
// A release has its own indexed tag. Its larger creative brief stays out of
// the API payload, including the Home and Earn summaries.
const releases=new Map(memes.map(m=>[m.ticker.toLowerCase(),m.tag]));
export const knownTopic=tag=>typeof tag==='string'&&(Object.hasOwn(topics,tag)||releases.has(tag));
export function topicFilter({tag,meme}){
  if(meme!==undefined){
    insist(releases.has(meme)&&releases.get(meme)===tag,'Choose an existing topic.');
    return meme;
  }
  if(tag)insist(knownTopic(tag),'Choose an existing topic.');
  return tag;
}
export function tier(percent) {
  insist(Number.isInteger(percent)&&percent>=0&&percent<=100,'Check Trust.');
  const [,title,limit]=cfg.trust.tiers.findLast(([min])=>percent>=min);
  return {percent,title,limit};
}
export function trust(stats,now,owns=false,sustained=false){
  const days=Math.max(0,Math.floor((now-stats.joined)/DAY));
  const idle=Math.max(0,Math.floor((now-(stats.last??stats.joined))/DAY)-30);
  const inputs=[Math.floor(days/6),stats.days,Math.floor(stats.quality/2),stats.standing,
    Math.floor(stats.longest/3),stats.social?5:0,owns?5:0,sustained?10:0];
  const breakdown=inputs.map((n,i)=>Math.min(cfg.trust.maxima[i],n));
  const penalty=Math.max(0,stats.penalty)+Math.floor(idle/7);
  return {...tier(Math.max(0,breakdown.reduce((a,b)=>a+b,0)-penalty)),breakdown,penalty};
}
export function initial(joined){
  return {joined,days:0,quality:0,standing:0,penalty:0,social:false,longest:0,
    last:null,streak:0,bank:[],month:null,badges:[]};
}
// Only the first successful contribution of the UTC day advances the bank.
// An absent day is resolved after midnight. Never spend today's new credit backwards.
export function streak(stats,at,qualifying=false){
  const today=start(at);
  if(stats.last!==null&&today<=stats.last)return stats;
  const missed=stats.last===null?0:(today-stats.last)/DAY-1;
  const previous=missed>stats.bank.length?0:stats.streak+missed;
  const bank=stats.bank.slice(missed);
  if(!qualifying)return {...stats,streak:previous,bank};
  const month=date(at).slice(0,7);
  if(month!==stats.month)bank.push(month);
  const count=previous+1;
  const longest=Math.max(count,stats.longest);
  return {...stats,bank,month,last:today,streak:count,longest,days:stats.days+1,
    penalty:Math.max(0,stats.penalty-1),badges:cfg.trust.milestones.filter(n=>longest>=n)};
}
export const freshness=15*60_000; // sensitivity target, not a live oracle commitment
export function valuation(positions,prices,now,enabled=true){
  const fresh=t=>Number.isSafeInteger(t)&&now>=t&&now-t<freshness;
  let usd=0,known=0,missing=0,observed=now;
  const seen=new Set();
  for(const p of positions){
    if(!p.active)continue;
    insist(!seen.has(p.token),'Duplicate position.');seen.add(p.token);
    const price=prices[p.token];
    if(!p.verified||!fresh(p.at)||!(p.quantity>=0&&Number.isFinite(p.quantity))||
       !price?.verified||!price.liquid||!fresh(price.at)||price.historyDays<cfg.discovery.priceDays||
       !Number.isFinite(price.historyDays)||!(price.twap>0)||!Number.isFinite(p.quantity*price.twap)){
      missing++;continue;
    }
    known++;usd+=p.quantity*price.twap;observed=Math.min(observed,p.at,price.at);
  }
  const weight=enabled&&known?cfg.discovery.tiers.findLast(([min])=>usd>=min)[1]:1;
  return {usd:known?usd:null,missing,weight,asOf:known?observed:null};
}

// Smooth a shared series, never an individual's seven-day balance.
export function timeWeightedPrice(points,at){
  const from=at-cfg.discovery.priceDays*DAY;
  if(!points.length||points[0].at>from)return null;
  let sum=0;
  for(const [i,p] of points.entries()){
    const until=points[i+1]?.at??at;
    if(!p.verified||!p.liquid||!(p.price>0)||!Number.isFinite(p.price)||
      !Number.isSafeInteger(p.at)||p.at>at||until<=p.at)return null;
    sum+=Math.max(0,until-Math.max(from,p.at))*p.price;
  }
  return sum/(at-from);
}

// A reviewed direct route only. No redirect resolution, arbitrary domains or tracking.
const direct=[
  ['x.com',/^\/[a-zA-Z0-9_]{1,15}\/status\/\d{5,22}$/],
  ['farcaster.xyz',/^\/[\w.-]+\/0x[a-f0-9]{8,64}$/],
  ['bsky.app',/^\/profile\/[\w.-]+\/post\/[a-z0-9]{8,32}$/],
  ['www.instagram.com',/^\/(?:p|reel)\/[\w-]+\/?$/],
  ['arxiv.org',/^\/abs\/\d{4}\.\d{4,5}(?:v\d+)?$/],
  ['science.nasa.gov',/^\/(?:universe|solar-system|mission|earth|missions)\/[a-z0-9/-]+$/],
  ['news.mit.edu',/^\/\d{4}\/[a-z0-9-]+$/],
  ['www.nature.com',/^\/articles\/[a-z0-9-]+$/],
  ['spectrum.ieee.org',/^\/[a-z0-9-]+$/]
];
export function safeLink(value,copy=false){
  let url;
  try {url=new URL(value);} catch {throw new Refusal('Use an approved direct HTTPS link.');}
  insist(typeof value==='string'&&value.length<=300&&value===url.href&&
    value==='https://'+url.hostname+url.pathname&&!url.pathname.includes('//')&&
    direct.slice(0,copy?4:undefined).some(([host,path])=>url.hostname===host&&path.test(url.pathname)),
    'Use a direct link to a supported post or publication. Remove tracking and redirects.');
  return url.href;
}
export function video(value){
  if(!value)return null;
  const match=/^https:\/\/(?:www\.youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})$/.exec(value);
  insist(match,'Use one direct prerecorded YouTube video without a playlist or stream.');
  // A URL cannot establish safety or availability. Only the fixture has a positive review.
  return {id:match[1],available:match[1]==='DemoFilm001'};
}
export const notice='I release my own contribution under CC0. Anyone may copy, remix or sell it without paying me, including in Cards. Deleting this post won’t undo that choice. I have identified third-party material and have the right to include it. That material keeps its own terms.';
export const clean=text=>text.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]+/gu,' ').trim();
export function submission(input){
  const {tags,article,cc0}=input;
  const text=typeof input.text==='string'?input.text.trim():'';
  const size=Array.from(text).length;
  const max=cfg.publishing[article?'article':'post'];
  insist(cc0===true,'Read and accept the CC0 dedication.');
  insist(size&&clean(text)&&size<=max,'Include your own work, up to '+max+' characters.');
  insist(Array.isArray(tags)&&tags.length>=1&&tags.length<=cfg.publishing.tags&&
    new Set(tags).size===tags.length&&tags.every(knownTopic),
    'Choose one to three different Memes.');
  const media=input.media??[];
  insist(Array.isArray(media)&&media.length<=cfg.publishing.images&&new Set(media).size===media.length&&
    media.every(id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)),'Choose up to four approved images.');
  const alt=input.alt??media.map(()=>'');
  insist(Array.isArray(alt)&&alt.length===media.length&&alt.every(v=>typeof v==='string'&&v.length<=240),
    'Give each image a description of up to 240 characters.');
  const source=input.source?safeLink(input.source):'';
  const credit=input.credit??'';
  insist(typeof credit==='string'&&credit.length<=240&&(!source||credit.trim()),'Identify the source and rights in 240 characters or fewer.');
  return {text,tags,article:!!article,media,alt,source,credit,video:video(input.video)};
}
export function screen({text,credit,alt=[]},duplicate){
  credit=[credit,...alt].join(" ");
  const content=clean(text+' '+credit);
  if(duplicate)return ['correct','This contribution already exists. Add your own take or respond to it.'];
  if(/(.)\1{12}|(\b\w+\b )(?:\2){9}/iu.test(content)||/https?:|www\.|[\u202a-\u202e\u2066-\u2069]/i.test(text+credit))
    return ['correct','Remove repeated text and inline URLs. Use the reviewed source field.'];
  if(/\b(?:send sol|seed phrase|guaranteed profit|presale (?:is )?(?:live|open)|official airdrop|double your money)\b/.test(content))
    return ['block','Potentially deceptive offer or unsafe wallet request.'];
  if(/\b(?:leaked evidence|impersonation|unverified proof|fabricated evidence|official announcement)\b/.test(content))
    return ['hold','Identity or factual context needs review.'];
  return ['approve','Offline screen passed.'];
}
// Deterministic stand-in receives only native work. No links, financial or engagement data.
export function evaluate({text,media}){
  const words=new Set(clean(text).split(' ')).size;
  return {relevance:Math.min(20,5+words),originality:Math.min(30,4+words+2*media.length),
    value:Math.min(20,3+Math.floor(words*.8))};
}

export function recommend(candidates,limit=20){
  const byRank=(a,b)=>b.priority*b.weight-a.priority*a.weight||b.at-a.at||a.id.localeCompare(b.id);
  const sorted=[...candidates].sort(byRank);
  const reserved=candidates.filter(p=>p.newcomer).sort((a,b)=>b.priority-a.priority||b.at-a.at);
  const selected=[],authors=new Map(),templates=new Set();
  for(let i=0;i<limit;i++){
    const allowed=p=>(authors.get(p.creatorId)??0)<2&&!templates.has(p.template);
    const post=(i%5===0&&reserved.find(allowed))||sorted.find(allowed);
    if(!post)break;
    authors.set(post.creatorId,(authors.get(post.creatorId)??0)+1);
    templates.add(post.template);selected.push(post);
  }
  return selected;
}
