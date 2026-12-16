import {insist} from './rules.mjs';
export const defaults={email:false,push:false,permission:'unknown',quiet:false,responses:true,milestones:true,results:true,rewards:true};
export function preferences(settings) {
  insist(settings&&Object.keys(defaults).every(k=>k==='permission'?
    ['allowed','denied','unknown','unsupported'].includes(settings[k]):typeof settings[k]==='boolean'),
    'Check delivery preferences.');
  const next=Object.fromEntries(Object.keys(defaults).map(k=>[k,settings[k]]));
  if(next.permission!=='allowed')next.push=false;
  return next;
}
// Dry-run deliveries contain no account, wallet, financial amount or signing request.
export function delivery(kind,settings,capacity={email:true,push:true},attempt=0) {
  const priority=['security','expiry'].includes(kind);
  const output={};
  for(const channel of ['email','push']){
    const enabled=settings[channel]&&(channel!=='push'||settings.permission==='allowed');
    if(!enabled||(!priority&&!settings[kind]))continue;
    const status=!priority&&settings.quiet?'digest':capacity[channel]?'simulated':attempt<2?'retry':'stopped';
    output[channel]={status,attempt,after:status==='retry'?60_000*4**attempt:null,
      label:priority?'Review an important account update.':'You have activity on 10X.'};
  }
  return output;
}
export function notify(db,person,kind,target,label,now,receipt,capacity){
  const who=db.prepare('SELECT settings FROM people WHERE id=? AND deleted=0').get(person);
  if(!who)return;
  const settings=JSON.parse(who.settings);
  const paths=delivery(kind,settings,capacity);
  db.prepare('INSERT OR IGNORE INTO inbox(person,kind,target,label,at,deliveries,receipt) VALUES(?,?,?,?,?,?,?)')
    .run(person,kind,target,label,now,JSON.stringify(paths),receipt);
}
