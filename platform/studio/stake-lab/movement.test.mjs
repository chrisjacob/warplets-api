import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {decode58,encode58} from '../../server/base58.mjs';
import {tokenProgram,verifyRecipientPaidTransfer,verifyTransfer} from './movement.mjs';

// Ephemeral synthetic signer, no imported key or network. Layout chosen
// independently of the verifier so signed counterexamples test its policy.
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const authority=encode58(publicKey.export({format:'der',type:'spki'}).subarray(-32));
const address=n=>encode58(Buffer.alloc(32,n));
const source=address(1),destination=address(2),mint=address(3),recipient=address(4);
const amount=(1n<<55n)+23n; // Intentionally outside exact JS Number precision.
const keys=[authority,source,destination,mint,tokenProgram];
const word=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(n);return b;};
const checked=Buffer.concat([Buffer.of(12),word(amount),Buffer.of(9)]);
const standard={program:4,accounts:[1,3,2,0],data:checked};

function wire({header=[1,0,2],addresses=keys,instructions=[standard],hash=6,v0=false,signers=[privateKey]}={}) {
  const message=Buffer.concat([
    Buffer.from([...(v0?[128]:[]),...header,addresses.length]),
    ...addresses.map(a=>decode58(a,32)),Buffer.alloc(32,hash),Buffer.of(instructions.length),
    ...instructions.flatMap(({program,accounts,data})=>[Buffer.from([program,accounts.length,...accounts,data.length]),data]),
    ...(v0?[Buffer.of(0)]:[]),
  ]);
  const signatures=signers.map(key=>sign(null,message,key));
  return {signature:encode58(signatures[0]),
    transaction:Buffer.concat([Buffer.of(signatures.length),...signatures,message]).toString('base64')};
}

function fixture(owner=recipient) {
  const plan={mint,authority,source,destination,recipient:owner,amount};
  function cut(moved) {
    const snapshot=(address,bytes)=>({address,program:tokenProgram,data:bytes.toString('base64')});
    const token=(address,wallet,balance)=>{
      const data=Buffer.alloc(165);
      data.set(decode58(mint,32));
      data.set(decode58(wallet,32),32);
      data.writeBigUInt64LE(balance,64);
      data[108]=1;
      return snapshot(address,data);
    };
    const supply=Buffer.alloc(82);
    supply[4]=17; // Inactive original authority bytes can remain after revocation.
    supply.writeBigUInt64LE(amount+100n,36);
    supply[44]=9;
    supply[45]=1;
    return {mint:snapshot(mint,supply),source:token(source,authority,amount+10n-moved),
      destination:token(destination,owner,5n+moved)};
  }
  const {signature,transaction}=wire();
  return {plan,signature,observation:{transaction,before:cut(0n),after:cut(amount)}};
}

function edit(encoded,fn) {
  const raw=Buffer.from(encoded,'base64');
  fn(raw);
  return raw.toString('base64');
}

test('exact signed transfer, reordered account table and same-owner distinct accounts all reconcile',()=>{
  const {plan,observation,signature}=fixture();
  const original=structuredClone(observation);
  assert.equal(verifyTransfer(plan,observation),signature);
  assert.equal(verifyTransfer(plan,observation),signature);
  assert.deepEqual(observation,original);
  const reordered=wire({addresses:[authority,destination,source,tokenProgram,mint],
    instructions:[{...standard,program:3,accounts:[2,4,1,0]}]});
  assert.equal(verifyTransfer(plan,{...observation,transaction:reordered.transaction}),reordered.signature);
  assert.notEqual(signature,reordered.signature);
  const self=fixture(authority);
  assert.equal(verifyTransfer(self.plan,self.observation),self.signature);
  const fresh=wire({hash:7});
  assert.notEqual(fresh.signature,signature);
  assert.equal(verifyTransfer(plan,{...observation,transaction:fresh.transaction}),fresh.signature);
});

test('re-signed changes to fee payer, signers, accounts, program or instructions are rejected',()=>{
  const {plan,observation}=fixture();
  const ix=patch=>({instructions:[{...standard,...patch}]});
  for(const patch of [
    {header:[2,0,2]},{header:[1,0,1]},{header:[1,0,3]},{header:[1,1,2]},
    {addresses:[recipient,...keys.slice(1)]},{addresses:[...keys,address(7)]},
    {addresses:[authority,source,source,mint,tokenProgram]},
    {addresses:[...keys.slice(0,-1),address(8)]},{v0:true},
    {instructions:[standard,standard]},ix({program:3}),ix({accounts:[2,3,1,0]}),
    ix({accounts:[1,3,1,0]}),ix({accounts:[1,3,2,0,0]}),ix({accounts:[1,3,2,4]}),
    ix({data:Buffer.concat([Buffer.of(3),word(amount)])}),
    ix({data:Buffer.concat([Buffer.of(12),word(amount),Buffer.of(8)])}),
    ix({data:Buffer.concat([Buffer.of(12),word(amount+1n),Buffer.of(9)])}),
    ix({data:Buffer.concat([checked,Buffer.of(0)])}),
  ]) assert.throws(()=>verifyTransfer(plan,{...observation,transaction:wire(patch).transaction}));
});

