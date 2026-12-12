import { transaction } from '../../storage/database.mjs';
import { canonicalJson } from '../../security/canonical.mjs';
import { digest, id, requireInput as check } from '../access/validation.mjs';
import { RewardBook, encodeEvent, decodeEvent } from './book.mjs';

const scope='10x.rewards.v1';
export const startHead = (founder=null) => digest([scope,founder===null?null:id(founder)]);
const json = value=>JSON.parse(JSON.stringify(value,(_,v)=>typeof v==='bigint'?String(v):v));
const nextHead = (head,seq,receipt) => digest([scope,head,seq,json(receipt)]);

function schema(db) {
  const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all();
  check(tables.every(t=>t.name==='studio_rewards'),'Use an isolated reward journal');
  db.exec(`CREATE TABLE IF NOT EXISTS studio_rewards (
    seq INTEGER PRIMARY KEY CHECK (seq>0), event_id TEXT UNIQUE NOT NULL,
    request TEXT NOT NULL, head TEXT NOT NULL UNIQUE
  ) STRICT;`);
}

function recover(db, founder, expectedHead) {
  let head=startHead(founder), count=0;
  const book=new RewardBook({founder});
  for(const row of db.prepare('SELECT * FROM studio_rewards ORDER BY seq').iterate()) {
    const event=decodeEvent(JSON.parse(row.request));
    check(row.seq===++count && event.eventId===row.event_id && canonicalJson(encodeEvent(event))===row.request,
      'Invalid journal sequence or encoding');
    const receipt=book.apply(event);
    head=nextHead(head,count,receipt);
    check(row.head===head,'Journal receipt mismatch');
  }
  check(head===expectedHead,'Journal head does not match independent checkpoint');
  return {head,count,book};
}

// Dedicated local database and externally retained head. Never route raw
// observation JSON through the public app. The caller owns the SQLite handle.
export function openJournal(db,{founder=null,expectedHead=startHead(founder)}={}) {
  check(!db.isTransaction,'Cannot nest reward journal');
  const state=transaction(db,()=>{schema(db);return recover(db,founder,expectedHead);});
  const tip=db.prepare('SELECT seq,head FROM studio_rewards ORDER BY seq DESC LIMIT 1');
  const previous=db.prepare('SELECT request FROM studio_rewards WHERE event_id=?');
  const insert=db.prepare('INSERT INTO studio_rewards VALUES(?,?,?,?)');
  let healthy=true;
  function current() {
    check(healthy,'Reopen the journal after an interrupted write');
    const row=tip.get();
    check((row?.seq??0)===state.count && (row?.head??startHead(founder))===state.head,
      'Stale projection, reopen with the reviewed checkpoint');
  }
  function checkpoint() {
    current();
    return Object.freeze({head:state.head,count:state.count});
  }
  return Object.freeze({
    checkpoint,
    card(assetId) {current();return state.book.card(assetId);},
    get latestIndex() {current();return state.book.latestIndex;},
    cardBalance(...args) {current();return state.book.cardBalance(...args);},
    stakeBalance(...args) {current();return state.book.stakeBalance(...args);},
    audit(...args) {current();return state.book.audit(...args);},
    append(events) {
      check(!db.isTransaction,'Cannot nest reward writes');
      check(Array.isArray(events)&&events.length>0&&events.length<=1000,'Invalid batch size');
      const inputs=events.map(e=>canonicalJson(encodeEvent(e)));
      check(inputs.every(v=>Buffer.byteLength(v)<=16384),'Event too large');
      let dirty=false;
      try {
        return transaction(db,()=>{
          current();
          const receipts=[];
          for(const request of inputs) {
            const event=decodeEvent(JSON.parse(request));
            const prior=previous.get(event.eventId);
            check(!prior||prior.request===request,'Conflicting observation');
            dirty ||= !prior;
            const receipt=state.book.apply(event);
            if (!prior) {
              state.head=nextHead(state.head,++state.count,receipt);
              insert.run(state.count,event.eventId,request,state.head);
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
