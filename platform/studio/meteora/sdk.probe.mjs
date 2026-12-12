// Synthetic account objects exercising the published SDK. Never signs or broadcasts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PublicKey } from '@solana/web3.js';
import {
  decodeCloseAccountInstruction, getAssociatedTokenAddressSync, NATIVE_MINT, TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import BN from 'bn.js';
import * as sale from '@meteora-ag/presale';
import * as amm from '@meteora-ag/cp-amm-sdk';
import { RESERVES, TOKEN, vested } from '../economics.mjs';
import { settle, TOKEN_CAP } from '../presale.mjs';

const pk = n => new PublicKey(Buffer.alloc(32, n));
const bn = x => new BN(String(x));
const raw = x => BigInt(x.toString());
const day = 86_400;
const end = 1_800_000_000;
const usd = 10_000_000n; // illustrative fixed opening rate of USD 100/SOL
const allocation = RESERVES.presale;
const reference = { usdMicrosPerSol: 100_000_000n, observedAt: end - 2 * day };
const row = (i, dollars) => ({ wallet: 'test-' + i, eligible: true, committed: dollars * usd });
const mixed = () => settle(
  Array.from({ length: 100 }, (_, i) => row(i, i < 10 ? 10_000n : 100n)), reference,
);

// Only the provider and deserialization are mocked. Real SDK wrappers derive the escrow,
// compute proceeds, refunds and claims, and decide whether sale operations are available.
async function prorata(totalUsd, walletUsd) {
  const totalDeposit = bn(totalUsd * usd);
  const presaleMaximumCap = bn(40_000n * usd);
  const account = {
    presaleMode: sale.PresaleMode.Prorata, presaleModeRawData: [],
    presaleStartTime: bn(end - 2 * day), presaleEndTime: bn(end),
    presaleMinimumCap: bn(4_000n * usd), presaleMaximumCap,
    totalDeposit, totalDepositFee: bn(0), hasCreatorWithdrawn: 0,
    vestingStartTime: bn(end), vestingEndTime: bn(end + 30 * day),
    vestDuration: bn(30 * day), immediateReleaseTimestamp: bn(end), immediateReleaseBps: 0,
    presaleRegistries: [{
      buyerMinimumDepositCap: bn(1), buyerMaximumDepositCap: presaleMaximumCap,
      presaleSupply: bn(allocation), totalDeposit, totalDepositFee: bn(0), depositFeeBps: 0,
    }],
  };
  const buyer = {
    registryIndex: 0, totalDeposit: bn(walletUsd * usd), depositMaxCap: bn(10_000n * usd),
    totalDepositFee: bn(0), totalClaimedToken: bn(0), isRemainingQuoteWithdrawn: 0,
  };
  const programId = sale.PRESALE_PROGRAM_ID;
  const address = pk(1);
  const wallet = pk(3);
  const connection = {
    async getMultipleAccountsInfo(keys) {
      assert.deepEqual(keys, [address, sale.deriveEscrow(address, wallet, bn(0), programId)]);
      return [{ data: account }, { data: buyer }];
    },
  };
  const program = {
    programId, provider: { connection },
    coder: { accounts: { decode: (_kind, data) => data } },
  };
  assert.equal(TOKEN, 10n ** 9n);
  const client = new sale.Presale(program, address, account, { decimals: 9 }, { decimals: 9 });
  const [escrow] = await client.getPresaleEscrowByOwner(wallet);
  return { escrow, vault: client.getParsedPresale() };
}

test('Pro rata stays open at the cap and supports withdrawal. Deadline gates overflow', async t => {
  let now = end - 1;
  t.mock.method(Date, 'now', () => now * 1000);
  const { vault, escrow } = await prorata(50_000n, 1_000n);
  assert.equal(vault.getTimings().subjectToEarlyEnd, false);
  assert.ok(vault.canWithdraw() && vault.canDeposit());
  assert.equal(vault.canWithdrawRemainingQuote(), false);
  now = end;
  assert.equal(vault.canWithdraw(), false);
  assert.equal(vault.canDeposit(), false);
  assert.equal(raw(escrow.getWithdrawableRemainingQuoteAmount(vault)), 200n * usd);
  assert.equal(raw(vault.getCreatorWithdrawableToken().amount), 40_000n * usd);
});

test('Below minimum refunds. A single funded wallet at the minimum completes the native sale', async t => {
  t.mock.method(Date, 'now', () => end * 1000);
  const failed = await prorata(3_900n, 100n);
  assert.equal(failed.vault.getPresaleProgressState(), sale.PresaleProgress.Failed);
  assert.equal(raw(failed.escrow.getWithdrawableRemainingQuoteAmount(failed.vault)), 100n * usd);
  const { vault, escrow } = await prorata(4_000n, 4_000n);
  assert.equal(vault.getPresaleProgressState(), sale.PresaleProgress.Completed);
  assert.equal(raw(escrow.getTotalClaimableRawAmount(vault)), allocation);
  const studio = settle([row(0, 4_000n)], reference);
  assert.equal(studio.success, false);
  assert.equal(studio.refund, 4_000n * usd);
});

test('10 × $10k and 90 × $100 violate both the wallet cap and maximum feasible raise', async t => {
  t.mock.method(Date, 'now', () => end * 1000);
  const { vault, escrow } = await prorata(109_000n, 10_000n);
  const predicted = raw(escrow.getTotalClaimableRawAmount(vault));
  assert.equal(predicted, allocation * 10n / 109n);
  assert.ok(predicted > TOKEN_CAP);
  // At most 10R/40 + 9,000 can be filled. R=12,000 is feasible with 300 per capped wallet.
  const nativeAccepted = raw(vault.getCreatorWithdrawableToken().amount);
  const feasible = 9_000n * usd * 40n / (40n - 10n);
  assert.equal(nativeAccepted, 40_000n * usd);
  assert.equal(feasible, 12_000n * usd);
  assert.ok(nativeAccepted > feasible);
  const studio = mixed();
  assert.equal(studio.accepted, feasible);
  assert.equal(studio.allocations[0].tokens, TOKEN_CAP);
  assert.equal(studio.refund, 97_000n * usd);
});

test('Independent floors leave token and refund dust. Escrows are distinct across registries', async t => {
  t.mock.method(Date, 'now', () => end * 1000);
  const { vault, escrow } = await prorata(41_000n, 1_000n);
  assert.ok(41n * raw(escrow.getTotalClaimableRawAmount(vault)) < allocation);
  assert.ok(41n * raw(escrow.getWithdrawableRemainingQuoteAmount(vault)) < 1_000n * usd);
  const key = i => sale.deriveEscrow(pk(1), pk(3), bn(i), sale.PRESALE_PROGRAM_ID);
  assert.ok(!key(0).equals(key(1)));
});

test('Vesting starts from a configured time even with no DAMM pool or successful launch', async t => {
  t.mock.method(Date, 'now', () => end * 1000);
  const { vault, escrow } = await prorata(4_000n, 100n);
  const sdkClaim = seconds => raw(escrow.getPendingClaimableRawAmount(vault, end + seconds));
  assert.equal(sdkClaim(0), 0n);
  assert.equal(sdkClaim(15 * day), allocation / 80n);
  assert.equal(sdkClaim(30 * day), allocation / 40n);
  assert.equal(sdkClaim(31 * day), allocation / 40n);
  const actualLaunch = end + day;
  assert.equal(vested(allocation / 40n, actualLaunch, actualLaunch), 0n);
  assert.ok(sdkClaim(day) > 0n);
});

const linear = amm.BaseFeeMode.FeeTimeSchedulerLinear;
const compounding = amm.CollectFeeMode.Compounding;
const timestamp = amm.ActivationType.Timestamp;
const fees = periods => ({
  baseFee: amm.getFeeTimeSchedulerParams(9_000, 100, linear, periods, 90),
  dynamicFee: null, padding: 0, compoundingFeeBps: 5_000,
});

test('90s timestamp scheduler encodes one-second steps with a non-1% endpoint', () => {
  assert.equal(amm.CURRENT_POOL_VERSION, 1);
  for (const periods of [90, 10]) {
    const params = fees(periods);
    amm.validatePoolFees(params, compounding, timestamp);
    const d = amm.decodeFeeTimeSchedulerParams(Buffer.from(params.baseFee.data));
    const step = 890_000_000n / BigInt(periods);
    assert.equal(raw(d.reductionFactor), step);
    const fee = second => raw(amm.getFeeTimeBaseFeeNumerator(
      d.cliffFeeNumerator, d.numberOfPeriod, d.periodFrequency, d.reductionFactor,
      d.baseFeeMode, bn(end + second), bn(end),
    ));
    // The pre-activation result must never be interpreted as a public trading quote.
    for (let s = 0; s <= 90; s++) {
      assert.equal(fee(s), 900_000_000n - step * BigInt(Math.floor(s / (90 / periods))));
    }
    assert.equal(fee(90), periods === 90 ? 10_000_080n : 10_000_000n);
    assert.equal(fee(90), fee(90 + day));
    assert.equal(fee(-1), fee(90));
  }
});

test('Compounding takes B on both sides. Protocol and compounding round down, referral comes from protocol', () => {
  const weights = { protocolFeePercent: 20, referralFeePercent: 20, compoundingFeeBps: 5_000 };
  for (const direction of [amm.TradeDirection.AtoB, amm.TradeDirection.BtoA]) {
    const mode = amm.getFeeMode(compounding, direction, false);
    assert.equal(mode.feesOnTokenA, false);
    assert.equal(mode.feesOnInput, direction === amm.TradeDirection.BtoA);
  }
  for (const amount of [11n, 100n, 10n ** 9n, 10n ** 15n + 1n]) {
    for (const numerator of [900_000_000n, 500_000_000n, 10_000_080n, 10_000_000n]) {
      for (const referral of [false, true]) {
        const { amount: net, claimingFee, compoundingFee, protocolFee, referralFee } =
          amm.getFeeOnAmount(weights, bn(amount), bn(numerator), referral);
        const fee = (amount * numerator + 999_999_999n) / 1_000_000_000n;
        const protocol = fee / 5n;
        assert.equal(raw(net), amount - fee);
        assert.equal(raw(protocolFee) + raw(referralFee), protocol);
        assert.equal(raw(referralFee), referral ? protocol / 5n : 0n);
        assert.equal(raw(compoundingFee), (fee - protocol) / 2n);
        assert.equal(raw(claimingFee), fee - protocol - raw(compoundingFee));
      }
    }
  }
});

function seed(amountA, amountB) {
  const sqrt = amm.getSqrtPriceFromAmountsForCompoundingLiquidity(amountA, amountB);
  const delta = amm.getPoolCreationLiquidityDeltaFromAmountAForCompoundingLiquidity(amountA, sqrt);
  const info = amm.getInitialCompoundingPoolInformation(sqrt, delta);
  assert.equal(raw(info.tokenAAmount), raw(amountA));
  assert.equal(raw(info.tokenBAmount), raw(amountB));
  assert.equal(raw(info.initialLiquidity), raw(delta) - (100n << 64n));
  return { sqrt, delta, info };
}

test('400M + accepted SOL are reproduced exactly for sample reserves, including lamport dust', () => {
  for (const decimals of [6n, 9n]) {
    for (const accepted of [4_000n, 10_000n, 12_000n, 40_000n]) {
      for (const dust of [-1n, 0n, 1n]) {
        seed(bn(400_000_000n * 10n ** decimals), bn(accepted * usd + dust));
      }
    }
  }
});

test('Unsigned DAMM builder encodes activation, compounding and the permanent lock of the full first position', async () => {
  const instance = new amm.CpAmm({}); // no network methods available
  const studio = mixed();
  const tokenAAmount = bn(studio.lpTokens);
  const tokenBAmount = bn(studio.lpQuote);
  const { sqrt, delta, info } = seed(tokenAAmount, tokenBAmount);
  const { tx, position } = await instance.createCustomPool({
    creator: pk(1), payer: pk(1), positionNft: pk(3),
    tokenAMint: pk(6), tokenBMint: NATIVE_MINT, tokenAAmount, tokenBAmount,
    tokenAProgram: TOKEN_PROGRAM_ID, tokenBProgram: TOKEN_PROGRAM_ID,
    sqrtMinPrice: info.sqrtMinPrice, sqrtMaxPrice: info.sqrtMaxPrice,
    initSqrtPrice: sqrt, liquidityDelta: delta, poolFees: fees(90),
    hasAlphaVault: false, activationType: timestamp, activationPoint: bn(end),
    collectFeeMode: compounding, isLockLiquidity: true,
  });
  const instructions = tx.instructions.filter(ix => ix.programId.equals(amm.CP_AMM_PROGRAM_ID));
  const [init, lock] = instructions.map(ix => amm.cpAmmCoder.instruction.decode(ix.data));
  assert.equal(instructions.length, 2);
  assert.equal(init.name, 'initialize_customizable_pool');
  assert.equal(lock.name, 'permanent_lock_position');
  assert.ok(instructions.every(ix => ix.keys.some(k => k.pubkey.equals(position))));
  const p = init.data.params;
  assert.equal(p.collect_fee_mode, compounding);
  assert.equal(p.pool_fees.compounding_fee_bps, 5_000);
  assert.equal(p.pool_fees.dynamic_fee, null);
  assert.equal(p.activation_type, timestamp);
  assert.equal(raw(p.activation_point), BigInt(end));
  assert.equal(p.has_alpha_vault, false);
  assert.equal(raw(lock.data.permanent_lock_liquidity), raw(info.initialLiquidity));
});

test('Dead liquidity and third-party liquidity dilute the fee share of a locked position', () => {
  const { delta, info } = seed(bn(allocation), bn(mixed().lpQuote));
  const claimable = 400_000_000n;
  const positionShare = totalLiquidity => {
    const perLiquidity = (claimable << 128n) / totalLiquidity;
    return raw(amm.calculatePositionFeeOrReward(info.initialLiquidity, bn(perLiquidity), 128));
  };
  assert.equal(positionShare(raw(delta)), claimable - 1n);
  assert.equal(positionShare(raw(delta) * 2n), claimable / 2n - 1n);
});

test('Unsigned swap2 binds exact input and minimum output, then closes the wallet wrapped SOL account', async () => {
  const instance = new amm.CpAmm({});
  const payer = pk(1);
  const tokenAMint = pk(6);
  const tokenBMint = NATIVE_MINT;
  const pool = amm.deriveCustomizablePoolAddress(tokenAMint, tokenBMint);
  const tx = await instance.swap2({
    payer, pool, tokenAMint, tokenBMint, inputTokenMint: tokenBMint, outputTokenMint: tokenAMint,
    tokenAVault: amm.deriveTokenVaultAddress(tokenAMint, pool),
    tokenBVault: amm.deriveTokenVaultAddress(tokenBMint, pool),
    tokenAProgram: TOKEN_PROGRAM_ID, tokenBProgram: TOKEN_PROGRAM_ID, referralTokenAccount: null,
    amountIn: bn(1_000_000), minimumAmountOut: bn(123_456), swapMode: amm.SwapMode.ExactIn,
    // This builder only reads the fee-mode discriminator, byte 8 = linear.
    poolState: { poolFees: { baseFee: { baseFeeInfo: { data: Array(32).fill(0) } } } },
  });
  const swap = tx.instructions.find(ix => ix.programId.equals(amm.CP_AMM_PROGRAM_ID));
  const decoded = amm.cpAmmCoder.instruction.decode(swap.data);
  assert.equal(decoded.name, 'swap2');
  const params = decoded.data._params;
  assert.equal(params.swap_mode, amm.SwapMode.ExactIn);
  assert.equal(raw(params.amount_0), 1_000_000n);
  assert.equal(raw(params.amount_1), 123_456n);
  assert.deepEqual(Object.keys(params).sort(), ['amount_0', 'amount_1', 'swap_mode']);
  const close = decodeCloseAccountInstruction(tx.instructions.at(-1));
  assert.ok(close.keys.account.pubkey.equals(getAssociatedTokenAddressSync(NATIVE_MINT, payer)));
  assert.ok(close.keys.destination.pubkey.equals(payer));
});
