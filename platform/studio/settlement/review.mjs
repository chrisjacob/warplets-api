import {createReadStream} from 'node:fs';
import {writeFile} from 'node:fs/promises';
import {MAX_ROWS, natural} from './format.mjs';
import {verify} from './verify.mjs';

async function* read(path) {
  yield* createReadStream(path, {highWaterMark:32 * 1024});
}
const [command,input,output,...extra] = process.argv.slice(2);
try {
  if (!input || !output || extra.length || !['fixture','propose','verify'].includes(command)) {
    throw Error('Expected fixture <count> <ledger>, propose <ledger> <result> or verify <result> <ledger-sha256>');
  }
  if (command === 'verify') {
    const result = await verify(read(input),output);
    console.log(JSON.stringify(result, (key,value) => typeof value === 'bigint' ? String(value) : value, 2));
  } else {
    const {propose,fixture} = await import('./propose.mjs');
    const contents = command === 'fixture' ? fixture(Number(natural(input,BigInt(MAX_ROWS)))) : await propose(read(input));
    await writeFile(output, contents, {flag:'wx',mode:0o600});
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
