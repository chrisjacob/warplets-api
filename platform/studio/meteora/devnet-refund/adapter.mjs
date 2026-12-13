// One synthetic failed-sale profile. The adapter accepts only public inputs.
// No signer, wallet, RPC transport or transaction submission.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {PublicKey, SystemProgram} from '@solana/web3.js';
import * as spl from '@solana/spl-token';
import * as sale from '@meteora-ag/presale';
import BN from 'bn.js';
import {SUPPLY, RESERVES, DAY} from '../../economics.mjs';

const program = new PublicKey('presSVxnf9UU8jMxhgSMqaRwNiT36qeBdNeTRKjTdbj');
const {NATIVE_MINT:quote, TOKEN_PROGRAM_ID:token, ASSOCIATED_TOKEN_PROGRAM_ID:ataProgram} = spl;
const deposit = 250_000n, partial = 50_000n, remainder = deposit - partial;
const floor = 1_000_000n, ceiling = 10_000_000n;
const n = x => BigInt(x.toString()), bn = x => new BN(String(x));
const registryIndex = bn(0);
const ata = (mint, owner) => spl.getAssociatedTokenAddressSync(mint, owner);
const pack = ixs => ixs.map(({programId, keys, data}) => ({program:programId, keys, data:data.toString('base64')}));
assert.ok(sale.PRESALE_PROGRAM_ID.equals(program));
assert.deepEqual([SUPPLY,RESERVES.presale],[10n**18n,400_000_000n*10n**9n]);
assert.ok(0n < remainder && remainder < deposit && deposit < floor && floor < ceiling);

function fields(actual, expected) {
  for (const [key, value] of Object.entries(expected)) {
    const field = actual[key];
    if (value instanceof PublicKey) assert.ok(value.equals(field), key);
    else assert.equal(typeof value === 'bigint' ? n(field) : field, value, key);
  }
}

function decode(encoded) {
  const data = Buffer.from(encoded, 'base64');
  assert.equal(data.toString('base64'), encoded);
  return data;
}

