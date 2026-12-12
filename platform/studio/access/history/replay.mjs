// Private synthetic captures. Reconstruct facts for the existing ranker.
// No wallet discovery, provider calls, signatures or entitlement authority.
import {rankHolders} from '../holders.mjs';
import {digest,fields,id,integer,list,requireInput as check,walletKey} from '../validation.mjs';
import {SUPPLY,TOKEN} from '../../economics.mjs';

const namespace='10x.local.holders.v1';
export const MAX_POSITIONS=20_000;
export const MAX_MOVES=20_000;
const maxPerTransaction=16;
const routes=new Map([['stake',['walletUnits','stakedUnits']],['unstake',['stakedUnits','walletUnits']],
  ['claim',['unvestedUnits','walletUnits']]]);

function units(value) {
  check(typeof value==='string' && /^(0|[1-9][0-9]{0,19})$/.test(value),'Expected canonical atomic units.');
  return BigInt(value);
}

function emit(position,atMs) {
  const {walletUnits,stakedUnits,unvestedUnits,history}=position;
  history.events.push({atMs,walletUnits:String(walletUnits),stakedUnits:String(stakedUnits),
    unvestedUnits:String(unvestedUnits)});
}

// The final registry includes late registrations. Every wallet needs a row
// (even all-zero) in every historical meme from the first possible holding.
function initialize(opening,snapshotMs) {
  const {atMs,registrations,memes}=opening;
  const registry=new Map(),books=new Map(),histories=[];
  list(memes,MAX_POSITIONS);
  list(registrations,MAX_POSITIONS,0);
  check(registrations.length*memes.length<=MAX_POSITIONS,'Too many wallet and meme pairs.');
  if (!registrations.length) check(opening.emptyAttested===true,'Missing empty registry attestation.');
  else check(!Object.hasOwn(opening,'emptyAttested'),'Registry is not empty.');
  for (const row of registrations) {
    fields(row,['wallet','registeredAtMs']);
    const wallet=walletKey(row.wallet);
    check(!registry.has(wallet),'Duplicate registration.');
    registry.set(wallet,integer(row.registeredAtMs,0,snapshotMs));
  }
  for (const token of memes) {
    fields(token,['meme','decimals','balances']);
    const meme=id(token.meme),decimals=integer(token.decimals,0,10);
    check(!books.has(meme) && meme!==opening.launchId,'Duplicate or current meme.');
    const positions=new Map();
    let remaining=(SUPPLY/TOKEN)*10n**BigInt(decimals);
    for (const row of list(token.balances,registry.size,registry.size)) {
      fields(row,['wallet','walletUnits','stakedUnits','unvestedUnits']);
      const {wallet}=row;
      check(registry.has(wallet) && !positions.has(wallet),'Unknown or repeated opening wallet.');
      const history={wallet,meme,decimals,registeredAtMs:registry.get(wallet),throughMs:snapshotMs,
        complete:true,events:[]};
      const position={walletUnits:units(row.walletUnits),stakedUnits:units(row.stakedUnits),
        unvestedUnits:units(row.unvestedUnits),history};
      remaining-=position.walletUnits+position.stakedUnits+position.unvestedUnits;
      check(remaining>=0n,'Opening balances exceed original supply.');
      positions.set(wallet,position);
      emit(position,atMs);
      histories.push(history);
    }
    // Explicit null counterparty represents the aggregate outside the registry.
    // Only tracked owners have stake, vesting and a history in this fixture.
    positions.set(null,{walletUnits:remaining});
    books.set(meme,positions);
  }
  return {books,histories};
}

