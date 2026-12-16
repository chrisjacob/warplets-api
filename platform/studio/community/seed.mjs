import {account,identity,fixtureWallets} from './identity.mjs';
import {publish} from './publish.mjs';
import {DAY} from './rules.mjs';
export function populate(db,now){
  if(db.prepare("SELECT 1 FROM evidence WHERE key='seed'").get())return;
  db.prepare('INSERT INTO evidence VALUES(?,?)').run('seed','local-1');
  const prices={};
  for(const [i,id] of fixtureWallets.entries()){
    const positions=['nova','byte','flux'].map((token,j)=>{
      prices[token]={at:now,historyDays:7,twap:1,liquid:true,verified:true};
      return {token,quantity:i===0?[100,200,400][j]:0,at:now,active:true,verified:true};
    });
    db.prepare('INSERT INTO wallets VALUES(?,?,?)').run(id,JSON.stringify(positions),null);
    if(i<2)db.prepare('INSERT INTO cards VALUES(?,?,?,1)').run('orbit-'+(i+1),id,i===0?8:1);
  }
  db.prepare('INSERT INTO evidence VALUES(?,?)').run('prices',JSON.stringify(prices));
  const authors=['MoonCircuit','FieldNotes','RedPanda','PhotonClub','AtlasBlue','MossLab'];
  authors.forEach((name,i)=>account(db,name,'fixture',now-(i+12)*DAY,'studio-'+i));
  const posts=[
    ['lunar-relay',0,['pico','ring'],'The first robot Olympics on the Moon has a relay with just one rule. Pass the baton without letting it reach orbit. What event would you add?'],
    ['night-shift',1,['nova','10x'],'The night shift on a planet with two suns lasts nine minutes. That’s just enough time to see the stars and remember where we came from.'],
    ['race-day',2,['ring','pico'],'Low-gravity diving. The judges give you a score while you’re still on the way up.','lunar-relay'],
    ['folding-homes',5,['loaf','drip'],'What if the walls grew back?\n\nA future house could start as a folded sheet, unfold in the rain and grow a layer of insulation. A leak would become the first step in its own repair.\n\nMy design starts with a small greenhouse. What would yours grow first?'],
    ['ocean-map',4,['pearl','byte'],'A map of the ocean drawn entirely in whale song. Zoom in and the shipping lanes get louder. Zoom out and you hear a whole season.'],
    ['planetarium',3,['nova','10x'],'A planetarium in every train tunnel. Each station moves the sky forward ten thousand years. Where would you get off?'],
    ['telescope',1,['10x','nova'],'A telescope can turn a patch of sky that looks empty into a history of galaxies. I want to make a clock where every hour is a deeper look back in time.']
  ];
  posts.forEach(([seedId,i,tags,text,parent],n)=>{
    const t=now-(parent?1:n+2)*60000;
    const b={seedId,tags,text,parent,article:seedId==='folding-homes',cc0:true};
    if(seedId==='telescope')Object.assign(b,{source:'https://science.nasa.gov/mission/webb/',credit:'NASA mission overview · source only'});
    const result=publish(db,identity(db,'studio-'+i),b,t);
    if(!result.id)throw Error('Invalid community example');
  });
}
