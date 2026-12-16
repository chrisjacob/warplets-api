import {demo} from './preview-mode';

export function doc(path:string) {
  if (demo) return 'https://docs-local.10x.meme'+path;
  const local=['127.0.0.1','localhost'].includes(location.hostname);
  return (local?'http://127.0.0.1:4321':'https://docs.10x.meme')+path;
}
