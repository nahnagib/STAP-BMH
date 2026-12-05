// HTTP routes of the planning cycle: /api/cycles/... Dispatched from lib/api.mjs#handle (same session, CSRF,
// envelope and error mapping). Every handler checks role and organisational scope itself.
import {employeeOf} from '../segment-scope.mjs';
import {nextApprover} from '../engine/hierarchy.mjs';
import {requireTargetPublished,publishedSegments} from './submission.mjs';
import {query,fail} from '../db.mjs';
import * as cycle from './cycle.mjs';
import * as forecasts from './forecasts.mjs';
import * as setup from './setup.mjs';
import * as workforce from './workforce.mjs';
import * as allocation from './allocation.mjs';
import * as split from './split.mjs';
import * as splitView from './split-view.mjs';
import * as preflight from './preflight.mjs';
import * as approvals from './approvals.mjs';
import * as reports from './reports.mjs';
import {getCycle,loadTree,loadCells} from './store.mjs';
import {visibleNodes,seesAll} from './access.mjs';
import * as plans from './plans.mjs';
import * as homePage from './home.mjs';
import * as review from './review.mjs';
import * as tower from './tower.mjs';
import * as targets from './targets.mjs';
import * as segments from './segments.mjs';

async function summary(actor,id){
 const c=await getCycle({query},id),ctx=await loadTree({query},c.id),cells=await loadCells({query});
 const basics=c.archived_at||c.deleted_at?false:['DRAFT','ADMIN_SETUP'].includes(c.status)||(['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)&&await plans.nothingSubmitted({query},c));
 const cut=await cycle.effectiveCutoff({query},c);
 const nodes=visibleNodes(actor,ctx);
 // rule 1 (D-83): the waiting screen — is the target of every channel this person works in published?
 const pub=await publishedSegments({query},c),segs=[...new Set(nodes.map(n=>n.segment_id).filter(Boolean))];
 const targetPublished=seesAll(actor)||actor.role==='Salesperson'||segs.every(x=>pub.has(x));
 // slice 1 (D-84): Reviews only for someone a level below submits to; a director's own workforce gate
 const me=employeeOf(actor),hasReviews=!!me&&ctx.nodes.some(n=>n.node_type!=='EMPLOYEE_ASSIGNMENT'&&n.node_type!=='DIRECTOR'&&n.responsible_employee_key&&n.responsible_employee_key!==me&&nextApprover(ctx.ix,n.id)?.employeeKey===me);
 // D-115: the stage strip of the Admin and the executives shows where each segment is
 const segRows=seesAll(actor)?await segments.loadSegments({query},c):null;
 const segSummary=segRows?Object.entries(cells.filter(x=>x.active).map(x=>segments.statusOf(segRows,c,x.id)).reduce((m,s)=>({...m,[s]:(m[s]||0)+1}),{})).map(([status,n])=>({status,n})):null;
 const myDirector=actor.role==='Director'?nodes.find(n=>n.node_type==='DIRECTOR'&&n.responsible_employee_key===me):null;
 const workforceDone=!!myDirector&&!!(await query('SELECT 1 FROM workforce_gate WHERE cycle_id=$1 AND org_node_id=$2',[c.id,myDirector.id])).rowCount;
 // VOLUME_PLAN Part 4 (D-124): each channel moves on its own — where each director's workforce planning stands, and
 // whether every channel this person works in may split now (never "waiting for the other director")
 const gateSet=new Set((await query('SELECT org_node_id FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows.map(r=>r.org_node_id));
 const dirs=ctx.nodes.filter(n=>n.node_type==='DIRECTOR'),segCode=id=>cells.find(x=>x.segment_id===id)?.segment_code||null;
 const channels=dirs.map(d=>({channel:segCode(d.segment_id),director:d.name,workforceDone:gateSet.has(d.id)}));
 const mineDirs=dirs.filter(d=>segs.includes(d.segment_id));
 const channelOpen=['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)?(seesAll(actor)||!mineDirs.length||mineDirs.every(d=>gateSet.has(d.id))):!['DRAFT','ADMIN_SETUP','WORKFORCE_PLANNING'].includes(c.status);
 const waitingFor=mineDirs.filter(d=>!gateSet.has(d.id)).map(d=>({channel:segCode(d.segment_id),director:d.name}));
 const hasFinal=!!(await query("SELECT 1 FROM segment_state WHERE cycle_id=$1 AND plan_version=$2 AND status='FINALIZED' LIMIT 1",[c.id,c.current_version])).rowCount;   // D-151
 const ps=c.config||{},prognosisSource=ps.prognosisSource==='UPLOADED'&&ps.prognosisUpload?{kind:'UPLOADED',at:ps.prognosisUploadAt||null,file:ps.prognosisUploadFile||null}:{kind:'CALCULATED'};   // D-158: the label next to "Prognosis {y}"
 return {cycle:{prognosisSource,hasFinal,approvalChain:(await import('../engine/workflow.mjs')).chainOf(c.config),id:c.id,planningYear:c.planning_year,name:c.name,period:plans.periodText(c),state:c.deleted_at?'DELETED':c.archived_at?'ARCHIVED':'ACTIVE',basicsEditable:basics,status:c.status,version:c.row_version,currentVersion:c.current_version,referenceVersion:c.reference_version,targetPublished,hasReviews,workforceDone,channelOpen,channels,waitingFor,segments:segSummary,segmentStages:segRows?cells.filter(x=>x.active).map(x=>({cell:x.id,status:segments.statusOf(segRows,c,x.id)})):null,configVersion:c.config_version,
   historicalCutoff:String(c.historical_cutoff_date),effectiveCutoff:c.provisional_accepted_at&&c.effective_data_cutoff_date?String(c.effective_data_cutoff_date):cut.date,provisional:cut.provisional,
   provisionalAcceptedAt:c.provisional_accepted_at,launchedAt:c.launched_at,approvedAt:c.approved_at,lockedAt:c.locked_at,
   config:seesAll(actor)||actor.role==='Director'?c.config:{currency:c.config.currency,moneyDecimals:c.config.moneyDecimals,volumeDecimals:c.config.volumeDecimals}},
  cells:cells.map(x=>({id:x.id,company:x.company_code,companyId:x.company_id,channel:x.segment_code,channelId:x.segment_id,unit:x.unit_code,active:x.active})),
  org:nodes.map(n=>({id:n.id,parent:n.parent_id,type:n.node_type,name:n.name,channelId:n.segment_id,companyId:n.company_id,responsible:n.responsible_employee_key,team:n.team_key,member:n.workforce_member_id}))};
}

// Returns a result object, or undefined when the route is not a cycle route.
export async function cycleRoutes(actor,parts,method,url,readBody){
 if(parts[0]!=='cycles')return undefined;
 const [,id,action,...rest]=parts;
 if(!id&&method==='GET')return cycle.listCycles(actor);
 if(!id&&method==='POST')return cycle.createCycle(actor,await readBody());
 // an archived plan is read-only and hidden from users; a deleted plan is gone for everyone (D-82)
 if(id)plans.requireVisible(actor,await getCycle({query},id));
 if(action==='cutoff'&&method==='POST')return cycle.editCutoff(actor,id,await readBody());
 if(id&&!action&&method==='GET')return summary(actor,id);
 if(action==='forecasts'){
  if(method==='POST'&&rest[0]==='run')return forecasts.recalculate(actor,id,await readBody());
  if(method==='POST'&&rest[0]==='refresh')return forecasts.refreshPrognosis(actor,id,await readBody());   // D-126
  if(method==='GET'&&rest.length<=1)return forecasts.readForecasts(actor,id,rest[0]||null);
 }
 // Admin setup (§14)
 if(action==='matrix'&&method==='GET')return setup.getMatrix(actor,id);
 if(action==='references'&&rest[0]==='preview'&&method==='POST')return setup.previewReferences(actor,id,await readBody());
 if(action==='references'&&!rest.length&&method==='POST')return setup.saveReferences(actor,id,await readBody());
 if(action==='readiness'&&method==='GET')return setup.getReadiness(actor,id);
 if(action==='guide'&&method==='GET')return setup.guide(actor,id);
 if(action==='suggestions'&&method==='GET')return setup.getSuggestions(actor,id);
 // Approvals (§17–§20)
 if(action==='approvals'&&method==='GET'&&!rest.length)return approvals.inbox(actor,id);
 // D-91: Reviews, problems first (read-only; approve / send back stay the workflow routes)
 if(action==='reviews'&&method==='GET'&&!rest.length)return review.reviewList(actor,id);
 if(action==='scopes'&&method==='POST'&&rest.length===2&&rest[1]==='reopen-acting')return (await import('./approvals.mjs')).reopenActing(actor,id,rest[0]);   // D-140
 if(action==='group'&&method==='GET'&&!rest.length)return (await import('./group.mjs')).groupOverview(actor,id);   // REVIEWS_CCO Part 8.2
 if(action==='reviews'&&method==='GET'&&rest[0]==='export'&&rest.length===1)return {file:await review.reviewsWorkbook(actor,id,{lang:url.searchParams.get('lang')}),name:'STAP-reviews.xlsx'};   // REVIEWS_CCO Part 2
 if(action==='reviews'&&method==='GET'&&rest.length===1)return review.reviewPage(actor,id,rest[0]);
 // D-92: the executives' Approve page and the Admin's Control Tower (read-only; role checked inside)
 if(action==='approve'&&method==='GET'&&!rest.length)return tower.approveOverview(actor,id);
 if(action==='tower'&&method==='GET'&&!rest.length)return tower.controlTower(actor,id);
 if(action==='return'&&method==='POST')return approvals.returnScope(actor,id,await readBody());
 if(action==='gate'&&method==='GET')return approvals.getGate(actor,id);
 if(action==='gate'&&method==='POST')return approvals.adminGate(actor,id,await readBody());
 if(action==='executive'&&method==='POST'&&rest[0]==='approve')return approvals.executiveApprove(actor,id,await readBody());
 // D-112: per-segment approval — the Admin sends a segment to the CCO, each executive approves or returns it at their stage
 if(action==='segments'&&method==='GET'&&!rest.length)return segments.segmentsOverview(actor,id);
 if(action==='segments'&&method==='GET'&&rest.length===1)return segments.segmentPage(actor,id,rest[0]);
 if(action==='segments'&&method==='POST'&&rest[0]==='send')return segments.adminSend(actor,id,await readBody());
 if(action==='segments'&&method==='POST'&&rest[0]==='approve')return segments.executiveApprove(actor,id,await readBody());
 if(action==='segments'&&method==='POST'&&rest[0]==='return')return segments.executiveReturn(actor,id,await readBody());
 // Reporting (§21, §22, §24)
 // D-94: Monthly Targets / My Target — finalized monthly rows of my scopes and people; the locked state before
 if(method==='GET'&&action==='targets'&&!rest.length)return targets.targetsOverview(actor,id);
 if(method==='GET'&&action==='targets'&&rest[0]==='export'&&rest.length===1)return {file:await targets.targetsWorkbook(actor,id,{lang:url.searchParams.get('lang'),node:url.searchParams.get('node')}),name:'STAP-monthly-targets.xlsx'};
 if(method==='GET'&&action==='targets'&&rest.length===1)return targets.targetView(actor,id,rest[0],{cell:url.searchParams.get('cell')});
 if(method==='GET'&&action==='monthly'&&!rest.length)return reports.monthlyReport(actor,id,{level:url.searchParams.get('level')||'employee'});
 if(method==='GET'&&action==='monthly'&&rest[0]==='export')return {file:await reports.monthlyWorkbook(actor,id,{level:url.searchParams.get('level')||'employee'}),name:'STAP-monthly-targets.xlsx'};
 if(method==='GET'&&action==='dashboard')return reports.dashboard(actor,id);
 if(method==='GET'&&action==='audit')return reports.auditTrail(actor,id,Object.fromEntries(url.searchParams));
 if(method==='GET'&&action==='mine')return reports.myTargets(actor,id);
 // Home (slice 2, D-85): next action, sent back, waiting on others; "Send reminder"
 if(method==='GET'&&action==='home')return homePage.home(actor,id);
 if(method==='POST'&&action==='remind')return homePage.remind(actor,id,await readBody());
 // D-158: which prognosis the plan shows (Calculated / Uploaded), Admin only
 if(action==='prognosis-source'&&method==='POST'&&!rest.length)return (await import('../prognosis-upload.mjs')).setSource(actor,id,await readBody());
 // D-155: requests for a new position (a manager asks, the Admin decides on People & Teams)
 if(action==='hire-requests'&&!rest.length){const h=await import('./hire-requests.mjs');
  if(method==='GET')return h.myRequests(actor,id);
  if(method==='POST')return h.requestHire(actor,id,await readBody());}
 // D-154: a change of teams or people in a plan is the Admin's (403 before any other check, whatever the screen sends)
 if(action==='workforce'&&method==='POST'&&!['complete','reopen'].includes(rest[0]))(await import('../policy.mjs')).requireStructureAdmin(actor);
 // UX redesign rule 1 (D-83): a field user's workspace stays locked until their channel's target is published
 if(['workforce','scopes','split'].includes(action))await requireTargetPublished({query},actor,await getCycle({query},id));
 // Workforce planning (§15)
 if(action==='workforce'){
  if(method==='GET'&&!rest.length)return workforce.getWorkforce(actor,id);
  if(method==='GET'&&rest[0]==='export')return {file:await workforce.workforceWorkbook(actor,id,{lang:url.searchParams.get('lang')}),name:'STAP-workforce.xlsx'};
  if(method==='POST'){
   const [what,target]=rest,b=await readBody();
   if(what==='hires'&&!target)return workforce.addPlannedHire(actor,id,b);
   if(what==='hires'&&target)return workforce.updatePlannedHire(actor,id,target,b);
   if(what==='teams'&&!target)return workforce.createTeam(actor,id,b);
   if(what==='teams'&&target&&rest[2]==='move')return workforce.moveTeam(actor,id,target,b);
   if(what==='team-leader'&&target)return workforce.assignTeamLeader(actor,id,target,b);
   if(what==='move'&&target)return workforce.moveMember(actor,id,target,b);
   if(what==='members'&&!target)return workforce.addExistingMember(actor,id,b);
   if(what==='refresh'&&!target)return workforce.refreshFromRecords(actor,id,b);
   if(what==='members'&&target&&!rest[2])return workforce.updateMember(actor,id,target,b);
   if(what==='members'&&target&&rest[2]==='remove')return workforce.removeMember(actor,id,target,b);
   if(what==='members'&&target&&rest[2]==='restore')return workforce.restoreMember(actor,id,target,b);
   if(what==='complete')return workforce.completeWorkforce(actor,id,b);
   if(what==='reopen')return workforce.reopenWorkforce(actor,id,b);
  }
 }
 // D-100: Split my target — one row per direct report, drill-down read-only below my level
 if(action==='split'){
  const [node,what]=rest;
  if(method==='GET'&&!what)return splitView.splitView(actor,id,node||null,{cell:url.searchParams.get('cell')});
  if(method==='POST'&&node&&what==='preview')return splitView.previewTrend(actor,id,node,await readBody());
  if(method==='POST'&&node&&what==='save')return splitView.saveView(actor,id,node,await readBody());
  if(method==='POST'&&node&&what==='send')return splitView.sendView(actor,id,node,await readBody());
  if(method==='POST'&&node&&what==='seasonality')return splitView.saveSeason(actor,id,node,await readBody());
  if(method==='POST'&&node&&what==='season-fill')return splitView.seasonFill(actor,id,node,await readBody());   // SPLIT_CLEANUP Part 3: a preview only
 }
 // Allocation and the planning table (§13, §16)
 // RETURNED_STEP Part 2 (D-151): the final plan person by person (scope checked inside), and its Excel export
 if(action==='final-plan'&&method==='GET'){const fp=await import('./final-plan.mjs');
  if(!rest.length)return fp.finalPlan(actor,id);
  if(rest[0]==='export')return {file:await fp.finalWorkbook(actor,id,{lang:url.searchParams.get('lang')}),name:'STAP-final-plan.xlsx'};}
 if(action==='scopes'&&!rest.length&&method==='GET')return allocation.myScopes(actor,id);
 if(action==='scopes'&&rest[0]){
  const [node,what]=rest;
  // D-88: Split Target — the table with the info block, seasonality and monthly split; its Excel export
  if(method==='GET'&&!what)return split.splitTable(actor,id,node,{cell:url.searchParams.get('cell')});
  // D-90: the Submit page's pre-flight checklist (the same blockers as Submit, each with where to fix it)
  if(method==='GET'&&what==='preflight')return preflight.preflight(actor,id,node);
  if(method==='GET'&&what==='export')return {file:await split.splitWorkbook(actor,id,node,{lang:url.searchParams.get('lang')}),name:'STAP-split-target.xlsx'};
  if(method==='POST'&&what==='allocations')return allocation.saveAllocations(actor,id,node,await readBody());
  if(method==='POST'&&what==='assist')return allocation.assist(actor,id,node,await readBody());
  if(method==='POST'&&what==='acting')return allocation.setActing(actor,id,node,await readBody());
  if(method==='POST'&&what==='send')return allocation.sendToTeam(actor,id,node);
  if(method==='POST'&&what==='submit')return approvals.submitScope(actor,id,node,await readBody());
  if(method==='POST'&&what==='approve')return approvals.approveScope(actor,id,node,await readBody());
 }
 if(method==='POST'){
  const f={config:cycle.updateConfig,'begin-setup':cycle.beginSetup,'accept-provisional':setup.acceptProvisional,launch:setup.launch}[action];
  if(f&&!rest.length)return f(actor,id,await readBody());
 }
 fail('Route not found.',404);
}
