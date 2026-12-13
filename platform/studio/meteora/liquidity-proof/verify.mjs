// Signed VM fixtures only. Decode with the same pinned public SDK as the packet builder.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PublicKey} from '@solana/web3.js';
import {NATIVE_MINT} from '@solana/spl-token';
import {CpAmmIdl, cpAmmCoder, derivePoolAuthority, deriveCustomizablePoolAddress,
  deriveTokenVaultAddress, derivePositionAddress, decodeFeeTimeSchedulerParams,
  decodePodAlignedFeeTimeScheduler} from '@meteora-ag/cp-amm-sdk';

const input = JSON.parse(readFileSync(0, 'utf8'));
const decode = (name, data) => cpAmmCoder.accounts.decode(name, Buffer.from(data, 'base64'));
const n = value => BigInt(value.toString());
const u256 = bytes => BigInt('0x' + Buffer.from(bytes).reverse().toString('hex'));
const sol = 1_000_000_000n;

function fields(actual, expected) {
  for (const [key, value] of Object.entries(expected)) {
    const field = actual[key];
    assert.equal(typeof value === 'bigint' ? n(field) :
      field instanceof PublicKey ? field.toBase58() : field, value, key);
  }
}

function verify({addresses, mint, nft, creator, activation, opening, buy, sell, claim}) {
  assert.equal(CpAmmIdl.metadata.version, '0.2.5');
  assert.equal(CpAmmIdl.address, 'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG');
  const base = new PublicKey(mint), poolKey = deriveCustomizablePoolAddress(base, NATIVE_MINT);
  const {pool, position} = addresses;
  fields(addresses, {
    pool:poolKey.toBase58(), position:derivePositionAddress(new PublicKey(nft)).toBase58(),
    tokenAVault:deriveTokenVaultAddress(base,poolKey).toBase58(),
    tokenBVault:deriveTokenVaultAddress(NATIVE_MINT,poolKey).toBase58(),
  });
  const pair = {token_a_mint:mint, token_b_mint:NATIVE_MINT.toBase58(), creator,
    activation_type:1, activation_point:n(activation), collect_fee_mode:2};

  function event(step, expected) {
    assert.equal(step.events.length, expected.length);
    return step.events.map(([parent, bytes], i) => {
      const decoded = cpAmmCoder.events.decode(bytes);
      assert.ok(decoded);
      const {name, data} = decoded;
      assert.deepEqual([parent, name], expected[i]);
      const raw = Buffer.from(bytes, 'base64');
      assert.equal(raw.length, 8 + cpAmmCoder.events.layouts.get(name).layout.getSpan(raw, 8));
      fields(data, {pool});
      return data;
    });
  }

  function checkVault(encoded, mintKey, amount) {
    const data = Buffer.from(encoded, 'base64');
    assert.equal(data.length, 165);
    assert.ok(data.subarray(0,32).equals(mintKey.toBuffer()));
    assert.ok(data.subarray(32,64).equals(derivePoolAuthority().toBuffer()));
    assert.equal(data.readBigUInt64LE(64), n(amount));
  }

  let a = 400_000_000n*sol, b = 120n*sol, trader = 0n;
  let protocol = 0n, compound = 0n, claimable = 0n, claimed = 0n;
  const [created, init, lock] = event(opening, [
    ['initialize_customizable_pool','EvtCreatePosition'],
    ['initialize_customizable_pool','EvtInitializePool'],
    ['permanent_lock_position','EvtPermanentLockPosition'],
  ]);
  fields(created, {position, owner:creator, position_nft_mint:nft});
  fields(init, {...pair, payer:creator, token_a_amount:a, token_b_amount:b, total_amount_a:a, total_amount_b:b});
  fields(init.pool_fees, {compounding_fee_bps:5000, dynamic_fee:null});
  const terms = {baseFeeMode:0, cliffFeeNumerator:900_000_000n, numberOfPeriod:90,
    periodFrequency:1n, reductionFactor:9_888_888n};
  fields(decodeFeeTimeSchedulerParams(Buffer.from(init.pool_fees.base_fee.data)), terms);
  const liquidity = n(init.liquidity), locked = liquidity - (100n << 64n);
  assert.ok(locked > 0n);
  fields(lock, {position, lock_liquidity_amount:locked, total_permanent_locked_liquidity:locked});
  let price = n(init.sqrt_price), feePerLiquidity = 0n;

  function reconcile(step) {
    const p = decode('Pool',step.pool), lp = decode('Position',step.position);
    fields(p, {...pair, token_a_vault:addresses.tokenAVault, token_b_vault:addresses.tokenBVault,
      liquidity, permanent_lock_liquidity:locked, token_a_amount:a, token_b_amount:b,
      protocol_a_fee:0n, protocol_b_fee:protocol, sqrt_price:price});
    fields(p.metrics, {total_position:1n, total_lp_a_fee:0n, total_lp_b_fee:compound+claimable,
      total_protocol_a_fee:0n, total_protocol_b_fee:protocol});
    fields(p.pool_fees, {protocol_fee_percent:20, compounding_fee_bps:5000});
    assert.equal(p.pool_fees.dynamic_fee.initialized, 0);
    const schedule = decodePodAlignedFeeTimeScheduler(Buffer.from(p.pool_fees.base_fee.base_fee_info.data));
    fields(schedule, terms);
    fields(lp, {pool, nft_mint:nft, unlocked_liquidity:0n, vested_liquidity:0n, permanent_locked_liquidity:locked});
    fields(lp.metrics, {total_claimed_a_fee:0n, total_claimed_b_fee:claimed});
    assert.equal(u256(p.fee_b_per_liquidity), feePerLiquidity);
    assert.equal(u256(lp.fee_b_per_token_checkpoint), step === claim ? feePerLiquidity : 0n);
    assert.equal(n(lp.fee_b_pending), 0n);
    checkVault(step.vaultA, base, step.tokenA);
    checkVault(step.vaultB, NATIVE_MINT, step.tokenB);
    fields(step, {traderBase:trader, tokenA:a, tokenB:b+protocol+claimable-claimed});
  }
  reconcile(opening);

  // Exact-in constant product with quote fees and no referral. Fees round
  // up, protocol and compounded shares round down on each individual swap.
  for (const step of [buy,sell]) {
    const isBuy = step === buy;
    const [swap] = event(step, [['swap2','EvtSwap2']]);
    assert.equal(step.time, activation + (isBuy ? 0 : 91));
    const amount = isBuy ? sol : 100_000n*sol;
    const gross = isBuy ? amount : b*amount/(a+amount);
    const rate = 900_000_000n - n(Math.min(step.time-activation,90))*9_888_888n;
    const fee = (gross*rate+sol-1n)/sol, net = gross-fee;
    const protocolFee = fee/5n, compoundFee = (fee-protocolFee)/2n;
    const lpFee = fee-protocolFee-compoundFee, out = isBuy ? a*net/(b+net) : net;
    protocol += protocolFee;
    compound += compoundFee;
    claimable += lpFee;
    feePerLiquidity += (lpFee << 128n) / liquidity;
    trader += isBuy ? out : -amount;
    a += isBuy ? -out : amount;
    b += (isBuy ? net : -gross) + compoundFee;
    fields(swap, {trade_direction:isBuy ? 1 : 0, collect_fee_mode:2, has_referral:false,
      current_timestamp:n(step.time), reserve_a_amount:a, reserve_b_amount:b, included_transfer_fee_amount_in:amount,
      included_transfer_fee_amount_out:out, excluded_transfer_fee_amount_out:out});
    fields(swap.params, {amount_0:amount, amount_1:1n, swap_mode:0});
    fields(swap.swap_result, {included_fee_input_amount:amount, excluded_fee_input_amount:isBuy ? net : amount,
      output_amount:out, amount_left:0n, protocol_fee:protocolFee, compounding_fee:compoundFee,
      claiming_fee:lpFee, referral_fee:0n});
    price = n(swap.swap_result.next_sqrt_price);
    assert.equal(n(step.payerDelta), isBuy ? -amount : out);
    reconcile(step);
  }

  const [payout] = event(claim, [['claim_position_fee','EvtClaimPositionFee']]);
  claimed = (locked * feePerLiquidity) >> 128n;
  assert.equal(n(claim.payerDelta), claimed);
  fields(payout, {position, owner:creator, fee_a_claimed:0n, fee_b_claimed:claimed});
  assert.equal(n(sell.tokenB)-n(claim.tokenB), claimed);
  const remaining = claimable-claimed;
  assert.equal(remaining, 1n); // The fixed fixture leaves a single lamport of rounding dust.
  reconcile(claim);
  return {protocol, compound, claimable, claimed, remaining};
}

const result = verify(input);
const mutations = [
  x => x.opening.events.pop(),
  x => x.opening.events[2][0] = 'initialize_customizable_pool',
  x => {
    // A well-formed IDL claim event with a one-lamport overstatement.
    const data = Buffer.from(x.claim.events[0][1], 'base64');
    data.writeBigUInt64LE(n(x.claim.payerDelta)+1n, data.length-8);
    x.claim.events[0][1] = data.toString('base64');
  },
  x => {
    const raw = Buffer.from(x.sell.events[0][1], 'base64');
    x.sell.events[0][1] = Buffer.concat([raw, Buffer.of(0)]).toString('base64');
  },
  x => x.buy.events = x.sell.events,
  x => x.claim.pool = x.buy.pool,
  x => x.sell.tokenB = String(n(x.sell.tokenB)+1n),
  x => x.claim.payerDelta = String(n(x.claim.payerDelta)+1n),
];
for (const mutate of mutations) {
  const changed = structuredClone(input);
  mutate(changed);
  assert.throws(() => verify(changed), assert.AssertionError);
}
console.log('6 events,',mutations.length,'altered fixtures rejected, lamports',
  JSON.stringify(result, (_,v) => typeof v === 'bigint' ? v.toString() : v));
