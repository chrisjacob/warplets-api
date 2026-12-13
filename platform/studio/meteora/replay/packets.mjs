// Local SDK serialization. stdin contains generated public addresses and
// synthetic account bytes only. No wallet or JSON-RPC provider is created.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {PublicKey, SystemProgram, SystemInstruction} from '@solana/web3.js';
import * as spl from '@solana/spl-token';
import * as sale from '@meteora-ag/presale';
import * as damm from '@meteora-ag/cp-amm-sdk';
import BN from 'bn.js';
import {RESERVES, SUPPLY, SOL, DAY} from '../../economics.mjs';
import {settle} from '../../presale.mjs';
import {previewBuy} from '../../launch/quote.mjs';

const programId = sale.PRESALE_PROGRAM_ID;
const quoteMint = spl.NATIVE_MINT;
const token = spl.TOKEN_PROGRAM_ID;
const pk = key => new PublicKey(key);
const bn = value => new BN(String(value));
const ata = (mint, owner) => spl.getAssociatedTokenAddressSync(mint, owner);
const base64 = data => Buffer.from(data).toString('base64');
const pack = tx => (tx.instructions ?? tx).map(ix => ({
  program:ix.programId, keys:ix.keys, data:base64(ix.data),
}));

async function build(input) {
  const [creator, mint, base, operator, , ...buyers] = input.keys.map(pk);
  const {start, end} = input;
  const address = sale.derivePresale(mint, quoteMint, base, programId);
  const creatorBase = ata(mint, creator);
  const creatorQuote = ata(quoteMint, creator);
  const registryIndex = bn(0);
  if (input.action === 'mint') {
    return {creatorBase, creatorQuote, address,
      baseVault:sale.derivePresaleVault(address, programId),
      quoteVault:sale.deriveQuoteTokenVault(address, programId),
      setup:pack([
        SystemProgram.createAccount({fromPubkey:creator, newAccountPubkey:mint,
          lamports:input.rent, space:spl.MINT_SIZE, programId:token}),
        spl.createInitializeMint2Instruction(mint, 9, creator, null),
        spl.createAssociatedTokenAccountIdempotentInstruction(creator, creatorBase, creator, mint),
        spl.createMintToInstruction(mint, creatorBase, creator, SUPPLY),
        spl.createSetAuthorityInstruction(mint, creator, spl.AuthorityType.MintTokens, null),
      ]),
    };
  }
  if (input.action === 'pool') return poolPackets(input);
  if (input.action === 'additionalLp') return extraPosition(input);
  if (input.action === 'decode') {
    const decode = (name, bytes) => damm.cpAmmCoder.accounts.decode(name, Buffer.from(bytes, 'base64'));
    const pool = decode('Pool', input.pool);
    const position = decode('Position', input.position);
    const fee = pool.pool_fees;
    const scheduler = damm.decodePodAlignedFeeTimeScheduler(Buffer.from(fee.base_fee.base_fee_info.data));
    const quote = previewBuy({
      spendLamports:SOL, tokenReserveUnits:BigInt(pool.token_a_amount.toString()),
      quoteReserveLamports:BigInt(pool.token_b_amount.toString()), schedule:'sdk',
      elapsedSeconds:Math.max(0, input.now - pool.activation_point.toNumber()),
    });
    return {
      liquidity:pool.liquidity.toString(), permanent:pool.permanent_lock_liquidity.toString(),
      amountA:pool.token_a_amount.toString(), amountB:pool.token_b_amount.toString(),
      protocolB:pool.protocol_b_fee.toString(), feeVersion:pool.fee_version,
      locked:position.permanent_locked_liquidity.toString(), unlocked:position.unlocked_liquidity.toString(),
      compoundingBps:fee.compounding_fee_bps, dynamic:fee.dynamic_fee.initialized,
      protocolPercent:fee.protocol_fee_percent, mode:pool.collect_fee_mode,
      activation:pool.activation_point.toNumber(), activationType:pool.activation_type,
      cliff:scheduler.cliffFeeNumerator.toString(), reduction:scheduler.reductionFactor.toString(),
      frequency:scheduler.periodFrequency.toString(), periods:scheduler.numberOfPeriod,
      buyUnits:String(quote.expectedUnits), feeLamports:String(quote.feeLamports),
    };
  }
  // Supply account snapshots from the local VM to the SDK, including mint data.
  const connection = {
    async getLatestBlockhash() {
      // Ignored. Only instructions are serialized, never transaction envelopes.
      return {blockhash:PublicKey.default.toBase58(), lastValidBlockHeight:1};
    },
    async getMultipleAccountsInfo(keys) {
      assert.deepEqual(keys, [mint, quoteMint]);
      return input.mints.map(bytes => ({owner:token, data:Buffer.from(bytes, 'base64')}));
    },
    async getAccountInfoAndContext(key) {
      assert.ok(key.equals(address));
      return {context:{slot:1}, value:{owner:programId, data:Buffer.from(input.state, 'base64')}};
    },
    async getAccountInfo(key) {
      return (await this.getAccountInfoAndContext(key)).value;
    },
  };
  if (input.action === 'initialize') {
    const initialize = async (close, minimum) => pack(await sale.Presale.createProrataPresale(
      connection, programId, {
        basePubkey:base, creatorPubkey:creator, feePayerPubkey:creator,
        baseMintPubkey:mint, quoteMintPubkey:quoteMint,
        presaleArgs:{presaleMaximumCap:bn(400n * SOL), presaleMinimumCap:bn(40n * SOL),
          presaleStartTime:bn(start), presaleEndTime:bn(close),
          whitelistMode:sale.WhitelistMode.PermissionWithAuthority,
          unsoldTokenAction:sale.UnsoldTokenAction.Refund, disableEarlierPresaleEndOnceCapReached:false},
        lockedVestingArgs:{immediateReleaseBps:bn(0), lockDuration:bn(0),
          vestDuration:bn(30 * DAY), immediateReleaseTimestamp:bn(close)},
        presaleRegistries:[{buyerMinimumDepositCap:bn(minimum), buyerMaximumDepositCap:bn(400n * SOL),
          presaleSupply:bn(RESERVES.presale), depositFeeBps:bn(0)}],
      }, false,
    ));
    return {year:await initialize(start + 365 * DAY, 1n),
      minTen:await initialize(end, SOL / 10n), regular:await initialize(end, 1n)};
  }
  const client = await sale.Presale.create(connection, address, programId);
  client.setComputeUnitOptimization(false);
  const presaleAccount = client.presaleAccount;
  if (input.action === 'readRefundTerms') {
    // Read-only. Restrict this quote to the one-registry, zero-fee wSOL fixture.
    const p = presaleAccount;
    assert.equal(p.presaleMode, sale.PresaleMode.Prorata);
    assert.equal(p.totalPresaleRegistryCount, 1);
    assert.equal(p.quoteTokenProgramFlag, 0);
    assert.ok(p.quoteMint.equals(quoteMint) && p.baseMint.equals(mint));
    assert.ok(p.quoteTokenVault.equals(sale.deriveQuoteTokenVault(address, programId)));
    const r = p.presaleRegistries[0];
    assert.equal(r.depositFeeBps.toString(), '0');
    assert.equal(p.totalDepositFee.toString(), '0');
    assert.equal(r.totalDeposit.toString(), p.totalDeposit.toString());
    return {address, end:p.presaleEndTime.toString(), minimum:p.presaleMinimumCap.toString(),
      maximum:p.presaleMaximumCap.toString(), total:p.totalDeposit.toString()};
  }
  if (input.action === 'withdraw') {
    assert.equal(presaleAccount.totalDeposit.toString(),String(input.before));
    const owner=buyers[input.buyer];
    return pack(await client.withdraw({owner,registryIndex,amount:bn(input.withdrawal)}));
  }
  if (input.action === 'creator') {
    const model = settle(input.funds.map((amount,i) => ({
      wallet:buyers[i].toBase58(), eligible:true, committed:BigInt(amount),
    })), {usdMicrosPerSol:100_000_000n, observedAt:start});
    const first = model.allocations.find(entry => entry.wallet === buyers[0].toBase58());
    return {withdraw:pack(await client.creatorWithdraw({creator})),
      expectedAccepted:String(model.accepted), expectedFirstTokens:String(first.tokens),
      total:presaleAccount.totalDeposit.toString(), close:presaleAccount.presaleEndTime.toNumber()};
  }
  assert.equal(input.action, 'buyers');
  const deposit = async (owner, amount) => pack(await sale.createDepositIx({
    owner, amount:bn(amount), registryIndex, presaleAccount, presaleAddress:address,
    presaleProgram:client.program, transferHookAccountInfo:{slices:[],extraAccountMetas:[]},
  }));
  const rows = [];
  for (const [i, owner] of buyers.entries()) {
    rows.push({
      approve:pack(await client.createPermissionedEscrowWithCreator({
        presaleAccount, owner, operator, payer:owner, registryIndex, depositCap:bn(100n * SOL),
      })),
      base:ata(mint,owner), quote:ata(quoteMint,owner),
      fund:await deposit(owner, input.funds[i]),
      refund:pack(await client.withdrawRemainingQuote({owner, registryIndex})),
      claim:pack(await client.claim({owner, registryIndex})),
    });
  }
  return {
    rows, operator:pack(await client.createOperator({creator,operator})),
    revoke:pack(await sale.Presale.revokeOperator({connection,operator,creator}, false)),
    withdraw:pack(await client.withdraw({owner:buyers[0], amount:bn(SOL / 100n), registryIndex})),
    small:await deposit(buyers[0], SOL / 100n),
  };
}

