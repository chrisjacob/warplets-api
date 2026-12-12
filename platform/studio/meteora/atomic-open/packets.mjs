// Isolated hypothesis only. Round-trip the pinned SDK's exact initializer and
// exact-input swap. Vary starting liquidity, optional activation and minimum out.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cpAmmCoder,SwapMode,ActivationType,getSqrtPriceFromAmountsForCompoundingLiquidity,
  getPoolCreationLiquidityDeltaFromAmountAForCompoundingLiquidity,
  getInitialCompoundingPoolInformation} from '@meteora-ag/cp-amm-sdk';
import BN from 'bn.js';
import {variants} from '../schedule/schedules.mjs';
import {SOL,RESERVES} from '../../economics.mjs';

const {init,swap,start,lock}=JSON.parse(readFileSync(0,'ascii'));
const coder=cpAmmCoder.instruction;
function decoded(value,expected){
  const bytes=Buffer.from(value,'base64');
  const {name,data}=coder.decode(bytes);
  assert.equal(name,expected);
  assert.deepEqual(coder.encode(name,data),bytes);
  return data;
}

const initializer='initialize_customizable_pool';
const fixed=variants(init).find(c=>c.name==='exact-10').initializer;
const order=decoded(swap,'swap2');
assert.equal(order._params.swap_mode,SwapMode.ExactIn);
assert.equal(order._params.amount_0.toString(),String(SOL));
assert.equal(order._params.amount_1.toString(),'1');
function minimum(atoms) {
  order._params.amount_1=new BN(String(atoms));
  const packet=coder.encode('swap2',order).toString('base64');
  const {_params}=decoded(packet,'swap2');
  assert.equal(_params.swap_mode,SwapMode.ExactIn);
  assert.equal(_params.amount_0.toString(),String(SOL));
  assert.equal(_params.amount_1.toString(),String(atoms));
  return packet;
}

function templates(sol) {
  const creation=decoded(fixed,initializer);
  assert.equal(creation.params.activation_type,ActivationType.Timestamp);
  assert.equal(creation.params.activation_point.toNumber(),start);
  assert.equal(creation.params.has_alpha_vault,false);
  const a=new BN(String(RESERVES.liquidity)),b=new BN(String(BigInt(sol)*SOL));
  const sqrt=getSqrtPriceFromAmountsForCompoundingLiquidity(a,b);
  const delta=getPoolCreationLiquidityDeltaFromAmountAForCompoundingLiquidity(a,sqrt);
  const geometry=getInitialCompoundingPoolInformation(sqrt,delta);
  assert.ok(a.eq(geometry.tokenAAmount)&&b.eq(geometry.tokenBAmount));
  creation.params.sqrt_price=sqrt;
  creation.params.liquidity=delta;
  const scheduled=coder.encode(initializer,creation).toString('base64');
  creation.params.activation_point=null;
  const immediate=coder.encode(initializer,creation).toString('base64');
  assert.equal(decoded(immediate,initializer).params.activation_point,null);
  const command='permanent_lock_position',position=decoded(lock,command);
  position.permanent_lock_liquidity=geometry.initialLiquidity;
  const locked=coder.encode(command,position).toString('base64');
  if(sol===120) {
    assert.equal(scheduled,fixed);
    assert.equal(locked,lock);
  }
  const output=RESERVES.liquidity*(SOL/10n)/(BigInt(sol)*SOL+SOL/10n);
  return {fixed:scheduled,immediate,exact:minimum(output),strict:minimum(output+1n),
    locked,liquidity:delta.toString()};
}
console.log(JSON.stringify(Object.fromEntries([40,120,400].map(n=>[n,templates(n)]))));
