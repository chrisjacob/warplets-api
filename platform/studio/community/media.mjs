// The client decodes a bounded still and removes metadata. The server accepts
// only fixed RGB pixels and always authors its own PNG. No input file is served.
import {crc32,deflateSync} from 'node:zlib';
import {insist} from './rules.mjs';
function uint(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;}
function chunk(name,bytes){
  const body=Buffer.concat([Buffer.from(name),bytes]);
  return Buffer.concat([uint(bytes.length),body,uint(crc32(body))]);
}
export function pixelsToPNG(width,height,data){
  insist([width,height].every(n=>Number.isInteger(n)&&n>=1&&n<=512)&&
    typeof data==='string'&&data.length===4*width*height&&/^[a-zA-Z0-9+/]+$/.test(data),'Use a small still image.');
  const rgb=Buffer.from(data,'base64'),stride=width*3,rows=Buffer.alloc(height*(stride+1));
  for(let i=0;i<height;i++)rgb.copy(rows,i*(stride+1)+1,i*stride,(i+1)*stride);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([uint(width),uint(height),Buffer.from([8,2,0,0,0])])),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
