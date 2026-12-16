import {community} from './community/service.mjs';
import {mkdirSync} from 'node:fs';
import {createAnnouncements} from './announcements/announcements.mjs';
import {DatabaseSync} from 'node:sqlite';
import {createHash, randomUUID} from 'node:crypto';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {createBuildReader,versionedAsset} from './assets.mjs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createLocalServer} from '../server/start.mjs';
import {handleAuth, currentSession, consumeQuota} from '../server/auth.mjs';
import {json, failure} from '../server/api.mjs';
import {lookupEligibility, holderLeaderboard, ownHolderRank, initWhitelistReader} from './access/whitelist.mjs';
import {id, integer, walletKey} from './access/validation.mjs';

const routes = new Set(['/','/memes','/cards','/stake','/earn','/eligibility','/social','/social/compose','/social/profile','/social/join','/social/inbox']);
const types = {js:'text/javascript',css:'text/css',webp:'image/webp',ttf:'font/ttf',svg:'image/svg+xml'};
const build = new URL('../site/dist-studio/',import.meta.url);
const accessPath = fileURLToPath(new URL('../.local/studio.sqlite',import.meta.url));
const denied = () => failure(403,'invalid_origin','Use the local studio origin.');
const changed = () => failure(409,'session_changed','Refresh your wallet session.');
const missing = () => failure(404,'not_found','Unavailable in the local studio.');

