const route=(page:string,query:Record<string,string|undefined>={})=>{
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries(query))if(value)params.set(key,value);
  return page+(params.size?'?'+params.toString():'');
};
const item=(kind:string,id:string)=>'/social/'+kind+'/'+encodeURIComponent(id);
export const links={
  feed:(tag?:string,feed?:string,before?:string)=>route('/social',{tag,feed,before}),
  post:(id:string)=>item('post',id),creator:(id:string)=>item('creator',id),
  compose:(tag?:string,parent?:string,edit?:string)=>route('/social/compose',{tag,parent,edit}),
  join:(next?:string)=>route('/social/join',{next}),profile:'/social/profile',inbox:'/social/inbox',
  score:(id:string)=>'/earn#score-'+encodeURIComponent(id),
  wallet:(name:string)=>item('wallet',name),retry:(id:string)=>route('/social/compose',{retry:id}),
  share:(id:string)=>new URL(item('post',id)+'?via=share',location.origin).href
};
export function destination(next:string|null){
  if(!next||!/^\/(?:social|earn|memes)(?:[/?#]|$)/.test(next)||next.includes('\\'))return links.profile;
  const url=new URL(next,location.origin);
  return url.origin===location.origin?url.pathname+url.search+url.hash:links.profile;
}
