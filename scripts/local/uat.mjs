// Local test instance (UAT) for testers: its own database `stap_uat` (a copy of the main database `stap`) and its
// own app instance on http://127.0.0.1:4315 with its own session cookie. Testers never touch the main data.
//   npm run uat:copy [-- --replace]   copy stap → stap_uat (refuses to overwrite an existing copy without --replace;
//                                     a replaced copy is backed up first), then migrate it
//   npm run uat:start | uat:stop | uat:status
// The main instance (4310, `stap`) is not affected; the smoke test uses 4312 and the test suite `stap_test`.
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import pg from 'pg';
import {dataDir,readRuntime,localEnv,ownerUrl,DB_PORT} from './env.mjs';
import {runMigrations} from '../../lib/migrate.mjs';
export const UAT_DB='stap_uat',UAT_PORT=4315,CONTAINER='bmh-stap-local-db-1';
const root=path.resolve(import.meta.dirname,'..','..'),pidFile=path.join(dataDir,'processes-uat.json'),logFile=path.join(dataDir,'logs','uat.log');
const docker=(args,opts={})=>spawnSync(process.env.DOCKER||'docker',args,{encoding:'utf8',windowsHide:true,...opts});
// --lan (opt-in): the test instance also answers on this PC's network — every IPv4 address and the PC's name, port 4315 —
// so colleagues on the same network can open the demo. Off by default; the main instance (4310) is never affected. The
// Windows firewall must allow TCP 4315 (done by the PC's administrator, not by this script).
const LAN=process.argv.includes('--lan');
export function lanHosts(){const os2=require('node:os'),ips=Object.values(os2.networkInterfaces()).flat().filter(x=>x&&x.family==='IPv4'&&!x.internal).map(x=>x.address);
 return [...new Set(['127.0.0.1','localhost',os2.hostname().toLowerCase(),...ips])].map(h=>h+':'+UAT_PORT);}
export function uatEnv(){
 const r=readRuntime(),base=localEnv();
 return {...base,DATABASE_URL:`postgresql://stap_app:${encodeURIComponent(r.appPassword)}@127.0.0.1:${DB_PORT}/${UAT_DB}`,MIGRATION_DATABASE_URL:ownerUrl(UAT_DB),
  PORT:String(UAT_PORT),...(LAN?{HOST:'0.0.0.0',ALLOWED_HOSTS:lanHosts().join(',')}:{}),STAP_PID_FILE:pidFile,STAP_COOKIE_NAME:'stap_uat_session',STAP_INSTANCE:'UAT',STAP_SERVE_NEWEST:'1'};
}
async function exists(){const c=new pg.Client({connectionString:ownerUrl('postgres')});await c.connect();try{return (await c.query('SELECT 1 FROM pg_database WHERE datname=$1',[UAT_DB])).rowCount>0;}finally{await c.end();}}
async function copy(replace){
 const r=readRuntime();
 if(await exists()){
  if(!replace)throw Error(`${UAT_DB} already exists. Use --replace to overwrite it with a fresh copy of the main data (it is backed up first).`);
  if(await running())throw Error('Stop the test instance first (npm run uat:stop).');
  const file=path.join(dataDir,'backups',`STAP-uat-${new Date().toISOString().replace(/[:.]/g,'-')}.dump`);
  const d=docker(['exec','-e','PGPASSWORD='+r.ownerPassword,CONTAINER,'pg_dump','-U','stap_owner','-d',UAT_DB,'--format=custom'],{encoding:'buffer',maxBuffer:1<<30});
  if(d.status!==0)throw Error('Backup of the test instance failed: '+d.stderr);fs.writeFileSync(file,d.stdout,{mode:0o600});console.log('Test instance backed up:',file);
  const c=new pg.Client({connectionString:ownerUrl('postgres')});await c.connect();try{await c.query(`DROP DATABASE ${UAT_DB} WITH (FORCE)`);}finally{await c.end();}
 }
 const c=new pg.Client({connectionString:ownerUrl('postgres')});await c.connect();try{await c.query(`CREATE DATABASE ${UAT_DB} OWNER stap_owner`);}finally{await c.end();}
 // pg_dump | pg_restore inside the database container; the main database is only read.
 const p=docker(['exec','-e','PGPASSWORD='+r.ownerPassword,CONTAINER,'sh','-c',`pg_dump -U stap_owner -d stap --format=custom | pg_restore -U stap_owner -d ${UAT_DB} --no-owner --role=stap_owner`]);
 if(p.status!==0)throw Error('Copy failed: '+p.stderr);
 const m=new pg.Client({connectionString:ownerUrl(UAT_DB)});await m.connect();
 try{const v=(await runMigrations(m,{appUser:'stap_app',log:x=>console.log(x)})).version;console.log(`Test instance database ${UAT_DB} is a copy of stap (schema ${v}).`);}finally{await m.end();}
}
async function running(){try{const h=await (await fetch(`http://127.0.0.1:${UAT_PORT}/api/health`,{signal:AbortSignal.timeout(1500)})).json();return h.database===UAT_DB?h:null;}catch{return null;}}
async function start(){
 if(!await exists())throw Error(`No test instance database. Run npm run uat:copy first.`);
 if(await running()){console.log(`Test instance already running at http://127.0.0.1:${UAT_PORT}`);return;}
 // D-131: the test instance's own demo stores (stap_uat_demo, stap_uat_demo_seed)
 try{Object.assign(process.env,uatEnv());const {ensureDemo}=await import('../../lib/demo/seed.mjs'),{controlPool}=await import('../../lib/demo/store.mjs');try{await ensureDemo({appUser:'stap_app'});}finally{await controlPool().end().catch(()=>{});}}
 catch(e){console.error('Demo store not ready (the test instance still starts): '+e.message);}
 fs.mkdirSync(path.dirname(logFile),{recursive:true});const out=fs.openSync(logFile,'a');
 const child=spawn(process.execPath,[path.join(root,'scripts','start.mjs')],{cwd:root,env:{...process.env,...uatEnv()},detached:true,stdio:['ignore',out,out],windowsHide:true});child.unref();
 for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,1000));const h=await running();if(h){console.log(`Test instance running at http://127.0.0.1:${UAT_PORT} (database ${h.database}, schema ${h.schema}). Log: ${logFile}`);if(LAN)console.log('On this network: '+lanHosts().filter(h=>!/^(127.|localhost)/.test(h)).map(h=>'http://'+h).join('  '));return;}}
 throw Error('The test instance did not start within 60 s. See '+logFile);
}
function stop(){
 if(!fs.existsSync(pidFile)){console.log('The test instance has no recorded processes.');return;}
 const p=JSON.parse(fs.readFileSync(pidFile,'utf8'));
 for(const id of [p.supervisor,p.server,p.worker].filter(Boolean))spawnSync('taskkill.exe',['/T','/F','/PID',String(id)],{windowsHide:true});
 fs.rmSync(pidFile,{force:true});console.log('Test instance stopped. Its database stap_uat is kept.');
}
const [cmd]=process.argv.slice(2);
try{
 if(cmd==='copy')await copy(process.argv.includes('--replace'));
 else if(cmd==='start')await start();
 else if(cmd==='stop')stop();
 else if(cmd==='status'){const h=await running();console.log(h?`Running at http://127.0.0.1:${UAT_PORT} (database ${h.database}, schema ${h.schema})`:'Not running.');}
 else{console.log('Usage: uat.mjs copy [--replace] | start | stop | status');process.exitCode=2;}
}catch(e){console.error('Test instance: '+e.message);process.exitCode=1;}