// A specific coding takes precedence over the wildcard. An invalid weight
// or an explicit zero cannot be turned into consent by a duplicate entry.
function acceptsBrotli(header) {
  const weights=new Map();
  for (const item of (header??'').toLowerCase().split(',')) {
    const [name,...params]=item.trim().split(/\s*;\s*/);
    if (!['br','*','identity'].includes(name)) continue;
    const q=params.length===0?1:params.length===1&&/^q=(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(params[0])
      ?Number(params[0].slice(2)):0;
    weights.set(name,Math.min(weights.get(name)??1,q));
  }
  const br=weights.get('br')??weights.get('*')??0;
  return br>0&&br>=(weights.get('identity')??0);
}

async function serveStatic(request, path, readBuild) {
  const match = /^\/assets\/[A-Za-z0-9_-]+\.(js|css|webp|ttf|svg)$/.exec(path);
  if (!match && !routes.has(path) && !/^\/social\/(post|creator|wallet)\/[a-zA-Z0-9_-]{1,64}$/.test(path) && !/^\/memes\/[a-z0-9-]{1,32}$/.test(path)) return missing();
  if (!['GET','HEAD'].includes(request.method)) return failure(405,'method','Use GET.');
  const url = new URL(match ? path.slice(1) : 'index.html',build);
  const compressible=match&&['js','css','ttf'].includes(match[1]);
  // HEAD negotiates the same representation without reading the entire asset.
  const load=file=>readBuild(file,request.method==='HEAD');
  let asset, encoded=false;
  if (compressible&&acceptsBrotli(request.headers.get('accept-encoding'))) {
    try { asset=await load(new URL(url.href+'.br')); encoded=true; }
    catch { /* An older or partial build can still serve the original. */ }
  }
  try { asset??=await load(url); }
  catch { return match ? missing() : failure(503,'build_required','Build the studio first.'); }
  return new Response(request.method==='HEAD' ? null : asset,{headers:{
    ...(compressible?{'Vary':'Accept-Encoding'}:{}),
    ...(encoded?{'Content-Encoding':'br'}:{}),
    'Content-Length':String(asset.length??asset.size),
    'Content-Type': match ? types[match[1]] : 'text/html; charset=utf-8',
    'Cache-Control': match && versionedAsset(path) ? 'public,max-age=31536000,immutable' : 'no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'X-Content-Type-Options':'nosniff',
  }});
}

// Only the three fixed anonymous walkthroughs are memoized. Reuse the API's
// no-store headers and serialized bytes, never a response stream or request ID.
async function prepareExample(data) {
  const response=json(data);
  const headers=Object.fromEntries(response.headers);
  const bytes=await response.arrayBuffer();
  return ()=>new Response(bytes,{headers:{...headers,'x-request-id':randomUUID()}});
}

async function walkthrough() {
  const [{studioExample},{earnDemo},{reviewExercise}]=await Promise.all([
    import('./example.mjs'), import('./earn/demo.mjs'), import('./earn/qa.mjs'),
  ]);
  return prepareExample({...studioExample(),multiToken:earnDemo(),qa:reviewExercise()});
}

async function archive() {
  const {studioHistory}=await import('./history.mjs');
  const history=studioHistory();
  const {simulation,executable,asOf,launches}=history;
  return {
    history:await prepareExample(history),
    launches:await prepareExample({simulation,executable,asOf,launches}),
  };
}

// Browsers share cookies across ports. Distinct names avoid collisions. Only
// this preview's token is mapped to the shared handler's internal cookie name.
function scopedRequest(request, cookie) {
  const headers = new Headers(request.headers);
  const token = (headers.get('cookie')??'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie));
  headers.delete('cookie');
  if (token) headers.set('cookie','tenx_local_session='+token.slice(cookie.length));
  return new Request(request,{headers});
}

// A non-authenticating revision lets a tab revoke only the sign-in it observed.
// The bearer stays in the HttpOnly cookie, including on an account change.
function profile(db, request, time) {
  const session=currentSession(db,request,time);
  if (!session) return null;
  const revision=createHash('sha256').update('studio-session-v1:').update(request.headers.get('cookie')).digest('hex');
  return {wallet:session.wallet,chain:'solana',expiresAt:session.expires_at,revision};
}

// Mirror the indexed, bounded cleanup in server/application.mjs. No background
// task. Authorization always checks expiry even if a batch leaves rows behind.
export function identityCleanup(db) {
  const limits=db.prepare('DELETE FROM request_limits WHERE bucket IN (SELECT bucket FROM request_limits WHERE resets_at<=? ORDER BY resets_at LIMIT 100)');
  const sessions=db.prepare('DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at<=? ORDER BY expires_at LIMIT 100)');
  const challenges=db.prepare('DELETE FROM auth_challenges WHERE nonce IN (SELECT nonce FROM auth_challenges WHERE expires_at<=? ORDER BY expires_at LIMIT 100)');
  let next=0;
  return time=>{
    if (time<next) return;
    for (const statement of [limits,sessions,challenges]) statement.run(time);
    next=time+60_000;
  };
}

// The operator may display a reviewed regular holder snapshot alongside the
// founding eligibility checker. Neither launch is selectable by the caller.
export function createStudio({communityFile=':memory:',controls={},accessFile=accessPath, launchId='founding', rankingLaunchId=launchId, now=Date.now}={}) {
  id(launchId);
  id(rankingLaunchId);
  const identity = new DatabaseSync(':memory:');
  identity.exec(readFileSync(new URL('../storage/001-identity.sql',import.meta.url),'utf8'));
  const cleanup=identityCleanup(identity);
  let social;
  const announcements=createAnnouncements();
  // One promise per independent simulation, even on concurrent first reads.
  // A failed example stays unavailable until restart without affecting sign-in.
  let demo, history;
  // Even a reused timestamp may describe a different private list when the
  // preview or its read connection restarts. Never expose the launch ID.
  let rankingScope;
  let access;
  // The first CLI import can arrive after the server has started. Only the
  // private CLI writes the file. An absent list is unknown, never a rejection.
  function reader() {
    if (!access && accessFile && statSync(accessFile,{throwIfNoEntry:false})) {
      const db = new DatabaseSync(accessFile,{readOnly:true});
      try {
        if (initWhitelistReader(db)) {
          rankingScope=randomUUID();
          access=db;
        }
        else db.close();
      } catch (err) { db.close(); throw err; }
    }
    return access ?? identity;
  }
  const readBuild=createBuildReader(build);
  async function handler(raw, peer) {
    const url = new URL(raw.url), path = url.pathname;
    const api=path.startsWith('/api/');
    const response=api?await handleApi(raw,peer,url):await serveStatic(raw,path,readBuild);
    // This preview never needs device sensors or the browser payment API.
    response.headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    response.headers.set('Referrer-Policy','no-referrer');
    if(api)response.headers.set('Cache-Control','no-store');
    response.headers.set('Cross-Origin-Resource-Policy','same-origin');
    response.headers.set('X-Frame-Options','DENY');
    return response;
  }
  async function handleApi(raw, peer, url) {
    const path=url.pathname;
    // Browser GETs may omit Origin, including from another loopback port.
    const site=raw.headers.get('sec-fetch-site');
    if ((site!==null && site!=='same-origin' && site!=='none') ||
        (raw.headers.has('origin') && raw.headers.get('origin') !== url.origin)) return denied();
    if (url.search || url.hash) return missing();
    if(path==='/api/studio/community'||/^\/api\/studio\/community\/(home|earn)$/.test(path)||path.startsWith('/api/studio/community/image/')){
      if(raw.method==='POST'){
        const limited=consumeQuota(identity,'community:'+peer,now(),120);
        if(limited)return limited;
      }
      social??=community(communityFile,now,controls);
      return social.http(raw,url);
    }
    // The reviewed announcement is part of the client build. No live sources.
    if (path==='/api/studio/ecosystem' && raw.method==='GET')
      return json({simulation:false,releases:[],pools:[],posts:[]});
    if (path==='/api/studio/example' || path==='/api/studio/history' || path==='/api/studio/launches') {
      if (raw.method!=='GET') return missing();
      try {
        if (path==='/api/studio/example') {
          demo??=walkthrough();
          const respond=await demo;
          return respond();
        }
        history??=archive();
        const responses=await history;
        return path==='/api/studio/history' ? responses.history() : responses.launches();
      } catch {
        return failure(503,'example_unavailable','This local example is unavailable.');
      }
    }
    const cookie='tenx_studio_session_'+(url.port||'80')+'=';
    const request = scopedRequest(raw,cookie);
    const time = now();
    if (path.startsWith('/api/v1/auth/') || path==='/api/v1/me' || path==='/api/v1/me/wallets') cleanup(time);
    const consent=await announcements.handle(identity,request,peer,time);
    if (consent) return consent;
    if (request.method==='POST' && path.startsWith('/api/v1/auth/')) {
      if (request.headers.get('origin')!==url.origin) return denied();
      if (path==='/api/v1/auth/logout') {
        if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
          return failure(415,'json_only','Use JSON.');
        let body;
        try {body=await request.json();} catch {return failure(400,'invalid','Use a session revision.');}
        const current=profile(identity,request,time);
        if (!current || body?.revision!==current.revision) return changed();
      } else if ((path==='/api/v1/auth/verify' || path==='/api/v1/auth/challenges') &&
        currentSession(identity,request,time)) {
        // The UI signs in only from a signed-out state. Another tab won.
        return changed();
      }
    }
    const auth = await handleAuth(identity,request,peer,time);
    if (auth) {
      const set = auth.headers.get('set-cookie');
      if (set) auth.headers.set('set-cookie',set.replace(/^tenx_local_session=/,cookie)
        .replace(/; Path=\/(?=;|$)/,'; Path=/api/'));
      if (auth.ok && (path==='/api/v1/auth/verify' || path==='/api/v1/me')) {
        const owner=set ? new Request(request.url,{headers:{cookie:set.split(';')[0]}}) : request;
        const active=profile(identity,owner,time);
        return active ? json(active,200,set ? {'set-cookie':auth.headers.get('set-cookie')} : {}) : changed();
      }
      return auth;
    }
    if (path==='/api/studio/status' && request.method==='GET')
      return json({launchId,source:'local-preview',executable:false,signing:false,launchDate:null});
    if (!['/api/studio/portfolio','/api/studio/eligibility','/api/studio/holders'].includes(path)) return missing();
    if (request.method !== 'POST') return failure(405,'method','Use POST.');
    if (request.headers.get('origin')!==url.origin) return denied();
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
      return failure(415,'json_only','Use JSON.');
    const limited=consumeQuota(identity,'access:'+peer,time,30);
    if (limited) return limited;
    const invalid = () => failure(400,'invalid','Use a valid Solana wallet or page.');
    let body;
    try {body=await request.json();} catch {return invalid();}
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid();
    const session=currentSession(identity,request,time);
    if (path==='/api/studio/portfolio') {
      // Bind this read to the exact session, even after a second sign-in with
      // the same address. A caller cannot nominate an address for this read.
      if (Object.keys(body).length!==1 || typeof body.revision!=='string') return invalid();
      const owner=profile(identity,request,now());
      if (!owner || body.revision!==owner.revision) return changed();
      try {
        const db=reader();
        if(db!==identity) db.exec('BEGIN');
        try {
          return json({wallet:owner.wallet, revision:owner.revision, asOf:now(), simulation:false,
            eligible:lookupEligibility(db,launchId,owner.wallet).eligible,
            rank:ownHolderRank(db,rankingLaunchId,owner.wallet)?.rank??null,
            // Missing chain evidence is distinct from a verified zero balance.
            balances:null});
        } finally {if(db!==identity) db.exec('ROLLBACK');}
      } catch {
        access?.close();
        access=undefined;
        return failure(503,'unavailable','Local evidence unavailable. Try again.',{'retry-after':'1'});
      }
    }
    let wallet,afterRank,own;
    try {
      if (path.endsWith('/eligibility')) {
        if (Object.keys(body).some(key=>key!=='wallet')) return invalid();
        if (!Object.hasOwn(body,'wallet') && !session) return failure(401,'sign_in','Connect your wallet.');
        wallet=walletKey(Object.hasOwn(body,'wallet') ? body.wallet : session.wallet);
      } else {
        if (Object.keys(body).some(key=>!['afterRank','expectedWallet','expectedSnapshot'].includes(key))) return invalid();
        if (Object.hasOwn(body,'expectedSnapshot') && (typeof body.expectedSnapshot!=='string' ||
          !/^[a-f0-9]{64}$/.test(body.expectedSnapshot))) return invalid();
        afterRank=integer(Object.hasOwn(body,'afterRank') ? body.afterRank : 0);
        own=Object.hasOwn(body,'expectedWallet');
        if (own && (!session || session.wallet!==body.expectedWallet)) return changed();
      }
    } catch { return invalid(); }
    try {
      const db=reader();
      if (wallet) return json(lookupEligibility(db,launchId,wallet));
      // Read the public page, current eligibility version and optional personal
      // rank from one cut, even if the CLI is appending a cohort concurrently.
      if (db!==identity) db.exec('BEGIN');
      try {
        const board=db===identity ? {source:'local-preview',executable:false,snapshotMs:null,items:[]}
          : holderLeaderboard(db,rankingLaunchId,afterRank,51);
        const snapshotKey=board.snapshotMs ?
          createHash('sha256').update(rankingScope+':'+board.snapshotMs).digest('hex') : null;
        if (body.expectedSnapshot && body.expectedSnapshot!==snapshotKey)
          return failure(412,'snapshot_changed','Start the holder ranking again.');
        const eligibilityVersion=db===identity ? 0 : db.prepare(
          'SELECT MAX(version) AS version FROM studio_access_batches WHERE launch_id=?').get(launchId).version??0;
        return json({...board,snapshotKey,eligibilityLaunchId:launchId,eligibilityVersion,
          items:board.items.slice(0,50),hasMore:board.items.length>50,
          own:own && board.snapshotMs ? ownHolderRank(db,rankingLaunchId,session.wallet) : null});
      } finally { if (db!==identity) db.exec('ROLLBACK'); }
    } catch {
      access?.close();
      access=undefined;
      return failure(503,'unavailable','Local evidence unavailable. Try again.',{'retry-after':'1'});
    }
  }
  const server=createLocalServer(handler);
  server.once('close',()=>{identity.close();access?.close();social?.close();});
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port=Number(process.argv[2]??4198);
  if (!Number.isInteger(port)||port<1024||port>65535) throw Error('Invalid local port');
  if (!existsSync(new URL('index.html',build))) throw Error('Run pnpm --dir platform/site build:studio first.');
  // node platform/studio/server.mjs [port] [reviewed regular ranking launch ID]
  mkdirSync(new URL('../.local/',import.meta.url),{recursive:true});
  const communityFile=fileURLToPath(new URL('../.local/community-v2.sqlite',import.meta.url));
  createStudio({rankingLaunchId:process.argv[3],communityFile}).listen(port,'127.0.0.1',()=>console.log('Local preview at http://127.0.0.1:'+port));
}
