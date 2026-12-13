export function doc(path:string) {
  const local=['127.0.0.1','localhost'].includes(location.hostname);
  return (local?'http://127.0.0.1:4321':'https://docs.10x.meme')+path;
}
