// Local arithmetic review only. Never trust the journal to supply its own tip.
import {createHash} from 'node:crypto';
import {open,lstat} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {transaction} from '../../../storage/database.mjs';
import {check} from '../format.mjs';
import {indexManifest,restore,MAX_CHECKPOINT_BYTES} from './pages.mjs';
import {chunks,readPage,withManifest} from './files.mjs';

const sha=raw=>createHash('sha256').update(raw).digest('hex');
const appId=0x10584350;
const version=1;
const progress=(review,page,pages)=>Object.freeze({page,pages,headSha256:review.pins.headSha256,
  arithmeticComplete:page===pages,executable:false});

async function connect(path,write,run) {
  const file=await lstat(path);
  check(file.isFile() && file.nlink===1,'Expected a private review journal');
  const db=new DatabaseSync(path,{readOnly:!write});
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1500');
    check(db.prepare('PRAGMA application_id').get().application_id===appId &&
      db.prepare('PRAGMA user_version').get().user_version===version,'Unknown review journal');
    if (write) db.exec('PRAGMA synchronous=FULL');
    return await run(db);
  } finally {db.close();}
}

function readTip(db) {
  const row=db.prepare(`SELECT current,previous FROM review WHERE id=1
    AND length(CAST(current AS BLOB))<=?
    AND (previous IS NULL OR length(CAST(previous AS BLOB))<=?)`).get(MAX_CHECKPOINT_BYTES,MAX_CHECKPOINT_BYTES);
  check(row,'Missing or oversized review checkpoint');
  return row;
}

// Create exclusively. A failed initialization never replaces an existing file.
// No wallet table, copies of the full manifest, or historical checkpoints.
export async function beginReview(path,manifest,expected) {
  const {checkpoint,pages,pins}=await withManifest(manifest,file=>indexManifest(chunks(file),expected));
  const {review}=restore(checkpoint,pins.headSha256);
  if (!pages.length) review.finish(checkpoint);
  let handle;
  try { handle=await open(path,'wx',0o600); }
  catch (error) {
    if (error.code!=='EEXIST') throw error;
    // A crash after committing the initial index may lose the first reply.
    // Recompute it independently and only acknowledge the same initial state.
    return connect(path,false,db=>{
      const {current,previous}=readTip(db);
      check(previous===null && current===checkpoint,'Existing review differs or already advanced');
      return progress(review,0,pages.length);
    });
  }
  await handle.close();
  const db=new DatabaseSync(path);
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL');
    transaction(db,()=>{
      db.exec(`PRAGMA application_id=${appId}; PRAGMA user_version=${version};
        CREATE TABLE review(id INTEGER PRIMARY KEY CHECK(id=1), current TEXT NOT NULL, previous TEXT) STRICT;
        CREATE TABLE pages(page INTEGER PRIMARY KEY, offset INTEGER NOT NULL,
          length INTEGER NOT NULL, nextSha256 TEXT NOT NULL) STRICT;`);
      const insert=db.prepare('INSERT INTO pages VALUES(?,?,?,?)');
      for (const {page,offset,length,nextSha256} of pages) insert.run(page,offset,length,nextSha256);
      db.prepare('INSERT INTO review VALUES(1,?,NULL)').run(checkpoint);
    });
    return progress(review,0,pages.length);
  } finally {db.close();}
}

// The target is an absolute count of verified pages. An exact retry after a
// lost acknowledgement must reproduce the current bytes from the prior tip.
export async function advanceReview(path,manifest,head,target) {
  return connect(path,true,async db=>{
    const {current,previous}=readTip(db);
    const retry=typeof head==='string' && sha(current)!==head.toLowerCase();
    const start=retry?previous:current;
    const {review,page,pages,bytes}=restore(start,head);
    check(Number.isSafeInteger(target) && target>page && target<=pages,'Invalid target page');
    const lookup=db.prepare('SELECT * FROM pages WHERE page=? AND length(nextSha256)=64');
    // Don't hold a write lock while doing file I/O or arithmetic.
    const saved=await withManifest(manifest,async(file,size)=>{
      check(size===bytes,'Manifest size changed');
      let raw=start;
      for (let i=page;i<target;i++) {
        const info=lookup.get(i);
        check(info,'Missing review page');
        raw=await review.advance(raw,{...info,bytes:await readPage(file,info)});
      }
      if (target===pages) review.finish(raw); // no terminal tip for an invalid proposal
      return raw;
    });
    if (retry) {
      check(saved===current && readTip(db).current===current,'Stale checkpoint or different retry target');
    } else {
      transaction(db,()=>{
        const update=db.prepare('UPDATE review SET previous=current,current=? WHERE id=1 AND current=?');
        check(update.run(saved,current).changes===1,'Concurrent review progress');
      });
    }
    return progress(review,target,pages);
  });
}

export async function finishReview(path,manifest,head) {
  return connect(path,false,async db=>{
    const {current}=readTip(db);
    const {review,bytes}=restore(current,head);
    const report=review.finish(current);
    // Recheck even earlier ranges so an edited prefix cannot be handed off
    // as the approved file after later pages advanced from a saved tip.
    await withManifest(manifest,async(file,size)=>{
      check(size===bytes,'Manifest size changed');
      const hash=createHash('sha256');
      for await (const chunk of chunks(file)) hash.update(chunk);
      check(hash.digest('hex')===report.manifestSha256,'Final manifest mismatch');
    });
    check(readTip(db).current===current,'Concurrent review progress');
    return report;
  });
}
