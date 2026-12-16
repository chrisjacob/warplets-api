import {lazy,useEffect,useState} from 'react';
import {CommunityProvider,useCommunity,page,query,type Contribution,type Creator} from './community';
import {links} from './community-links';
import {CreatorActions} from './creator-actions';
const Members=lazy(()=>import('./members').then(m=>({default:m.Members})));
import {doc} from './guide';
import './social.css';

const Composer=lazy(()=>import('./composer'));
const current=()=>location.pathname+location.search;
const moment=(t:number)=>new Date(t).toISOString().slice(5,16).replace('T',' · ')+' UTC';
const tone=(key:string)=>[...key].reduce((n,x)=>n+x.charCodeAt(0),0)%5;
function Author({author,at}:{author:Creator;at:number}){
  return <a className="byline" href={links.creator(author.id)}>
    <span aria-hidden="true" className={'monogram tint-'+tone(author.name)}>{author.name.slice(0,2)}</span>
    <span><strong>{author.name}</strong><small>{author.title} · {author.percent}% Trust · {moment(at)}</small></span>
  </a>;
}
function Tags({tags}:{tags:string[]}){
  const {data}=useCommunity();
  return <div className="idea-tags">{tags.map(t=><a key={t} href={links.feed(t)}>#{data.topics[t]?.[1]??t}</a>)}</div>;
}
function Share({post,close}:{post:Contribution;close:()=>void}){
  const {send}=useCommunity();
  const [status,setStatus]=useState('');
  async function copy(caption:boolean){
    const url=links.share(post.id);
    try{
      await navigator.clipboard.writeText((caption?post.text.slice(0,120)+' — '+post.author.name+'\n':'')+url);
      setStatus('Copied');void send({kind:'share',id:post.id});
    }catch{setStatus('Select the link below to copy it.');}
  }
  return <section className="post-tools" aria-label="Share post">
    <strong>Pass the idea on</strong>
    <p>Sharing is optional and adds no points. Check third-party rights before reusing media.</p>
    {post.media.length>0&&!post.source&&!post.credit&&!post.parent&&<div className="idea-row">{post.media.map((id,i)=>
      <a key={id} className="link" href={'/api/studio/community/image/'+id} download={'10x-'+post.id+'-'+(i+1)+'.png'}>Save image {i+1} ↓</a>)}</div>}
    <input aria-label="Share link" value={links.share(post.id)} onFocus={e=>e.currentTarget.select()} readOnly/>
    <div className="idea-row"><button className="option" onClick={()=>copy(false)}>Copy link</button>
      <button className="option" onClick={()=>copy(true)}>Copy with caption</button>
      <button className="text" onClick={close}>Dismiss</button></div><span role="status">{status}</span>
  </section>;
}
function Manage({post,own}:{post:Contribution;own:boolean}){
  const {send,data,busy}=useCommunity();
  const [message,setMessage]=useState('');
  const [reason,setReason]=useState('Rights');
  const [copies,setCopies]=useState(post.copies.join('\n'));
  const [deleting,setDeleting]=useState(false);
  const id=post.id;
  return <details className="post-tools">
    <summary>{own?'Manage post':'Report an issue'}</summary>
    {own?<>{data.now<post.original+900000&&<a className="link" href={links.compose(undefined,undefined,id)}>Edit contribution →</a>}
      <label>Also posted on · one direct link per line
        <textarea rows={2} value={copies} onChange={e=>setCopies(e.target.value)}/></label>
      <p>External copies may identify you. They’re unverified and won’t change your score.</p>
      <div className="idea-row"><button className="option" disabled={busy} onClick={async()=>{
        if(await send({kind:'copies',id,copies:copies.split('\n').map(s=>s.trim()).filter(Boolean)}))setMessage('Copies updated.');
      }}>Save copies</button><button className="text" onClick={()=>setDeleting(!deleting)}>{deleting?'Cancel':'Delete post'}</button></div>
      {deleting&&<><p>Deletion removes your unsettled result. It cannot revoke the CC0 dedication.</p>
        <button className="danger-button" disabled={busy} onClick={async()=>{
          if(await send({kind:'remove',id}))location.assign(links.feed());
        }}>Confirm deletion</button></>}</>:<>
      <p>Flag safety, rights or a factual mistake for review. Subjective scores aren’t appealable.</p>
      <label>Reason<select value={reason} onChange={e=>setReason(e.target.value)}>
        {['Rights','Impersonation','Safety','Factual error','Technical issue'].map(v=><option key={v}>{v}</option>)}
      </select></label>
      <button className="option" disabled={busy} onClick={async()=>{
        if(await send({kind:'report',reason,id}))setMessage('Report saved privately for local review.');
      }}>Save report</button></>}
    <span role="status">{message}</span>
  </details>;
}
function Story({post,detail=false}:{post:Contribution;detail?:boolean}){
  const {data,send,busy}=useCommunity();
  const own=data.me?.id===post.author.id;
  const [share,setShare]=useState(own&&detail&&!post.copies.length&&location.hash==='#share');
  const url=links.post(post.id);
  const respond=links.compose(undefined,post.id);
  const truncated=!detail&&post.excerpt;
  return <article className="idea" aria-label={'Post by '+post.author.name}>
    <div className="author-line" data-creator={post.author.id}><Author author={post.author} at={post.at}/>
      {!own&&<CreatorActions author={post.author}/>}</div>
    {post.parent&&<a className="source-line" href={links.post(post.parent)}>↳ In response to the original post</a>}
    <a className="native" href={url}>{post.article&&<small>Article</small>}
      <span dir="auto">{truncated?post.text+'…':post.text}</span>
      {truncated&&<span className="read-on">Read {post.article?'article':'post'} →</span>}</a>
    {post.media.length>0&&<div className="idea-images">{post.media.map((image,i)=>
      <a key={image} href={url}><img src={'/api/studio/community/image/'+image} loading="lazy" alt={post.alt?.[i]||'Image '+(i+1)+' by '+post.author.name}/></a>)}</div>}
    {post.video&&(post.video.available?<figure className="local-film"><strong>▶ Prerecorded video · YouTube preview</strong>
      <figcaption>Playback is offline. Only the native contribution is scored.</figcaption></figure>:
      <p className="video-held">Video hidden until safety and recorded status are verified.</p>)}
    {post.credit&&<p className="source-line">{post.source&&<a href={post.source} rel="noopener noreferrer nofollow ugc" target="_blank">Source ↗ </a>}
      {post.credit} · Separate rights apply</p>}
    <Tags tags={post.tags}/>
    {post.copies.length>0&&<p className="source-line">Also posted on · Unverified {post.copies.map(x=>
      <a key={x} href={x} target="_blank" rel="noopener noreferrer nofollow ugc">{new URL(x).hostname} ↗ </a>)}</p>}
    <div className="reaction-row">
      {own?<span>♡ {post.likes} Likes</span>:data.me?
        <button id={detail?'like':undefined} aria-pressed={post.liked} disabled={busy} onClick={()=>send({kind:'like',id:post.id,revision:post.revision,active:!post.liked})}>
          {post.liked?'♥ Liked':'♡ Like'} {post.likes}</button>:
        <a href={links.join(url+'#like')}>♡ Like {post.likes}</a>}
      <a href={data.me?respond:links.join(respond)}>↩ Respond {post.replies||''}</a>
      <button aria-expanded={share} onClick={()=>setShare(!share)}>Share ↗</button>
      {own&&<a href={links.score(post.id)}>View score</a>}
      {!detail&&<a href={url}>Open post →</a>}
    </div>
    {share&&<Share post={post} close={()=>setShare(false)}/>}
    {detail&&<><p className="tiny-rights"><a href={doc('/social/cc0/')}>CC0 · Creator’s own work</a> · Revision {post.revision}</p>
      {own&&data.referrals&&<p className="tiny-rights">{data.referrals.shares} shares · {data.referrals.visits} link visits · {data.referrals.joins} new profiles · Local counts only</p>}
      {data.me&&<Manage post={post} own={own}/>}</>}
  </article>;
}
function Orbit(){
  return <svg xmlns="http://www.w3.org/2000/svg" className="orbit-art" viewBox="0 0 340 190" focusable="false" aria-hidden="true">
    <defs>
      <radialGradient id="lunar" cx=".27" cy=".18" r=".8"><stop stopColor="#efffee"/><stop offset=".6" stopColor="#b2c3bc"/><stop offset="1" stopColor="#505969"/></radialGradient>
      <pattern id="pixels" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".85" fill="#080a10"/></pattern>
    </defs>
    <path d="M0 0h340v190H0z" fill="#131827"/>
    {Array.from({length:70},(_,i)=><circle key={i} fill="white" cx={(i*89)%339} cy={(i*i*21+39)%181} r={i%6===0?1:.5}/>)}
    <path d="M2 112Q117 35 326 34" stroke="#a394ff" strokeDasharray="2 6" fill="none"/>
    <circle cx="187" cy="169" r="134" fill="url(#lunar)"/>
    <g fill="#455163" opacity=".45"><ellipse cx="113" cy="87" rx="29" ry="13" transform="rotate(-32 113 87)"/>
      <ellipse cx="246" cy="88" rx="20" ry="11"/><ellipse cx="165" cy="170" rx="49" ry="15"/></g>
    <circle cx="187" cy="169" r="134" fill="url(#pixels)" opacity=".5"/>
    <path d="M-10 188Q153 165 351 52" stroke="#0cff77" strokeWidth="5" fill="none"/>
    <g stroke="#0c1020" strokeLinecap="round" strokeLinejoin="round" transform="translate(170 75) rotate(-21)" strokeWidth="5">
      <path d="m-10 30-35 21-16-14m66-5 26 12-9 23" strokeWidth="12" fill="none"/>
      <path d="m-16 10-27 12-4-23m63 17 19-3 12-18" strokeWidth="10" fill="none"/>
      <rect x="-23" y="-6" width="45" height="44" rx="11" fill="#9666fa"/>
      <rect x="-25" y="-35" width="57" height="38" rx="12" fill="#f7f3ff"/>
      <rect x="-12" y="-27" width="40" height="19" rx="7" fill="#0c1020"/>
      <path d="M0-19v4m16-4v4" stroke="#00ff66"/>
      <path d="M42-15 56 9" stroke="#ff4d4f" strokeWidth="9"/>
    </g>
    <path d="M26 103h52m-39-12h26m-14 24h44" stroke="white" strokeWidth="3"/>
  </svg>;
}
function Prompt({tag}:{tag:string}){
  const {data}=useCommunity();
  const [name,topic,prompt]=data.topics[tag];
  return <aside className="creative-brief"><Orbit/><div>
    <span className="kicker">{topic} · {name}</span><h3>{prompt}</h3>
    <a className="link" href={links.compose(tag)}>Add your take →</a>
    <a className="source-line" href={doc('/social/cc0/')}>Starter prompt · CC0</a>
    <button className="starter-art" onClick={event=>{
      const art=event.currentTarget.closest('.creative-brief')?.querySelector('svg');
      if(!art)return;
      const link=document.createElement('a');
      link.download='lunar-relay-cc0.svg';
      link.href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(art));
      link.click();
    }}>Download CC0 robot art ↓</button>
  </div></aside>;
}
function TopicList(){
  const {data}=useCommunity();
  const [search,setSearch]=useState('');
  const results=Object.entries(data.topics).filter(([key,a])=>(key+' '+a.join(' ')).toLowerCase().includes(search.toLowerCase()));
  return <div className="choose-topic">
    <label>Discover topics<input type="search" placeholder="Search topics or Memes" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    {results.map(([tag,[name,topic]])=><a key={tag} href={links.feed(tag)}><strong>{topic}</strong><span>{name}</span></a>)}
    {!results.length&&<p>Try another topic or <a href={links.feed('10x')}>10X Everything</a>.</p>}
  </div>;
}
function Actions(){
  const {data}=useCommunity();
  return <div className="idea-row social-tools">
    {data.me?<><a href={links.profile}>{data.me.name}</a>
      <a href={links.inbox}>{data.unread?'● ':''}Inbox</a></>:<a href={links.join(current())}>Create profile</a>}
    <a className="action" href={links.compose(query.get('tag')||undefined)}>+ New post</a>
  </div>;
}
function List(){
  const {data}=useCommunity();
  return <>{data.posts.map(p=><Story key={p.id} post={p}/>)}
    {!data.posts.length&&<p className="empty-feed">{page==='post'?'Be first to respond.':query.get('feed')==='following'?
      'Follow a creator to see their work here.':'No posts yet. Start the conversation.'}</p>}
    {data.before&&<a className="option" href={location.pathname+'?'+new URLSearchParams([...query.entries()].filter(([k])=>!['before','after','via'].includes(k)).concat([['before',String(data.before)],['after',data.after!]]))}>{page==='post'?'Older responses':'Older posts'} →</a>}
  </>;
}
function Feed(){
  const {data}=useCommunity();
  const tag=query.get('tag')||undefined;
  const active=query.get('feed')||'you';
  const topic=tag?data.topics[tag]:null;
  return <>
    <div className="social-heading">
      <div><p className="kicker">Community · Local preview</p><h1>{topic?topic[1]:'Social'}<span>.</span></h1></div>
      <Actions/>
    </div>
    {topic&&<div className="topic-context"><a href="/social">All posts</a> / {topic[0]} · Always open to new work</div>}
    <div className="social-grid"><div className="stream">
      <div className="stream-tabs" aria-label="Feed order">
        {['For You','Following','Latest'].map((label,i)=>{
          const mode=['you','following','latest'][i];
          return <a key={mode} aria-current={active===mode?'page':undefined} href={links.feed(tag,mode)}>{label}</a>;
        })}
        <details className="mobile-topics"><summary>Topics</summary><TopicList/></details>
      </div>
      {active==='following'&&!data.me?<a className="option" href={links.join(current())}>Sign in to see who you follow</a>:<List/>}
    </div><div className="side-feed">
      <Prompt tag={tag||'pico'}/><TopicList/>
      {active==='you'&&<p className="small">{data.boost?
        'Verified stake can influence future recommendations. You can withdraw at any time.':
        'Stake weighting is paused. Everyone has the same discovery weight.'}</p>}
      <a className="link" href={doc('/social/discovery/')}>How discovery works ↗</a>
    </div></div>
  </>;
}
function Detail(){
  const {data}=useCommunity();
  const post=data.post;
  return <div className="single-story">
    <div className="social-heading"><a className="link" href="/social">← Social</a><Actions/></div>
    <h1>{post?.article?'Article':'Post'}<span>.</span></h1>
    {post?<>{data.parent&&<blockquote><a href={links.post(data.parent.id)}>{data.parent.author.name} · {data.parent.text.slice(0,180)}</a></blockquote>}
      <Story post={post} detail/>
      <h2>Responses<span>.</span></h2><List/></>:<p>This post is no longer available.</p>}
  </div>;
}
function Surface(){
  const {data}=useCommunity();
  useEffect(()=>{
    const id=location.hash.slice(1);
    if(id==='like')document.getElementById(id)?.focus();
    if(/^follow-[a-z0-9-]+$/.test(id))document.querySelector<HTMLButtonElement>('[data-creator="'+id.slice(7)+'"] .member-follow')?.focus();
  },[data.me?.id]);
  return <div className="community">
    {page==='feed'?<Feed/>:page==='post'?<Detail/>:page==='compose'?<Composer/>:<>
      <Members/>
      {((page==='creator'&&data.creator)||(page==='profile'&&data.me))&&<div className="single-story"><List/></div>}
    </>}
  </div>;
}
export default function Social(){return <CommunityProvider><Surface/></CommunityProvider>;}
function SelectionBody(){
  const {data}=useCommunity();
  return <section className="community selections">
    <div className="social-heading"><div><p className="kicker">Social · Local preview</p>
      <h2>{data.me?'Welcome back, '+data.me.name:'From the community'}<span>.</span></h2></div>
      <a className="link" href="/social">See all posts →</a></div>
    {data.me&&<div className="idea-row personal-action"><strong>{data.me.streak} day streak · {Math.max(0,data.me.limit-data.me.used)} posts left today</strong>
      <a className="action" href={data.unread?links.inbox:data.me.used<data.me.limit?links.compose():'/earn#score'}>
        {data.unread?'Open inbox':data.me.used<data.me.limit?'New post':'View score'} →</a>
      <a href={links.profile}>My profile</a></div>}
    <div className="selections-grid">{data.posts.map(post=><article key={post.id}>
      <Author author={post.author} at={post.at}/><a className="native" href={links.post(post.id)}>{post.text.slice(0,165)}{post.text.length>165?'…':''}</a>
      <Tags tags={post.tags}/></article>)}</div>
  </section>;
}
export function Selections(){return <CommunityProvider><SelectionBody/></CommunityProvider>;}
