import {open} from 'node:fs/promises';
import {check,MAX_ROWS} from '../format.mjs';
import {MAX_PAGE_BYTES} from './pages.mjs';

export async function withManifest(path,read) {
  const file=await open(path,'r');
  try {
    const before=await file.stat({bigint:true});
    check(before.isFile() && before.size>0n && before.size<=BigInt((MAX_ROWS+1)*321),
      'Expected a bounded manifest file');
    const result=await read(file,Number(before.size));
    const after=await file.stat({bigint:true});
    check(before.size===after.size && before.mtimeNs===after.mtimeNs && before.ctimeNs===after.ctimeNs,
      'Manifest changed while reading');
    return result;
  } finally {
    await file.close();
  }
}

export async function* chunks(file) {
  const buffer=Buffer.alloc(32768);
  for(let offset=0;;) {
    const {bytesRead}=await file.read(buffer,0,buffer.length,offset);
    if (!bytesRead) return;
    check(offset+bytesRead<=(MAX_ROWS+1)*321,'Manifest too large');
    yield buffer.subarray(0,bytesRead);
    offset+=bytesRead;
  }
}

export async function readPage(file,{offset,length}) {
  check(Number.isSafeInteger(length) && length>0 && length<=MAX_PAGE_BYTES &&
    Number.isSafeInteger(offset) && offset>0 && offset+length<=(MAX_ROWS+1)*321,'Invalid page range');
  const bytes=Buffer.alloc(length);
  for(let read=0;read<length;) {
    const {bytesRead}=await file.read(bytes,read,length-read,offset+read);
    check(bytesRead,'Truncated page');
    read+=bytesRead;
  }
  return bytes;
}
