// Decorative marks inherit the label colour. The control supplies its name.
const shapes={
  heart:'M20.6 4.9a5.5 5.5 0 0 0-7.8 0l-.8.9-.8-.9a5.5 5.5 0 0 0-7.8 7.8L12 21l8.6-8.3a5.5 5.5 0 0 0 0-7.8Z',
  reply:'M5 17a9 9 0 1 1 3.7 2.4L3 21Z',
  share:'M12 15V3m-4 4 4-4 4 4M7 11H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-2',
  arrow:'M4 12h16m-7-7 7 7-7 7',
  back:'M20 12H4m7-7-7 7 7 7',
  down:'M12 4v16m-7-7 7 7 7-7',
  up:'M12 20V4m-7 7 7-7 7 7',
  external:'M5 19 19 5M6 5h13v13',
  thread:'M4 4v6a5 5 0 0 0 5 5h11m-5-5 5 5-5 5',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  moon:'M20.9 13.4A9 9 0 0 1 10.6 3.1a9 9 0 1 0 10.3 10.3Z',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  edit:'M13 6l5 5M4 15 16 3a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1 1-6Z',
  gallery:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list:'M3 5h1M8 5h13M3 12h1M8 12h13M3 19h1M8 19h13',
  chevron:'m6 9 6 6 6-6',
  check:'m4 12 5 5L20 6',
  plus:'M5 12h14M12 5v14',
  minus:'M5 12h14',
  close:'M5 5l14 14M19 5 5 19',
  play:'M6 4v16l14-8Z',
  more:'M4 12h.01M12 12h.01M20 12h.01',
  inbox:'M3 13 6 4h12l3 9v7H3ZM3 13h5l1.5 3h5l1.5-3h5',
};

export function Icon({name,filled=false}:{name:keyof typeof shapes;filled?:boolean}){
  return <svg className={'ui-icon icon-'+name} width="1.1em" height="1.1em" viewBox="0 0 24 24"
    aria-hidden="true" focusable="false" fill={filled?'currentColor':'none'} stroke="currentColor"
    strokeWidth={name==='more'?3.8:1.85} strokeLinecap="round" strokeLinejoin="round"><path d={shapes[name]}/></svg>;
}
