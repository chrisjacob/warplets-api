// A single scaled test profile. No RPC, signing, key generation or submission.
// All instructions require separate verification by a trusted signer.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {PublicKey, SystemProgram, SystemInstruction} from '@solana/web3.js';
import * as spl from '@solana/spl-token';
import * as d from '@meteora-ag/cp-amm-sdk';
import BN from 'bn.js';
import {RESERVES, SUPPLY} from '../../economics.mjs';

const DAMM = new PublicKey('cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG');
const {NATIVE_MINT:quote, TOKEN_PROGRAM_ID:token, ASSOCIATED_TOKEN_PROGRAM_ID:ataProgram} = spl;
const A = RESERVES.liquidity, B = 10_000_000n, BUY = 100_000n, SELL = 100_000n * 10n**9n;
const n = x => BigInt(x.toString()), bn = x => new BN(String(x));
const q128 = data => n('0x' + Buffer.from(data).reverse().toString('hex'));
const ata = (mint, owner) => spl.getAssociatedTokenAddressSync(mint, owner);
const pack = instructions => instructions.map(({programId, keys, data}) =>
  ({program:programId, keys, data:data.toString('base64')}));
const sqrt = d.getSqrtPriceFromAmountsForCompoundingLiquidity(bn(A), bn(B));
const delta = d.getPoolCreationLiquidityDeltaFromAmountAForCompoundingLiquidity(bn(A), sqrt);
const geometry = d.getInitialCompoundingPoolInformation(sqrt, delta);
const locked = n(delta) - (100n << 64n);
assert.equal(d.CpAmmIdl.address, DAMM.toBase58());
assert.equal(d.CpAmmIdl.metadata.version, '0.2.5');
assert.deepEqual([SUPPLY, A], [10n**18n, 400_000_000n * 10n**9n]);
assert.deepEqual([n(geometry.tokenAAmount), n(geometry.tokenBAmount), n(geometry.initialLiquidity)], [A, B, locked]);

// Independent integer reference for one sole LP, two exact-input swaps
// after protection, no referral. Require zero tolerance for interference.
function trade(s, buy) {
  const input = buy ? BUY : SELL;
  const gross = buy ? input : s.b * input / (s.a + input);
  const fee = (gross + 99n) / 100n;
  const protocol = fee / 5n, compound = (fee - protocol) / 2n;
  const lp = fee - protocol - compound, net = gross - fee;
  const output = buy ? s.a * net / (s.b + net) : net;
  const next = {
    a:s.a + (buy ? -output : input), b:s.b + compound + (buy ? net : -gross),
    protocol:s.protocol + protocol, compound:s.compound + compound, lp:s.lp + lp,
    checkpoint:s.checkpoint + (lp << 128n) / n(delta), claimed:0n,
  };
  return {input, output, fee, next};
}

const initial = {a:A, b:B, protocol:0n, compound:0n, lp:0n, checkpoint:0n, claimed:0n};
const buy = trade(initial, true), sell = trade(buy.next, false);
const claimed = locked * sell.next.checkpoint >> 128n;
const states = {buy:initial, sell:buy.next, claim:sell.next, inspect:{...sell.next, claimed}};
const fields = (obj, expected) => {
  for (const [key, value] of Object.entries(expected)) {
    const field = obj[key];
    if (value instanceof PublicKey) assert.ok(value.equals(field), key);
    else assert.equal(typeof value === 'bigint' ? n(field) : field, value, key);
  }
};

function snapshot(encoded, name) {
  const data = Buffer.from(encoded, 'base64');
  assert.equal(data.toString('base64'), encoded);
  assert.equal(data.length, d.cpAmmCoder.accounts.size(name));
  return {data, decoded:d.cpAmmCoder.accounts.decode(name, data)};
}

