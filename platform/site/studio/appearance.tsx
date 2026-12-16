import {useEffect,useState} from 'react';
import {Icon} from './icon';

const key='studio:light';
function preference(){
  try{return localStorage.getItem(key)==='1';}
  catch{return false;}
}

export function Appearance(){
  const [light,setLight]=useState(preference);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    function apply(){
      if(!active)return;
      document.documentElement.toggleAttribute('data-daylight',light);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content',light?'#ffffff':'#000000');
    }
    if(light)import('./daylight.css').then(apply).catch(()=>{
      if(active){setFailed(true);setLight(false);}
    });
    else apply();
    return ()=>{active=false;};
  },[light]);
  function toggle(){
    setFailed(false);
    setLight(!light);
    try{
      if(light)localStorage.removeItem(key);
      else localStorage.setItem(key,'1');
    }catch{/* The switch still works for this page if storage is blocked. */}
  }
  return <>
    <button className="text" type="button" aria-pressed={light} onClick={toggle}>
      <Icon name={light?'sun':'moon'}/> Light theme
    </button>
    {failed&&<span role="status">Light theme unavailable. Try reloading.</span>}
  </>;
}
