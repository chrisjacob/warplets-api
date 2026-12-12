// Read-only private rehearsal. Exercise a new reviewer at every boundary.
import {open} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {check,MAX_ROWS} from '../format.mjs';
import {indexManifest,PagedReview,PAGE_ROWS} from './pages.mjs';

async function* chunks(file) {
  const buffer=Buffer.alloc(32768);
  for(let offset=0;;) {
    const {bytesRead}=await file.read(buffer,0,buffer.length,offset);
    if (!bytesRead) return;
    yield buffer.subarray(0,bytesRead);
    offset+=bytesRead;
  }
}

async function readPage(file,{offset,length}) {
  const bytes=Buffer.alloc(length);
  for(let read=0;read<length;) {
    const {bytesRead}=await file.read(bytes,read,length-read,offset+read);
    check(bytesRead,'Truncated page');
    read+=bytesRead;
  }
  return bytes;
}

async function run(file,expected) {
  const before=await file.stat();
  check(before.isFile() && before.size<=(MAX_ROWS+1)*321,'Expected a bounded manifest file');
  const start=performance.now();
  const {pages,pins,checkpoint}=await indexManifest(chunks(file),expected);
  const indexed=performance.now();
  let cursor=checkpoint,tip=pins,largestCheckpointBytes=Buffer.byteLength(cursor),largestPageBytes=0;
  for(const page of pages) {
    const review=new PagedReview(tip);
    const bytes=await readPage(file,page);
    cursor=await review.advance(cursor,{...page,bytes});
    tip=review.pins;
    largestPageBytes=Math.max(largestPageBytes,bytes.length);
    largestCheckpointBytes=Math.max(largestCheckpointBytes,Buffer.byteLength(cursor));
  }
  const report=new PagedReview(tip).finish(cursor);
  const end=performance.now();
  const after=await file.stat();
  check(before.size===after.size && before.mtimeMs===after.mtimeMs,'Manifest changed while reading');
  return {report,measurements:{node:process.version,pageRows:PAGE_ROWS,pages:pages.length,
    manifestBytes:before.size,indexBytes:Buffer.byteLength(JSON.stringify(pages)),largestPageBytes,
    largestCheckpointBytes,indexMs:Math.round(indexed-start),reviewMs:Math.round(end-indexed),
    peakRssKiB:process.resourceUsage().maxRSS}};
}

try {
  const [path,ledgerSha256,manifestSha256,...extra]=process.argv.slice(2);
  check(path && ledgerSha256 && manifestSha256 && !extra.length,
    'Expected <manifest> <independent ledger SHA-256> <manifest SHA-256>');
  const file=await open(path,'r');
  try {
    const result=await run(file,{ledgerSha256,manifestSha256});
    console.log(JSON.stringify(result,(_,v)=>typeof v==='bigint'?String(v):v,2));
  } finally {
    await file.close();
  }
} catch(error) {
  console.error(error.message);
  process.exitCode=1;
}
