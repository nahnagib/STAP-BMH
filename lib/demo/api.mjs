// Demo endpoints: /api/demo/* (DEMO_PROMPT Parts 1 and 3, D-131…D-133). A demo session is a sandbox token in its own
// cookie (Path=/api/demo, never sent to the live endpoints); the server finds the sandbox from that token and runs the
// SAME routes, engine, workflow and authorization checks (routeAs in lib/api.mjs) with every query on the sandbox
// database (withDb). A live session is never read here, and a demo token is never accepted by the live endpoints.
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import {withDb,query,fail} from '../db.mjs';
import {csrf} from '../auth.mjs';
import {cookieName,cookieSecure} from '../config.mjs';
import {demoStatus,createSandbox,sandboxOf,sandboxPool,setSandboxUser,endSandbox,resetSandbox,tripoliLocal} from './store.mjs';

export const demoCookieName=cookieName.replace(/_session$/,'')+'_demo';
const cookie=(token,maxAge)=>`${demoCookieName}=${token}; HttpOnly; SameSite=Lax; Path=/api/demo; Max-Age=${maxAge}${cookieSecure?'; Secure':''}`;
export function demoToken(req){const c=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(demoCookieName+'='));return c?.slice(demoCookieName.length+1)||'';}
// The visitor's address for the start rate limit (the first X-Forwarded-For: the proxy's, or Next's own locally).
export const clientIp=req=>(req.headers.get('x-forwarded-for')||'').split(',')[0].trim()||req.headers.get('x-real-ip')||'unknown';
// Routes of the live app that make no sense in a sandbox: sign-in, passwords, the first-run setup, email and the
// live Admin's demo-period settings.
const BLOCKED=new Set(['login','setup','logout','password','email','bootstrap','demo-period']);
const blocked=parts=>BLOCKED.has(parts[0])||(parts[0]==='accounts'&&parts[2]==='issue-password');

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

// ---------------------------------------------------------------- role switcher (D-133)
// Every demo user by role group; a person with two roles (e.g. a Manager who also sells) is listed in both.
export const GROUPS=[['admin','Admin'],['directors','Director'],['seniorManagers','Sales Manager'],['managers','Team Leader'],['salespeople','Salesperson'],['cco','CCO']];   // D-141: the CCO gives the final approval; the CFO / CEO demo users stay, not offered
export async function demoUsers(){
 const rows=(await query(`SELECT u.id,u.display_name name,r.role,r.employee_key FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.active WHERE u.active ORDER BY u.display_name`)).rows;
 return GROUPS.map(([key,role])=>({key,role,users:rows.filter(r=>r.role===role).map(r=>({id:r.id,name:r.name,role:r.role}))})).filter(g=>g.users.length);
}
async function switchUser(s,{userId,role}){
 const ok=(await query('SELECT 1 FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.active WHERE u.id::text=$1 AND u.active AND r.role=$2',[String(userId||''),String(role||'')])).rowCount;
 if(!ok)fail('Choose a demo user and role from the list.',422,{code:'DEMO_BAD_USER'});
 await setSandboxUser(s.id,userId,role);s.user_id=userId;s.role=role;
}

// ---------------------------------------------------------------- guided steps (D-133): ticked from the workflow state
// Each step: where "Take me there" goes (the first demo user with that role, a menu item) and whether the real state
// of the demo plan has reached it — read from the database, never from clicks.
// SPLIT_FIXES (D-138): 3–4 split and Submit (down), 5 Request approval (a Manager's own page; Senior Managers and
// Directors use the box under Reviews), 6 Reviews and Send back
const STEP_GO=[['Admin','setup'],['Director','team'],['Director','split'],['Sales Manager','split'],['Team Leader','submit'],['Director','reviews'],['Admin','tower'],['CCO','approve'],['Director','monthly']];
export async function demoSteps(){
 const c=(await query("SELECT id,status FROM planning_cycle WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1")).rows[0];
 const has=async(sql,args=[])=>c?(await query(`SELECT EXISTS(${sql}) x`,[c.id,...args])).rows[0].x:false;
 const done=[
  !!c&&!['DRAFT','ADMIN_SETUP'].includes(c.status),
  await has('SELECT 1 FROM workforce_gate WHERE cycle_id=$1'),
  await has("SELECT 1 FROM allocation a JOIN org_node n ON n.id=a.org_node_id JOIN org_node p ON p.id=n.parent_id WHERE a.cycle_id=$1 AND a.source='ALLOCATION' AND p.node_type='DIRECTOR'"),
  await has("SELECT 1 FROM allocation a JOIN org_node n ON n.id=a.org_node_id JOIN org_node p ON p.id=n.parent_id WHERE a.cycle_id=$1 AND a.source='ALLOCATION' AND p.node_type IN ('MANAGER','TEAM')"),
  await has("SELECT 1 FROM approval_action x JOIN approval a ON a.id=x.approval_id WHERE a.cycle_id=$1 AND x.action='SUBMIT'"),
  // a send back (of a pending or an already approved plan) always leaves a revision request
  await has('SELECT 1 FROM revision_request WHERE cycle_id=$1'),
  await has("SELECT 1 FROM segment_state WHERE cycle_id=$1 AND status IN ('PENDING_CCO','PENDING_CFO','PENDING_CEO','FINALIZED')"),
  await has("SELECT 1 FROM segment_state WHERE cycle_id=$1 AND status='FINALIZED'"),
  await has('SELECT 1 FROM monthly_target WHERE cycle_id=$1'),
 ];
 const first=async role=>(await query('SELECT u.id,u.display_name name FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.active WHERE r.role=$1 AND u.active ORDER BY r.employee_key NULLS FIRST,u.display_name LIMIT 1',[role])).rows[0]||null;
 const steps=[];
 for(let i=0;i<STEP_GO.length;i++){const [role,menu]=STEP_GO[i],u=await first(role);steps.push({n:i+1,done:done[i],go:u?{userId:u.id,name:u.name,role,menu}:null});}
 return {cycle:c?{id:c.id,status:c.status}:null,steps,next:steps.find(s=>!s.done)?.n??null};
}

