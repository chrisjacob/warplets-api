import {fixture} from './fixture.mjs';
import {retained} from './pins.mjs';
import {replayRegular} from './review.mjs';

for (const reacquired of [false,true]) {
  const result=replayRegular(fixture(reacquired),retained(reacquired));
  console.log(JSON.stringify({reacquired,...result},(_,v)=>typeof v==='bigint'?String(v):v,2));
}
