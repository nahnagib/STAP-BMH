// npm start — runs the built app (next start) and the email outbox worker. HOST and PORT choose where it listens
// (default 127.0.0.1:4310). STAP_PID_FILE (optional) records the process ids for a stop script.
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {runtime,port,host} from '../lib/config.mjs';
const root=path.resolve(import.meta.dirname,'..'),url=`http://${host==='0.0.0.0'?'127.0.0.1':host}:${port}`;
try{const r=await fetch(url+'/api/health',{signal:AbortSignal.timeout(1500)});const h=await r.json();if(h.installationId===runtime.installationId&&h.codeFolder===root){console.log('STAP is already running at '+url);process.exit(0);}throw Error('Port '+port+' is already used by another application.');}catch(e){if(e.message.includes('another application'))throw e;}
await fs.access(path.join(root,'.next','BUILD_ID')).catch(()=>{throw Error('Build first: npm run build');});
const env={...process.env,NEXT_TELEMETRY_DISABLED:'1'};
const server=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname',host,'--port',String(port)],{cwd:root,env,stdio:'inherit',windowsHide:true});
const worker=spawn(process.execPath,[path.join(root,'scripts','worker.mjs')],{cwd:root,env,stdio:'inherit',windowsHide:true});
if(process.env.STAP_PID_FILE)await fs.writeFile(process.env.STAP_PID_FILE,JSON.stringify({installationId:runtime.installationId,supervisor:process.pid,server:server.pid,worker:worker.pid,root},null,2));
let stopped=false;function stop(){if(stopped)return;stopped=true;server.kill();worker.kill();setTimeout(()=>process.exit(0),1500).unref();}
server.on('exit',()=>{worker.kill();if(!stopped)process.exitCode=1;});
worker.on('error',e=>console.error('Worker startup failed:',e.message));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,stop);
console.log(`People STAP: listening on ${host}:${port}`);
