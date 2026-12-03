// The demo period on the LIVE side (DEMO_PROMPT Part 4, D-134): where the domain root sends people, and the live
// Admin's "Demo period" card — status, end date (Africa/Tripoli), active sandboxes, enable / disable, change the end
// date, reset every sandbox. Each change is written to the live audit trail (before/after) and the activity log.
import crypto from 'node:crypto';
import {transaction,fail} from '../db.mjs';
import {requireAdmin} from '../policy.mjs';
import {audit} from '../audit.mjs';
import {logActivity} from '../activity.mjs';
import {demoStatus,saveDemoSettings,sandboxCount,cleanupSandboxes,tripoliLocal} from './store.mjs';

// `/` → `/demo` while the demo period is active, otherwise `/login`. Anything unreadable = not active = `/login`.
export async function rootTarget(now=new Date()){try{return (await demoStatus(now)).active?'/demo':'/login';}catch{return '/login';}}
// The root answer: always a temporary 302 that no browser or proxy keeps (never 301).
export async function rootResponse(now=new Date()){return new Response(null,{status:302,headers:{Location:await rootTarget(now),'Cache-Control':'no-store'}});}

// the one demo-period record (audit_event.entity_id is a uuid)
export const DEMO_PERIOD_ID='00000000-0000-0000-0000-000000000134';
const view=st=>({enabled:st.enabled,endsAt:st.endsAt?st.endsAt.toISOString():null});
export async function demoPeriod(actor){
 requireAdmin(actor);
 const st=await demoStatus();
 return {available:st.available,active:st.active,enabled:st.enabled,ends:st.ends,override:st.override,
  activeSandboxes:st.available?await sandboxCount():0,maxSandboxes:st.maxSandboxes,idleHours:st.idleHours,
  updatedAt:st.updatedAt?tripoliLocal(st.updatedAt):null};
}
async function record(actor,action,before,after,comment){
 await transaction(async db=>{
  await audit(db,actor,action,'demo_period',DEMO_PERIOD_ID,{demo:true},{before,after},comment);
  await logActivity(db,actor,action==='DEMO_SANDBOXES_RESET'?'demo_sandboxes_reset':'demo_period_changed',{comment,details:{before,after,correlationId:crypto.randomUUID()}});
 });
}
// enabled (yes/no) and/or endsAt ("yyyy-mm-ddThh:mm", Libya time); either may be left out.
export async function changeDemoPeriod(actor,d){
 requireAdmin(actor);if(actor.demo)fail('This is not available in the demo.',404,{code:'DEMO_NOT_AVAILABLE'});
 const enabled=d?.enabled===undefined?undefined:d.enabled===true?true:d.enabled===false?false:fail('Choose Enable or Disable.',422,{code:'DEMO_ENABLED_INVALID'});
 const endsAtLocal=d?.endsAt===undefined?undefined:String(d.endsAt);
 if(enabled===undefined&&endsAtLocal===undefined)fail('Nothing to change.',422);
 const before=view(await demoStatus());
 await saveDemoSettings({enabled,endsAtLocal,by:actor.id});
 const st=await demoStatus(),after=view(st);
 const said=[enabled!==undefined&&(enabled?'enabled':'disabled'),endsAtLocal!==undefined&&`end ${st.ends?`${st.ends.date} ${st.ends.time}`:'—'} (Libya time)`].filter(Boolean).join(', ');
 await record(actor,'DEMO_PERIOD_CHANGED',before,after,`Demo period ${said}.`);
 // ended now (disabled or a past end date): the cleanup deletes every sandbox; the seed stays
 if(!st.active)await cleanupSandboxes();
 return demoPeriod(actor);
}
export async function resetDemoSandboxes(actor){
 requireAdmin(actor);if(actor.demo)fail('This is not available in the demo.',404,{code:'DEMO_NOT_AVAILABLE'});
 const before={activeSandboxes:await sandboxCount()};
 const r=await cleanupSandboxes({all:true});
 await record(actor,'DEMO_SANDBOXES_RESET',before,{activeSandboxes:0,deleted:r.deleted},`All demo sandboxes reset (${r.deleted} removed).`);
 return {...await demoPeriod(actor),deleted:r.deleted};
}
