import type { PreviewBuy } from './quote.mjs';
export function rehearseBuy(q:PreviewBuy,scenario:string,acknowledged:boolean):Readonly<{
  executable:false;simulation:true;status:string;delayMs:number;expiryMs:number|null;expectedUnits:bigint|null;
}>;
