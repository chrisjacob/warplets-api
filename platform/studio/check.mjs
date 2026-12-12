// Local-only verification, independent of pnpm and terminal glob expansion.
// No program downloads, network probes, funding, deployment or live wallet.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('./',import.meta.url));
const mode=process.argv[2]??'core';
if(process.argv.length>3 || !['core','probes'].includes(mode)) {
  console.error('Use node platform/studio/check.mjs [core|probes]');
  process.exit(2);
}

function units(dir) {
  return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    if (entry.name.startsWith('.') || entry.name==='node_modules' || entry.isSymbolicLink())return [];
    const path=join(dir,entry.name);
    if (entry.isDirectory()) return units(path);
    return entry.isFile() && entry.name.endsWith('.test.mjs')?[relative(root,path)]:[];
  });
}

// Explicit offline allow-list. Never infer optional checks from all probe files.
// In particular, devnet.probe.mjs and capture scripts are never invoked.
const probes=[
  'activation/movement.probe.mjs','burn/sdk.probe.mjs','cards/probes/sdk.probe.mjs','cards/verified-draw.spec.mjs',
  'cards/integration/journal.spec.mjs','cards/recovery/replay.spec.mjs',
  'claims/batch/batch.probe.mjs','claims/batch/roster/roster.probe.mjs',
  'farcaster/authorship.probe.mjs','meteora/sdk.probe.mjs',
  'meteora/schedule/schedules.probe.mjs','oracle/addresses.probe.mjs','vesting/tree.probe.mjs',
];
const files=mode==='core'?units(root).sort():probes;
if(!files.length)throw Error('No tests discovered');
console.log('Studio '+mode+' · '+files.length+' local test files');
const args=['--test','--test-reporter=spec','--test-concurrency=3',...files];
if(mode==='probes')args.unshift('--no-addons');
const status=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit'});
if(status.error)throw status.error;
process.exitCode=status.status??1;
