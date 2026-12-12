// Opt-in offline SDK adapter. Never imported by the site or by Sale.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {decodeMessage,messageBytes} from '../../transactions/packets.mjs';
import {encode58} from '../../server/base58.mjs';
import {createNodeCrypto,sha256Sync} from '../../security/node-crypto.mjs';
import {SOL,SUPPLY} from '../economics.mjs';
import {checkActivation,DAMM,IMAGE,PROFILE,receiptDigest,WSOL} from './evidence.mjs';

const sdk = createRequire(new URL('../meteora/package.json',import.meta.url));
const damm = sdk('@meteora-ag/cp-amm-sdk');
const spl = sdk('@solana/spl-token');
const {PublicKey,SystemProgram} = sdk('@solana/web3.js');
const BN = sdk('bn.js');
const key = address => new PublicKey(address);
const id = p => p.toBase58();
const bn = x => new BN(String(x));
const raw = x => BigInt(x.toString());
const token = spl.TOKEN_PROGRAM_ID;
const nft = spl.TOKEN_2022_PROGRAM_ID;
const quoteMint = spl.NATIVE_MINT;
const crypto = createNodeCrypto();
const coder = damm.cpAmmCoder;
const authority = damm.derivePoolAuthority();
assert.equal(id(damm.CP_AMM_PROGRAM_ID),DAMM);
assert.equal(id(quoteMint),WSOL);

// Check the actual signed message bytes. Compare all program IDs, instruction
// data and effective privileges, independently of account table sort order.
async function packet(base64, required, expectedTx) {
  const bytes = messageBytes(base64);
  assert.equal(bytes[0],required.length,'Wrong signature count');
  const message = bytes.subarray(1+64*required.length);
  const decoded = decodeMessage(message);
  assert.equal(decoded.version,'legacy');
  assert.equal(decoded.signers[0],id(required[0]),'Unexpected fee payer');
  // The compiled signer order can differ between the Python and JS builders.
  // Check the complete set and verify every signature in actual wire order.
  assert.deepEqual([...decoded.signers].sort(),required.map(id).sort(),'Unexpected signers');
  for (const [i,publicKey] of decoded.signers.entries()) {
    const signature = encode58(bytes.subarray(1+i*64,65+i*64));
    assert.ok(await crypto.verifyEd25519({message,signature,publicKey}),'Bad packet signature');
  }
  expectedTx.feePayer = required[0];
  expectedTx.recentBlockhash = decoded.blockhash;
  const expected = decodeMessage(expectedTx.serializeMessage());
  assert.deepEqual(decoded.instructions,expected.instructions,'Unexpected program, accounts or instruction data');
  assert.equal(decoded.accounts.length,expected.accounts.length,'Unexpected extra account');
  assert.equal(decoded.accounts.find(a=>a.address===DAMM).writable,false);
  return sha256Sync(bytes);
}

function info(accounts,address,program) {
  const record = accounts[id(address)];
  assert.equal(record?.owner,id(program),'Wrong account or program owner');
  assert.match(record.lamports,/^[1-9][0-9]{0,19}$/);
  assert.ok(typeof record.data==='string' && record.data.length<=4096,'Account size');
  const data = Buffer.from(record.data,'base64');
  assert.equal(data.toString('base64'),record.data,'Noncanonical account');
  return {data,owner:program,lamports:BigInt(record.lamports),executable:false};
}

function decoded(accounts,address,name) {
  const {data} = info(accounts,address,damm.CP_AMM_PROGRAM_ID);
  assert.equal(data.length,coder.accounts.size(name));
  return coder.accounts.decode(name,data);
}

function account(accounts,address,mint,owner,amount,program=token) {
  const record = info(accounts,address,program);
  const state = spl.unpackAccount(address,record,program);
  assert.ok(state.isInitialized && !state.isFrozen && !state.delegate && !state.closeAuthority,
    'Unexpected token account authority');
  assert.ok(state.mint.equals(mint) && state.owner.equals(owner),'Unexpected mint or token owner');
  assert.equal(state.amount,amount,'Wrong token balance');
  assert.equal(state.isNative,mint.equals(quoteMint));
  if (state.isNative) assert.equal(record.lamports,state.rentExemptReserve + amount,'Unbacked wSOL');
}

