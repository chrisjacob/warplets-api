type Entry = {wallet:string;committed:bigint;eligible:boolean};
type Reference = {usdMicrosPerSol:bigint;observedAt:number};
export function openingTerms(usdMicrosPerSol:bigint,observedAt:number):Readonly<Reference & {
  minCommit:bigint;maxCommit:bigint;minRaise:bigint;maxRaise:bigint;
}>;
export function maximumRaise(commitments:bigint[],ceiling:bigint):bigint;
export const TOKEN_CAP:bigint;
export function settle(entries:Entry[],reference:Reference):{
  success:boolean;funded:bigint;qualifying:number;feasible:bigint;accepted:bigint;refund:bigint;
  lpQuote:bigint;lpTokens:bigint;markedPool:bigint;fdvNumerator:bigint;fdvDenominator:bigint;
  executable:false;allocations:{wallet:string;committed:bigint;accepted:bigint;refund:bigint;tokens:bigint}[];
};
