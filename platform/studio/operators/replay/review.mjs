// Offline only. One finalized order across the reward and presale streams.
// The operator sees reconstructed rows only after checking independent pins.
import {isDeepStrictEqual} from 'node:util';
import {replayHistory} from '../../access/history/replay.mjs';
import {digest,fields,id,integer,list,requireInput as check} from '../../access/validation.mjs';
import {cardWeight} from '../../cards/cards.mjs';
import {compare,requireAmount,requireTime} from '../../economics.mjs';
import {RewardBook,follows} from '../../rewards/book.mjs';
import {RegularRehearsal} from '../regular.mjs';

const schema='10x.regular.replay.v1';
const base=['kind','eventId','at','slot','order'];
const mutation=new Set(['mint','upgrade','transfer']);
const controls=new Set(['cut','deposit','withdraw','close']);
const snapshotId='opening-holders';

// This fixture covers every historical meme and starts with zero wallet
// inventory. Reconcile the two separately captured streams at opening.
function reconcile(book,launched,histories,at) {
  const covered=new Set();
  for (const history of histories) {
    const {meme,wallet,decimals}=history;
    check(launched.has(meme) && decimals===9,'Unexpected historical meme or scale.');
    covered.add(meme);
    const end=history.events.at(-1);
    const {liquid,weight}=book.stakeBalance(meme,wallet,at);
    check(end.walletUnits===String(liquid) && end.stakedUnits===String(weight),
      'Opening wallet or stake mismatch.');
  }
  check(covered.size===launched.size,'Incomplete historical meme coverage.');
}

function inventory(book,assets,launched,at) {
  const rows=[];
  let minted=0;
  for (const meme of launched) minted+=book.collection(meme).minted;
  check(assets.size===minted,'Incomplete Card inventory.');
  for(const asset of [...assets].sort(compare)) {
    const {owner,collectionId,mintedAt,launchedAt,level,launchIndex,version}=book.card(asset);
    check(launched.has(collectionId) && launchedAt!==null && launchedAt<=at && mintedAt<=at,
      'Unreleased Card in regular inventory.');
    rows.push({asset,wallet:owner,collectionId,level,mintedAt,launchedAt,launchIndex,version});
  }
  // Never slice to the admission target. A too-large capture must fail as
  // a whole in the existing whitelist, including inactive upgrade candidates.
  return rows;
}

