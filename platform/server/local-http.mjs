// Local HTTP adapter only. Callers own their handler and its resources.
import {createServer} from 'node:http';
import {failure} from './responses.mjs';

export function createLocalServer(handler) {
  if(typeof handler!=='function')throw new TypeError('Local handler required');
  const server=createServer(async (req,res) => {
    try {
      const port=server.address().port;
      const allowed=['127.0.0.1:'+port,'localhost:'+port];
      if(!allowed.includes(req.headers.host)) {res.writeHead(403);res.end();return;}
      const target=req.url??'/';
      if(!target.startsWith('/')||target.startsWith('//')||target.includes('\\')) {res.writeHead(400);res.end();return;}
      const chunks=[];let bytes=0;
      for await(const chunk of req) {
        bytes+=chunk.length;
        if(bytes>32768) {res.writeHead(413);res.end();return;}
        chunks.push(chunk);
      }
      if(bytes&&['GET','HEAD'].includes(req.method)) {res.writeHead(400);res.end();return;}
      const request=new Request('http://'+req.headers.host+target,{method:req.method,headers:req.headers,
        body:bytes?Buffer.concat(chunks):undefined});
      const response=await handler(request,req.socket.remoteAddress);
      const responseHeaders=Object.fromEntries(response.headers),cookies=response.headers.getSetCookie();
      if(cookies.length)responseHeaders['set-cookie']=cookies;
      res.writeHead(response.status,responseHeaders);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      const response = failure(500,'internal_error','Request could not be completed.');
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());
    }
  });
  server.requestTimeout=15000; server.headersTimeout=10000;
  return server;
}
