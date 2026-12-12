// Manual disposable Devnet rehearsal. No config, input accounts, stored keys,
// production endpoints, reusable send interface, metadata, recipients or live supply.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { encode58, decode58 } from '../../server/base58.mjs';

const mode = process.argv[2];
assert.ok(process.argv.length===3 && ['--offline','--devnet-once'].includes(mode)
  && process.execArgv.includes('--no-addons'), 'Use --no-addons and select --offline or --devnet-once');
const sdk = createRequire(new URL('../meteora/package.json',import.meta.url));
const { Keypair, Transaction, SystemProgram } = sdk('@solana/web3.js');
const token = sdk('@solana/spl-token');
const programId = token.TOKEN_PROGRAM_ID;
assert.equal(programId.toBase58(),'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const payer = Keypair.generate(), mint = Keypair.generate(), reserve = Keypair.generate();
const owner = payer.publicKey, asset = mint.publicKey, account = reserve.publicKey;
const devnet = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const amount = 1_000_000_000n;
const faucet = 10_000_000;
const note = data => console.log(JSON.stringify({utc:new Date().toISOString(), ...data}));

function packet(blockhash, mintRent, accountRent, negative) {
  assert.ok([mintRent, accountRent].every(n=>Number.isSafeInteger(n) && n>0 && n<4_000_000));
  const tx = new Transaction({feePayer:owner,recentBlockhash:blockhash}).add(
    SystemProgram.createAccount({fromPubkey:owner,newAccountPubkey:asset,lamports:mintRent,space:82,programId}),
    token.createInitializeMint2Instruction(asset,9,owner,null),
    SystemProgram.createAccount({fromPubkey:owner,newAccountPubkey:account,lamports:accountRent,space:165,programId}),
    token.createInitializeAccount3Instruction(account,asset,owner),
    token.createMintToCheckedInstruction(asset,account,owner,amount,9),
    token.createSetAuthorityInstruction(asset,owner,token.AuthorityType.MintTokens,null),
    token.createBurnCheckedInstruction(account,asset,owner,negative?amount+1n:amount,9),
    token.createCloseAccountInstruction(account,owner,owner),
  );
  tx.sign(payer,mint,reserve);
  const raw = tx.serialize();
  assert.ok(raw.length<=1232 && tx.verifySignatures());
  assert.deepEqual(tx.instructions.map(ix=>ix.programId.equals(programId)?ix.data[0]:'create'),
    ['create',20,'create',18,14,6,15,9]);
  const decoded = token.decodeBurnCheckedInstruction(tx.instructions[6]);
  assert.equal(decoded.data.amount,negative?amount+1n:amount);
  assert.ok(decoded.keys.owner.pubkey.equals(owner) && decoded.keys.account.pubkey.equals(account)
    && decoded.keys.mint.pubkey.equals(asset));
  return {encoded:raw.toString('base64'),signature:encode58(tx.signature),bytes:raw.length};
}

function zeroState([mintState,sourceState]) {
  assert.equal(sourceState,null);
  assert.equal(mintState.owner,programId.toBase58());
  assert.equal(mintState.data[1],'base64');
  const bytes=Buffer.from(mintState.data[0],'base64');
  assert.equal(bytes.length,82);
  const state=token.MintLayout.decode(bytes);
  assert.equal(state.isInitialized,true);
  assert.equal(state.supply,0n);
  assert.equal(state.decimals,9);
  assert.equal(state.mintAuthorityOption,0);
  assert.equal(state.freezeAuthorityOption,0);
}

async function rpc(method,params=[]) {
  const response=await fetch('https://api.devnet.solana.com',{
    method:'POST',headers:{'content-type':'application/json'},redirect:'error',
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(15_000),
  });
  if(!response.ok) throw Error(method+' HTTP '+response.status);
  const reply=await response.json();
  assert.equal(reply.id,1);
  if(reply.error) throw Error(method+' RPC '+Number(reply.error.code));
  return reply.result;
}

async function finalSlot(signature) {
  decode58(signature,64);
  for(let i=0;i<12;i++) {
    await wait(1800);
    const state=(await rpc('getSignatureStatuses',[[signature]])).value[0];
    if(!state)continue;
    assert.equal(state.err,null);
    if(state.confirmationStatus==='finalized')return state.slot;
  }
  throw Error('Finality unknown. Check the public signature. Do not resubmit.');
}

async function run() {
  assert.equal(await rpc('getGenesisHash'),devnet);
  const commitment='finalized', encoding='base64';
  const addresses=[asset.toBase58(),account.toBase58()];
  const initial=await rpc('getMultipleAccounts',[[owner.toBase58(),...addresses],{commitment,encoding}]);
  assert.deepEqual(initial.value,[null,null,null]);
  note({genesis:devnet,slot:initial.context.slot,payer:owner.toBase58(),mint:addresses[0],source:addresses[1]});
  const mintRent=await rpc('getMinimumBalanceForRentExemption',[82,{commitment}]);
  const accountRent=await rpc('getMinimumBalanceForRentExemption',[165,{commitment}]);
  const before=await rpc('getLatestBlockhash',[{commitment}]);
  const unfunded=packet(before.value.blockhash,mintRent,accountRent,false);
  const config={sigVerify:true,encoding,commitment,accounts:{encoding,addresses}};
  const rejection=await rpc('simulateTransaction',[unfunded.encoded,config]);
  assert.ok(['AccountNotFound','InvalidAccountForFee'].includes(rejection.value.err),
    'Expected unfunded payer rejection');
  note({slot:rejection.context.slot,unfunded:rejection.value.err,bytes:unfunded.bytes,mintRent,accountRent});
  const drop=await rpc('requestAirdrop',[owner.toBase58(),faucet,{commitment}]);
  note({devnetAirdrop:drop});
  const minContextSlot=await finalSlot(drop);
  const funded=await rpc('getBalance',[owner.toBase58(),{commitment,minContextSlot}]);
  assert.equal(funded.value,faucet);
  const block=await rpc('getLatestBlockhash',[{commitment,minContextSlot}]);
  const bad=packet(block.value.blockhash,mintRent,accountRent,true);
  const negative=await rpc('simulateTransaction',[bad.encoded,{...config,minContextSlot}]);
  assert.deepEqual(negative.value.err,{InstructionError:[6,{Custom:1}]});
  const good=packet(block.value.blockhash,mintRent,accountRent,false);
  const success=await rpc('simulateTransaction',[good.encoded,{...config,minContextSlot}]);
  assert.equal(success.value.err,null);
  zeroState(success.value.accounts);
  assert.equal(await rpc('getGenesisHash'),devnet);
  note({overburn:negative.value.err,simulation:success.context.slot,units:success.value.unitsConsumed,
    attempt:good.signature});
  const submitted=await rpc('sendTransaction',[good.encoded,{encoding,skipPreflight:false,
    preflightCommitment:commitment,maxRetries:0,minContextSlot}]);
  assert.equal(submitted,good.signature);
  const slot=await finalSlot(submitted);
  const after=await rpc('getMultipleAccounts',[addresses,{encoding,commitment,minContextSlot:slot}]);
  zeroState(after.value);
  const receipt=await rpc('getTransaction',[submitted,{encoding,commitment,maxSupportedTransactionVersion:0}]);
  assert.equal(receipt.meta.err,null);
  assert.equal(receipt.transaction[0],good.encoded);
  assert.equal(receipt.slot,slot);
  note({finalized:submitted,slot,accountSlot:after.context.slot,fee:receipt.meta.fee,
    supply:0,authority:null,sourceClosed:true});
}

if(mode==='--offline') {
  const blockhash=Keypair.generate().publicKey.toBase58();
  const good=packet(blockhash,1461600,2039280,false), bad=packet(blockhash,1461600,2039280,true);
  assert.notEqual(good.signature,bad.signature);
  assert.throws(()=>packet(blockhash,1461600,faucet,false));
  note({offline:true,bytes:good.bytes});
} else {
  await run().catch(error=>{note({blocked:error.message});process.exitCode=1;});
}
