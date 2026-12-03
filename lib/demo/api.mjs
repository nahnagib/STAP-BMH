// Demo endpoints: /api/demo/* (DEMO_PROMPT Parts 1 and 3, D-131…D-133). A demo session is a sandbox token in its own
// cookie (Path=/api/demo, never sent to the live endpoints); the server finds the sandbox from that token and runs the
// SAME routes, engine, workflow and authorization checks (routeAs in lib/api.mjs) with every query on the sandbox
// database (withDb). A live session is never read here, and a demo token is never accepted by the live endpoints.
import crypto from 'node:crypto';
import {withDb,query,fail} from '../db.mjs';
import {csrf} from '../auth.mjs';
import {cookieName,cookieSecure} from '../config.mjs';
import {demoStatus,createSandbox,sandboxOf,sandboxPool,setSandboxUser,endSandbox,resetSandbox,tripoliLocal} from './store.mjs';

export const demoCookieName=cookieName.replace(/_session$/,'')+'_demo';
const cookie=(token,maxAge)=>`${demoCookieName}=${token}; HttpOnly; SameSite=Lax; Path=/api/demo; Max-Age=${maxAge}${cookieSecure?'; Secure':''}`;
export function demoToken(req){const c=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(demoCookieName+'='));return c?.slice(demoCookieName.length+1)||'';}
// The visitor's address for the start rate limit (behind a proxy: the first X-Forwarded-For; Next sets it locally too).
export const clientIp=req=>(req.headers.get('x-forwarded-for')||'').split(',')[0].trim()||req.headers.get('x-real-ip')||'unknown';
// Routes of the live app that make no sense in a sandbox: sign-in, passwords, the first-run setup and the email setup.
const BLOCKED=new Set(['login','setup','logout','password','email','bootstrap','demo-period']);
const blocked=parts=>BLOCKED.has(parts[0])||(parts[0]==='accounts'&&parts[2]==='issue-password')||parts[0]==='demo-period';

async function adminOf(){return (await query("SELECT u.id FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.active AND r.role='Admin' WHERE u.active ORDER BY u.external_code LIMIT 1")).rows[0]?.id||null;}
// The demo user of this sandbox, with that user's real roles and scope (the same shape getSession returns).
async function demoActor(req,s,token){
 if(!s.user_id)fail('Choose a demo user first.',401,{code:'DEMO_NO_USER'});
 const user=(await query('SELECT u.id,u.display_name,u.email,false must_change_password FROM app_user u WHERE u.id=$1 AND u.active',[s.user_id])).rows[0];
 if(!user)fail('This demo user no longer exists. Choose another one.',401,{code:'DEMO_NO_USER'});
 if(!['GET','HEAD'].includes(req.method)){const expected=csrf(token),actual=req.headers.get('x-csrf-token')||'';if(actual.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(actual),Buffer.from(expected)))fail('Refresh the page before making changes.',403);}
 const assignments=(await query('SELECT * FROM role_assignment WHERE user_id=$1 AND active',[user.id])).rows;
 const role=req.headers.get('x-stap-role')||s.role||assignments[0]?.role;
 if(!assignments.some(r=>r.role===role))fail('No active role is assigned to this account.',403);
 return {...user,session_id:null,role,assignments:assignments.filter(r=>r.role===role),allAssignments:assignments,csrf:csrf(token),demo:true};
}
const ended=()=>fail('The demo period has ended.',410,{code:'DEMO_ENDED'});

export async function handleDemo(req,parts,{json,body,routeAs,health,sessionOf}){
 const route=parts.join('/'),method=req.method,st=await demoStatus();
 const info={active:st.active,ends:st.ends};
 if(route==='status'&&method==='GET'){const s=st.active?await sandboxOf(demoToken(req)).catch(()=>null):null;return json({...info,hasSandbox:!!s});}
 if(route==='health'&&method==='GET'){const h=await health({demo:true});return json(h);}
 const token=demoToken(req);
 // the demo is over: refuse, and end this visitor's sandbox on this request (the cleanup job deletes the rest)
 if(!st.active){if(token){const s=await sandboxOf(token).catch(()=>null);if(s)await endSandbox(s);}return json({error:'The demo period has ended.',details:{code:'DEMO_ENDED'}},410,{'Set-Cookie':cookie('',0)});}
 if(route==='start'&&method==='POST'){
  await body(req);
  const old=await sandboxOf(token);if(old)return json({ok:true,continued:true});
  const s=await createSandbox({ip:clientIp(req)});
  const admin=await withDb({pool:sandboxPool(s.database),demo:{database:s.database}},adminOf);
  await setSandboxUser(s.id,admin,'Admin');
  return json({ok:true,created:true},200,{'Set-Cookie':cookie(s.token,st.idleHours*3600)});
 }
 if(!token)fail('Start the demo first.',401,{code:'DEMO_NO_SESSION'});
 const s=await sandboxOf(token);
 if(!s)return json({error:'Your demo has expired. Start a new one.',details:{code:'DEMO_EXPIRED'}},401,{'Set-Cookie':cookie('',0)});
 const demo={database:s.database,sandbox:s.id};
 return withDb({pool:sandboxPool(s.database),demo},async()=>{
  if(route==='exit'&&method==='POST'){await endSandbox(s);return json({ok:true},200,{'Set-Cookie':cookie('',0)});}
  if(route==='reset'&&method==='POST'){
   const actor=await demoActor(req,s,token);void actor;
   await resetSandbox(s,null);
   const admin=await withDb({pool:sandboxPool(s.database),demo},adminOf);await setSandboxUser(s.id,admin,'Admin');
   return json({ok:true});
  }
  if(blocked(parts))fail('This is not available in the demo.',404,{code:'DEMO_NOT_AVAILABLE'});
  const actor=await demoActor(req,s,token);
  if(route==='session'&&method==='GET'){
   if(req.headers.get('x-stap-role')&&req.headers.get('x-stap-role')!==s.role)await setSandboxUser(s.id,actor.id,actor.role);
   return json({...await sessionOf(actor),demo:{sandbox:s.id,ends:st.ends,startedAt:tripoliLocal(s.created_at)}});
  }
  return routeAs(req,parts,actor);
 });
}
