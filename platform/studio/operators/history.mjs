// Only observations accepted by the operator. Replays never add a second row.
// Keep access evidence in its own audited journal and wallet rows off HTTP.
export function privateHistory(seen) {
  const funding=[], returns=[];
  for (const {event} of seen.values()) {
    switch (event.kind) {
      case 'deposit': case 'withdraw': case 'close': funding.push(event); break;
      case 'recover': case 'refund': returns.push(event); break;
    }
  }
  return structuredClone({funding,returns});
}
