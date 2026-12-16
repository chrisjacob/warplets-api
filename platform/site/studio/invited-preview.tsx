import type {ReactNode} from 'react';
import {CommunityProvider,useCommunity} from './community';
import {FoundingSample} from './ecosystem';
import {mode} from './preview-mode';
import './invited-preview.css';

type Preview={children:(alias?:string)=>ReactNode};

function MemberView({children}:Preview){
  const {data:{me}}=useCommunity();
  const page=children(me?.name);
  return !mode&&me?<FoundingSample>{page}</FoundingSample>:page;
}

export default function InvitedPreview({children}:Preview){
  return <CommunityProvider><MemberView>{children}</MemberView></CommunityProvider>;
}
