// One exact-floor synthetic control with a cooperative creator. The adapter accepts only public inputs.
// No signer, wallet, RPC transport or transaction submission.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {PublicKey, SystemProgram} from '@solana/web3.js';
import * as spl from '@solana/spl-token';
import * as sale from '@meteora-ag/presale';
import * as damm from '@meteora-ag/cp-amm-sdk';
import {build as poolPlan} from '../devnet-pool/adapter.mjs';
import BN from 'bn.js';
import {SUPPLY, RESERVES, DAY} from '../../economics.mjs';

const program = new PublicKey('presSVxnf9UU8jMxhgSMqaRwNiT36qeBdNeTRKjTdbj');
const {NATIVE_MINT:quote, TOKEN_PROGRAM_ID:token, ASSOCIATED_TOKEN_PROGRAM_ID:ataProgram} = spl;
const deposit = 250_000n;
const floor = 10_000_000n, ceiling = 100_000_000n;
const n = x => BigInt(x.toString()), bn = x => new BN(String(x));
const registryIndex = bn(0);
const ata = (mint, owner) => spl.getAssociatedTokenAddressSync(mint, owner);
const pack = ixs => ixs.map(({programId, keys, data}) => ({program:programId, keys, data:data.toString('base64')}));
assert.ok(sale.PRESALE_PROGRAM_ID.equals(program));
assert.deepEqual([SUPPLY,RESERVES.presale],[10n**18n,400_000_000n*10n**9n]);
assert.equal(40n * deposit, floor);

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
  const {action, mintRent, start, duration, now, indices = [], escrows = []} = input;
  const end = start + duration;
  const funding = action === 'deposit' || action === 'sponsored';
  const collecting = action === 'claim' || action === 'claimSponsored';
  const opened = collecting || action === 'inspect';
  const roster = action === 'open' || action === 'inspect';
  assert.ok(['setup','admit','open','inspect'].includes(action) || funding || collecting);
  const roles = ['creator','base','mint','nft'];
  const expected = [...roles, 'buyers','action','mintRent','start','duration'];
  if (action !== 'setup') expected.push('state','now','indices','escrows');
  assert.deepEqual(Object.keys(input).sort(), expected.sort());
  assert.ok(Number.isSafeInteger(start) && start >= 1_700_000_000 && start <= 4_000_000_000);
  assert.ok([780,900].includes(duration));
  assert.ok(typeof mintRent === 'string' && /^[1-9]\d{0,6}$/.test(mintRent) && Number(mintRent) <= 2_000_000);
  assert.ok(Array.isArray(input.buyers) && input.buyers.length === 40);
  const names = [...roles.map(name => input[name]), ...input.buyers];
  assert.equal(new Set(names).size,44);
  const [creator, base, mint, nft, ...buyers] = names.map(text => {
    const key = new PublicKey(text);
    assert.equal(key.toBase58(),text);
    assert.ok(PublicKey.isOnCurve(key.toBytes()));
    assert.ok(![quote,token,program,SystemProgram.programId,ataProgram,spl.TOKEN_2022_PROGRAM_ID]
      .some(x => x.equals(key)));
    return key;
  });
  const address = sale.derivePresale(mint, quote, base, program);
  const baseVault = sale.derivePresaleVault(address, program);
  const quoteVault = sale.deriveQuoteTokenVault(address, program);
  const creatorBase = ata(mint, creator);
  const pool = damm.deriveCustomizablePoolAddress(mint,quote);
  const addresses = {address,baseVault,quoteVault,creatorBase,creatorQuote:ata(quote,creator),
    operator:sale.deriveOperator(creator,base,program),authority:sale.derivePresaleAuthority(program),
    pool,position:damm.derivePositionAddress(nft),positionNftAccount:damm.derivePositionNftAccount(nft),
    tokenAVault:damm.deriveTokenVaultAddress(mint,pool),tokenBVault:damm.deriveTokenVaultAddress(quote,pool),
    poolAuthority:damm.derivePoolAuthority()};
  const rows = buyers.map(owner => ({
    escrow:sale.deriveEscrow(address,owner,registryIndex,program),quote:ata(quote,owner),base:ata(mint,owner),
  }));
  const report = {action,program,addresses,rows,start,end,deposit:String(deposit),minimum:String(floor),maximum:String(ceiling)};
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
  assert.ok(Array.isArray(indices) && Array.isArray(escrows));
  assert.ok(indices.every((i,j) => Number.isInteger(i) && i >= 0 && i < 40 && (!j || i > indices[j - 1])));
  const selected = roster ? buyers.map((_,i) => i) : indices;
  if (roster) assert.equal(indices.length,0);
  else assert.ok(indices.length >= 1 && indices.length <= (funding ? 3 : collecting ? 1 : 5));
  assert.equal(escrows.length,action === 'admit' ? 0 : selected.length);
  const total = n(p.totalDeposit), count = n(p.totalEscrow), claimed = n(p.totalClaimedToken);
  assert.ok(total <= floor && total % deposit === 0n && count <= 40n);
  if (!opened) assert.equal(claimed,0n);
  if (action !== 'admit') assert.equal(count,40n);
  if (action === 'admit' || funding) assert.ok(start <= now && now < end);
  else assert.ok(total === floor && now >= end);
  fields(p,{owner:creator,base,baseMint:mint,quoteMint:quote,baseTokenVault:baseVault,quoteTokenVault:quoteVault,
    presaleMode:sale.PresaleMode.Prorata,whitelistMode:sale.WhitelistMode.PermissionWithAuthority,
    presaleMinimumCap:floor,presaleMaximumCap:ceiling,presaleStartTime:BigInt(start),presaleEndTime:BigInt(end),
    presaleSupply:RESERVES.presale,totalPresaleRegistryCount:1,totalDeposit:total,totalDepositFee:0n,
    totalClaimedToken:claimed,totalRefundedQuoteToken:0n,baseTokenProgramFlag:0,quoteTokenProgramFlag:0,
    hasCreatorWithdrawn:opened ? 1 : 0,totalEscrow:count,unsoldTokenAction:sale.UnsoldTokenAction.Refund,
    immediateReleaseBps:0,lockDuration:0n,vestDuration:BigInt(30 * DAY)});
  fields(p.presaleRegistries[0],{totalDeposit:total,totalRefundedQuoteToken:0n,depositFeeBps:0n,
    totalEscrow:count,presaleSupply:RESERVES.presale,buyerMinimumDepositCap:1n,buyerMaximumDepositCap:ceiling});
  report.before = {total:String(total),claimed:String(claimed),count:Number(count)};
  const packets = ixs => ({...report,packets:pack(ixs)});
  if (action === 'admit') {
    assert.ok(total === 0n && count + BigInt(indices.length) <= 40n);
    const ixs = [...(await client.createOperator({creator,operator:base})).instructions];
    for (const i of indices) {
      const tx = await client.createPermissionedEscrowWithCreator({presaleAccount:p,owner:buyers[i],operator:base,
        payer:creator,registryIndex,depositCap:bn(deposit)});
      ixs.push(...tx.instructions);
    }
    const revoke = await sale.Presale.revokeOperator({connection,operator:base,creator},false);
    return packets([...ixs,...revoke.instructions]);
  }
  let received = 0n;
  for (const [j,i] of selected.entries()) {
    const data = decode(escrows[j]);
    assert.equal(data.length,200);
    const e = client.program.coder.accounts.decode('escrow',data);
    fields(e,{presale:address,owner:buyers[i],totalDeposit:funding ? 0n : deposit,
      isRemainingQuoteWithdrawn:0,registryIndex:0,depositMaxCap:deposit,totalDepositFee:0n});
    const amount = n(e.totalClaimedToken);
    assert.ok(amount <= RESERVES.presale/40n);
    if (action !== 'inspect') assert.equal(amount,0n);
    received += amount;
  }
  if (roster) assert.equal(received,claimed);
  if (action === 'inspect') return {...packets([]),claimed:String(claimed)};
  if (funding) {
    assert.ok(total + BigInt(indices.length)*deposit <= floor);
    const ixs = [];
    for (const i of indices) {
      const owner = buyers[i], destination = rows[i].quote;
      const group = await sale.createDepositIx({owner,amount:bn(deposit),registryIndex,presaleAccount:p,
        presaleProgram:client.program,presaleAddress:address,transferHookAccountInfo:{slices:[],extraAccountMetas:[]}});
      assert.equal(group.length,5);
      assert.ok(group[3].programId.equals(program));
      if (action === 'deposit') ixs.push(...group);
      else {
        // Each ATA must be absent before the transaction. Its only input
        // comes from the test sponsor. The buyer signs the deposit and close.
        ixs.push(spl.createAssociatedTokenAccountInstruction(creator,destination,owner,quote),
          SystemProgram.transfer({fromPubkey:creator,toPubkey:destination,lamports:deposit}),
          spl.createSyncNativeInstruction(destination),group[3],
          spl.createCloseAccountInstruction(destination,creator,owner));
      }
    }
    return packets(ixs);
  }
  if (action === 'open') {
    const tx = await client.creatorWithdraw({creator});
    const profile = await poolPlan({action:'setup',creator:input.creator,mint:input.mint,nft:input.nft,
      trader:input.buyers[0],mintRent});
    assert.equal(profile.seed,String(floor));
    assert.equal(profile.open.length,6);
    // Reuse the exact recovered wSOL, dropping the second wrap and sync.
    return {...report,packets:[...pack(tx.instructions),...profile.open.slice(4)]};
  }
  assert.ok(now > end);
  const i = indices[0];
  const tx = await client.claim({owner:buyers[i],registryIndex});
  assert.equal(tx.instructions.length,2);
  const [create,claim] = tx.instructions;
  const sponsored = spl.createAssociatedTokenAccountInstruction(creator,rows[i].base,buyers[i],mint);
  return packets([action === 'claim' ? create : sponsored, claim]);
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2);
  for await (const line of createInterface({input:process.stdin})) {
    try {
      const req = JSON.parse(line);
      // Match the SDK status calculation to the supplied chain Clock snapshot.
      Date.now = () => (req.now ?? req.start - 90) * 1000;
      console.log(JSON.stringify(await build(req)));
    } catch {
      console.log(JSON.stringify({error:'Invalid or unsupported rehearsal request'}));
    }
  }
}