// Use only after inspectActivation has checked both active reserves and the
// vault balances. The quote vault also contains fees outside active reserves.
export function activeBalances(accounts,pool) {
  const state=decoded(accounts,key(pool),'Pool');
  return {baseAtoms:String(raw(state.token_a_amount)),quoteLamports:String(raw(state.token_b_amount))};
}

function mintState(accounts,address,program,supply,decimals,pool) {
  const record = info(accounts,address,program);
  if (program.equals(token)) assert.equal(record.data.length,spl.MINT_SIZE);
  const mint = spl.unpackMint(address,record,program);
  assert.ok(mint.isInitialized && mint.decimals===decimals && mint.supply===supply,'Unexpected mint state');
  if (program.equals(nft)) {
    assert.ok(mint.mintAuthority?.equals(authority) && mint.freezeAuthority?.equals(pool),
      'Unexpected LP position NFT authorities');
  } else assert.ok(!mint.mintAuthority && !mint.freezeAuthority,'Mint or freeze authority retained');
}

function profile(state, expected, geometry) {
  const fees = state.pool_fees;
  const cfg = damm.decodePodAlignedFeeTimeScheduler(Buffer.from(fees.base_fee.base_fee_info.data));
  assert.equal(state.activation_type,damm.ActivationType.Timestamp);
  assert.equal(raw(state.activation_point),BigInt(expected.at));
  assert.equal(state.pool_status,damm.PoolStatus.Enable);
  assert.equal(state.collect_fee_mode,damm.CollectFeeMode.Compounding);
  assert.equal(state.fee_version,1);
  assert.equal(cfg.baseFeeMode,damm.BaseFeeMode.FeeTimeSchedulerLinear);
  assert.equal(cfg.numberOfPeriod,PROFILE.periods);
  assert.equal(raw(cfg.periodFrequency),BigInt(PROFILE.secondsPerPeriod));
  assert.equal(raw(cfg.cliffFeeNumerator),BigInt(PROFILE.cliff));
  assert.equal(raw(cfg.reductionFactor),BigInt(PROFILE.reduction));
  assert.equal(fees.compounding_fee_bps,PROFILE.compoundingBps);
  assert.equal(fees.protocol_fee_percent,PROFILE.protocolPercent);
  assert.equal(fees.dynamic_fee.initialized,0,'Dynamic fees enabled');
  assert.equal(raw(fees.init_sqrt_price),raw(geometry.sqrtPrice));
  assert.equal(raw(state.sqrt_min_price),0n);
  assert.equal(raw(state.sqrt_max_price),(1n<<128n)-1n);
  assert.equal(raw(state.liquidity),raw(geometry.initialLiquidity)+(100n<<64n));
  assert.equal(raw(state.permanent_lock_liquidity),raw(geometry.initialLiquidity));
  assert.equal(id(state.whitelisted_vault),id(PublicKey.default),'Unexpected alternate vault');
  assert.equal(id(state.creator),expected.creator);
}

