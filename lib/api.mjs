import path from 'node:path';
import {query,AppError,fail} from './db.mjs';
import {checkOrigin,getSession,setupAccount,signIn,cookieToken,hash,sessionCookie,issuePassword,changePassword,setAccountActive,addGroupAccount,addSalespersonAccount,salespersonCandidates} from './auth.mjs';
import {runtime,mailConfig} from './config.mjs';
import {requireAdmin} from './policy.mjs';
import {activityLog,activityWorkbook,logActivity} from './activity.mjs';
import {scopeInfo,listAccounts,teams,teamDetail,targets} from './org-read.mjs';
import * as plan from './plan.mjs';
import * as org from './org-admin.mjs';
import * as reports from './reports.mjs';
import * as history from './history.mjs';
import * as analytics from './analytics.mjs';
import {expectedSchema} from './migrations.mjs';
import {previewV4,commitV4,importBatch} from './import-v4.mjs';
import {cycleRoutes} from './cycle/routes.mjs';
import * as people from './people-admin.mjs';
import * as salesUpload from './sales-upload.mjs';
import * as structure from './people-structure.mjs';
import * as pt from './structure-admin.mjs';
import * as su from './structure-upload.mjs';
import {DEMO_TOKEN_PREFIX} from './demo/store.mjs';
// The launcher compares these with its own folder, newest migration and current build before opening the browser.
const builtVersion=()=>import('node:fs/promises').then(f=>f.readFile(path.join(process.cwd(),process.env.STAP_DIST_DIR||'.next','stap-version.json'),'utf8')).then(JSON.parse).catch(()=>null);
const builtId=()=>import('node:fs/promises').then(f=>f.readFile(path.join(process.cwd(),process.env.STAP_DIST_DIR||'.next','BUILD_ID'),'utf8')).then(s=>s.trim()).catch(()=>null);
async function health({demo=false}={}){
 // the demo pages see only the build (no database, folder or installation details)
 if(demo)return {application:'People STAP Local',status:'ok',demo:true,build:await builtId(),version:await builtVersion()};
 const schema=(await query('SELECT max(id) id FROM public.stap_migration')).rows[0].id;
 return {application:'People STAP Local',status:'ok',installationId:runtime.installationId,codeFolder:process.cwd(),database:(await query('SELECT current_database() d')).rows[0].d,build:await builtId(),version:await builtVersion(),schema,expectedSchema:await expectedSchema(path.join(process.cwd(),'scripts'))};
}
// What GET session answers (live and demo).
const sessionOf=async actor=>({user:{id:actor.id,name:actor.display_name,email:actor.email},roles:[...new Set(actor.allAssignments.map(r=>r.role))],role:actor.role,csrf:actor.csrf,local:true,mustChangePassword:actor.must_change_password,scope:await scopeInfo(actor)});
// Every answer carries the id of the build that made it: a page from an older build asks to reload (app/net.js).
let BUILD=null;builtId().then(b=>{BUILD=b;});
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...(BUILD?{'X-STAP-Build':BUILD}:{}),...headers}});
async function body(req){
 if(!req.headers.get('content-type')?.startsWith('application/json'))fail('Use a JSON request.',400);
 const chunks=[];let size=0;const reader=req.body.getReader();for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1024*1024){await reader.cancel();fail('Request is too large.',413);}chunks.push(Buffer.from(value));}
 try{return JSON.parse(Buffer.concat(chunks).toString());}catch{fail('Invalid JSON request.',400);}
}
export async function handle(req,parts){
 try{
  checkOrigin(req);const route=parts.join('/'),method=req.method;
  // D-131: the demo has its own endpoints, session and data store (lib/demo/api.mjs)
  if(parts[0]==='demo'){const {handleDemo}=await import('./demo/api.mjs');return await handleDemo(req,parts.slice(1),{json,body,routeAs,health,sessionOf});}
  if(route==='health')return json(await health());
  if(route==='bootstrap'&&method==='GET')return json({needsSetup:!(await query('SELECT 1 FROM local_credential LIMIT 1')).rowCount&&!/^(1|true|yes)$/i.test(process.env.DISABLE_WEB_SETUP||'')});
  // First-run Admin setup in the browser. A server deployment turns it off and uses npm run create-admin.
  if(route==='setup'&&method==='POST'){if(/^(1|true|yes)$/i.test(process.env.DISABLE_WEB_SETUP||''))fail('Create the first Admin with npm run create-admin on the server.',403);const result=await setupAccount(await body(req));return json({ok:true},200,{'Set-Cookie':result.cookie});}
  if(route==='login'&&method==='POST'){const data=await body(req),result=await signIn(data.email,data.password);return json({ok:true},200,{'Set-Cookie':result.cookie});}
  // D-131: a demo token is never a live session, whatever cookie it comes in
  if(cookieToken(req).startsWith(DEMO_TOKEN_PREFIX))fail('A demo session cannot open the real app. Sign in with your own account.',403,{code:'DEMO_ON_LIVE'});
  const actor=await getSession(req);
  if(route==='session'&&method==='GET')return json(await sessionOf(actor));
  if(route==='logout'&&method==='POST'){await query('UPDATE app_session SET revoked_at=now() WHERE token_hash=$1',[hash(cookieToken(req))]);return json({ok:true},200,{'Set-Cookie':sessionCookie('',0)});}
  if(route==='password'&&method==='POST'){const d=await body(req);await changePassword(actor,d.current,d.password,(db,action,o)=>logActivity(db,actor,action,o));return json({ok:true});}
  // A one-time password opens nothing else until it is changed.
  if(actor.must_change_password)fail('Choose your own password first. The one-time password only lets you set a new one.',403,{mustChangePassword:true});
  return await routeAs(req,parts,actor);
 }catch(e){return errorResponse(e,req,parts);}
}
// Every route behind a session, for a live actor (handle) or a demo actor on its sandbox database (lib/demo/api.mjs).
export async function routeAs(req,parts,actor){
 try{
  const route=parts.join('/'),url=new URL(req.url),method=req.method;
  const log=(db,action,o)=>logActivity(db,actor,action,o);
  if(route==='accounts'&&method==='GET')return json(await listAccounts(actor));
  if(route==='accounts'&&method==='POST'){requireAdmin(actor);const d=await body(req);return json(d.role==='Salesperson'?await addSalespersonAccount(actor,d,log):await addGroupAccount(actor,d,log));}
  if(route==='accounts/salesperson-candidates'&&method==='GET'){requireAdmin(actor);return json(await salespersonCandidates());}
  // D-77: every role with its scope, replace a person, change a scope, remove a role
  if(route==='accounts/options'&&method==='GET')return json(await people.peopleOptions(actor));
  if(route==='accounts/roles'&&method==='POST')return json(await people.addRoleAccount(actor,await body(req),log));
  if(route==='accounts/replace'&&method==='POST')return json(await people.replacePerson(actor,await body(req),log));
  if(route==='accounts/scope'&&method==='POST')return json(await people.changeScope(actor,await body(req),log));
  if(route==='accounts/remove-role'&&method==='POST')return json(await people.removeRole(actor,await body(req),log));
  if(parts[0]==='accounts'&&parts.length===3&&method==='POST'){
   requireAdmin(actor);const d=await body(req);
   if(parts[2]==='issue-password')return json(await issuePassword(actor,parts[1],d.email,log));
   if(parts[2]==='active'){await setAccountActive(actor,parts[1],d.active,log);return json({ok:true});}
  }
  // Plan management for the Admin (D-82): every plan with its period, preview and confirm for reset / archive / delete
  if(parts[0]==='plans'){
   const {listPlans,previewAction,resetPlan,archivePlan,deletePlan}=await import('./cycle/plans.mjs');
   requireAdmin(actor);const [,id,what]=parts;
   if(!id&&method==='GET')return json(await listPlans(actor,{all:true}));
   if(id&&what==='preview'&&method==='GET')return json(await previewAction(actor,id,url.searchParams.get('action')));
   if(id&&method==='POST'){const d=await body(req);
    if(what==='reset')return json(await resetPlan(actor,id,d));
    if(what==='archive')return json(await archivePlan(actor,id,{...d,archive:true}));
    if(what==='unarchive')return json(await archivePlan(actor,id,{...d,archive:false}));
    if(what==='delete')return json(await deletePlan(actor,id,d));}
  }
  // FY planning cycle (docs/specs/target-planning-2027.md)
  if(parts[0]==='cycles'){const r=await cycleRoutes(actor,parts,method,url,()=>body(req));
   if(r?.file)return new Response(r.file,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="${r.name}"`,'Cache-Control':'no-store'}});
   return json(r);}
  if(route==='teams'&&method==='GET')return json(await teams(actor));
  if(parts[0]==='teams'&&parts.length===2&&method==='GET')return json(await teamDetail(actor,parts[1],url.searchParams.get('year')||2026));
  if(route==='targets'&&method==='GET')return json(await targets(actor,url.searchParams.get('year')||2026));
  // Admin setup: organisation and planning rules
  if(route==='org'&&method==='GET')return json(await org.organisation(actor));
  if(route==='org/teams'&&method==='POST')return json(await org.addTeam(actor,await body(req)));
  if(parts[0]==='org'&&parts[1]==='teams'&&parts.length===3&&method==='POST')return json(await org.updateTeam(actor,parts[2],await body(req)));
  if(route==='org/team-leaders'&&method==='POST')return json(await org.setTeamLeader(actor,await body(req)));
  if(route==='rules'&&method==='GET')return json(await org.rules());
  if(route==='rules'&&method==='POST')return json(await org.setRules(actor,await body(req)));
  // Reports (scoped)
  if(route==='reports/targets'&&method==='GET')return json(await reports.targetsByLevel(actor,url.searchParams.get('year')));
  // 2027 cascade
  if(route==='plan'&&method==='GET')return json(await plan.planOverview(actor));
  if(route==='plan/inbox'&&method==='GET')return json(await plan.inbox(actor));
  if(route==='plan/start'&&method==='POST')return json(await plan.startPlan(actor));
  if(route==='plan/group-target'&&method==='POST')return json(await plan.setGroupTarget(actor,await body(req)));
  if(route==='plan/check'&&method==='POST')return json(await plan.adminCheck(actor,await body(req)));
  if(route==='plan/approve'&&method==='POST')return json(await plan.stageDecision(actor,'approve',await body(req)));
  if(route==='plan/reject'&&method==='POST')return json(await plan.stageDecision(actor,'reject',await body(req)));
  if(parts[0]==='plan'&&parts[1]==='nodes'&&parts.length===3&&method==='GET')return json(await plan.nodeDetail(actor,parts[2]));
  if(parts[0]==='plan'&&parts[1]==='nodes'&&parts.length===4&&method==='POST'){
   const f={suggest:plan.suggest,split:plan.saveSplit,release:plan.release,submit:plan.submit,approve:plan.approve,reject:plan.reject,reopen:plan.reopen,seats:plan.addSeat,'seat-plan':plan.setSeatPlan}[parts[3]];
   if(f)return json(await f(actor,parts[2],await body(req)));
  }
  if(route==='activity'&&method==='GET')return json(await activityLog(actor,Object.fromEntries(url.searchParams)));
  if(route==='activity/export'&&method==='GET'){const buffer=await activityWorkbook(actor,Object.fromEntries(url.searchParams));return new Response(buffer,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="STAP-activity-log.xlsx"','Cache-Control':'no-store'}});}
  if(route==='imports/v4/preview'&&method==='POST'){
   requireAdmin(actor);if(Number(req.headers.get('content-length'))>11*1024*1024)fail('The workbook is larger than 10 MB.',413);
   const file=(await req.formData()).get('file');if(!file||!file.name?.toLowerCase().endsWith('.xlsx')||file.size>10*1024*1024)fail('Choose the sales targets workbook (.xlsx, up to 10 MB).');
   return json(await previewV4(actor,Buffer.from(await file.arrayBuffer()),file.name));
  }
  if(route==='imports/history/preview'&&method==='POST'){
   requireAdmin(actor);const file=(await req.formData()).get('file');if(!file||!file.name?.toLowerCase().endsWith('.xlsx')||file.size>10*1024*1024)fail('Choose the sales history workbook (.xlsx, up to 10 MB).');
   return json(await history.previewHistory(actor,Buffer.from(await file.arrayBuffer()),file.name));
  }
  // SPLIT_CLEANUP Part 6 (D-146): Data → "Upload sales history (Excel)" — preview, load (replaces the months in the file,
  // the version before is kept), restore an earlier version, cancel a preview, compare the run with the sheet. Admin only.
  if(route==='data/sales-upload/preview'&&method==='POST'){
   requireAdmin(actor);const file=(await req.formData()).get('file');if(!file||!file.name?.toLowerCase().endsWith('.xlsx')||file.size>10*1024*1024)fail('Choose the sales history workbook (.xlsx, up to 10 MB).');
   const buf=Buffer.from(await file.arrayBuffer()),sha=(await import('node:crypto')).createHash('sha256').update(buf).digest('hex');
   return json(await salesUpload.previewUpload(actor,buf,file.name,sha));
  }
  // SPLIT_CLEANUP Part 4 (D-147): the people structure by "Reports to" — import (preview → load), list, change a manager. Admin only.
  if(route==='data/people-structure/preview'&&method==='POST'){
   requireAdmin(actor);const file=(await req.formData()).get('file');if(!file||!file.name?.toLowerCase().endsWith('.xlsx')||file.size>10*1024*1024)fail('Choose the structure workbook (.xlsx, up to 10 MB).');
   const buf=Buffer.from(await file.arrayBuffer());return json(await structure.previewStructure(actor,buf,file.name,(await import('node:crypto')).createHash('sha256').update(buf).digest('hex')));
  }
  if(parts[0]==='data'&&parts[1]==='people-structure'&&parts.length===4&&parts[3]==='load'&&method==='POST')return json(await structure.loadStructure(actor,parts[2]));
  if(route==='people/structure'&&method==='GET')return json(await structure.structure(actor));
  if(parts[0]==='people'&&parts.length===3&&parts[2]==='reports-to'&&method==='POST')return json(await structure.setReportsTo(actor,parts[1],await body(req)));
  // ADMIN_ONLY_STRUCTURE (D-154, D-156): Admin › People & Teams — teams and people, Admin only (403 for everyone else)
  // ADMIN_ONLY_STRUCTURE Part 3 (D-157): Data › Upload people & teams (template or the older format) — Admin only
  if(route==='data/structure-upload/preview'&&method==='POST'){
   (await import('./policy.mjs')).requireStructureAdmin(actor);const file=(await req.formData()).get('file');if(!file||!file.name?.toLowerCase().endsWith('.xlsx')||file.size>10*1024*1024)fail('Choose the people & teams workbook (.xlsx, up to 10 MB).');
   const buf=Buffer.from(await file.arrayBuffer());return json(await su.previewUpload(actor,buf,file.name,(await import('node:crypto')).createHash('sha256').update(buf).digest('hex')));
  }
  if(route==='data/structure-upload'&&method==='GET')return json(await su.uploadVersions(actor));
  if(parts[0]==='data'&&parts[1]==='structure-upload'&&parts.length===4&&method==='POST'){
   const b=await body(req);
   if(parts[3]==='load')return json(await su.loadUpload(actor,parts[2],b));
   if(parts[3]==='restore')return json(await su.restoreUpload(actor,parts[2]));
  }
  // ADMIN_ONLY_STRUCTURE Part 5 (D-158): Data › Upload prognosis — preview, load, versions, compare (Admin only)
  if(route==='data/prognosis-upload/preview'&&method==='POST'){
   requireAdmin(actor);const file=(await req.formData()).get('file');if(!file||!file.name?.toLowerCase().endsWith('.xlsx')||file.size>10*1024*1024)fail('Choose the prognosis workbook (.xlsx, up to 10 MB).');
   const buf=Buffer.from(await file.arrayBuffer()),pu=await import('./prognosis-upload.mjs');
   return json(await pu.previewUpload(actor,url.searchParams.get('cycle'),buf,file.name,(await import('node:crypto')).createHash('sha256').update(buf).digest('hex')));
  }
  if(route==='data/prognosis-upload'&&method==='GET')return json(await (await import('./prognosis-upload.mjs')).uploadVersions(actor,url.searchParams.get('cycle')));
  if(route==='data/prognosis-upload/compare'&&method==='GET')return json(await (await import('./prognosis-upload.mjs')).compare(actor,url.searchParams.get('cycle'),url.searchParams.get('batch')));
  if(parts[0]==='data'&&parts[1]==='prognosis-upload'&&parts.length===4&&parts[3]==='load'&&method==='POST'){await body(req);return json(await (await import('./prognosis-upload.mjs')).loadUpload(actor,parts[2]));}
  if(route==='people-teams'&&method==='GET')return json(await pt.peopleAndTeams(actor));
  if(parts[0]==='people-teams'&&['teams','people'].includes(parts[1])&&method==='POST'){
   const b=await body(req),save=parts[1]==='teams'?pt.saveTeam:pt.savePerson;
   if(parts.length===2)return json(await save(actor,null,b,{create:true}));
   if(parts.length===3)return json(await save(actor,decodeURIComponent(parts[2]),b));
   if(parts.length===4&&parts[1]==='teams'&&parts[3]==='delete')return json(await pt.deleteTeam(actor,decodeURIComponent(parts[2])));
  }
  // D-155: the Admin approves / rejects a manager's request for a new position
  if(parts[0]==='hire-requests'&&parts.length===3&&parts[2]==='decide'&&method==='POST')return json(await (await import('./cycle/hire-requests.mjs')).decideHire(actor,parts[1],await body(req)));
  // D-157: the three upload templates, served as they are (Admin only)
  if(parts[0]==='data'&&parts[1]==='templates'&&parts.length===3&&method==='GET'){
   requireAdmin(actor);const name={structure:'STAP_Template_Structure.xlsx',sales:'STAP_Template_Sales_History.xlsx',prognosis:'STAP_Template_Prognosis.xlsx'}[parts[2]];if(!name)fail('Unknown template.',404);
   const buf=await (await import('node:fs/promises')).readFile(path.join(process.cwd(),'docs','implementation','templates',name));
   return new Response(buf,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="${name}"`,'Cache-Control':'no-store'}});
  }
  if(route==='data/sales-upload'&&method==='GET')return json(await salesUpload.uploadVersions(actor));
  if(route==='data/sales-upload/apply-settings'&&method==='POST')return json(await salesUpload.applySettings(actor,await body(req)));
  if(route==='data/sales-upload/compare'&&method==='GET')return json(await salesUpload.compareUpload(actor,url.searchParams.get('cycle')));
  if(parts[0]==='data'&&parts[1]==='sales-upload'&&parts.length===4&&method==='POST'){
   const b=await body(req);
   if(parts[3]==='load')return json(await salesUpload.loadUpload(actor,parts[2],b));
   if(parts[3]==='restore')return json(await salesUpload.restoreUpload(actor,parts[2]));
   if(parts[3]==='cancel')return json(await salesUpload.cancelUpload(actor,parts[2]));
  }
  if(parts[0]==='imports'&&parts.length===3&&parts[2]==='commit'&&method==='POST'){
   requireAdmin(actor);const kind=(await query('SELECT kind FROM import_batch WHERE id::text=$1',[parts[1]])).rows[0]?.kind;
   return json(kind==='sales_history'?await history.commitHistory(actor,parts[1]):await commitV4(actor,parts[1]));
  }
  if(route==='history/template'&&method==='GET')return new Response(await history.templateForApp(actor),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="STAP-Sales-History-Template.xlsx"','Cache-Control':'no-store'}});
  if(route==='reports/actuals'&&method==='GET')return json(await analytics.actualVsTarget(actor,url.searchParams.get('year'),url.searchParams.get('through')));
  if(route==='reports/prognosis'&&method==='GET')return json(await analytics.prognosis(actor));
  if(route==='reports/forecast'&&method==='GET')return json(await analytics.latestForecast(actor));
  if(route==='forecast/run'&&method==='POST')return json(await analytics.runForecast(actor));
  if(parts[0]==='imports'&&parts.length===2&&method==='GET')return json(await importBatch(actor,parts[1]));
  // SMTP comes from the environment (SMTP_*); the Admin sees whether it is set, never the password.
  // D-134: the live Admin's demo period (status, enable / disable, end date, reset every sandbox), audited
  if(route==='demo-period'&&method==='GET'){const {demoPeriod}=await import('./demo/period.mjs');return json(await demoPeriod(actor));}
  if(route==='demo-period'&&method==='POST'){const {changeDemoPeriod}=await import('./demo/period.mjs');return json(await changeDemoPeriod(actor,await body(req)));}
  if(route==='demo-period/reset-sandboxes'&&method==='POST'){await body(req);const {resetDemoSandboxes}=await import('./demo/period.mjs');return json(await resetDemoSandboxes(actor));}
  if(route==='email'&&method==='GET'){requireAdmin(actor);const c=mailConfig();return json(c?{configured:true,host:c.host,port:c.port,secure:c.secure,from:c.from,user:c.user}:{configured:false});}
  fail('Route not found.',404);
 }catch(e){return errorResponse(e,req,parts);}
}
function errorResponse(e,req,parts){
 {
  if(e instanceof AppError)return json({error:e.message,details:e.details},e.status);
  if(e.code==='23505')return json({error:'A record with this stable ID, assignment or email already exists.'},409);
  if(['23503','23514','22P02','22003','22001'].includes(e.code))return json({error:'The data does not match the required IDs, scope, decimal limits or field format.'},422);
  if(e.code==='P0001')return json({error:e.message},422);
  const detail=`${e.code||e.name||'Error'}: ${String(e.message||e).replace(/postgresql:\/\/\S+/g,'[database]').slice(0,300)}`;
  console.error(`[${new Date().toISOString()}] STAP request failed: ${req.method} ${parts.join('/')} — ${detail}`);
  return json({error:'The local server could not complete this request. Your transaction was not committed.',detail},500);
 }
}