async function extraPosition(input) {
  const [, mint, positionNft, , , owner] = input.keys.map(pk);
  const amm = new damm.CpAmm({});
  const pool = damm.deriveCustomizablePoolAddress(mint, quoteMint);
  const lp = {pool, owner, position:damm.derivePositionAddress(positionNft),
    positionNftAccount:damm.derivePositionNftAccount(positionNft), tokenAMint:mint, tokenBMint:quoteMint,
    tokenAVault:damm.deriveTokenVaultAddress(mint,pool), tokenBVault:damm.deriveTokenVaultAddress(quoteMint,pool),
    tokenAProgram:token, tokenBProgram:token};
  const {liquidity, amountA, amountB} = input.reserves;
  const delta = bn(liquidity).divn(10);
  const [a,b] = damm.getAmountsForModifyForCompoundingLiquidity(
    bn(amountA), bn(amountB), bn(liquidity), delta, damm.Rounding.Up,
  );
  return {
    create:pack(await amm.createPosition({owner, payer:owner, pool, positionNft})),
    add:pack(await amm.addLiquidity({...lp, liquidityDelta:delta, maxAmountTokenA:a,
      maxAmountTokenB:b, tokenAAmountThreshold:a, tokenBAmountThreshold:b})),
    claim:pack(await amm.claimPositionFee(lp)),
    remove:pack(await amm.removeLiquidity({...lp, liquidityDelta:delta,
      tokenAAmountThreshold:bn(0), tokenBAmountThreshold:bn(0), vestings:[]})),
    amountA:a.toString(), amountB:b.toString(), delta:delta.toString(),
  };
}

