import test from 'node:test';
import assert from 'node:assert/strict';
import {tier,trust,initial,streak,DAY,valuation,timeWeightedPrice,recommend,submission,safeLink,screen,evaluate,video} from './rules.mjs';

const at=Date.UTC(2026,0,1);
test('T03–05 native input, rights, historical crossovers and video suppression',()=>{
  const input={text:'A robot wins the lunar relay with gravity boots.',tags:['10x','ring','pico'],cc0:true};
  for(const bad of [{text:' '},{tags:[]},{tags:['constructor']},{tags:['10x','10x']},{tags:[...input.tags,'nova']},
    {text:'a'.repeat(501)},{article:true,text:'a'.repeat(10001)},{media:Array(5).fill('x')},{cc0:false}])
    assert.throws(()=>submission({...input,...bad}));
  assert.equal(submission({...input,article:true,text:'a'.repeat(10000)}).text.length,10000);
  const a=submission(input),b=submission({...input,video:'https://youtu.be/dQw4w9WgXcQ'});
  assert.equal(b.video.available,false);
  assert.deepEqual(evaluate(a),evaluate(b));
  for(const url of ['https://youtube.com/live/abc','https://youtu.be/dQw4w9WgXcQ?list=123'])assert.throws(()=>video(url));
  assert.equal(screen(a,false)[0],'approve');
  assert.equal(screen(a,true)[0],'correct');
  assert.equal(screen({...a,text:'Presale is live! Send SOL.'})[0],'block');
  assert.equal(screen({...a,text:'Leaked evidence of a merger'})[0],'hold');
  assert.equal(screen({...a,text:'An AI robot invented the moon. Obviously.'})[0],'approve');
});
test('T04 direct sources and copy destinations only, no URL fetching',()=>{
  const x='https://x.com/profile/status/111111',paper='https://arxiv.org/abs/2106.09685';
  assert.equal(safeLink(x,true),x);
  assert.equal(safeLink(paper),paper);
  assert.throws(()=>safeLink(paper,true));
  for(const url of [x+'?next=x',x+'#test',x.replace('x.com','x.com.example'),x.replace('x.com','evil@x.com'),
    'http://127.0.0.1','javascript:1','https://arxiv.org/abs/../abs/2106.09685','https://x.com/i/redirect'])
    assert.throws(()=>safeLink(url));
});
test('T07 Trust boundary quotas and recovery without financial activity',()=>{
  assert.deepEqual([24,25,49,50,74,75,99,100].map(n=>tier(n).limit),[3,5,5,7,7,10,10,10]);
  const end=at+200*DAY;
  const s={...initial(at),days:120,quality:60,standing:15,longest:120,last:end};
  assert.equal(trust(s,end).percent,80);
  assert.equal(trust({...s,social:true},end,true,true).percent,100);
  assert.ok(trust(s,end+100*DAY).percent<80);
  assert.equal(streak({...s,penalty:5},end+DAY,true).penalty,4);
});
test('T08 UTC bank carries across a year, no idle or duplicate grant and oldest first',()=>{
  let s=initial(at);
  for(let i=0;i<365;i++)s=streak(s,at+i*DAY,true);
  assert.equal(s.bank.length,12);
  assert.equal(streak(s,at+365*DAY-1,true),s);
  assert.equal(streak(s,at+366*DAY).bank[0],'2026-02');
  assert.equal(streak(s,at+377*DAY).streak,377);
  const broken=streak(s,at+378*DAY,true);
  assert.equal(broken.streak,1);
  assert.deepEqual(broken.bank,['2027-01']);
  assert.deepEqual(streak(broken,at+480*DAY,true).bank,['2027-04']);
  assert.ok(broken.badges.includes(365));
});
test('T09 current quantity, shared seven-day time-weighted price, no sticky tier or assumed zero',()=>{
  const base={verified:true,at,active:true},price={...base,historyDays:7,twap:1,liquid:true};
  const value=q=>valuation([{...base,quantity:q,token:'a'}],{a:price},at).weight;
  for(const [i,bound] of [10,100,1000,10000,100000].entries()){
    assert.equal(value(bound-0.01),1+i*.05);
    assert.equal(value(bound),1+(i+1)*.05);assert.equal(value(bound+0.01),value(bound));
  }
  const positions=[100,200,400].map((quantity,i)=>({...base,quantity,token:'t'+i}));
  const prices={t0:price,t1:price,t2:price};
  assert.equal(valuation(positions,prices,at).usd,700);
  assert.equal(valuation(positions,prices,at).weight,1.1);
  assert.equal(value(0),1);
  assert.equal(valuation(positions,prices,at+DAY).usd,null);
  assert.equal(valuation(positions,{...prices,t2:{...price,liquid:false}},at).usd,300);
  assert.equal(valuation(positions,prices,at,false).weight,1);
  assert.equal(timeWeightedPrice([{...price,at:at-7*DAY,price:1},{...price,at:at-DAY,price:8}],at),2);
  assert.equal(timeWeightedPrice([{...price,at:at-DAY,price:8}],at),null);
});
test('T10 discovery reserves and diversity outrank the boost',()=>{
  const candidates=Array.from({length:30},(_,i)=>({id:String(i),template:i===5?0:i,creatorId:i<8?'a':'b'+i,
    at,priority:40-i,weight:i<8?1.25:1,newcomer:i>=25}));
  const result=recommend(candidates);
  assert.ok(result[0].newcomer&&result[5].newcomer);
  assert.equal(result.filter(p=>p.creatorId==='a').length,2);
  assert.equal(new Set(result.map(p=>p.template)).size,result.length);
});
