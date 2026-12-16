import {lazy} from 'react';
import {CommunityProvider,useCommunity} from './community';
import {Results,type ResultsData} from './results';
import {useFeed,usePortfolio} from './ecosystem';
import {Deferred} from './deferred';
import {Practice} from './reward-practice';

const PastResults=lazy(()=>import('./past-results'));
function CurrentResults(){
  const {data,send}=useCommunity();
  return <Results data={data as ResultsData} act={async input=>{await send(input);}}/>;
}
export function Earn(){
  const {months,posts}=useFeed();
  const {data}=usePortfolio();
  return <>
    <CommunityProvider><CurrentResults/></CommunityProvider>
    {(data||months||posts.length>0)&&<Deferred label="Reward history" anchors="history" blocking><PastResults/></Deferred>}
    {!months&&<Practice section="earn"/>}
  </>;
}
