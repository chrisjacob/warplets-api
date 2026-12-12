export function Facts({items}:{items:[string,string][]}) {
  return <dl>{items.map(([title,value])=><div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>;
}

export function quantity(units:string) {
  const n=BigInt(units);
  const digits=String(n%1_000_000_000n).padStart(9,'0').replace(/0+$/,'');
  return (n/1_000_000_000n).toLocaleString('en-US')+(digits?'.'+digits:'');
}
