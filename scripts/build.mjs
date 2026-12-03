// npm run build — builds into the build slot that is NOT being served (.next-a / .next-b) while STAP keeps running,
// and records it as ready. STAP serves the slot named in .next-slot; a start switches to a ready build. A failed
// build changes nothing. (Building straight into the served folder replaced the files under a running server, which
// then failed every request: "Failed to fetch".) Next compiles the folder name in, so slots are never renamed.
//   node scripts/build.mjs            build into the free slot (and make it current when STAP is not running)
//   node scripts/build.mjs --status   prints current | build | switch: what a start has to do
//   node scripts/build.mjs --switch   make the ready build current (STAP must be stopped)
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..'),SLOTS=['.next-a','.next-b'];
const file=n=>path.join(root,n),read=n=>{try{return fs.readFileSync(file(n),'utf8').trim();}catch{return null;}};
const built=slot=>slot&&fs.existsSync(path.join(root,slot,'BUILD_ID'));
// The slot STAP serves (the legacy .next until the first slot build).
export function currentSlot(){const s=read('.next-slot');return built(s)?s:built('.next')?'.next':null;}
const readySlot=()=>{const s=read('.next-ready');return built(s)&&s!==currentSlot()?s:null;};
const buildTime=slot=>fs.statSync(path.join(root,slot,'BUILD_ID')).mtimeMs;
// The newest source file the build depends on.
function sourceTime(){let t=0;const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else t=Math.max(t,fs.statSync(p).mtimeMs);}};
 walk(file('app'));walk(file('lib'));walk(file('scripts'));   // the server imports scripts/ too (backup.mjs, D-97)
 for(const f of ['instrumentation.js','next.config.mjs','package.json'])if(fs.existsSync(file(f)))t=Math.max(t,fs.statSync(file(f)).mtimeMs);return t;}
// The newest finished build: the ready one if there is one, else the current one (the smoke test runs it).
export const newestSlot=()=>readySlot()||currentSlot();
export function status(){const r=readySlot(),c=currentSlot(),src=sourceTime();if(r&&buildTime(r)>=src)return 'switch';if(!c||buildTime(c)<src)return 'build';return 'current';}
export function switchSlot(){const r=readySlot();if(!r)return false;fs.writeFileSync(file('.next-slot'),r);fs.rmSync(file('.next-ready'),{force:true});return true;}
// What this build is (D-97): package version, git commit (and whether the working tree had uncommitted changes),
// build time. /api/health reports it and the Admin screens show it, so the Admin can see which version runs.
function versionInfo(){
 const git=a=>{const r=spawnSync('git',a,{cwd:root,encoding:'utf8',windowsHide:true});return r.status===0?r.stdout.trim():null;};
 return {version:JSON.parse(fs.readFileSync(file('package.json'),'utf8')).version,commit:git(['rev-parse','--short','HEAD']),
  changed:!!git(['status','--porcelain','--','app','lib','scripts','package.json','next.config.mjs']),builtAt:new Date().toISOString()};
}
async function running(){
 try{const r=await fetch(`http://127.0.0.1:${process.env.PORT||4310}/api/health`,{signal:AbortSignal.timeout(1500)});const h=await r.json();return path.resolve(String(h.codeFolder||''))===root;}catch{return false;}
}
if(import.meta.filename===path.resolve(process.argv[1])){
 if(process.argv.includes('--status'))console.log(status());
 else if(process.argv.includes('--switch')){const ok=switchSlot();console.log(ok?`Switched to the build in ${read('.next-slot')}.`:'No ready build to switch to.');process.exitCode=ok?0:1;}
 else{
  const target=SLOTS.find(s=>s!==currentSlot());
  fs.rmSync(file(target),{recursive:true,force:true});fs.rmSync(file('.next-ready'),{force:true});
  const r=spawnSync(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'build','--webpack'],{cwd:root,stdio:'inherit',env:{...process.env,STAP_DIST_DIR:target,NEXT_TELEMETRY_DISABLED:'1',STAP_BUILD_ID:`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`}});
  if(r.status!==0){fs.rmSync(file(target),{recursive:true,force:true});console.error('The build failed. The running app and its build were not changed.');process.exitCode=1;}
  else{fs.writeFileSync(path.join(root,target,'stap-version.json'),JSON.stringify(versionInfo()));fs.writeFileSync(file('.next-ready'),target);
   if(await running())console.log(`Built into ${target}. STAP keeps running the current build until it restarts (Start STAP.cmd switches).`);
   else{switchSlot();console.log(`Built into ${target} and made it current.`);}}
 }
}
