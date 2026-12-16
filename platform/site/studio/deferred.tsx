import { Component, Suspense, useLayoutEffect, type ReactNode } from 'react';

type Props={label:string;anchors?:string;blocking?:boolean;children:ReactNode};

// Only a first visit can show this shell. In-app changes retain the last
// committed screen until the incoming content is ready for paint.
export function Placeholder(){
  return <div className="wrap route-shell" aria-busy="true"><i/><i/><i/></div>;
}

// A linked section may first appear after the browser's fragment navigation.
// Sections populated by API data restore their own anchors when data arrives.
function RestoreAnchor({anchors}:{anchors?:string}) {
  useLayoutEffect(()=>{
    const target=location.hash.slice(1);
    if (target&&anchors?.split(' ').includes(target)) document.getElementById(target)?.scrollIntoView();
  },[anchors]);
  return null;
}

// A stale tab may refer to a chunk from a previous build. Preserve the
// navigation, session controls, disclosures and other independent examples.
export class Deferred extends Component<Props,{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError() {return {failed:true};}
  render() {
    const {children,label,anchors}=this.props;
    if(this.state.failed) return <p role="alert">The {label} is unavailable.{' '}
      <button type="button" className="text" onClick={()=>location.reload()}>Reload page</button></p>;
    const body=<>{children}<RestoreAnchor anchors={anchors}/></>;
    return this.props.blocking?body:<Suspense fallback={<Placeholder/>}>{body}</Suspense>;
  }
}