export async function build(input) {
  const {action, mintRent, start, now} = input;
  const end = start + 240;
  assert.ok(['setup','admit','deposit','withdraw','refund','inspect','refundFull','inspectFull'].includes(action));
  const roles = ['creator','base','mint','buyer'];
  const expected = [...roles, 'action','mintRent','start'];
  if (action !== 'setup') expected.push('state','now');
  if (!['setup','admit'].includes(action)) expected.push('escrow');
  assert.deepEqual(Object.keys(input).sort(), expected.sort());
  assert.ok(Number.isSafeInteger(start) && start >= 1_700_000_000 && start <= 4_000_000_000);
  assert.ok(typeof mintRent === 'string' && /^[1-9]\d{0,6}$/.test(mintRent) && Number(mintRent) <= 2_000_000);
  const [creator, base, mint, buyer] = roles.map(name => {
    assert.equal(typeof input[name], 'string');
    const key = new PublicKey(input[name]);
    assert.equal(key.toBase58(), input[name]);
    assert.ok(PublicKey.isOnCurve(key.toBytes()));
    assert.ok(![quote, token, program, SystemProgram.programId, ataProgram, spl.TOKEN_2022_PROGRAM_ID]
      .some(x => x.equals(key)));
    return key;
  });
  assert.equal(new Set(roles.map(name => input[name])).size, roles.length);

  const address = sale.derivePresale(mint, quote, base, program);
  const baseVault = sale.derivePresaleVault(address, program);
  const quoteVault = sale.deriveQuoteTokenVault(address, program);
  const escrow = sale.deriveEscrow(address, buyer, registryIndex, program);
  const operator = sale.deriveOperator(creator, base, program);
  const creatorBase = ata(mint, creator);
  const addresses = {address, baseVault, quoteVault, escrow, operator, creatorBase,
    creatorQuote:ata(quote, creator), buyerQuote:ata(quote, buyer), buyerBase:ata(mint, buyer)};
  const report = {action, program, addresses, start, end, deposit:String(deposit), partial:String(partial),
    remainder:String(remainder), minimum:String(floor), maximum:String(ceiling)};

  // The SDK requires a connection-shaped object. The driver independently
  // checks the real SPL mints against this fixed profile before initialization.
  const connection = {
    async getLatestBlockhash() {
      return {blockhash:PublicKey.default.toBase58(),lastValidBlockHeight:1};
    },
    async getMultipleAccountsInfo(keys) {
      assert.deepEqual(keys, [mint, quote]);
      return [SUPPLY, 0n].map(supply => {
        const data = Buffer.alloc(spl.MINT_SIZE);
        data.writeBigUInt64LE(supply, 36);
        data.set([9, 1], 44);
        return {owner:token,data};
      });
    },
    async getAccountInfoAndContext(key) {
      assert.ok(address.equals(key));
      return {context:{slot:1},value:{owner:program,data:decode(input.state)}};
    },
    async getAccountInfo(key) {
      return (await this.getAccountInfoAndContext(key)).value;
    },
  };
  if (action === 'setup') {
    const mintIxs = [
      SystemProgram.createAccount({fromPubkey:creator, newAccountPubkey:mint, lamports:Number(mintRent),
        space:spl.MINT_SIZE, programId:token}),
      spl.createInitializeMint2Instruction(mint, 9, creator, null),
      spl.createAssociatedTokenAccountIdempotentInstruction(creator, creatorBase, creator, mint),
      spl.createMintToInstruction(mint, creatorBase, creator, SUPPLY),
      spl.createSetAuthorityInstruction(mint, creator, spl.AuthorityType.MintTokens, null),
    ];
    const init = await sale.Presale.createProrataPresale(connection, program, {
      basePubkey:base, creatorPubkey:creator, feePayerPubkey:creator,
      baseMintPubkey:mint, quoteMintPubkey:quote,
      presaleArgs:{presaleMaximumCap:bn(ceiling), presaleMinimumCap:bn(floor),
        presaleStartTime:bn(start), presaleEndTime:bn(end),
        whitelistMode:sale.WhitelistMode.PermissionWithAuthority,
        unsoldTokenAction:sale.UnsoldTokenAction.Refund, disableEarlierPresaleEndOnceCapReached:false},
      lockedVestingArgs:{immediateReleaseBps:bn(0), lockDuration:bn(0),
        vestDuration:bn(30 * DAY), immediateReleaseTimestamp:bn(end)},
      presaleRegistries:[{buyerMinimumDepositCap:bn(1), buyerMaximumDepositCap:bn(ceiling),
        presaleSupply:bn(RESERVES.presale),depositFeeBps:bn(0)}],
    },false);
    assert.equal(init.instructions.length,1);
    assert.ok(init.instructions[0].programId.equals(program));
    return {...report, mint:pack(mintIxs), initialize:pack(init.instructions)};
  }
  assert.ok(Number.isSafeInteger(now));
  const client = await sale.Presale.create(connection,address,program);
  client.setComputeUnitOptimization(false);
  const p = client.presaleAccount;
  assert.equal(decode(input.state).length,1272);
  const inspect = action === 'inspect' || action === 'inspectFull';
  const fullBalance = ['withdraw','refundFull','inspectFull'].includes(action);
  const total = fullBalance ? deposit : ['refund','inspect'].includes(action) ? remainder : 0n;
  const refunded = inspect ? total : 0n;
  const count = action === 'admit' ? 0n : 1n;
  fields(p,{owner:creator,base,baseMint:mint,quoteMint:quote,baseTokenVault:baseVault,quoteTokenVault:quoteVault,
    presaleMode:sale.PresaleMode.Prorata,whitelistMode:sale.WhitelistMode.PermissionWithAuthority,
    presaleMinimumCap:floor,presaleMaximumCap:ceiling,presaleStartTime:BigInt(start),presaleEndTime:BigInt(end),
    presaleSupply:RESERVES.presale,totalPresaleRegistryCount:1,totalDeposit:total,totalDepositFee:0n,
    totalClaimedToken:0n,totalRefundedQuoteToken:refunded,baseTokenProgramFlag:0,quoteTokenProgramFlag:0,
    hasCreatorWithdrawn:0,totalEscrow:count,unsoldTokenAction:sale.UnsoldTokenAction.Refund,
    immediateReleaseBps:0,lockDuration:0n,vestDuration:BigInt(30 * DAY)});
  fields(p.presaleRegistries[0],{totalDeposit:total,totalRefundedQuoteToken:refunded,depositFeeBps:0n,
    totalEscrow:count,presaleSupply:RESERVES.presale,buyerMinimumDepositCap:1n,buyerMaximumDepositCap:ceiling});
  report.before = {total:String(total),refunded:String(refunded)};
  if (action === 'admit') {
    assert.ok(start <= now && now < end);
    const create = await client.createOperator({creator,operator:base});
    const admit = await client.createPermissionedEscrowWithCreator({
      presaleAccount:p,owner:buyer,operator:base,payer:creator,registryIndex,depositCap:bn(deposit),
    });
    const revoke = await sale.Presale.revokeOperator({connection,operator:base,creator},false);
    const ixs = [...create.instructions, ...admit.instructions, ...revoke.instructions];
    assert.ok(ixs.length === 3 && ixs.every(ix => ix.programId.equals(program)));
    return {...report,packets:pack(ixs)};
  }
  const record = decode(input.escrow);
  assert.equal(record.length,200);
  const position = client.program.coder.accounts.decode('escrow',record);
  fields(position,{presale:address,owner:buyer,totalDeposit:total,totalClaimedToken:0n,
    isRemainingQuoteWithdrawn:inspect ? 1 : 0,registryIndex:0,depositMaxCap:deposit,totalDepositFee:0n});
  const args = {owner:buyer,registryIndex};
  if (action === 'deposit' || action === 'withdraw') {
    assert.ok(start <= now && now < end);
    const packets = action === 'deposit' ?
      await sale.createDepositIx({...args,amount:bn(deposit),presaleAccount:p,presaleAddress:address,
        presaleProgram:client.program,transferHookAccountInfo:{slices:[],extraAccountMetas:[]}}) :
      (await client.withdraw({...args,amount:bn(partial)})).instructions;
    return {...report,packets:pack(packets)};
  }
  assert.ok(now >= end);
  return {...report,packets:inspect ? [] :
    pack((await client.withdrawRemainingQuote(args)).instructions)};
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2);
  for await (const line of createInterface({input:process.stdin})) {
    try {
      const req = JSON.parse(line);
      console.log(JSON.stringify(await build(req)));
    } catch {
      console.log(JSON.stringify({error:'Invalid or unsupported rehearsal request'}));
    }
  }
}
