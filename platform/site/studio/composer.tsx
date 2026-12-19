import {Icon} from './icon';
import {useLayoutEffect,useRef,useState,type FormEvent} from 'react';
import {links} from './community-links';
import {Avatar} from './avatar';
import {navigate} from './navigation';
import {serviceLabel,useCommunity,type Community} from './community';
import {matchesTopic} from './community-topics';
import config from '../../studio/community-v2.json';
import {doc} from './guide';

const limits=config.publishing;
// Bound declared dimensions before sending the file to the native decoder.
// Accept stills only. Unknown, animated and oversized containers fail closed.
function declared(bytes:Uint8Array,kind:string):number[]{
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const code=(at:number)=>String.fromCharCode(...bytes.subarray(at,at+4));
  if(kind==='image/png'&&bytes.length>=33&&code(12)==='IHDR'){
    for(let p=8;p+12<=bytes.length;p+=view.getUint32(p)+12){
      if(code(p+4)==='acTL')return [];
      if(code(p+4)==='IDAT')return [view.getUint32(16),view.getUint32(20)];
    }
  }else if(kind==='image/webp'&&bytes.length>=31){
    const little=(p:number)=>view.getUint32(p,true)&0xffffff;
    if(code(12)==='VP8X'&&!(bytes[20]&2))return [1+little(24),1+little(27)];
    if(code(12)==='VP8 ')return [view.getUint16(26,true)&16383,view.getUint16(28,true)&16383];
    if(code(12)==='VP8L')return [1+(little(21)&16383),1+(view.getUint32(21,true)>>>14&16383)];
  }else if(kind==='image/jpeg'){
    for(let p=2;p+9<=bytes.length&&bytes[p]===255;){
      if(bytes[p+1]===255){p++;continue;}
      if([192,193,194].includes(bytes[p+1]))return [view.getUint16(p+7),view.getUint16(p+5)];
      const size=view.getUint16(p+2);
      if(size<2||bytes[p+1]===218)break;
      p+=size+2;
    }
  }
  return [];
}
async function prepare(file:File){
  if(file.size>4_000_000||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Choose a PNG, JPEG or WebP under 4 MB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const header=String.fromCharCode(...bytes.subarray(0,12));
  if(!((file.type==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)||
    (file.type==='image/png'&&header.startsWith('\x89PNG\r\n\x1a\n'))||
    (file.type==='image/webp'&&header.startsWith('RIFF')&&header.endsWith('WEBP'))))
    throw Error('This file does not match its image format.');
  const [w,h]=declared(bytes,file.type);
  if(!w||!h||w*h>16_000_000)throw Error('Choose a still image up to 16 megapixels.');
  const image=await createImageBitmap(file);
  try{
    if(image.width*image.height>16_000_000)throw Error('Choose an image under 16 megapixels.');
    const scale=Math.min(1,320/Math.max(image.width,image.height));
    const canvas=document.createElement('canvas');
    const width=canvas.width=Math.max(1,Math.round(scale*image.width));
    const height=canvas.height=Math.max(1,Math.round(scale*image.height));
    const ctx=canvas.getContext('2d',{alpha:false})!;
    ctx.drawImage(image,0,0,width,height);
    const pixels=ctx.getImageData(0,0,width,height).data;
    const rgb=new Uint8Array(width*height*3);
    for(let i=0;i<width*height;i++)rgb.set(pixels.subarray(i*4,i*4+3),i*3);
    const parts=[];
    for(let i=0;i<rgb.length;i+=21000)parts.push(btoa(String.fromCharCode(...rgb.subarray(i,i+21000))));
    return {src:canvas.toDataURL(),width,height,parts};
  }finally{image.close();}
}
type Asset={id:string;src:string;alt:string};

// Only the current tab can revisit an unsent composition. Never persist the
// text, images or session key in browser storage, or restore CC0 consent.
type WorkingCopy={text:string;article:boolean;tags:string[];source:string;credit:string;video:string;copies:string;media:Asset[];missingImage:boolean};
const drafts=new Map<string,WorkingCopy>();
let session:string|null=null;
let expiry:number|undefined;
function forget(){
  drafts.clear();
  session=null;
  window.clearTimeout(expiry);
}
window.addEventListener('studio:community-clear',forget);
function remember(data:Community,key:string,copy:WorkingCopy){
  if(!data.revisionKey||!data.expires||data.expires<=Date.now())return;
  if(session!==data.revisionKey){
    forget();
    session=data.revisionKey;
    expiry=window.setTimeout(forget,data.expires-Date.now());
  }
  drafts.delete(key);
  if(copy.text||copy.media.length||copy.source||copy.credit||copy.video||copy.copies||copy.missingImage)drafts.set(key,copy);
  if(drafts.size>3)drafts.delete(drafts.keys().next().value!);
}
export default function Composer(){
  const {data,query,context}=useCommunity();
  const retry=query.get('retry');
  const [draft]=useState(data.draft);
  if(context.post&&!data.post)return <p>That contribution is unavailable. <a href="/social">Back to Social</a></p>;
  if(retry&&!draft)return <p>This draft is unavailable. <a href={links.profile}>Back to profile</a></p>;
  return <WritePost draft={draft}/>;
}
function WritePost({draft}:{draft?:Community['draft']}){
  const {data,busy,send,topics,query,url}=useCommunity();
  const me=data.me!;
  const edit=draft?.edit||query.get('edit'),parent=draft?.parent||query.get('parent');
  const original=draft||(edit?data.post:undefined);
  const key=url.search+'@'+(original?.revision??data.post?.revision??0);
  const [copy]=useState(()=>session&&session===data.revisionKey?drafts.get(key):undefined);
  const dirty=useRef(!!copy);
  const [text,setText]=useState(copy?.text??original?.text??'');
  const [article,setArticle]=useState(copy?.article??!!original?.article);
  const [tags,setTags]=useState(()=>copy?.tags??original?.tags??(parent?data.post?.tags:undefined)??
    [...new Set(query.getAll('tag').filter(t=>topics.choices.includes(t)||Object.hasOwn(data.topics,t)))].slice(0,limits.tags));
  const [search,setSearch]=useState('');
  const [expanded,setExpanded]=useState(false);
  const options=topics.choices.filter(id=>!tags.includes(id)&&(!topics.monthly||matchesTopic(topics,id,search)));
  const visible=topics.monthly&&!expanded?options.slice(0,8):options;
  const publishTags=data.releaseTags?tags:[...new Set(tags.map(id=>topics.byId.get(id)?.tag??id))];
  const shared=tags.some(id=>!publishTags.includes(id));
  const [source,setSource]=useState(copy?.source??original?.source??'');
  const [credit,setCredit]=useState(copy?.credit??original?.credit??'');
  const [video,setVideo]=useState(copy?.video??(original?.video?'https://youtu.be/'+original.video.id:''));
  const [copies,setCopies]=useState(copy?.copies??original?.copies.join('\n')??'');
  const [cc0,setCc0]=useState(false);
  const [message,setMessage]=useState('');
  const [uncertain,checkProfile]=useState(false);
  const [uploading,setUploading]=useState(false);
  const [missingImage,missing]=useState(!!copy?.missingImage);
  const [media,setMedia]=useState<Asset[]>(copy?.media??(original?.media||[]).map((id,i)=>({id,alt:original?.alt?.[i]||'',src:'/api/studio/community/image/'+id})));
  useLayoutEffect(()=>{
    if(dirty.current)remember(data,key,{text,article,tags,source,credit,video,copies,media,missingImage:uploading||missingImage});
  },[key,text,article,tags,source,credit,video,copies,media,uploading,missingImage]);
  async function upload(files:File[]){
    if(!files.length)return;
    setUploading(true);setMessage('');setCc0(false);
    try{
      if(files.length+media.length>limits.images)throw Error('Choose up to four images.');
      for(const file of files){
        const {width,height,parts,src}=await prepare(file);
        let result:Community|null=null;
        for(const [index,chunk] of parts.entries()){
          result=await send({kind:'pixels',width,height,index,chunk});
          if(!result)throw Error('Image upload interrupted. Please choose it again.');
        }
        if(result?.image){
          if(media.some(x=>x.id===result.image))throw Error('That image is already attached.');
          setMedia(prev=>prev.some(x=>x.id===result.image)?prev:[...prev,{id:result!.image!,src,alt:''}]);
        }else throw Error('Image upload interrupted. Please choose it again.');
      }
      missing(false);
    }catch(e){missing(true);setMessage(e instanceof Error?e.message:'Check the selected image.');}
    finally{setUploading(false);}
  }
  const max=article?limits.article:limits.post;
  const count=Array.from(text).length;
  const choose=(id:string)=>setTags(old=>old.includes(id)?old.filter(t=>t!==id):[...old,id]);
  const suggest=()=>{
    const words=text.toLowerCase();
    const tokens=new Set(words.split(/[^a-z0-9]+/));
    const result=topics.choices.filter(id=>{
      const [name,topic]=topics.titles[id];
      const match=topics.monthly?topic.toLowerCase().split(/[^a-z]+/).some(word=>word.length>=5&&tokens.has(word)):
        words.includes(topic.toLowerCase().slice(0,5));
      return id!=='10x'&&(match||tokens.has(id)||words.includes(name.toLowerCase())||words.includes(topic.toLowerCase())||
        (id==='ring'&&/moon|mars|orbit/.test(words))||(id==='nova'&&/stars?|galaxy/.test(words)));
    });
    setTags(result.length?result.slice(0,limits.tags):['10x']);
  };
  async function submit(event:FormEvent){
    event.preventDefault();
    if(busy||uploading||missingImage)return;
    setMessage('');checkProfile(false);
    const value=await send({kind:'publish',text,tags:publishTags,article,source,video,credit,cc0,parent,edit,
      revision:draft?draft.revision-1:original?.revision,media:media.map(m=>m.id),alt:media.map(m=>m.alt),retry:query.get('retry'),
      copies:copies.split('\n').map(x=>x.trim()).filter(Boolean)});
    if(!value){
      checkProfile(true);setCc0(false);
    }else if(value.action==='approve'&&value.id){
      dirty.current=false;
      drafts.delete(key);
      navigate(links.post(value.id)+(!edit&&!copies.trim()?'#share':''));
    }
    else if(value?.reason)setMessage(serviceLabel(value.reason));
  }
  return <div className="write-post">
    <a className="link" data-return href={parent?links.post(parent):'/social'}><Icon name="back"/> Back to {parent?'post':'Social'}</a>
    <h1>{edit?'Edit post':parent?'Respond':'New post'}<span>.</span></h1>
    <p className="composer-byline"><Avatar person={me}/><span>{me.name} · {me.used} of {me.limit} posts today · Resets at 00:00 UTC</span></p>
    {edit?<p>Edits are open for 15 minutes from first publication. Reassessment replaces your Card snapshot, time and scoring engagement.</p>:
      parent&&data.post?<blockquote><Avatar person={data.post.author}/> {data.post.author.name} · {data.post.text.slice(0,240)}</blockquote>:
      <p>Tell the whole story here. Each eligible post or response enters Earn automatically.</p>}
    <form onSubmit={submit} onChangeCapture={()=>{dirty.current=true;}} onClickCapture={()=>{dirty.current=true;}}>
      <div className="idea-row">
        <button type="button" aria-pressed={!article} onClick={()=>setArticle(false)}>Post</button>
        <button type="button" aria-pressed={article} onClick={()=>setArticle(true)}>Article</button>
        <span className={count>max?'warning':''}>{count} / {max.toLocaleString('en-US')}</span>
      </div>
      <label>Your contribution<textarea required rows={article?12:5} dir="auto" value={text} onChange={e=>setText(e.target.value)}
        placeholder={tags.length?topics.titles[tags[0]]?.[2]:'What future can you imagine?'} /></label>
      <fieldset><legend>Choose 1–3 Memes</legend>
        {topics.monthly&&<input type="search" aria-label="Find a Meme" placeholder="Topic, character or ticker" maxLength={80}
          value={search} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}} onChange={e=>setSearch(e.target.value)}/>}
        <div className="tag-picker">
          {[...tags,...visible].map(id=><button type="button" key={id} title={topics.titles[id]?.[0]}
            aria-pressed={tags.includes(id)} disabled={tags.length===limits.tags&&!tags.includes(id)}
            onClick={()=>choose(id)}>{topics.titles[id]?.[1]??'$'+id.toUpperCase()}</button>)}
        </div>
        {shared&&<p>Publishing to the shared {publishTags.length===1?'topic':'topics'} {publishTags.map(id=>'#'+topics.titles[id][1]).join(', ')}.</p>}
        {topics.monthly&&search&&!options.length&&<p>No more matches. Try another name or ticker.</p>}
        {topics.monthly&&options.length>8&&<button type="button" className="topic-expand" aria-expanded={expanded}
          onClick={()=>setExpanded(!expanded)}>{expanded?'Show fewer topics':'Show all topics'}</button>}
        <button className="link" type="button" onClick={suggest}>Suggest tags</button>
      </fieldset>
      <details open={!!media.length||missingImage||!!source||!!video||!!credit}>
        <summary>Images, video and sources</summary>
        <label>Up to four images<input type="file" multiple disabled={uploading||busy}
          accept="image/png,image/jpeg,image/webp" onChange={e=>{void upload(Array.from(e.target.files??[]));e.target.value='';}}/></label>
        <p>Use images you have the right to share. We remove metadata. Keep personal photos and sensitive information private.</p>
        <div className="idea-images">{media.map(({src},i)=><button type="button" key={i}
          onClick={()=>setMedia(old=>old.filter((_,j)=>j!==i))}><img src={src} alt={'Attachment '+(i+1)}/>Remove</button>)}</div>
        {media.map((m,i)=><label key={m.id}>Description for image {i+1}
          <input maxLength={240} placeholder="What should a reader know if they can’t see the image?" value={m.alt}
            onChange={e=>setMedia(media.map(asset=>asset===m?{...m,alt:e.target.value}:asset))}/></label>)}
        <label>Prerecorded YouTube video<input type="url" placeholder="https://youtu.be/…" value={video} onChange={e=>setVideo(e.target.value)}/></label>
        <p>Streams and playlists are excluded. Unreviewed video stays hidden and never earns points.</p>
        <label>Direct source<input type="url" placeholder="https://arxiv.org/abs/…" value={source} onChange={e=>setSource(e.target.value)}/></label>
        <label>Source credit and third-party rights<textarea rows={2} maxLength={240} value={credit} onChange={e=>setCredit(e.target.value)}/></label>
        <p>Use a direct post on X, Farcaster, Instagram or Bluesky, or an article on arXiv, NASA Science, MIT News, Nature or IEEE Spectrum.</p>
      </details>
      {missingImage&&!uploading&&<p role="alert">An image didn’t finish uploading. Review the attachments and select the missing image again, or{' '}
        <button className="text" type="button" onClick={()=>{missing(false);setCc0(false);setMessage('');}}>continue without it</button>.</p>}
      {!edit&&<details open={!!copy?.copies}><summary>Also posted on · Optional</summary>
        <label>Direct links to your own copies, one per line<textarea rows={2} value={copies} onChange={e=>setCopies(e.target.value)}/></label>
        <p>These public links may identify your other accounts. You can change them later.</p></details>}
      <label className="assent"><input type="checkbox" checked={cc0} onChange={e=>setCc0(e.target.checked)} required/>{data.notice}</label>
      <p><a className="link" href={doc('/social/cc0/')}>How CC0 works <Icon name="external"/></a> · Public under {me.name}.</p>
      {message&&<p role="alert">{message}</p>}
      {uncertain&&<p role="alert">Publication unconfirmed. <a className="text" href={links.profile}>Check your profile</a> for the post or a review notice before trying again.</p>}
      <button className="action" disabled={busy||uploading||missingImage||count>max||!cc0||!tags.length||!text.trim()}>
        {uploading?'Adding images…':busy?'Checking…':edit?'Publish revision':parent?'Publish response':'Publish post'}</button>
    </form>
  </div>;
}
