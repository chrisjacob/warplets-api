// Only the local RGB8 evidence envelope. Never use this to ingest provider
// media or to assert that pixels are moderated, safe or free of identifying data.
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {sha256Sync} from '../../security/node-crypto.mjs';
import {requireInput as check} from '../access/validation.mjs';

const signature=Buffer.from('89504e470d0a1a0a','hex');
const rgb8=Buffer.from([8,2,0,0,0]); // RGB, no interlace
const packed=rows=>deflateSync(rows,{level:0});
const byteLimit=1_048_576;

function size(width,height) {
  check(Number.isInteger(width) && Number.isInteger(height) &&
    width>0 && height>0 && width<=1024 && height<=1024 && width*height<=262_144,
    'Unsupported image dimensions.');
  const stride=1+3*width;
  return {stride,length:height*stride};
}

function chunk(name,body) {
  const bytes=Buffer.alloc(body.length+12);
  bytes.writeUInt32BE(body.length);
  bytes.write(name,4,'ascii');
  body.copy(bytes,8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4);
  return bytes;
}

// Input is already sanitized, tightly packed synthetic RGB bytes, row-major.
// No files, URLs, arbitrary encoded sources, alpha, metadata or conversions.
export function fixturePng(width,height,pixels) {
  const {stride,length}=size(width,height);
  check(pixels instanceof Uint8Array && pixels.byteLength===length-height,'Expected RGB8 image pixels.');
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height,4);
  rgb8.copy(header,8);
  const rows=Buffer.alloc(length); // One zero filter byte before every scanline.
  for(let y=0;y<height;y++) {
    rows.set(pixels.subarray(y*(stride-1),(y+1)*(stride-1)),y*stride+1);
  }
  const png=Buffer.concat([signature,chunk('IHDR',header),chunk('IDAT',packed(rows)),chunk('IEND',Buffer.alloc(0))]);
  check(png.length<=byteLimit,'Image exceeds capture limit.');
  return png;
}

export function checkedPng(bytes,hash) {
  check(bytes instanceof Uint8Array && bytes.byteLength<=byteLimit,'Missing or oversized image capture.');
  // Hash, inspect and forward the same private copy, including for a typed-array view.
  const data=Buffer.from(bytes);
  check(sha256Sync(data)===hash,'Missing or mismatched image capture.');
  check(data.subarray(0,8).equals(signature),'Unsupported image format.');
  let at=8;
  function read(name,expected) {
    check(at+12<=data.length,'Truncated image chunk.');
    const n=data.readUInt32BE(at);
    check((expected===undefined?n>0:n===expected) && at+12+n<=data.length &&
      data.toString('latin1',at+4,at+8)===name,'Invalid image chunk length or order.');
    const end=at+8+n;
    check(crc32(data.subarray(at+4,end))===data.readUInt32BE(end),'Image checksum mismatch.');
    const body=data.subarray(at+8,end);
    at=end+4;
    return body;
  }
  const header=read('IHDR',13);
  check(header.subarray(8).equals(rgb8),'Unsupported image profile.');
  const {stride,length}=size(header.readUInt32BE(),header.readUInt32BE(4));
  const body=read('IDAT');
  read('IEND',0);
  check(at===data.length,'Trailing image bytes.');
  let rows;
  try { rows=inflateSync(body,{maxOutputLength:length}); }
  catch { throw new TypeError('Invalid or oversized image stream.'); }
  check(rows.length===length,'Image row count mismatch.');
  for(let offset=0;offset<length;offset+=stride) check(rows[offset]===0,'Unsupported image filter.');
  // Inflaters can ignore suffixes. Exact round-trip rejects appended data,
  // multiple compressed streams and alternate encodings of the same pixels.
  check(packed(rows).equals(body),'Noncanonical image stream.');
  return data;
}
