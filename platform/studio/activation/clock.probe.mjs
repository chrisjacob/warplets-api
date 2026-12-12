// Forecast veto in the isolated all-reserve VM. The initializer is decoded
// before signing. Even a matching timestamp cannot issue a release receipt.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {DAMM} from './evidence.mjs';
import {checkVestingClock} from './vesting-clock.mjs';

const damm=createRequire(new URL('../meteora/package.json',import.meta.url))('@meteora-ag/cp-amm-sdk');
const {initializer,plan}=JSON.parse(readFileSync(0,'utf8'));
assert.equal(initializer.program,DAMM);
const coder=damm.cpAmmCoder.instruction;
const bytes=Buffer.from(initializer.data,'base64');
const {name,data}=coder.decode(bytes);
assert.equal(name,'initialize_customizable_pool');
assert.deepEqual(coder.encode(name,data),bytes);
assert.equal(data.params.activation_type,damm.ActivationType.Timestamp);
const scheduledAt=data.params.activation_point.toNumber();
checkVestingClock(plan,scheduledAt);
process.stdout.write(JSON.stringify({scheduledAt,activationObserved:false,executable:false}));
