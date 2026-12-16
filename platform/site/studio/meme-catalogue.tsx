import memes from '../../studio/community/memes.json';

export const catalogue=memes;
const byTicker=new Map(catalogue.map(item=>[item.ticker,item]));
export const conceptFor=(ticker:string)=>byTicker.get(ticker);