export async function inspectActivation(observation,expected) {
  // Bound and snapshot inputs before asynchronous SDK calls.
  assert.ok(JSON.stringify({observation,expected}).length<=65_536,'Oversized observation');
  const {image,creation,activation} = structuredClone(observation);
  expected = structuredClone(expected);
  assert.equal(image,IMAGE,'Wrong program image');
  assert.equal(creation.at,expected.createdAt);
  assert.equal(activation.at,expected.at);
  const mint = key(expected.mint), creator = key(expected.creator), trader = key(expected.trader);
  const positionMint = key(expected.positionMint);
  const pool = damm.deriveCustomizablePoolAddress(mint,quoteMint);
  const position = damm.derivePositionAddress(positionMint);
  const nftAccount = damm.derivePositionNftAccount(positionMint);
  const vaultA = damm.deriveTokenVaultAddress(mint,pool);
  const vaultB = damm.deriveTokenVaultAddress(quoteMint,pool);
  const tokenAAmount = bn(expected.lpTokens), tokenBAmount = bn(expected.lpQuote);
  const root = damm.getSqrtPriceFromAmountsForCompoundingLiquidity(tokenAAmount,tokenBAmount);
  const liquidityDelta = damm.getPoolCreationLiquidityDeltaFromAmountAForCompoundingLiquidity(tokenAAmount,root);
  const geometry = damm.getInitialCompoundingPoolInformation(root,liquidityDelta);
  assert.equal(raw(geometry.tokenAAmount),raw(tokenAAmount));
  assert.equal(raw(geometry.tokenBAmount),raw(tokenBAmount));
  const pair = {tokenAMint:mint,tokenBMint:quoteMint,tokenAProgram:token,tokenBProgram:token};
  const amm = new damm.CpAmm({});
  const baseFee = damm.getFeeTimeSchedulerParams(9000,100,damm.BaseFeeMode.FeeTimeSchedulerLinear,10,90);
  const {tx} = await amm.createCustomPool({...pair,creator,payer:creator,positionNft:positionMint,
    tokenAAmount,tokenBAmount,liquidityDelta,initSqrtPrice:root,sqrtMinPrice:geometry.sqrtMinPrice,
    sqrtMaxPrice:geometry.sqrtMaxPrice,hasAlphaVault:false,isLockLiquidity:true,
    poolFees:{baseFee,compoundingFeeBps:5000,dynamicFee:null,padding:0},
    collectFeeMode:damm.CollectFeeMode.Compounding,activationType:damm.ActivationType.Timestamp,
    activationPoint:bn(expected.at)});
  assert.equal(tx.instructions.length,6);
  const init = coder.instruction.decode(tx.instructions[4].data);
  const lock = coder.instruction.decode(tx.instructions[5].data);
  assert.equal(init.name,'initialize_customizable_pool');
  assert.equal(lock.name,'permanent_lock_position');
  assert.equal(raw(lock.data.permanent_lock_liquidity),raw(geometry.initialLiquidity));
  const signers=[creator,positionMint];
  if (Object.hasOwn(expected,'fundingFrom')) {
    const source=key(expected.fundingFrom);
    assert.ok(![creator,mint,trader,positionMint,quoteMint].some(k=>source.equals(k)),'Invalid funding source');
    tx.instructions.unshift(SystemProgram.transfer({fromPubkey:source,toPubkey:creator,lamports:raw(tokenBAmount)}));
    signers.push(source);
  }
  const creationSha256 = await packet(creation.packet,signers,tx);

  const gross = SOL, net = SOL/10n, fee = gross-net;
  const protocol = fee/5n, compound = (fee-protocol)/2n;
  const output = raw(tokenAAmount)*net/(raw(tokenBAmount)+net);
  for (const sample of [creation,activation]) {
    const bought = sample===activation;
    const {accounts} = sample;
    const state = decoded(accounts,pool,'Pool');
    const lp = decoded(accounts,position,'Position');
    profile(state,expected,geometry);
    assert.ok(state.token_a_mint.equals(mint) && state.token_b_mint.equals(quoteMint));
    assert.ok(state.token_a_vault.equals(vaultA) && state.token_b_vault.equals(vaultB));
    assert.ok(lp.pool.equals(pool) && lp.nft_mint.equals(positionMint));
    assert.equal(raw(lp.permanent_locked_liquidity),raw(geometry.initialLiquidity));
    assert.equal(raw(lp.unlocked_liquidity)+raw(lp.vested_liquidity),0n);
    assert.equal(lp.delegate_permission,0);
    mintState(accounts,mint,token,SUPPLY,9);
    mintState(accounts,quoteMint,token,0n,9);
    mintState(accounts,positionMint,nft,1n,0,pool);
    account(accounts,nftAccount,positionMint,creator,1n,nft);
    account(accounts,spl.getAssociatedTokenAddressSync(mint,creator),mint,creator,SUPPLY-raw(tokenAAmount));
    account(accounts,spl.getAssociatedTokenAddressSync(quoteMint,creator),quoteMint,creator,0n);
    const reserveA = raw(tokenAAmount)-(bought ? output : 0n);
    account(accounts,vaultA,mint,authority,reserveA);
    account(accounts,vaultB,quoteMint,authority,raw(tokenBAmount)+(bought ? gross : 0n));
    assert.equal(raw(state.token_a_amount),reserveA);
    assert.equal(raw(state.token_b_amount),raw(tokenBAmount)+(bought ? net+compound : 0n));
    assert.equal(raw(state.protocol_a_fee),0n);
    assert.equal(raw(state.protocol_b_fee),bought ? protocol : 0n);
    if (bought) account(accounts,spl.getAssociatedTokenAddressSync(mint,trader),mint,trader,output);
    else assert.equal(raw(state.sqrt_price),raw(root));
  }
  const before = decoded(creation.accounts,pool,'Pool');
  // The swap builder reads only the fee mode. Use the verified stored bytes.
  const swap = await amm.swap2({...pair,pool,tokenAVault:vaultA,tokenBVault:vaultB,payer:trader,
    inputTokenMint:quoteMint,outputTokenMint:mint,amountIn:bn(gross),minimumAmountOut:bn(1),
    swapMode:damm.SwapMode.ExactIn,referralTokenAccount:null,
    poolState:{poolFees:{baseFee:{baseFeeInfo:before.pool_fees.base_fee.base_fee_info}}}});
  const swapSha256 = await packet(activation.packet,[trader],swap);
  const receipt = {
    format:'10x.offline.damm.activation.v1',saleId:expected.saleId,at:activation.at,createdAt:creation.at,
    mint:id(mint),creator:id(creator),trader:id(trader),positionMint:id(positionMint),pool:id(pool),
    position:id(position),tokenAVault:id(vaultA),tokenBVault:id(vaultB),quoteMint:WSOL,
    program:DAMM,programSha256:image,feeProfile:PROFILE,supply:String(SUPPLY),decimals:9,
    mintAuthority:null,freezeAuthority:null,lpQuote:String(raw(before.token_b_amount)),
    lpTokens:String(raw(before.token_a_amount)),sqrtPriceX64:String(raw(before.sqrt_price)),
    liquidity:String(raw(before.liquidity)),lockedLiquidity:String(raw(before.permanent_lock_liquidity)),
    deadLiquidity:String(raw(before.liquidity)-raw(before.permanent_lock_liquidity)),
    unlockedLiquidity:'0',vestedLiquidity:'0',buyTokens:String(output),creationSha256,swapSha256,
    postStateSha256:receiptDigest([creation.accounts,activation.accounts]),
    chainVerified:false,custodyVerified:false,executable:false,
  };
  const receiptSha256 = receiptDigest(receipt);
  checkActivation(receipt,{saleId:expected.saleId,at:expected.at,mint:expected.mint,receiptSha256,
    lpQuote:raw(tokenBAmount),lpTokens:raw(tokenAAmount)});
  return {receipt,receiptSha256};
}

