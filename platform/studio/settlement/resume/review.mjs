// Local operator CLI. Accept a short journal name, never a writable path.
import {mkdir,lstat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {check} from '../format.mjs';
import {advanceReview,beginReview,finishReview} from './journal.mjs';

async function run([action,name,manifest,head,extra,...rest]) {
  check(typeof name==='string' && /^[A-Za-z0-9_-]{1,48}$/.test(name) && manifest && head && !rest.length,
    'Expected action, review name, manifest and independently retained digests');
  const root=new URL('../../../.local/reviews/',import.meta.url);
  const path=fileURLToPath(new URL('review-'+name+'.sqlite',root));
  if (action==='begin') {
    check(extra,'Supply both the ledger and manifest SHA-256');
    await mkdir(root,{recursive:true,mode:0o700});
  }
  check((await lstat(root)).isDirectory(),'Use the dedicated review directory');
  if (action==='begin') return beginReview(path,manifest,{ledgerSha256:head,manifestSha256:extra});
  if (action==='advance' && typeof extra==='string' && /^[1-9][0-9]{0,2}$/.test(extra))
    return advanceReview(path,manifest,head,Number(extra));
  if (action==='finish' && extra===undefined) return finishReview(path,manifest,head);
  throw Error('Use begin, advance to a page count, or finish');
}

try {
  const result=await run(process.argv.slice(2));
  console.log(JSON.stringify(result,(_,v)=>typeof v==='bigint'?String(v):v));
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
