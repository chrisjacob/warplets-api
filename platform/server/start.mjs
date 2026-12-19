import {createLocalServer as localHttp} from './local-http.mjs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import { mkdirSync } from 'node:fs';
import { openDatabase } from '../storage/database.mjs';
import { createApp } from './application.mjs';
import {nodeArtifactStore} from '../artifacts/node.mjs';

export function createLocalServer(handler) {
  const ownedDb=handler?null:openDatabase();
  handler??=createApp(ownedDb);
  const server=localHttp(handler);
  if(ownedDb) server.once('close',()=>ownedDb.close());
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
  const dir=new URL('../.local/',import.meta.url);
  mkdirSync(dir,{recursive:true});
  const db=openDatabase(fileURLToPath(new URL('preview.sqlite',dir)));
  const server=createLocalServer(createApp(db,{artifactStore:nodeArtifactStore(fileURLToPath(new URL('artifacts/',dir)))}));
  server.once('close',()=>db.close());
  server.listen(port,'127.0.0.1',()=>console.log('10X validation API at http://127.0.0.1:'+port+'/api/v1/policy'));
}