function move(books,leg,touched) {
  const transfer=leg?.kind==='transfer';
  fields(leg,['meme','kind','units',...(transfer?['from','to']:['wallet'])]);
  const positions=books.get(leg.meme),amount=units(leg.units);
  check(positions && amount>0n,'Unknown meme or empty movement.');
  const from=positions.get(transfer?leg.from:leg.wallet);
  const to=positions.get(transfer?leg.to:leg.wallet);
  check(from && to && (transfer?from!==to:from.history && routes.has(leg.kind)),
    'Invalid holder route.');
  const [debit,credit]=transfer?['walletUnits','walletUnits']:routes.get(leg.kind);
  check(from[debit]>=amount,'Insufficient movement balance.');
  from[debit]-=amount;
  to[credit]+=amount;
  if (from.history) touched.add(from);
  if (to.history) touched.add(to);
}

// Canonical commitments for a separately retained, synthetic source capture.
// Never derive expected pins from a submitted stream at verification time.
export const openingHash=opening=>digest([namespace,'opening',opening]);
export const recordHash=(prior,record)=>digest([namespace,'transaction',prior,record]);
export const cutHash=(prior,cut)=>digest([namespace,'cut',prior,cut]);

export function replayHistory({opening,records,cut},expected) {
  fields(expected,['launchId','slot','snapshotMs','openingSha256','transcriptSha256']);
  const {launchId,slot,snapshotMs,openingSha256,transcriptSha256}=expected;
  id(launchId);
  integer(slot,1);
  integer(snapshotMs,1);
  fields(cut,['slot','snapshotMs','count','finalized','complete']);
  check(cut.slot===slot && cut.snapshotMs===snapshotMs && cut.finalized===true && cut.complete===true,
    'Stale or incomplete finalized cut.');
  const end={...cut};
  integer(end.count,0,MAX_MOVES);
  fields(opening,['launchId','slot','atMs','finalized','fromInception','registrations','memes'],['emptyAttested']);
  check(opening.launchId===launchId && opening.finalized===true && opening.fromInception===true,
    'Require the correct finalized opening and full backfill.');
  const firstSlot=integer(opening.slot,1,slot-1);
  let priorSlot=firstSlot,priorAt=integer(opening.atMs,0,snapshotMs);
  let priorIndex=-1,count=0,movements=0;
  const {books,histories}=initialize(opening,snapshotMs);
  let head=openingHash(opening);
  check(head===openingSha256,'Opening pin mismatch.');
  const seen=new Set();
  for (const record of records) {
    fields(record,['sequence','eventId','slot','txIndex','atMs','finalized','moves']);
    check(record.sequence===++count && count<=end.count,'Missing or out-of-order record.');
    check(record.finalized===true && !seen.has(id(record.eventId)),'Nonfinal or duplicate transaction.');
    seen.add(record.eventId);
    integer(record.slot,priorSlot,slot);
    integer(record.atMs,priorAt,snapshotMs);
    integer(record.txIndex);
    check(record.slot>firstSlot && (record.slot!==priorSlot ||
      (record.txIndex>priorIndex && record.atMs===priorAt)),'Conflicting slot or transaction order.');
    check(record.slot!==slot || record.atMs===snapshotMs,'Inconsistent time at terminal slot.');
    const touched=new Set();
    for (const leg of list(record.moves,maxPerTransaction)) {
      check(++movements<=MAX_MOVES,'Too many holder movements.');
      move(books,leg,touched);
    }
    // Commit the post-transaction balance once. Two distinct transactions
    // sharing one timestamp remain two observations in finalized order.
    for (const position of touched) emit(position,record.atMs);
    head=recordHash(head,record);
    priorSlot=record.slot;
    priorAt=record.atMs;
    priorIndex=record.txIndex;
  }
  check(count===end.count,'Missing terminal records.');
  const evidence=cutHash(head,end);
  check(evidence===transcriptSha256,'Holder transcript pin mismatch.');
  const snapshot={snapshotMs,histories,evidence};
  if (!histories.length) Object.assign(snapshot,{complete:true,emptyAttested:true});
  return {snapshot,ranks:histories.length?rankHolders(histories,snapshotMs):[],executable:false};
}
