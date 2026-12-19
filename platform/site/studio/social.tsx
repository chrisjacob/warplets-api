import {lazy,useEffect,useState,type ReactNode} from 'react';
import {CommunityProvider,useCommunity,type Contribution,type Creator} from './community';
import {links} from './community-links';
import {navigate} from './navigation';
import {matchesTopic} from './community-topics';
import {useFeed} from './ecosystem';
import {Deferred} from './deferred';
import {CreatorActions} from './creator-actions';
import {doc} from './guide';
import {Avatar} from './avatar';
import {Icon} from './icon';
import descent from './assets/outrun.webp';
import outrun from '../../studio/community/outrun.json';
import './social.css';

const loadComposer=()=>import('./composer');
const loadMembers=()=>import('./members').then(m=>({default:m.Members}));
const Members=lazy(loadMembers);
const Composer=lazy(loadComposer);
export async function preloadSocial(url:URL){
  const part=url.pathname.split('/')[2];
  if(part==='compose')await Promise.all([loadComposer(),loadMembers()]);
  else if(part&&part!=='post')await loadMembers();
}
const SeriesArt=lazy(()=>import('./series-art').then(m=>({default:m.SeriesArt})));
const moment=(t:number)=>new Date(t).toISOString().slice(5,16).replace('T',' · ')+' UTC';
function Author({author,at}:{author:Creator;at:number}){
  return <a className="byline" href={links.creator(author.id)}>
    <Avatar person={author}/>
    <span><strong>{author.name}</strong><small>{author.title} · {author.percent}% Trust · {moment(at)}</small></span>
  </a>;
}
function Tags({tags}:{tags:string[]}){
  const {topics}=useCommunity();
  return <div className="idea-tags">{tags.map(t=>topics.titles[t]?
    <a key={t} href={links.feed(t)}>#{topics.titles[t][1]}</a>:<span key={t}>${t.toUpperCase()}</span>)}</div>;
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
      <a key={id} className="link" href={'/api/studio/community/image/'+id} download={'10x-'+post.id+'-'+(i+1)+'.png'}>Save image {i+1} <Icon name="down"/></a>)}</div>}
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
    {own?<>{data.now<post.original+900000&&<a className="link" href={links.compose(undefined,undefined,id)}>Edit contribution <Icon name="arrow"/></a>}
      <label>Also posted on · one direct link per line
        <textarea rows={2} value={copies} onChange={e=>setCopies(e.target.value)}/></label>
      <p>External copies may identify you. They’re unverified and won’t change your score.</p>
      <div className="idea-row"><button className="option" disabled={busy} onClick={async()=>{
        if(await send({kind:'copies',id,copies:copies.split('\n').map(s=>s.trim()).filter(Boolean)}))setMessage('Copies updated.');
      }}>Save copies</button><button className="text" onClick={()=>setDeleting(!deleting)}>{deleting?'Cancel':'Delete post'}</button></div>
      {deleting&&<><p>Deletion removes your unsettled result. It cannot revoke the CC0 dedication.</p>
        <button className="danger-button" disabled={busy} onClick={async()=>{
          if(await send({kind:'remove',id}))navigate(links.feed());
        }}>Confirm deletion</button></>}</>:<>
      <p>Flag safety, rights or a factual mistake for review. Subjective scores aren’t appealable.</p>
      <label>Reason<select value={reason} onChange={e=>setReason(e.target.value)}>
        {['Rights','Impersonation','Safety','Factual error','Technical issue'].map(v=><option key={v}>{v}</option>)}
      </select></label>
      <button className="option" disabled={busy} onClick={async()=>{
        if(await send({kind:'report',reason,id}))setMessage('Report saved for review.');
      }}>Save report</button></>}
    <span role="status">{message}</span>
  </details>;
}
function Story({post,detail=false}:{post:Contribution;detail?:boolean}){
  const {data,send,busy,url:route}=useCommunity();
  const own=data.me?.id===post.author.id;
  const [share,setShare]=useState(own&&detail&&!post.copies.length&&route.hash==='#share');
  const url=links.post(post.id);
  const respond=links.compose(undefined,post.id);
  const truncated=!detail&&post.excerpt;
  return <article className="idea" aria-label={'Post by '+post.author.name}>
    <div className="author-line" data-creator={post.author.id}><Author author={post.author} at={post.at}/>
      {!own&&<CreatorActions author={post.author}/>}</div>
    {post.parent&&<a className="source-line" href={links.post(post.parent)}><Icon name="thread"/> In response to the original post</a>}
    <a className="native" href={url}>{post.article&&<small>Article</small>}
      <span dir="auto">{truncated?post.text+'…':post.text}</span>
      {truncated&&<span className="read-on">Read {post.article?'article':'post'} <Icon name="arrow"/></span>}</a>
    {post.media.length>0&&<div className="idea-images">{post.media.map((image,i)=>
      <a key={image} href={url}><img src={'/api/studio/community/image/'+image} loading="lazy" alt={post.alt?.[i]||'Image '+(i+1)+' by '+post.author.name}/></a>)}</div>}
    {post.video&&(post.video.available?<figure className="local-film"><strong><Icon name="play"/> YouTube video</strong>
      <figcaption>Playback is unavailable. Only the native contribution is scored.</figcaption></figure>:
      <p className="video-held">Video hidden until safety and recorded status are verified.</p>)}
    {post.credit&&<p className="source-line">{post.source&&<a href={post.source} rel="noopener noreferrer nofollow ugc" target="_blank">Source <Icon name="external"/> </a>}
      {post.credit} · Separate rights apply</p>}
    <Tags tags={post.tags}/>
    {post.copies.length>0&&<p className="source-line">Also posted on · Unverified {post.copies.map(x=>
      <a key={x} href={x} target="_blank" rel="noopener noreferrer nofollow ugc">{new URL(x).hostname} <Icon name="external"/> </a>)}</p>}
    <div className="reaction-row">
      {own?<span><Icon name="heart"/> {post.likes} Likes</span>:data.me?
        <button id={detail?'like':undefined} aria-pressed={post.liked} disabled={busy} onClick={()=>send({kind:'like',id:post.id,revision:post.revision,active:!post.liked})}>
          <Icon name="heart" filled={post.liked}/> {post.liked?'Liked':'Like'} {post.likes}</button>:
        <a href={links.join(url+'#like')}><Icon name="heart"/> Like {post.likes}</a>}
      <a href={respond}><Icon name="reply"/> Respond {post.replies||''}</a>
      <button aria-expanded={share} onClick={()=>setShare(!share)}><Icon name="share"/> Share</button>
      {own&&!detail&&<a href={links.score(post.id)}>View score</a>}
      {!detail&&<a className="open-story" aria-label="Open post" href={url}><span>Open post</span><Icon name="arrow"/></a>}
    </div>
    {detail&&own&&<div className="idea-row score-path"><a className="action" href={links.score(post.id)}>View score <Icon name="arrow"/></a>
      <span>Eligible posts enter Earn automatically.</span></div>}
    {share&&<Share post={post} close={()=>setShare(false)}/>}
    {detail&&<><p className="tiny-rights"><a href={doc('/social/cc0/')}>CC0 · Creator’s own work</a> · Revision {post.revision}</p>
      {own&&data.referrals&&<p className="tiny-rights">{data.referrals.shares} shares · {data.referrals.visits} link visits · {data.referrals.joins} new profiles</p>}
      {data.me&&<Manage post={post} own={own}/>}</>}
  </article>;
}
function Prompt({tag}:{tag:string}){
  const {topics}=useCommunity();
  const {releases}=useFeed();
  const [name,topic,prompt]=topics.titles[tag];
  const featured=tag==='pico';
  const release=topics.monthly&&topics.choices.includes(tag)&&releases.find(r=>r.id===tag);
  return <aside className={'creative-brief'+(featured?' race-brief':'')} aria-label="Creative challenge">
    {featured&&<img className="race-photo" src={descent} width="1536" height="1024"
      loading="lazy" alt="A downhill rider leans into a loose turn with a racing drone in pursuit"/>}
    {release&&<a href={'/memes/'+tag} aria-label={'Explore '+name}>
      <Deferred label="Artwork"><SeriesArt release={release} className="race-photo"/></Deferred>
    </a>}
    <div>
      <span className="kicker">{topic} · {name}</span>
      <h3>{prompt}</h3>
      {featured&&<p>{outrun.brief}</p>}
      {release&&<p>{release.story}</p>}
      <div className="brief-actions">
        <a className="link" href={links.compose(tag)}>Add your take <Icon name="arrow"/></a>
        {featured&&<a className="starter-art" href={descent} download="outrun-the-drone.webp">
          <Icon name="download"/> Get art</a>}
        <a className="source-line" href={doc('/social/cc0/')} aria-label="CC0 reuse terms">CC0</a>
      </div>
    </div>
  </aside>;
}
function TopicList(){
  const {topics}=useCommunity();
  const [search,setSearch]=useState('');
  const [expanded,setExpanded]=useState(false);
  const results=topics.choices.filter(id=>matchesTopic(topics,id,search));
  const limit=topics.monthly&&!expanded?10:results.length;
  return <div className="choose-topic">
    <label>Discover topics<input type="search" placeholder="Search topics or Memes" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    {results.slice(0,limit).map(tag=>{
      const [name,topic]=topics.titles[tag];
      return <a key={tag} href={links.feed(tag)}><strong>{topic}</strong><span>{name}</span></a>;
    })}
    {topics.monthly&&results.length>10&&<button type="button" className="topic-expand" aria-expanded={expanded}
      onClick={()=>setExpanded(!expanded)}>{expanded?'Show fewer topics':'Show all '+results.length+' topics'}</button>}
    {!results.length&&<p>Try another topic or <a href={links.feed('10x')}>10X Everything</a>.</p>}
  </div>;
}
function Actions(){
  const {data,query,url,page}=useCommunity();
  return <div className="idea-row social-tools">
    {data.me?<><a href={links.profile} className="social-person"><Avatar person={data.me}/><bdi>{data.me.name}</bdi></a>
      <a href={links.inbox}><Icon name="inbox"/> Inbox{data.unread&&<span className="inbox-unread" aria-label="Unread messages"/>}</a></>:<a href={links.join(url.pathname+url.search)}>Join or sign in</a>}
    {page!=='post'&&<a className="action" href={links.compose(query.get('tag')||undefined)}><Icon name="plus"/> New post</a>}
  </div>;
}
function List(){
  const {data,page,query,url}=useCommunity();
  return <>{data.posts.map(p=><Story key={p.id} post={p}/>)}
    {!data.posts.length&&<p className="empty-feed">{data.before?'No matches on this page. Try older posts.':page==='post'?'Be first to respond.':
      query.has('before')?<>You’ve reached the end. <a className="text" href={links.feed(query.get('tag')||undefined,query.get('feed')||undefined)}>See recent posts</a></>:
      query.get('feed')==='following'?<>No posts from creators you follow. <a className="text" href={links.feed(query.get('tag')||undefined,'latest')}>Find creators in Latest</a></>:
      page==='feed'?'No posts yet. Choose New post to start the conversation.':'No published posts here yet.'}</p>}
    {data.before&&<a className="option" href={url.pathname+'?'+new URLSearchParams([...query.entries()].filter(([k])=>!['before','after','via'].includes(k)).concat([['before',String(data.before)],['after',data.after!]]))}>{page==='post'?'Older responses':'Older posts'} <Icon name="arrow"/></a>}
  </>;
}
function Feed(){
  const {data,topics,query,url}=useCommunity();
  const requested=query.get('tag')||'';
  const tag=Object.hasOwn(data.topics,requested)||topics.choices.includes(requested)?requested:undefined;
  const active=query.get('feed')||'you';
  const topic=tag?topics.titles[tag]:null;
  const parentTag=tag&&!data.releaseTags&&topics.byId.get(tag)?.tag;
  if(requested&&!tag)return <div className="empty-feed">
    <h1>Social<span>.</span></h1>
    <p>This topic is unavailable.</p>
    <a className="link" href="/social">See all posts <Icon name="arrow"/></a>
  </div>;
  return <>
    <div className="social-heading">
      <div><p className="kicker">Community</p><h1>{topic?topic[1]:'Social'}<span>.</span></h1></div>
      <Actions/>
    </div>
    {topic&&<div className="topic-context"><a href="/social">All posts</a> / {topic[0]} · {parentTag&&parentTag!==tag?
      'Shared feed with #'+topics.titles[parentTag][1]:'Always open to new work'}</div>}
    <div className="social-grid"><div className="stream">
      <div className="stream-tabs" aria-label="Feed order">
        {['For You','Following','Latest'].map((label,i)=>{
          const mode=['you','following','latest'][i];
          return <a key={mode} aria-current={active===mode?'page':undefined} href={links.feed(tag,mode)}>{label}</a>;
        })}
        <details className="mobile-topics"><summary>Topics <Icon name="chevron"/></summary><TopicList/></details>
      </div>
      {active==='following'&&!data.me?<a className="option" href={links.join(url.pathname+url.search)}>Sign in to see who you follow</a>:<List/>}
    </div><div className="side-feed">
      <Prompt tag={tag||'pico'}/><TopicList/>
      {active==='you'&&<p className="small">{data.boost?
        'Verified stake can influence future recommendations. You can withdraw at any time.':
        'Stake weighting is paused. Everyone has the same discovery weight.'}</p>}
      <a className="link" href={doc('/social/discovery/')}>How discovery works <Icon name="external"/></a>
    </div></div>
  </>;
}
function Detail(){
  const {data}=useCommunity();
  const post=data.post;
  return <div className="single-story">
    <div className="social-heading"><a className="link" href="/social" data-return><Icon name="back"/> Social</a><Actions/></div>
    <h1>{post?.article?'Article':'Post'}<span>.</span></h1>
    {post?<>{data.parent&&<blockquote><a href={links.post(data.parent.id)}><Avatar person={data.parent.author}/> {data.parent.author.name} · {data.parent.text.slice(0,180)}</a></blockquote>}
      <Story post={post} detail/>
      <h2>Responses<span>.</span></h2><List/></>:<p>This post is no longer available.</p>}
  </div>;
}
function Surface(){
  const {data,page,url}=useCommunity();
  useEffect(()=>{
    const id=url.hash.slice(1);
    if(id==='like')document.getElementById(id)?.focus();
    if(/^follow-[a-z0-9-]+$/.test(id))document.querySelector<HTMLButtonElement>('[data-creator="'+id.slice(7)+'"] .member-follow')?.focus();
  },[data.me?.id]);
  return <div className="community">
    {page==='feed'?<Feed/>:page==='post'?<Detail/>:page==='compose'&&data.me?<Composer/>:<>
      <Members/>
      {((page==='creator'&&data.creator)||(page==='profile'&&data.me))&&<div className="single-story"><List/></div>}
    </>}
  </div>;
}
export default function Social(){return <CommunityProvider><Surface/></CommunityProvider>;}
function SelectionBody(){
  const {data}=useCommunity();
  return <section className="community selections">
    <div className="social-heading"><div><p className="kicker">Social</p>
      <h2>{data.me?'Welcome back, '+data.me.name:'From the community'}<span>.</span></h2></div>
      <a className="link" href="/social">See all posts <Icon name="arrow"/></a></div>
    {data.me&&<div className="idea-row personal-action"><strong>{data.me.streak} day streak · {Math.max(0,data.me.limit-data.me.used)} posts left today</strong>
      <a className="action" href={data.unread?links.inbox:data.me.used<data.me.limit?links.compose():'/earn#score'}>
        {data.unread?'Open inbox':data.me.used<data.me.limit?'New post':'View score'} <Icon name="arrow"/></a>
      <a href={links.profile}>My profile</a></div>}
    <div className="selections-grid">{data.posts.map(post=><article key={post.id}>
      <Author author={post.author} at={post.at}/><a className="native" href={links.post(post.id)}>{post.text.slice(0,165)}{post.text.length>165?'…':''}</a>
      <Tags tags={post.tags}/></article>)}</div>
  </section>;
}
export function Selections({pending}:{pending?:ReactNode}){
  return <CommunityProvider pending={pending}><SelectionBody/></CommunityProvider>;
}
