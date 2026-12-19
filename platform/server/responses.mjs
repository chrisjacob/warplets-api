import {randomUUID} from 'node:crypto';

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {status, headers:{
    'content-type':'application/json; charset=utf-8', 'cache-control':'no-store',
    'x-content-type-options':'nosniff','x-request-id':randomUUID(), ...headers
  }});
}
export function failure(status, code, message, headers = {}) {
  return json({error:{code,message}},status,headers);
}