async function poolPackets(input) {
  const [creator, mint, , , positionNft, trader] = input.keys.map(pk);
  const amm = new damm.CpAmm({});
  const tokenAAmount = bn(RESERVES.liquidity);
  const seed = 120n * SOL + (input.shortfall ? 1n : 0n);
  const tokenBAmount = bn(seed);
  const sqrt = damm.getSqrtPriceFromAmountsForCompoundingLiquidity(tokenAAmount, tokenBAmount);
  const delta = damm.getPoolCreationLiquidityDeltaFromAmountAForCompoundingLiquidity(tokenAAmount, sqrt);
  const bounds = damm.getInitialCompoundingPoolInformation(sqrt, delta);
  const baseFee = damm.getFeeTimeSchedulerParams(9000, 100, damm.BaseFeeMode.FeeTimeSchedulerLinear, 90, 90);
  const pair = {tokenAMint:mint, tokenBMint:quoteMint, tokenAProgram:token, tokenBProgram:token};
  const create = payer => amm.createCustomPool({
    ...pair, creator:payer, payer, positionNft, tokenAAmount, tokenBAmount,
    sqrtMinPrice:bounds.sqrtMinPrice, sqrtMaxPrice:bounds.sqrtMaxPrice, initSqrtPrice:sqrt,
    liquidityDelta:delta, poolFees:{baseFee, compoundingFeeBps:5000, dynamicFee:null, padding:0},
    hasAlphaVault:false, activationType:damm.ActivationType.Timestamp, activationPoint:bn(input.activation ?? input.start),
    collectFeeMode:damm.CollectFeeMode.Compounding, isLockLiquidity:true,
  });
  const {tx, pool, position} = await create(creator);
  // For a combined withdrawal and pool initialization the payer already
  // receives the exact wrapped SOL in their ATA. Omit only the extra wrap.
  const [ataA, ataB, wrap, sync, init, lock] = tx.instructions;
  assert.equal(tx.instructions.length, 6);
  assert.ok(ataA.programId.equals(spl.ASSOCIATED_TOKEN_PROGRAM_ID));
  assert.ok(ataB.programId.equals(spl.ASSOCIATED_TOKEN_PROGRAM_ID));
  const transfer = SystemInstruction.decodeTransfer(wrap);
  assert.equal(transfer.lamports, seed);
  assert.ok(transfer.toPubkey.equals(ata(quoteMint,creator)));
  assert.ok(spl.decodeSyncNativeInstruction(sync).keys.account.pubkey.equals(transfer.toPubkey));
  assert.equal(damm.cpAmmCoder.instruction.decode(init.data).name, 'initialize_customizable_pool');
  assert.equal(damm.cpAmmCoder.instruction.decode(lock.data).name, 'permanent_lock_position');
  const pairAccounts = {...pair, pool, tokenAVault:damm.deriveTokenVaultAddress(mint,pool),
    tokenBVault:damm.deriveTokenVaultAddress(quoteMint,pool)};
  const lp = {...pairAccounts, owner:creator, position,
    positionNftAccount:damm.derivePositionNftAccount(positionNft)};
  const swap = async (buy, min) => pack(await amm.swap2({
    ...pairAccounts, payer:trader, inputTokenMint:buy ? quoteMint : mint,
    outputTokenMint:buy ? mint : quoteMint, amountIn:bn(buy ? SOL : 100_000n * SOL),
    minimumAmountOut:bn(min), swapMode:damm.SwapMode.ExactIn, referralTokenAccount:null,
    // The builder reads only the fee-mode discriminator here. Linear is zero.
    poolState:{poolFees:{baseFee:{baseFeeInfo:{data:Array(32).fill(0)}}}},
  }));
  return {
    ...pairAccounts, position, pool, traderBase:ata(mint,trader), traderQuote:ata(quoteMint,trader),
    create:pack(tx), fromExisting:pack([init,lock]), underfunded:pack((await create(trader)).tx),
    buy:await swap(true,1), sell:await swap(false,1), slippage:await swap(true,RESERVES.liquidity),
    claim:pack(await amm.claimPositionFee(lp)), liquidity:delta.toString(),
    remove:pack(await amm.removeLiquidity({...lp, liquidityDelta:bounds.initialLiquidity,
      tokenAAmountThreshold:bn(0), tokenBAmountThreshold:bn(0), vestings:[]})),
  };
}

for await (const line of createInterface({input:process.stdin})) {
  const input = JSON.parse(line);
  // Match the SDK's Date-based state helper to the VM clock.
  Date.now = () => input.now * 1000;
  console.log(JSON.stringify(await build(input)));
}
