import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Avatar,portraitFor,saveTabPortrait,type Person} from './avatar';
import {Icon} from './icon';
import {useCommunity,type Member} from './community';
import {demo} from './preview-mode';

const names=['Circuit','Stargazer','Red panda','Prism','Diver','Clover','Arctic wolf','Relay',
  'Joy','Blaze','Midnight cat','Professor','Comet','Bolt','Scout','Echo'];

export function Portrait({person,own}:{person:Person;own:boolean}){
  const {data}=useCommunity();
  return own&&data.me&&(data.avatarPresets||demo)?<Picker me={data.me}/>:<Avatar person={person} className="member-avatar"/>;
}

function Picker({me}:{me:Member}){
  const {data,send,busy}=useCommunity();
  const dialog=useRef<HTMLDialogElement>(null);
  const [choice,select]=useState(()=>portraitFor(me));
  const [error,report]=useState('');
  function open(){
    select(portraitFor(me));
    report('');
    dialog.current?.showModal();
    requestAnimationFrame(()=>dialog.current?.querySelector<HTMLInputElement>('input:checked')?.focus());
  }
  async function save(){
    if(busy)return;
    report('');
    if(data.avatarPresets){
      const result=await send({kind:'avatar',avatar:choice});
      if(result?.me?.avatar!==choice){report('Couldn’t save this avatar. Try again.');return;}
    }else{
      try{saveTabPortrait(me.id,choice);}
      catch{report('Tab storage is unavailable. Your avatar has not changed.');return;}
    }
    dialog.current?.close();
  }
  return <>
    <button className="portrait-edit" type="button" onClick={open} aria-label="Change avatar"
      aria-haspopup="dialog" title="Change avatar">
      <Avatar person={me} className="member-avatar"/><span className="portrait-pencil"><Icon name="edit"/></span>
    </button>
    {createPortal(<dialog ref={dialog} className="portrait-picker" aria-labelledby="portrait-title"
      onCancel={event=>{if(busy)event.preventDefault();}}>
      <h2 id="portrait-title">Choose an avatar<span aria-hidden="true">.</span></h2>
      <p className="small">{data.avatarPresets?'Your avatar is public on your profile and posts.':'This choice applies in this tab.'}</p>
      <fieldset disabled={busy} aria-label="Portraits">
        {names.map((name,i)=><label key={name} title={name}>
          <input type="radio" name="portrait" aria-label={name} checked={choice===i} value={i} onChange={()=>select(i)}/>
          <Avatar person={{name,avatar:i}}/>
          {choice===i&&<span className="portrait-mark"><Icon name="check"/></span>}
        </label>)}
      </fieldset>
      {error&&<p role="alert">{error}</p>}
      <div className="portrait-actions">
        <button type="button" className="option" disabled={busy} onClick={()=>dialog.current?.close()}>Cancel</button>
        <button type="button" className="action" disabled={busy} onClick={save}>Save avatar</button>
      </div>
    </dialog>,document.body)}
  </>;
}
