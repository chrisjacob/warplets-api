import type {ReactNode} from 'react';
import {Avatar} from './avatar';
import {CommunityProvider,useCommunity} from './community';
import {FoundingSample} from './ecosystem';
import {mode} from './preview-mode';
import './invited-preview.css';

type Preview={children:(alias?:string,portrait?:ReactNode)=>ReactNode};

function MemberView({children}:Preview){
  const {data:{me}}=useCommunity();
  const page=children(me?.name,me&&<Avatar person={me}/>);
  return !mode&&me?<FoundingSample>{page}</FoundingSample>:page;
}

export default function InvitedPreview({children}:Preview){
  return <CommunityProvider><MemberView>{children}</MemberView></CommunityProvider>;
}
