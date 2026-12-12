import {encode58} from '../../server/base58.mjs';
import {DAMM,IMAGE,PROFILE,WSOL} from './evidence.mjs';

// Synthetic schema fixture only. The optional VM probe separately checks actual
// transaction signatures, SDK instructions, PDAs, balances and poststates.
export const key = n => encode58(Buffer.alloc(32,n));
export const receipt = {
  format:'10x.offline.damm.activation.v1',saleId:'regular',at:1700000000,createdAt:1699999990,
  mint:key(1),creator:key(2),trader:key(3),pool:key(4),position:key(5),positionMint:key(6),
  tokenAVault:key(7),tokenBVault:key(8),quoteMint:WSOL,program:DAMM,programSha256:IMAGE,
  feeProfile:PROFILE,supply:'1000000000000000000',decimals:9,mintAuthority:null,freezeAuthority:null,
  lpQuote:'120000000000',lpTokens:'400000000000000000',sqrtPriceX64:'10103697841695462',
  liquidity:'4041479136678184800000000000000000',lockedLiquidity:'4041479136676340125592629044838400',
  deadLiquidity:'1844674407370955161600',unlockedLiquidity:'0',vestedLiquidity:'0',
  buyTokens:'333055786844296',creationSha256:'1'.repeat(64),swapSha256:'2'.repeat(64),
  postStateSha256:'3'.repeat(64),chainVerified:false,custodyVerified:false,executable:false,
};
