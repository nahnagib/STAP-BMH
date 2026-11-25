// Phase 2 — Workforce planning by the channel directors (§15). Existing workforce, planned recruitment, teams and
// Team Leaders, the Complete Workforce Planning gate, and audited revisions afterwards.
import {query,transaction,fail} from '../db.mjs';
import {D,fixed} from '../engine/decimal.mjs';
import {effectiveMonths,strengthScore,classify} from '../engine/forecast.mjs';
import {subtree,ancestors,validateTree,isScope,companyOf,indexTree} from '../engine/hierarchy.mjs';
import {isDate,gradeWeight} from './config.mjs';
import {getCycle,loadTree,loadCells,cellOf} from './store.mjs';
import {requireDirector,directorNodeOf,seesAll} from './access.mjs';
import {moveCycle,effectiveCutoff} from './cycle.mjs';
import {cycleAudit} from './audit.mjs';
import {runForecasts,currentRun,runLines} from './forecasts.mjs';
import {ensureScope,invalidateAbove,setScope,scopeRow} from './workflow.mjs';

const GRADES=['Junior','Mid','Senior'];
const s6=x=>fixed(x,6);
const memberRow=(m,node,cfg,year,line,cutoff)=>{
 const em=m.kind==='PLANNED'&&m.expected_joining_date?effectiveMonths(String(m.expected_joining_date),m.probation_months??cfg.probationMonths,cfg.effectiveMonthsPolicy,year):null;
 const months=em?em.months:12,w=gradeWeight(cfg,m.grade);
 return {id:m.id,kind:m.kind,status:m.status,employee:m.employee_key,name:m.title,companyId:m.company_id,channelId:m.segment_id,grade:m.grade,
  employmentStart:m.employment_start?String(m.employment_start):null,employmentStartInferred:m.employment_start_inferred,
  expectedJoining:m.expected_joining_date?String(m.expected_joining_date):null,probationMonths:m.probation_months??cfg.probationMonths,
  probationEnd:em?.probationEnd??null,targetStart:em?em.targetStart:null,effectiveMonths:months,strengthScore:s6(strengthScore(w,months)),
  category:line?.category??(cutoff?classify({kind:m.kind,employmentStart:m.employment_start?String(m.employment_start):null},{effectiveCutoff:cutoff}):null),
  node:node?.id??null,nodeVersion:node?.row_version??null,parent:node?.parent_id??null,placed:!!node,version:m.row_version};
};
export async function getWorkforce(actor,id){
 const c=await getCycle({query},id),ctx=await loadTree({query},c.id);
 let directors=ctx.nodes.filter(n=>n.node_type==='DIRECTOR');
 if(!seesAll(actor)){const d=directorNodeOf(actor,ctx);if(!d)fail('Workforce planning is for the channel directors.',403);directors=[d];}
 const run=await currentRun({query},c),lines=run?await runLines({query},run.id):new Map(),cut=await effectiveCutoff({query},c);
 const gates=new Map((await query('SELECT org_node_id,completed_at FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows.map(r=>[r.org_node_id,r.completed_at]));
 const nodeOf=new Map(ctx.nodes.filter(n=>n.workforce_member_id).map(n=>[n.workforce_member_id,n]));
 return {status:c.status,channels:directors.map(d=>{
  const inTree=new Set(subtree(ctx.ix,d.id).map(n=>n.id));
  const members=[...ctx.members.values()].filter(m=>m.segment_id===d.segment_id);
  return {director:{id:d.id,name:d.name,channelId:d.segment_id,responsible:d.responsible_employee_key},completedAt:gates.get(d.id)||null,
   structure:subtree(ctx.ix,d.id).filter(n=>n.node_type!=='EMPLOYEE_ASSIGNMENT').map(n=>({id:n.id,parent:n.parent_id,type:n.node_type,name:n.name,companyId:n.company_id,teamLeader:n.responsible_employee_key,team:n.team_key,version:n.row_version})),
   members:members.map(m=>memberRow(m,inTree.has(nodeOf.get(m.id)?.id)?nodeOf.get(m.id):null,c.config,c.planning_year,lines.get(m.id),cut.date))};
 })};
}
// Common guard: a director edits their own channel during workforce planning, before completing the gate.
async function editing(db,actor,id){
 const c=await getCycle(db,id,{lock:true}),ctx=await loadTree(db,c.id),d=requireDirector(actor,ctx);
 if(c.status!=='WORKFORCE_PLANNING')fail('The workforce can be changed during workforce planning only. Reopen it to make a revision.',409);
 if((await db.query('SELECT 1 FROM workforce_gate WHERE cycle_id=$1 AND org_node_id=$2',[c.id,d.id])).rowCount)fail('You completed workforce planning. Reopen it to make a revision.',409);
 const inScope=nodeId=>{const n=ctx.ix.byId.get(nodeId);if(!n||!subtree(ctx.ix,d.id).some(x=>x.id===nodeId))fail('This node is not in your channel.',403);return n;};
 return {c,ctx,d,inScope};
}
const checkVer=(row,v)=>{if(v===undefined||String(row.row_version)!==String(v))fail('This record changed since you opened it. Reload before saving.',409);};
async function validateAfter(db,c){const t=await loadTree(db,c.id),e=validateTree(t.nodes,{members:t.members});if(e.length)fail(e.map(x=>x.message).join(' '),422,{errors:e});}

export async function addPlannedHire(actor,id,{title,parent,grade,joiningDate,probationMonths,companyId}={}){
 return transaction(async db=>{
  const {c,ctx,d,inScope}=await editing(db,actor,id),p=inScope(parent);
  if(p.node_type==='EMPLOYEE_ASSIGNMENT')fail('Place the hire under the director, a manager or a team.');
  if(!String(title||'').trim())fail('Give the vacancy a title.');
  if(!GRADES.includes(grade))fail('Choose the grade: Junior, Mid or Senior.');
  if(!isDate(joiningDate))fail('Enter the expected joining date.');
  if(joiningDate>String(c.forecast_end_date))fail(`The joining date must be on or before ${String(c.forecast_end_date)}.`);
  const company=companyOf(ctx.ix,p.id)||companyId;if(!company)fail('Choose the company for a hire placed directly under the director.');
  if(companyId&&companyOf(ctx.ix,p.id)&&companyId!==companyOf(ctx.ix,p.id))fail('The company differs from the reporting line.');
  const pm=probationMonths===undefined||probationMonths===null||probationMonths===''?null:Number(probationMonths);
  if(pm!==null&&(!Number.isInteger(pm)||pm<0||pm>12))fail('Probation is 0–12 months.');
  const m=(await db.query(`INSERT INTO workforce_member(cycle_id,kind,title,company_id,segment_id,grade,expected_joining_date,probation_months,status,created_by) VALUES($1,'PLANNED',$2,$3,$4,$5,$6,$7,'PLANNED',$8) RETURNING *`,
   [c.id,String(title).trim(),company,d.segment_id,grade,joiningDate,pm,actor.id])).rows[0];
  const n=(await db.query(`INSERT INTO org_node(cycle_id,parent_id,node_type,name,segment_id,company_id,workforce_member_id,effective_from) VALUES($1,$2,'EMPLOYEE_ASSIGNMENT',$3,$4,$5,$6,$7) RETURNING id`,[c.id,p.id,m.title,d.segment_id,company,m.id,joiningDate])).rows[0];
  await validateAfter(db,c);
  await cycleAudit(db,actor,{action:'PLANNED_HIRE_ADDED',entityType:'workforce_member',entityId:m.id,cycleId:c.id,version:c.current_version,after:{...m,node:n.id,parent:p.id},scope:{director:d.id}});
  return {id:m.id,node:n.id};
 });
}
export async function updatePlannedHire(actor,id,memberId,{title,grade,joiningDate,probationMonths,cancel=false,version}={}){
 return transaction(async db=>{
  const {c,ctx,d}=await editing(db,actor,id);
  const m=(await db.query('SELECT * FROM workforce_member WHERE id=$1 AND cycle_id=$2 FOR UPDATE',[memberId,c.id])).rows[0];
  if(!m||m.kind!=='PLANNED'||m.segment_id!==d.segment_id)fail('Planned hire not found in your channel.',404);checkVer(m,version);
  if(cancel){
   await db.query("UPDATE workforce_member SET status='CANCELLED',updated_at=now(),row_version=row_version+1 WHERE id=$1",[m.id]);
   await db.query('UPDATE org_node SET is_active=false,row_version=row_version+1 WHERE workforce_member_id=$1',[m.id]);
  }else{
   if(grade!==undefined&&!GRADES.includes(grade))fail('Choose the grade: Junior, Mid or Senior.');
   if(joiningDate!==undefined&&(!isDate(joiningDate)||joiningDate>String(c.forecast_end_date)))fail('Enter a valid joining date in or before the planning year.');
   await db.query('UPDATE workforce_member SET title=coalesce($2,title),grade=coalesce($3,grade),expected_joining_date=coalesce($4::date,expected_joining_date),probation_months=CASE WHEN $5::boolean THEN $6 ELSE probation_months END,updated_at=now(),row_version=row_version+1 WHERE id=$1',
    [m.id,title?String(title).trim():null,grade??null,joiningDate??null,probationMonths!==undefined,probationMonths===''||probationMonths===null||probationMonths===undefined?null:Number(probationMonths)]);
   if(title)await db.query('UPDATE org_node SET name=$2 WHERE workforce_member_id=$1',[m.id,String(title).trim()]);
  }
  const after=(await db.query('SELECT * FROM workforce_member WHERE id=$1',[m.id])).rows[0];
  await cycleAudit(db,actor,{action:cancel?'PLANNED_HIRE_CANCELLED':'PLANNED_HIRE_CHANGED',entityType:'workforce_member',entityId:m.id,cycleId:c.id,version:c.current_version,before:m,after,scope:{director:d.id}});
  return {ok:true};
 });
}
export async function createTeam(actor,id,{name,parent,companyId}={}){
 return transaction(async db=>{
  const {c,ctx,d,inScope}=await editing(db,actor,id),p=inScope(parent);
  if(!['DIRECTOR','MANAGER'].includes(p.node_type))fail('A team reports to the director or a manager.');
  if(!String(name||'').trim())fail('Give the team a name.');
  const company=p.company_id||companyId;if(!company)fail('Choose the team’s company.');
  if(p.company_id&&companyId&&companyId!==p.company_id)fail('The company differs from the manager’s.');
  const n=(await db.query(`INSERT INTO org_node(cycle_id,parent_id,node_type,name,segment_id,company_id,effective_from) VALUES($1,$2,'TEAM',$3,$4,$5,$6) RETURNING *`,[c.id,p.id,String(name).trim(),d.segment_id,company,String(c.forecast_start_date)])).rows[0];
  await validateAfter(db,c);
  await cycleAudit(db,actor,{action:'TEAM_CREATED',entityType:'org_node',entityId:n.id,cycleId:c.id,version:c.current_version,after:n,scope:{director:d.id}});
  return {id:n.id};
 });
}
// A Team Leader is an assignment on an existing employee placed in the team (§5.3): no new employee record.
export async function assignTeamLeader(actor,id,teamId,{member=null,version}={}){
 return transaction(async db=>{
  const {c,ctx,d,inScope}=await editing(db,actor,id),t=inScope(teamId);
  if(t.node_type!=='TEAM')fail('Team Leaders lead teams.');checkVer(t,version);
  let key=null;
  if(member){
   const m=ctx.members.get(member);
   if(!m||m.kind!=='EXISTING'||!m.employee_key)fail('Choose an existing employee as Team Leader.');
   const placed=ctx.nodes.find(n=>n.workforce_member_id===m.id);
   if(!placed||placed.parent_id!==t.id)fail('The Team Leader must be a member of the team. Move them into the team first.');
   const other=ctx.nodes.find(n=>n.node_type==='TEAM'&&n.id!==t.id&&n.responsible_employee_key===m.employee_key);
   if(other)fail(`${m.title} already leads ${other.name}.`);
   key=m.employee_key;
  }
  await db.query('UPDATE org_node SET responsible_employee_key=$2,row_version=row_version+1 WHERE id=$1',[t.id,key]);
  await cycleAudit(db,actor,{action:'TEAM_LEADER_ASSIGNED',entityType:'org_node',entityId:t.id,cycleId:c.id,version:c.current_version,before:{teamLeader:t.responsible_employee_key},after:{teamLeader:key},scope:{director:d.id}});
  return {ok:true};
 });
}
// Planning-cycle reassignment: the placement moves; historical transactions never move (§15).
export async function moveMember(actor,id,memberId,{parent,version}={}){
 return transaction(async db=>{
  const {c,ctx,d,inScope}=await editing(db,actor,id),p=inScope(parent);
  if(p.node_type==='EMPLOYEE_ASSIGNMENT')fail('Place the employee under the director, a manager or a team.');
  const node=ctx.nodes.find(n=>n.workforce_member_id===memberId);
  const m=ctx.members.get(memberId);if(!m||m.segment_id!==d.segment_id)fail('Employee not found in your channel.',404);
  const company=companyOf(ctx.ix,p.id);if(company&&company!==m.company_id)fail('The new reporting line belongs to a different company.');
  if(node){checkVer(node,version);
   if(ctx.nodes.some(n=>n.node_type==='TEAM'&&n.responsible_employee_key===m.employee_key&&n.id!==p.id))fail('Remove the Team Leader assignment before moving this employee out of the team.');
   await db.query('UPDATE org_node SET parent_id=$2,row_version=row_version+1 WHERE id=$1',[node.id,p.id]);}
  else await db.query(`INSERT INTO org_node(cycle_id,parent_id,node_type,name,segment_id,company_id,workforce_member_id,effective_from) VALUES($1,$2,'EMPLOYEE_ASSIGNMENT',$3,$4,$5,$6,$7)`,[c.id,p.id,m.title,m.segment_id,m.company_id,m.id,String(c.forecast_start_date)]);
  await validateAfter(db,c);
  await cycleAudit(db,actor,{action:'EMPLOYEE_REASSIGNED',entityType:'workforce_member',entityId:m.id,cycleId:c.id,version:c.current_version,before:{parent:node?.parent_id??null},after:{parent:p.id},scope:{director:d.id}});
  return {ok:true};
 });
}
// Gate checks (§15) for one director's channel.
export function gateChecks(ctx,d,cfg,year,cutoff){
 const tree=subtree(ctx.ix,d.id),ids=new Set(tree.map(n=>n.id)),problems=[],warnings=[];
 const placed=new Map(tree.filter(n=>n.workforce_member_id).map(n=>[n.workforce_member_id,n]));
 for(const m of [...ctx.members.values()].filter(m=>m.segment_id===d.segment_id&&['ACTIVE','PLANNED','FILLED'].includes(m.status))){
  if(!placed.has(m.id))problems.push({code:'UNASSIGNED',member:m.id,message:`${m.title} is not assigned to a reporting line.`});
  if(m.kind==='PLANNED'){
   if(!m.grade||!m.expected_joining_date||!m.title)problems.push({code:'INCOMPLETE_HIRE',member:m.id,message:`${m.title}: grade and joining date are required.`});
   else{const em=effectiveMonths(String(m.expected_joining_date),m.probation_months??cfg.probationMonths,cfg.effectiveMonthsPolicy,year);if(em.months===0)warnings.push({code:'ZERO_EFFECTIVE_MONTHS',member:m.id,message:`${m.title}: no effective target month in ${year}.`});}
  }else if(!m.employment_start)warnings.push({code:'CATEGORY_UNRESOLVED',member:m.id,message:`${m.title}: no employment start date; flagged for review.`});
  if(m.kind==='EXISTING'&&!m.grade)warnings.push({code:'NO_GRADE',member:m.id,message:`${m.title} has no sales grade.`});
 }
 for(const t of tree.filter(n=>n.node_type==='TEAM'&&n.responsible_employee_key)){
  const ok=tree.some(n=>n.parent_id===t.id&&n.workforce_member_id&&ctx.members.get(n.workforce_member_id)?.employee_key===t.responsible_employee_key);
  if(!ok)problems.push({code:'TL_NOT_ELIGIBLE',node:t.id,message:`${t.name}: the Team Leader is not a member of the team.`});
 }
 const errors=validateTree(ctx.nodes,{members:ctx.members}).filter(e=>!e.nodeId||ids.has(e.nodeId));
 for(const e of errors)problems.push({code:e.code,node:e.nodeId,message:e.message});
 return {problems,warnings,ok:!problems.length};
}
// Complete Workforce Planning (§15): validate → snapshot → (when every director is done) compute forecasts,
// fix them on the plan version and unlock allocation.
export async function completeWorkforce(actor,id,{comment}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),ctx=await loadTree(db,c.id),d=requireDirector(actor,ctx);
  if(c.status!=='WORKFORCE_PLANNING')fail('Workforce planning is not open.',409);
  if((await db.query('SELECT 1 FROM workforce_gate WHERE cycle_id=$1 AND org_node_id=$2',[c.id,d.id])).rowCount)fail('Already completed.',409);
  const cut=await effectiveCutoff(db,c),g=gateChecks(ctx,d,c.config,c.planning_year,cut.date);
  if(!g.ok)fail('Workforce planning cannot be completed yet.',422,{problems:g.problems,warnings:g.warnings});
  const tree=subtree(ctx.ix,d.id);
  const snapshot={nodes:tree.map(n=>({id:n.id,parent:n.parent_id,type:n.node_type,name:n.name,company:n.company_id,responsible:n.responsible_employee_key,member:n.workforce_member_id})),
   members:tree.filter(n=>n.workforce_member_id).map(n=>{const m=ctx.members.get(n.workforce_member_id);return {id:m.id,kind:m.kind,employee:m.employee_key,title:m.title,grade:m.grade,start:m.employment_start,joining:m.expected_joining_date,version:m.row_version};}),warnings:g.warnings};
  await db.query('INSERT INTO workforce_gate(cycle_id,org_node_id,completed_by,snapshot) VALUES($1,$2,$3,$4)',[c.id,d.id,actor.id,JSON.stringify(snapshot)]);
  await cycleAudit(db,actor,{action:'WORKFORCE_COMPLETED',entityType:'org_node',entityId:d.id,cycleId:c.id,version:c.current_version,after:{members:snapshot.members.length,warnings:g.warnings},comment,scope:{director:d.id}});
  const directors=ctx.nodes.filter(n=>n.node_type==='DIRECTOR'),done=(await db.query('SELECT org_node_id FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows.map(r=>r.org_node_id);
  let unlocked=false,forecast=null;
  if(directors.every(x=>done.includes(x.id))){
   forecast=await runForecasts(db,actor,c,{reason:'Workforce planning completed',setOnVersion:true});
   const all=(await db.query('SELECT org_node_id,snapshot FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows;
   await db.query('UPDATE plan_version SET workforce_snapshot=$3 WHERE cycle_id=$1 AND version=$2',[c.id,c.current_version,JSON.stringify(all)]);
   for(const n of ctx.nodes.filter(n=>isScope(ctx.ix,n)))await ensureScope(db,c,n);
   await moveCycle(db,actor,c,'TARGET_ALLOCATION',{comment:'Every director completed workforce planning: forecasts fixed, allocation open.',extra:{workforce_completed_at:new Date().toISOString()}});
   unlocked=true;
  }
  return {ok:true,unlocked,warnings:g.warnings,forecast:forecast&&{run:forecast.run,lines:forecast.lines}};
 });
}
// A later workforce change is an audited revision (§15): the director's gate reopens, the cycle returns to workforce
// planning, and every approval in or above the channel is invalidated. Allocations are kept.
export async function reopenWorkforce(actor,id,{comment}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),ctx=await loadTree(db,c.id),d=requireDirector(actor,ctx);
  if(!String(comment||'').trim())fail('Give the reason for the workforce revision.');
  if(!['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status))fail('The workforce can no longer be revised: the plan is with the Admin or the executives.',409);
  const g=(await db.query('DELETE FROM workforce_gate WHERE cycle_id=$1 AND org_node_id=$2 RETURNING snapshot',[c.id,d.id])).rows[0];
  if(!g)fail('Workforce planning is still open for your channel.',409);
  let invalidated={approvals:0,scopes:[]};
  for(const n of subtree(ctx.ix,d.id).filter(n=>isScope(ctx.ix,n))){
   const s=await scopeRow(db,c,n.id);
   if(s&&['SUBMITTED','UNDER_REVIEW','APPROVED'].includes(s.status)){const r=await invalidateAbove(db,actor,c,ctx.ix,n.id,{reason:'Workforce revision: '+comment,includeSelf:true});invalidated.approvals+=r.approvals;invalidated.scopes.push(...r.scopes);}
  }
  if(c.status!=='WORKFORCE_PLANNING')await moveCycle(db,actor,c,'WORKFORCE_PLANNING',{comment:'Workforce revision by '+d.name});
  await cycleAudit(db,actor,{action:'WORKFORCE_REOPENED',entityType:'org_node',entityId:d.id,cycleId:c.id,version:c.current_version,before:g.snapshot,comment,after:invalidated,scope:{director:d.id}});
  return {ok:true,invalidated};
 });
}
