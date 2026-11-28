// npm start — runs the built app (next start) and the email outbox worker. HOST and PORT choose where it listens
// (default 127.0.0.1:4310). STAP_PID_FILE (optional) records the process ids for a stop script.
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {runtime,port,host} from '../lib/config.mjs';
import {currentSlot,newestSlot} from './build.mjs';
const root=path.resolve(import.meta.dirname,'..'),url=`http://${host==='0.0.0.0'?'127.0.0.1':host}:${port}`;
// Already running? (No process.exit() here: exiting while the health socket closes trips a libuv assertion on Windows.)
let running=false;
try{const r=await fetch(url+'/api/health',{signal:AbortSignal.timeout(1500)});const h=await r.json();if(h.installationId===runtime.installationId&&h.codeFolder===root)running=true;else throw Error('Port '+port+' is already used by another application.');}catch(e){if(e.message.includes('another application'))throw e;}
if(running)console.log('STAP is already running at '+url);
else await main();
async function main(){
// Serve the current build slot (scripts/build.mjs).
// The local test instance (scripts/local/uat.mjs) serves the newest build; the main instance switches only on restart.
const slot=process.env.STAP_SERVE_NEWEST==='1'?newestSlot():currentSlot();if(!slot)throw Error('Build first: npm run build');
const env={...process.env,STAP_DIST_DIR:slot,NEXT_TELEMETRY_DISABLED:'1'};
const stamp=()=>new Date().toISOString();
// The supervisor: if Next exits without being asked to, start it again (a short pause first). Five exits within two
// minutes means something is broken (e.g. a bad build): it stops trying and says so.
let server,stopped=false,crashes=[];
function startServer(){
 server=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname',host,'--port',String(port)],{cwd:root,env,stdio:'inherit',windowsHide:true});
 server.on('exit',(code,signal)=>{
  if(stopped)return;
  crashes=[...crashes.filter(t=>Date.now()-t<120000),Date.now()];
  console.error(`[${stamp()}] STAP server exited (code ${code}, signal ${signal}).`);
  if(crashes.length>=5){console.error(`[${stamp()}] STAP server exited 5 times in 2 minutes: not restarting. See the lines above.`);worker.kill();process.exitCode=1;return;}
  setTimeout(()=>{if(!stopped){console.error(`[${stamp()}] Restarting the STAP server.`);startServer();writePids();}},1000*crashes.length);
 });
}
startServer();
const worker=spawn(process.execPath,[path.join(root,'scripts','worker.mjs')],{cwd:root,env,stdio:'inherit',windowsHide:true});
const writePids=()=>process.env.STAP_PID_FILE?fs.writeFile(process.env.STAP_PID_FILE,JSON.stringify({installationId:runtime.installationId,supervisor:process.pid,server:server.pid,worker:worker.pid,root},null,2)):null;
await writePids();
function stop(){if(stopped)return;stopped=true;server.kill();worker.kill();setTimeout(()=>process.exit(0),1500).unref();}
worker.on('error',e=>console.error('Worker startup failed:',e.message));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,stop);
console.log(`[${stamp()}] People STAP: listening on ${host}:${port}`);
}
