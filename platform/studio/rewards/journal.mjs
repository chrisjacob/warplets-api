import { transaction } from '../../storage/database.mjs';
import { canonicalJson } from '../../security/canonical.mjs';
import { digest, id, requireInput as check } from '../access/validation.mjs';
import { RewardBook, encodeEvent, decodeEvent } from './book.mjs';
import { CombinedBook, combinedHead, encodeCombined, decodeCombined } from './combined.mjs';
import {initPages,prepareStorage,writePages,loadRequest} from './pages.mjs';

const scope='10x.rewards.v1';
export const startHead = (founder=null) => digest([scope,founder===null?null:id(founder)]);
const json = value=>JSON.parse(JSON.stringify(value,(_,v)=>typeof v==='bigint'?String(v):v));
const nextHead = (head,seq,receipt) => digest([scope,head,seq,json(receipt)]);

function schema(db) {
  const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all();
  check(tables.every(t=>['studio_rewards','studio_reward_pages'].includes(t.name)),'Use an isolated reward journal');
  db.exec(`CREATE TABLE IF NOT EXISTS studio_rewards (
    seq INTEGER PRIMARY KEY CHECK (seq>0), event_id TEXT UNIQUE NOT NULL,
    request TEXT NOT NULL, head TEXT NOT NULL UNIQUE
  ) STRICT;`);
  initPages(db);
}

function recover(db, founder, expectedHead, {initial,Book,encode,decode}) {
  let head=initial, count=0, pages=0;
  const book=new Book({founder});
  for(const row of db.prepare('SELECT * FROM studio_rewards ORDER BY seq').iterate()) {
    const {input,request,parts}=loadRequest(db,row);
    pages+=parts;
    const event=decode(input);
    check(row.seq===++count && event.eventId===row.event_id && canonicalJson(encode(event))===request,
      'Invalid journal sequence or encoding');
    const receipt=book.apply(event);
    head=nextHead(head,count,receipt);
    check(row.head===head,'Journal receipt mismatch');
  }
  check(db.prepare('SELECT COUNT(*) AS n FROM studio_reward_pages').get().n===pages,'Orphaned cohort pages');
  check(head===expectedHead,'Journal head does not match independent checkpoint');
  return {head,count,book};
}

// Dedicated local database and externally retained head. Never route raw
// observation JSON through the public app. The caller owns the SQLite handle.
export function openJournal(db,{founder=null,expectedHead=startHead(founder)}={}) {
  return bind(db,founder,expectedHead,{initial:startHead(founder),Book:RewardBook,encode:encodeEvent,decode:decodeEvent});
}

export function openCombinedJournal(db,{founder=null,expectedHead=combinedHead(founder)}={}) {
  return bind(db,founder,expectedHead,{initial:combinedHead(founder),Book:CombinedBook,encode:encodeCombined,decode:decodeCombined});
}

function bind(db,founder,expectedHead,codec) {
  const {initial,Book,encode,decode}=codec;
  check(!db.isTransaction,'Cannot nest reward journal');
  const state=transaction(db,()=>{schema(db);return recover(db,founder,expectedHead,codec);});
  const tip=db.prepare('SELECT seq,head FROM studio_rewards ORDER BY seq DESC LIMIT 1');
  const previous=db.prepare('SELECT seq,request FROM studio_rewards WHERE event_id=?');
  const insert=db.prepare('INSERT INTO studio_rewards VALUES(?,?,?,?)');
  let healthy=true;
  function current() {
    check(healthy,'Reopen the journal after an interrupted write');
    const row=tip.get();
    check((row?.seq??0)===state.count && (row?.head??initial)===state.head,
      'Stale projection, reopen with the reviewed checkpoint');
  }
  function checkpoint() {
    current();
    return Object.freeze({head:state.head,count:state.count});
  }
  return Object.freeze({
    checkpoint,
    ...(Book===CombinedBook?{
      jobs(command) {current();return state.book.jobs(command);},
      report(start) {current();return state.book.report(start);},
      explainedReport(start) {current();return state.book.explainedReport(start);},
      rewardVault(...args) {current();return state.book.rewardVault(...args);},
      earnBalance(...args) {current();return state.book.earnBalance(...args);},
    }:{}),
    ownedCards(owner) {current();return state.book.ownedCards(owner);},
    card(assetId) {current();return state.book.card(assetId);},
    get latestIndex() {current();return state.book.latestIndex;},
    cardBalance(...args) {current();return state.book.cardBalance(...args);},
    stakeBalance(...args) {current();return state.book.stakeBalance(...args);},
    audit(...args) {current();return state.book.audit(...args);},
    append(events) {
      check(!db.isTransaction,'Cannot nest reward writes');
      check(Array.isArray(events)&&events.length>0&&events.length<=1000,'Invalid batch size');
      let bytes=0;
      const inputs=events.map(e=>{
        const request=canonicalJson(encode(e));
        const storage=prepareStorage(e,request,events.length===1);
        bytes+=storage.size;
        if (Book===CombinedBook && !storage.bytes) check(bytes<=4_194_304,'Batch too large');
        return storage;
      });
      let dirty=false;
      try {
        return transaction(db,()=>{
          current();
          const receipts=[];
          for(const {request,stored,bytes:pages} of inputs) {
            const event=decode(JSON.parse(request));
            const prior=previous.get(event.eventId);
            check(!prior||(prior.request===stored && (!pages || loadRequest(db,prior).request===request)),'Conflicting observation');
            dirty ||= !prior;
            const receipt=state.book.apply(event);
            if (!prior) {
              state.head=nextHead(state.head,++state.count,receipt);
              insert.run(state.count,event.eventId,stored,state.head);
              if (pages) writePages(db,state.count,pages);
            }
            receipts.push(receipt);
          }
          return {receipts,...checkpoint()};
        });
      } catch (err) {
        // The SQL transaction rolls back any failed batch. Discard any
        // speculative in-memory changes instead of allowing stale reads.
        if (dirty) healthy=false;
        throw err;
      }
    },
  });
}
