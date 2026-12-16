import type {Community} from './community';

type Brief=typeof import('./meme-catalogue').catalogue[number];
export type Briefs=readonly Brief[];
export type Topics=ReturnType<typeof topicBook>;

// Only request the creative catalogue when the tab has selected a history.
export async function loadBriefs(length:number):Promise<Briefs>{
  return length>1?(await import('./meme-catalogue')).catalogue:[];
}

// Older running sessions understand only the durable subject, e.g. Robotics.
// New sessions read the release key and store the exact tag. Never retry a
// write or change consent, scoring, post text or a saved revision.
const subjects=new Set('10x yolk wisp drip zap pearl loaf pico ring lava byte blob flux puff nova'.split(' '));
export async function topicRoute(tag:string,length:number){
  if(subjects.has(tag))return {tag};
  const brief=(await loadBriefs(length)).slice(0,length).find(m=>m.ticker.toLowerCase()===tag);
  return brief?{tag:brief.tag,meme:tag}:{tag:null};
}

export function topicBook(base:Community['topics'],briefs:Briefs,length:number){
  const monthly=length>1&&briefs.length>0;
  const active=monthly?briefs.slice(0,length).reverse():[];
  const choices=monthly?active.map(m=>m.ticker.toLowerCase()):Object.keys(base);
  const titles={...base};
  // Keep the subject for a draft selected before changing timelines. Only
  // the currently available releases appear in search, suggestions and feeds.
  const byId=new Map(briefs.map(m=>[m.ticker.toLowerCase(),m]));
  for(const brief of active)titles[brief.ticker.toLowerCase()]=[brief.name,brief.topic,brief.prompt];
  return {titles,choices,byId,monthly};
}

export function matchesTopic(book:Topics,id:string,search:string){
  const needle=search.toLowerCase().trim().replace(/^[$#]/,'');
  return !needle||[id,...book.titles[id],book.byId.get(id)?.character].join(' ').toLowerCase().includes(needle);
}