if (import.meta.main) {
  const {observation,expected} = JSON.parse(readFileSync(0,'utf8'));
  const result = await inspectActivation(observation,expected);
  // Keep negative checks on the very same ephemeral VM evidence. No packet
  // bytes are retained or sent to another service.
  const {pool,tokenBVault,mint} = result.receipt;
  const negatives = [
    [o=>{o.image='0'.repeat(64);},/image/],
    [o=>{o.activation.at--;},/strictly equal/],
    [o=>{o.activation.accounts[pool].owner=WSOL;},/program owner/],
    [o=>{o.creation.accounts[tokenBVault].lamports='1';},/Unbacked wSOL/],
    [o=>{
      const account = o.creation.accounts[mint];
      const data = Buffer.from(account.data,'base64');
      data[0] = 1;
      account.data = data.toString('base64');
    },/authority retained/],
    ...['creation','activation'].map(name=>[o=>{
      const bytes = Buffer.from(o[name].packet,'base64');
      bytes[1]^=1;
      o[name].packet = bytes.toString('base64');
    },/packet signature/]),
  ];
  for (const [change,reason] of negatives) {
    const altered = structuredClone(observation);
    change(altered);
    await assert.rejects(inspectActivation(altered,expected),reason);
  }
  const mismatched = {...expected,lpQuote:String(BigInt(expected.lpQuote)+1n)};
  await assert.rejects(inspectActivation(observation,mismatched),/instruction data/);
  if(expected.fundingFrom) {
    const {fundingFrom,...standalone}=expected;
    await assert.rejects(inspectActivation(observation,standalone),/signature count/);
    await assert.rejects(inspectActivation(observation,{...expected,fundingFrom:WSOL}),/Invalid funding source/);
    await assert.rejects(inspectActivation(observation,{...expected,fundingFrom:pool}),/Unexpected signers/);
  } else {
    await assert.rejects(inspectActivation(observation,{...expected,fundingFrom:pool}),/signature count/);
  }
  process.stdout.write(JSON.stringify(result));
}