function project(capture,holderPins) {
  fields(capture,['terms','events','holders']);
  const {terms,events,holders}=capture;
  fields(terms,['saleId','opensAt','observedAt','usdMicrosPerSol']);
  const {saleId,opensAt,observedAt,usdMicrosPerSol}=terms;
  check(holderPins.launchId===id(saleId) && holderPins.snapshotMs===requireTime(opensAt)*1000,
    'Holder evidence for another sale or time.');
  const {snapshot,ranks}=replayHistory(holders,holderPins);
  const book=new RewardBook(),assets=new Set(),launched=new Set(),seen=new Set();
  const commands=[],cuts=[];
  let head=digest([schema,saleId,opensAt,requireTime(observedAt),String(requireAmount(usdMicrosPerSol,true)),holderPins]);
  let cursor=book.cursor,cut=null,closed=false,projectedRows=0;
  for (const event of list(events,20_000)) {
    const {at,slot,order,kind,eventId}=event;
    check(!closed && id(eventId)!==snapshotId && !seen.has(eventId),'Duplicate or post-close event.');
    requireTime(at);
    integer(slot,1);
    integer(order);
    check(follows(event,cursor),'Stale or ambiguous cross-stream order.');
    seen.add(eventId);
    cursor={at,slot,order};
    if (!controls.has(kind)) {
      check(!cut || mutation.has(kind),'Unexpected non-Card event after opening.');
      const receipt=book.apply(event);
      if (kind==='mint') assets.add(receipt.result.assetId);
      if (kind==='launch' && event.successful) launched.add(event.id);
      head=digest([schema,head,receipt.hash]);
      continue;
    }
    const common={eventId,at};
    if (kind==='cut') {
      fields(event,[...base,'complete','finalized']);
      check(event.complete===true && event.finalized===true,'Incomplete or nonfinal ownership cut.');
      if (!cut) {
        check(at===opensAt && slot===holderPins.slot,'Opening cuts disagree.');
        reconcile(book,launched,snapshot.histories,at);
      }
      // Bound the staged evidence retained across cuts, never the selection
      // of assets within a cut. Reject oversized synthetic runs in full.
      projectedRows+=assets.size;
      check(projectedRows<=100_000,'Too many staged inventory rows.');
      const rows=inventory(book,assets,launched,at);
      const evidence=digest([schema,'inventory',head,event,book.cursor,book.latestIndex,rows]);
      cuts.push({eventId,count:rows.length,evidence});
      const cards=rows.map(({asset,wallet,level,mintedAt,launchIndex})=>({asset,wallet,level,mintedAt,launchIndex}));
      const empty=cards.length?{}:{emptyAttested:true};
      commands.push({...common,kind:'observe',slot,evidence,complete:true,cards,...empty});
      if (!cut) {
        const {histories,evidence}=snapshot;
        commands.push({eventId:snapshotId,kind:'snapshot',slot,at,histories,evidence});
      }
      cut={slot,at,source:book.cursor};
      head=digest([schema,head,evidence]);
      continue;
    }
    check(cut,'Missing opening inventory.');
    if (kind!=='withdraw') {
      check(cut.slot===slot && cut.at===at && isDeepStrictEqual(cut.source,book.cursor),
        'Stale ownership cut before deposit or close.');
    }
    if (kind==='close') {
      fields(event,base);
      commands.push({...common,kind,slot});
      closed=true;
      head=digest([schema,head,event]);
    } else {
      fields(event,[...base,'wallet','amount'],kind==='deposit'?['asset']:[]);
      const {wallet,amount}=event;
      const asset=Object.hasOwn(event,'asset')?{asset:event.asset}:{};
      commands.push({...common,kind,wallet,amount,...(kind==='deposit'?{slot,...asset}:{})});
      head=digest([schema,head,{...event,amount:String(requireAmount(amount,true))}]);
    }
  }
  check(closed,'Missing final close.');
  return {commands,ranks,latestIndex:book.latestIndex,pins:{cuts,transcriptSha256:head}};
}

// Local preparation on the original source capture only. No admission state
// is created. Keep its output independently of later submitted events.
export function ownershipPins(capture,holderPins) {
  return project(capture,holderPins).pins;
}

export function replayRegular(capture,expected) {
  fields(expected,['history','ownership']);
  const {commands,ranks,latestIndex,pins}=project(capture,expected.history);
  check(isDeepStrictEqual(pins,expected.ownership),'Ownership or ordered transcript pin mismatch.');
  const operator=new RegularRehearsal({...capture.terms,latestIndex});
  const checkpoints=[];
  try {
    for(const command of commands) {
      operator.observe({...command,saleId:capture.terms.saleId,expectedVersion:operator.version});
      if (command.kind==='observe') {
        const active=command.cards.filter(card=>cardWeight(card,latestIndex,command.at)).length;
        checkpoints.push({eventId:command.eventId,active,total:command.cards.length,
          qualifying:operator.demand().qualifying});
      } else if (command.kind==='deposit' && command.asset) {
        checkpoints.push({eventId:command.eventId,qualifying:operator.demand().qualifying});
      }
    }
    for(const {wallet,rank,scoreQuarters} of ranks) {
      const actual=operator.rank(wallet);
      check(actual?.rank===rank && actual.score===scoreQuarters/4,'Holder rank mismatch.');
    }
    const audit=operator.audit();
    return {latestIndex,holders:ranks.length,checkpoints,demand:operator.demand(),accessDigest:audit.digest,
      transcriptSha256:pins.transcriptSha256,simulation:true,executable:false};
  } finally {
    operator.dispose();
  }
}
