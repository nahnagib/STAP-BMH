'use client';
// Every request to the STAP server goes through here. A network failure is never shown as the browser's raw
// "Failed to fetch": reads are retried a few times, then the screen says the server is not reachable (and the
// banner retries by itself). Changes (POST) are not retried automatically: the server may have done them already.
// D-133: inside the demo every call goes to /api/demo (the visitor's sandbox) and files are named STAP_DEMO_….
let base='/api/',demo=false;
export const setDemo=on=>{demo=!!on;base=demo?'/api/demo/':'/api/';};
export const isDemo=()=>demo;
export const apiUrl=route=>base+route;
export const fileName=name=>demo?'STAP_DEMO_'+String(name).replace(/^STAP[-_]/,''):name;
export const UNREACHABLE='The STAP server is not reachable — retrying. If this stays, start STAP again (Start STAP.cmd).';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let offlineListener=null;
export const onOffline=fn=>{offlineListener=fn;};
// A page left open while STAP was restarted on a newer build must not keep working with the old screens (they may
// send figures the new server reads differently): the server stamps every answer with its build id, and a different
// id than the one this page was built with tells the app to ask for a reload.
const PAGE_BUILD=process.env.NEXT_PUBLIC_STAP_BUILD||null;
let updatedListener=null,updated=false;
export const onUpdated=fn=>{updatedListener=fn;if(updated)fn(true);};
function checkBuild(res){const b=res.headers?.get?.('x-stap-build');if(PAGE_BUILD&&b&&b!==PAGE_BUILD&&!updated){updated=true;updatedListener?.(true);}}
export async function request(url,options={}){
 const tries=(options.method||'GET')==='GET'?3:1;
 for(let i=0;;i++){
  try{const res=await fetch(url,{cache:'no-store',...options});checkBuild(res);return res;}
  catch(e){
   if(e?.name==='AbortError')throw e;
   if(i>=tries-1){offlineListener?.(true);const err=new Error(UNREACHABLE);err.offline=true;throw err;}
   await wait(600*(i+1));
  }
 }
}
// The server's own words for an error (JSON {error, detail}), or what it answered when that is not JSON.
export async function errorOf(res){
 const json=await res.clone().json().catch(()=>null);
 if(json?.error)return {message:json.error+(json.detail?` (${json.detail})`:''),details:json.details};
 return {message:`The server answered ${res.status}${res.statusText?' '+res.statusText:''}. Try again in a moment.`};
}
export async function reachable(){try{const r=await fetch(apiUrl('health'),{cache:'no-store',signal:AbortSignal.timeout(3000)});return r.ok;}catch{return false;}}
