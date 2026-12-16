import {useCommunity,type Creator} from './community';
import {links} from './community-links';
import {Icon} from './icon';
const currentPath = () => location.pathname + location.search;
export function CreatorActions({author}: {author: Creator}) {
  const {data,busy,send} = useCommunity();
  if (data.me?.id === author.id) return null;
  if (!data.me) return <a className="member-follow" href={links.join(currentPath()+'#follow-'+author.id)}
    aria-label={'Follow ' + author.name}>Follow</a>;
  return <div className="member-actions">
    <button className="member-follow" aria-label={'Follow ' + author.name} aria-pressed={author.following}
      disabled={busy} onClick={() => send({kind:'follow',id:author.id,active:!author.following})}>
      {author.following ? 'Following' : 'Follow'}
    </button>
    <details>
      <summary aria-label={'Manage ' + author.name}><Icon name="more"/></summary>
      <div>
        <button disabled={busy} onClick={() => send({kind:'mute',id:author.id,active:!author.muted})}>
          {author.muted ? 'Unmute' : 'Mute'}</button>
        <button disabled={busy} onClick={() => send({kind:'block',id:author.id,active:true})}>Block</button>
        <a href={links.profile + '#controls'}>Manage blocks</a>
      </div>
    </details>
  </div>;
}
