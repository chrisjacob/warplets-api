export const scenarios:readonly {label:string;description:string}[];
export function parseSol(text:string):bigint|null;
export type Outcome='pending'|'launched'|'recovered';
export type Boundary='withdrawal'|'transfer';
export function illustrateSale(input:{
  scenario:number;extra?:{commit:string;withdraw:string};outcome?:Outcome;days?:number;
}):{ok:false;field:'commit'|'withdraw';message:string;executable:false}|{
  ok:true;executable:false;passed:boolean;status:'awaiting-pool'|'launched'|'refunding';
  current:bigint;peak:bigint;qualifying:number;feasible:bigint;accepted:bigint;refund:bigint;recovered:bigint;
  markedPool:bigint;fdvNumerator:bigint;fdvDenominator:bigint;demandBps:bigint;excessBps:bigint;
  withdraw:bigint;grossWithdrawn:bigint;committed:bigint;largestBps:number;topTenBps:number;lpTokens:bigint;
  balance:{tokens:bigint;claimable:bigint;refundable:bigint;pendingRefund:bigint;refund:bigint};
};
export function illustrateBoundary(input:{
  example:Boundary;changed?:boolean;outcome?:Outcome;days?:number;
}):ReturnType<typeof illustrateSale>;
