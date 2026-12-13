export function requestSignal(cancel?:AbortSignal) {
  const timeout=AbortSignal.timeout(8000);
  return cancel ? AbortSignal.any([cancel,timeout]) : timeout;
}

// Studio uses status codes for decisions, including the normal signed-out
// 401. Drain unused bodies without buffering, parsing or displaying them.
// Otherwise Chrome can keep a completed read open until the abort timeout.
export function discard(response:Response) {
  void response.body?.pipeTo(new WritableStream()).catch(()=>{ /* Request ended or was cancelled. */ });
}

export function readJson(response:Response) {
  if(response.ok)return response.json();
  discard(response);
  throw Error(String(response.status));
}