// ---------------------------------------------------------------- watermarked exports (D-133)
export const WATERMARK='DEMO — not official';
export async function watermark(res){
 const type=res.headers.get('content-type')||'';
 if(!type.includes('spreadsheetml'))return res;
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(Buffer.from(await res.arrayBuffer()));
 for(const ws of wb.worksheets){ws.headerFooter={...(ws.headerFooter||{}),oddHeader:`&C&B${WATERMARK}`,oddFooter:`&C${WATERMARK} · &P / &N`,evenHeader:`&C&B${WATERMARK}`,evenFooter:`&C${WATERMARK} · &P / &N`};}
 wb.title=WATERMARK;wb.subject=WATERMARK;
 const name=(/filename="([^"]+)"/.exec(res.headers.get('content-disposition')||'')?.[1]||'export.xlsx').replace(/^STAP[-_]/,'');
 return new Response(Buffer.from(await wb.xlsx.writeBuffer()),{status:res.status,headers:{'Content-Type':type,'Content-Disposition':`attachment; filename="STAP_DEMO_${name}"`,'Cache-Control':'no-store'}});
}

export async function handleDemo(req,parts,{json,body,routeAs,health,sessionOf}){
 const route=parts.join('/'),method=req.method,st=await demoStatus();
 if(route==='status'&&method==='GET'){const s=st.active?await sandboxOf(demoToken(req)).catch(()=>null):null;return json({active:st.active,ends:st.ends,hasSandbox:!!s});}
 if(route==='health'&&method==='GET')return json(await health({demo:true}));
 const token=demoToken(req);
 // the demo is over: refuse, and end this visitor's sandbox on this request (the cleanup job deletes the rest)
 if(!st.active){if(token){const s=await sandboxOf(token).catch(()=>null);if(s)await endSandbox(s);}return json({error:'The demo period has ended.',details:{code:'DEMO_ENDED'}},410,{'Set-Cookie':cookie('',0)});}
 if(route==='start'&&method==='POST'){
  await body(req);
  if(await sandboxOf(token))return json({ok:true,continued:true});
  const s=await createSandbox({ip:clientIp(req)});
  const admin=await withDb({pool:sandboxPool(s.database),demo:{database:s.database}},adminOf);
  await setSandboxUser(s.id,admin,'Admin');
  return json({ok:true,created:true},200,{'Set-Cookie':cookie(s.token,st.idleHours*3600)});
 }
 if(!token)fail('Start the demo first.',401,{code:'DEMO_NO_SESSION'});
 const s=await sandboxOf(token);
 if(!s)return json({error:'Your demo has expired. Start a new one.',details:{code:'DEMO_EXPIRED'}},401,{'Set-Cookie':cookie('',0)});
 const demo={database:s.database,sandbox:s.id};
 const session=async actor=>({...await sessionOf(actor),demo:{sandbox:s.id,ends:st.ends,startedAt:tripoliLocal(s.created_at)}});
 return withDb({pool:sandboxPool(s.database),demo},async()=>{
  if(route==='exit'&&method==='POST'){await endSandbox(s);return json({ok:true},200,{'Set-Cookie':cookie('',0)});}
  if(blocked(parts))fail('This is not available in the demo.',404,{code:'DEMO_NOT_AVAILABLE'});
  const actor=await demoActor(req,s,token);
  if(route==='reset'&&method==='POST'){
   await resetSandbox(s,null);
   const admin=await withDb({pool:sandboxPool(s.database),demo},adminOf);await setSandboxUser(s.id,admin,'Admin');
   return json({ok:true});
  }
  if(route==='session'&&method==='GET'){if(actor.role!==s.role)await setSandboxUser(s.id,actor.id,actor.role);return json(await session(actor));}
  if(route==='users'&&method==='GET')return json(await demoUsers());
  if(route==='steps'&&method==='GET')return json(await demoSteps());
  // the role switcher: the server applies the chosen user's own role and scope from here on
  if(route==='switch'&&method==='POST'){const d=await body(req);await switchUser(s,d);
   const next=await demoActor(new Request(req.url,{method:'GET',headers:{'x-stap-role':d.role}}),s,token);return json(await session(next));}
  return watermark(await routeAs(req,parts,actor));
 });
}