export async function build(request) {
  const {action, mintRent, now} = request;
  assert.ok(action === 'setup' || Object.hasOwn(states, action));
  const roles = ['creator', 'mint', 'nft', 'trader'];
  const keys = [...roles, 'action', 'mintRent'];
  if (action !== 'setup') keys.push('poolState', 'positionState', 'now');
  assert.deepEqual(Object.keys(request).sort(), keys.sort());
  assert.ok(typeof mintRent === 'string' && /^[1-9]\d{0,6}$/.test(mintRent) && Number(mintRent) <= 2_000_000);
  const [creator, mint, nft, trader] = roles.map(role => {
    assert.equal(typeof request[role], 'string');
    const key = new PublicKey(request[role]);
    assert.equal(key.toBase58(), request[role]);
    assert.ok(PublicKey.isOnCurve(key.toBytes()));
    assert.ok(![quote, DAMM, token, SystemProgram.programId, ataProgram, spl.TOKEN_2022_PROGRAM_ID].some(x => x.equals(key)));
    return key;
  });
  assert.equal(new Set(roles.map(role => request[role])).size, 4);

  const pool = d.deriveCustomizablePoolAddress(mint, quote);
  const position = d.derivePositionAddress(nft), positionNftAccount = d.derivePositionNftAccount(nft);
  const pair = {tokenAMint:mint, tokenBMint:quote, tokenAProgram:token, tokenBProgram:token};
  const tokenAVault = d.deriveTokenVaultAddress(mint, pool), tokenBVault = d.deriveTokenVaultAddress(quote, pool);
  const market = {...pair, pool, tokenAVault, tokenBVault};
  const lp = {...market, owner:creator, position, positionNftAccount};
  const creatorBase = ata(mint, creator);
  const addresses = {pool, position, positionNftAccount, tokenAVault, tokenBVault,
    poolAuthority:d.derivePoolAuthority(), creatorBase, creatorQuote:ata(quote, creator),
    traderBase:ata(mint, trader), traderQuote:ata(quote, trader)};
  const report = {action, addresses, program:DAMM, seed:String(B), locked:String(locked)};
  if (action === 'setup') {
    const mintInstructions = [
      SystemProgram.createAccount({fromPubkey:creator, newAccountPubkey:mint, lamports:Number(mintRent),
        space:spl.MINT_SIZE, programId:token}),
      spl.createInitializeMint2Instruction(mint, 9, creator, null),
      spl.createAssociatedTokenAccountIdempotentInstruction(creator, creatorBase, creator, mint),
      spl.createMintToInstruction(mint, creatorBase, creator, SUPPLY),
      spl.createSetAuthorityInstruction(mint, creator, spl.AuthorityType.MintTokens, null),
    ];
    const sdk = new d.CpAmm({});
    const baseFee = d.getFeeTimeSchedulerParams(9000, 100, d.BaseFeeMode.FeeTimeSchedulerLinear, 10, 90);
    const created = await sdk.createCustomPool({
      ...pair, creator, payer:creator, positionNft:nft, tokenAAmount:bn(A), tokenBAmount:bn(B),
      sqrtMinPrice:geometry.sqrtMinPrice, sqrtMaxPrice:geometry.sqrtMaxPrice, initSqrtPrice:sqrt,
      liquidityDelta:delta, poolFees:{baseFee, compoundingFeeBps:5000, dynamicFee:null, padding:0},
      hasAlphaVault:false, activationType:d.ActivationType.Timestamp, activationPoint:null,
      collectFeeMode:d.CollectFeeMode.Compounding, isLockLiquidity:true,
    });
    fields(created, {pool, position});
    const ixs = created.tx.instructions;
    assert.equal(ixs.length, 6);
    const [ataA, ataB, wrap, sync, init, lock] = ixs;
    assert.ok(ataA.programId.equals(ataProgram) && ataB.programId.equals(ataProgram));
    fields(SystemInstruction.decodeTransfer(wrap), {fromPubkey:creator, toPubkey:addresses.creatorQuote, lamports:B});
    assert.ok(spl.decodeSyncNativeInstruction(sync).keys.account.pubkey.equals(addresses.creatorQuote));
    assert.ok(init.programId.equals(DAMM) && lock.programId.equals(DAMM));
    const decoded = d.cpAmmCoder.instruction.decode(init.data);
    assert.equal(decoded.name, 'initialize_customizable_pool');
    assert.equal(decoded.data.params.activation_point, null);
    const decodedLock = d.cpAmmCoder.instruction.decode(lock.data);
    assert.equal(decodedLock.name, 'permanent_lock_position');
    assert.equal(n(decodedLock.data.permanent_lock_liquidity), locked);
    return {...report, mint:pack(mintInstructions), open:pack(ixs)};
  }
  const {data, decoded:p} = snapshot(request.poolState, 'Pool');
  const {decoded:positionData} = snapshot(request.positionState, 'Position');
  const state = states[action];
  const activation = p.activation_point.toNumber();
  assert.ok(Number.isSafeInteger(now) && activation > 0 && now >= activation + 90);
  fields(p, {creator, token_a_mint:mint, token_b_mint:quote, token_a_vault:tokenAVault, token_b_vault:tokenBVault,
    pool_status:0, activation_type:1, collect_fee_mode:2, fee_version:1,
    liquidity:n(delta), permanent_lock_liquidity:locked, sqrt_min_price:n(geometry.sqrtMinPrice),
    sqrt_max_price:n(geometry.sqrtMaxPrice), token_a_amount:state.a, token_b_amount:state.b,
    protocol_a_fee:0n, protocol_b_fee:state.protocol});
  fields(p.metrics, {total_position:1n, total_lp_a_fee:0n, total_lp_b_fee:state.compound + state.lp,
    total_protocol_a_fee:0n, total_protocol_b_fee:state.protocol});
  fields(p.pool_fees, {protocol_fee_percent:20, compounding_fee_bps:5000});
  assert.equal(p.pool_fees.dynamic_fee.initialized, 0);
  const schedule = d.decodePodAlignedFeeTimeScheduler(Buffer.from(p.pool_fees.base_fee.base_fee_info.data));
  fields(schedule, {baseFeeMode:0, cliffFeeNumerator:900_000_000n, numberOfPeriod:10,
    periodFrequency:9n, reductionFactor:89_000_000n});
  fields(positionData, {pool, nft_mint:nft, unlocked_liquidity:0n, vested_liquidity:0n,
    permanent_locked_liquidity:locked, fee_a_pending:0n, fee_b_pending:0n});
  fields(positionData.metrics, {total_claimed_a_fee:0n, total_claimed_b_fee:state.claimed});
  assert.equal(q128(p.fee_b_per_liquidity), state.checkpoint);
  assert.equal(q128(positionData.fee_b_per_token_checkpoint), action === 'inspect' ? state.checkpoint : 0n);

  const before = {activation, base:String(state.a), quote:String(state.b),
    vaultA:String(state.a), vaultB:String(state.b + state.protocol + state.lp - state.claimed),
    protocol:String(state.protocol), compounded:String(state.compound), accrued:String(state.lp),
    claimed:String(state.claimed)};
  if (action === 'inspect') return {...report, before};
  // Anchor's normal account decoder applies the camelCase mapping used in the SDK.
  // The only readable account is the supplied public pool snapshot.
  const sdk = new d.CpAmm({
    async getAccountInfoAndContext(address) {
      assert.ok(address.equals(pool));
      return {context:{slot:0}, value:{owner:DAMM, data}};
    },
  });
  if (action === 'claim') {
    const tx = await sdk.claimPositionFee(lp);
    return {...report, before, output:String(claimed), packets:pack(tx.instructions)};
  }

  const isBuy = action === 'buy';
  const {input, output, fee} = isBuy ? buy : sell;
  const poolState = await sdk.fetchPoolState(pool);
  const inputTokenMint = isBuy ? quote : mint;
  const price = sdk.getQuote({inAmount:bn(input), inputTokenMint, slippage:0, poolState,
    currentTime:now, currentSlot:0, tokenADecimal:9, tokenBDecimal:9, hasReferral:false});
  fields(price, {swapInAmount:input, consumedInAmount:input, swapOutAmount:output,
    minSwapOutAmount:output, totalFee:fee});
  const tx = await sdk.swap2({
    ...market, payer:trader, inputTokenMint, outputTokenMint:isBuy ? mint : quote,
    amountIn:bn(input), minimumAmountOut:bn(output), swapMode:d.SwapMode.ExactIn,
    referralTokenAccount:null, poolState,
  });
  return {...report, before, input:String(input), output:String(output), fee:String(fee),
    packets:pack(tx.instructions)};
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2);
  for await (const line of createInterface({input:process.stdin})) {
    try {
      const response = await build(JSON.parse(line));
      console.log(JSON.stringify(response));
    } catch {
      // Do not echo malformed input to the console or return partial packets.
      console.log(JSON.stringify({error:'Invalid or unsupported rehearsal request'}));
    }
  }
}
