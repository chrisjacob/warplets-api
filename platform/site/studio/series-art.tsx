import type {Release} from './release-data';
import {conceptFor} from './meme-catalogue';

// The bundle contains URLs only. Use the small file for the long, dense lists.
const posters=import.meta.glob<string>('./assets/memes/*.webp',{eager:true,query:'?url',import:'default'});
export function SeriesArt({release,className}:{release:Release;className?:string}){
  const small=className==='month-thumb'||className==='pool-art';
  const large=className==='newest-art'||className==='month-art';
  const path='./assets/memes/'+release.ticker.toLowerCase()+(small?'-sm':'')+'.webp';
  const item=conceptFor(release.ticker);
  if(!item||!posters[path])return null;
  return <img width={small?112:500} height={small?112:500} src={posters[path]} className={className}
    alt={large?item.character+' · '+item.topic:''} decoding="async" loading={large?'eager':'lazy'}/>;
}
