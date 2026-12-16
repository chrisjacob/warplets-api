import {readFile,stat} from 'node:fs/promises';

// Only files named with the build hash can be reused across local rebuilds.
// The caller has already matched the public route. Keep every read of the
// HTML shell, including aliases, independent of all cached variants.
export const versionedAsset=path=>/^\/assets\/[A-Za-z0-9_-]{1,160}-[A-Za-z0-9_-]{8}\.(?:js|css|webp|ttf|svg)$/.test(path);

const byteLimit=2*1024*1024,entryLimit=128,concurrentLimit=64;

// One reader per server, no timers or retained requests. Brotli and plain
// files have distinct keys. Share cold reads, then evict least recently used
// entries first. The identity of a filename is trusted only inside this build.
export function createBuildReader(root,{read=readFile,inspect=stat}={}){
  const cache=new Map(),pending=new Map();
  let bytes=0;
  return async function load(url,head=false){
    const relative=url.href.startsWith(root.href)?url.href.slice(root.href.length):'';
    if(!versionedAsset('/'+relative.replace(/\.br$/,'')))return head?inspect(url):read(url);
    const hit=cache.get(relative);
    if(hit){
      cache.delete(relative);
      cache.set(relative,hit);
      return hit;
    }
    const running=pending.get(relative);
    if(running)return running;
    if(head)return inspect(url);
    if(pending.size>=concurrentLimit)return read(url);
    const loading=read(url);
    pending.set(relative,loading);
    try{
      const data=await loading;
      if(data.length>byteLimit)return data;
      while(cache.size>=entryLimit||bytes+data.length>byteLimit){
        const key=cache.keys().next().value;
        bytes-=cache.get(key).length;
        cache.delete(key);
      }
      bytes+=data.length;
      cache.set(relative,data);
      return data;
    }finally{
      pending.delete(relative);
    }
  };
}