test('canonical encodings, strict signatures, exact plans and account identities are required',()=>{
  const {plan,observation}=fixture();
  const tx=observation.transaction;
  for(const transaction of [null,tx+'\n',tx+'AAAA',tx.slice(4),tx.slice(0,-4),
    ...[0,1,64,65,84,239,278].map(i=>edit(tx,b=>{b[i]^=1;})),
    edit(tx,b=>b.fill(0,1,65)),edit(tx,b=>b.fill(255,33,65))]) {
    assert.throws(()=>verifyTransfer(plan,{...observation,transaction}));
  }
  for(const amount of [0n,-1n,1n<<64n,Number(plan.amount),String(plan.amount),plan.amount+1n]) {
    assert.throws(()=>verifyTransfer({...plan,amount},observation));
  }
  for(const patch of [{mint:address(7)},{recipient:address(8)},{source:destination},{destination:source},
    {authority:recipient},{recipient:mint},{recipient:null},{recipient:'bad'},
    {mint:'So11111111111111111111111111111111111111112'},{unexpected:true}]) {
    assert.throws(()=>verifyTransfer({...plan,...patch},observation));
  }
  assert.throws(()=>verifyTransfer(plan,{...observation,slot:1}),/fields/);
  assert.throws(()=>verifyTransfer(plan,{...observation,after:{...observation.after,error:null}}),/fields/);
});

test('both token accounts and mint must be initialized, unencumbered and owned by the expected program',()=>{
  const {plan,observation}=fixture();
  for(const role of ['mint','source','destination']) {
    for(const key of ['before','after']) {
      for(const patch of [{address:address(7)},{program:address(8)},{extra:true},
        {data:observation[key][role].data+' '},{data:'AA=='},{data:null}]) {
        const copy=structuredClone(observation);
        Object.assign(copy[key][role],patch);
        assert.throws(()=>verifyTransfer(plan,copy));
      }
      const changed=structuredClone(observation);
      const row=changed[key][role];
      row.data=edit(row.data,b=>{b[role==='mint'?4:76]^=1;});
      assert.throws(()=>verifyTransfer(plan,changed),/non-balance/);
    }
    // An unsupported state is invalid even if it appears unchanged on both sides.
    const offsets=role==='mint'?[0,44,45,46]:[0,32,72,108,109,121,129];
    for(const i of offsets) {
      const copy=structuredClone(observation);
      for(const snapshot of [copy.before,copy.after]) {
        const row=snapshot[role];
        row.data=edit(row.data,b=>{b[i]^=1;});
      }
      assert.throws(()=>verifyTransfer(plan,copy),role+' byte '+i);
    }
  }
});

test('mint supply and both exact account deltas are independent of packet validity',()=>{
  const {plan,observation}=fixture();
  for(const role of ['mint','source','destination']) {
    for(const key of ['before','after']) {
      const copy=structuredClone(observation);
      const row=copy[key][role];
      row.data=edit(row.data,b=>{b[role==='mint'?36:64]^=1;});
      assert.throws(()=>verifyTransfer(plan,copy),role==='mint'?/supply/:/delta/);
    }
  }
  assert.throws(()=>verifyTransfer(plan,{...observation,after:observation.before}),/delta/);
  for(const snapshot of [observation.before,observation.after])
    snapshot.mint.data=edit(snapshot.mint.data,b=>b.writeBigUInt64LE(amount,36));
  assert.throws(()=>verifyTransfer(plan,observation),/exceed mint supply/);
});

test('recipient-signed withdrawal requires the exact payer and separate read-only vault signer',()=>{
  const user=generateKeyPairSync('ed25519');
  const address=encode58(user.publicKey.export({format:'der',type:'spki'}).subarray(-32));
  const {plan,observation,signature:unilateral}=fixture(address);
  const config={header:[2,1,2],addresses:[address,...keys],signers:[user.privateKey,privateKey],
    instructions:[{program:5,accounts:[2,4,3,1],data:checked}]};
  const {signature,transaction}=wire(config);
  const record={...observation,transaction};
  assert.equal(verifyRecipientPaidTransfer(plan,record),signature);
  assert.throws(()=>verifyTransfer(plan,record),/signature count/);
  // A correctly signed, normal owner transfer is insufficient evidence of beneficiary consent.
  assert.equal(verifyTransfer(plan,observation),unilateral);
  assert.throws(()=>verifyRecipientPaidTransfer(plan,observation),/signature count/);
  assert.throws(()=>verifyRecipientPaidTransfer({...plan,recipient:authority},record),/must differ/);
  for (const index of [1,65]) {
    const damaged=edit(transaction,b=>{b[index]^=1;});
    assert.throws(()=>verifyRecipientPaidTransfer(plan,{...observation,transaction:damaged}),/signature/);
  }
  for (const change of [
    {signers:[privateKey,user.privateKey]},{signers:[privateKey,privateKey]},
    {signers:[user.privateKey,user.privateKey]},{header:[2,0,2]},
    {addresses:[authority,address,...keys.slice(1)]},
    {instructions:[...config.instructions,...config.instructions]},
    {instructions:[{...config.instructions[0],accounts:[2,4,3,0]}]},
    {instructions:[{...config.instructions[0],data:Buffer.concat([Buffer.of(12),word(amount+1n),Buffer.of(9)])}]},
    {v0:true},
  ]) {
    const wrong=wire({...config,...change});
    assert.throws(()=>verifyRecipientPaidTransfer(plan,{...observation,transaction:wrong.transaction}));
  }
});
