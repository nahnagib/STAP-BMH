// Phase 2 — Workforce planning by the channel directors (§15). Existing workforce, planned recruitment, teams and
// Team Leaders, the Complete Workforce Planning gate, and audited revisions afterwards. The Admin has the same
// editing rights for every channel (during setup and workforce planning); a Director only for their own channel.
// People are edited (grade, company, channel, reporting line, employment start), soft-removed and restored —
// never deleted — and every change is audited.
import {hireWithoutMonth} from './submission.mjs';
import {query,transaction,fail} from '../db.mjs';
import {D,fixed} from '../engine/decimal.mjs';
import {effectiveMonths,periodOf,strengthScore,classify} from '../engine/forecast.mjs';
import {subtree,ancestors,validateTree,isScope,companyOf,indexTree} from '../engine/hierarchy.mjs';
import {isDate,gradeWeight} from './config.mjs';
import {getCycle,loadTree,loadCells,cellOf,employeeNames} from './store.mjs';
import {requireDirector,directorNodeOf,seesAll} from './access.mjs';
import {requireStructureAdmin} from '../policy.mjs';
import {adminContact} from '../structure-admin.mjs';
import {moveCycle,effectiveCutoff,inferEmploymentStart} from './cycle.mjs';
import {cycleAudit} from './audit.mjs';
import {runForecasts,currentRun,runLines} from './forecasts.mjs';
import {ensureScope,invalidateAbove,setScope,scopeRow} from './workflow.mjs';

const GRADES=['Junior','Mid','Senior'],EXISTING_GRADES=['Junior','Mid','Senior','Lead'];   // Lead kept for existing staff (D-17)
const s6=x=>fixed(x,6);
const day=d=>d?String(d instanceof Date?d.toISOString():d).slice(0,10):null;
// VOLUME_PLAN Part 5 (D-125): the person's team (parent), city and country (their own, else the people import's), start
// date and end of probation (calculated, or the override) on every row.
const memberRow=(m,node,cfg,year,line,cutoff,period=null,place=null)=>{
 const em=m.kind==='PLANNED'&&m.expected_joining_date?effectiveMonths(day(m.expected_joining_date),m.probation_months??cfg.probationMonths,cfg.effectiveMonthsPolicy,year,period,day(m.probation_end_date)):null;
 const months=em?em.months:(period?period.to-period.from+1:12),w=gradeWeight(cfg,m.grade);
 return {id:m.id,kind:m.kind,status:m.status,employee:m.employee_key,name:m.title,companyId:m.company_id,channelId:m.segment_id,grade:m.grade,
  employmentStart:m.employment_start?String(m.employment_start):null,employmentStartInferred:m.employment_start_inferred,
  expectedJoining:m.expected_joining_date?String(m.expected_joining_date):null,probationMonths:m.probation_months??cfg.probationMonths,
  probationEnd:em?.probationEnd??null,targetStart:em?em.targetStart:null,effectiveMonths:months,strengthScore:s6(strengthScore(w,months)),
  category:line?.category??(cutoff?classify({kind:m.kind,employmentStart:m.employment_start?String(m.employment_start):null},{effectiveCutoff:cutoff}):null),
  employmentStartSource:m.employment_start_source??null,removedAt:m.removed_at??null,removalReason:m.removal_reason??null,
  node:node?.id??null,nodeVersion:node?.row_version??null,parent:node?.parent_id??null,placed:!!node,version:m.row_version,
  city:m.city??place?.city??null,country:m.country??place?.country??null,startDate:m.kind==='PLANNED'?day(m.expected_joining_date):day(m.employment_start),
  probationOverride:!!m.probation_end_date,notes:m.notes??null};
};
// VOLUME_PLAN Part 4 (D-124): a channel whose workforce gate is still open is planned while the other channel already
// splits (TARGET_ALLOCATION / ORGANIZATIONAL_REVIEW); a completed channel is changed only after "Reopen".
const SPLITTING=['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'];
const editStatuses=actor=>actor.role==='Admin'?['ADMIN_SETUP','WORKFORCE_PLANNING',...SPLITTING]:['WORKFORCE_PLANNING',...SPLITTING];
export async function getWorkforce(actor,id){
 const c=await getCycle({query},id),ctx=await loadTree({query},c.id);
 let directors=ctx.nodes.filter(n=>n.node_type==='DIRECTOR');
 if(!seesAll(actor)){const d=directorNodeOf(actor,ctx);if(!d)fail('Workforce planning is for the channel directors.',403);directors=[d];}
 const run=await currentRun({query},c),lines=run?await runLines({query},run.id):new Map(),cut=await effectiveCutoff({query},c);
 const gates=new Map((await query('SELECT org_node_id,completed_at FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows.map(r=>[r.org_node_id,r.completed_at]));
 const nodeOf=new Map(ctx.nodes.filter(n=>n.workforce_member_id).map(n=>[n.workforce_member_id,n])),names=await employeeNames({query});
 const places=new Map((await query('SELECT key,city,country FROM employee WHERE city IS NOT NULL OR country IS NOT NULL')).rows.map(r=>[r.key,r]));
 const removed=(await query("SELECT * FROM workforce_member WHERE cycle_id=$1 AND status='REMOVED' ORDER BY title",[c.id])).rows;
 const inCycle=new Set([...ctx.members.values(),...removed].map(m=>m.employee_key).filter(Boolean));
 // D-154: only the Admin changes teams and people; a Director still completes (and reopens) their own workforce gate,
 // requests a new position (D-155) and sees one line naming the Admin
 const canEditAny=actor.role==='Admin'&&editStatuses(actor).includes(c.status);
 const candidates=canEditAny?(await query(`SELECT e.key,e.name,e.status,(SELECT rank FROM employee_rank r WHERE r.employee_key=e.key ORDER BY valid_from DESC LIMIT 1) grade FROM employee e WHERE e.status<>'Inactive' ORDER BY e.name`)).rows.filter(e=>!inCycle.has(e.key)):[];
 return {status:c.status,candidates,admin:actor.role==='Admin'?null:await adminContact({query}),channels:directors.map(d=>{
  const inTree=new Set(subtree(ctx.ix,d.id).map(n=>n.id));
  const members=[...ctx.members.values()].filter(m=>m.segment_id===d.segment_id);
  const list=checklistOf(ctx,gateChecks(ctx,d,c.config,c.planning_year,cut.date,periodOf(c)));
  return {director:{id:d.id,name:d.name,channelId:d.segment_id,responsible:d.responsible_employee_key},completedAt:gates.get(d.id)||null,checklist:list.checklist,warnings:list.warnings,
   canEdit:canEditAny&&!gates.get(d.id),
   canGate:actor.role==='Director'&&directorNodeOf(actor,ctx)?.id===d.id&&['WORKFORCE_PLANNING',...SPLITTING].includes(c.status)&&!gates.get(d.id),
   canRequest:actor.role!=='Admin'&&!seesAll(actor)&&['ADMIN_SETUP','WORKFORCE_PLANNING',...SPLITTING].includes(c.status),
   removed:removed.filter(m=>m.segment_id===d.segment_id).map(m=>memberRow(m,null,c.config,c.planning_year,null,cut.date,periodOf(c))),
   structure:subtree(ctx.ix,d.id).filter(n=>n.node_type!=='EMPLOYEE_ASSIGNMENT').map(n=>({id:n.id,parent:n.parent_id,type:n.node_type,name:n.name,companyId:n.company_id,teamLeader:n.responsible_employee_key,team:n.team_key,version:n.row_version,
    ownerName:n.responsible_employee_key?names.get(n.responsible_employee_key)||null:null})),   // VOLUME_PLAN Part 3: the Senior Manager / acting Manager by name
   members:members.map(m=>memberRow(m,inTree.has(nodeOf.get(m.id)?.id)?nodeOf.get(m.id):null,c.config,c.planning_year,lines.get(m.id),cut.date,periodOf(c),places.get(m.employee_key)))};
 })};
}
// Common guard (server-side, §27): a Director edits their own channel during workforce planning; the Admin any
// channel during setup and workforce planning. Both only while that channel's gate is open. `target` names what is
// edited ({node} or {member} or {channel}); the channel's director node is resolved from it.
async function editing(db,actor,id,target={}){
 requireStructureAdmin(actor);   // D-154: teams and people in a plan are changed by the Admin only (403 for everyone else)
 const c=await getCycle(db,id,{lock:true}),ctx=await loadTree(db,c.id);
 const own=null;
 if(!editStatuses(actor).includes(c.status))fail(actor.role==='Admin'?'The workforce can be changed during setup and workforce planning only. Reopen it to make a revision.':'The workforce can be changed during workforce planning only. Reopen it to make a revision.',409);
 const directorOfChannel=seg=>ctx.nodes.find(n=>n.node_type==='DIRECTOR'&&n.segment_id===seg)||fail('This channel has no director in the cycle.',404);
 const directorOfNode=n=>n.node_type==='DIRECTOR'?n:ancestors(ctx.ix,n.id).find(x=>x.node_type==='DIRECTOR');
 let d=own;
 if(target.node){const n=ctx.ix.byId.get(target.node);if(!n)fail('This part of the organisation does not exist in the cycle.',404);d=directorOfNode(n);}
 else if(target.member){const m=ctx.members.get(target.member)||(await db.query('SELECT * FROM workforce_member WHERE id=$1 AND cycle_id=$2',[target.member,c.id])).rows[0];if(!m)fail('Person not found in this cycle.',404);d=directorOfChannel(m.segment_id);}
 else if(target.channel)d=directorOfChannel(target.channel);
 if(!d)fail('Choose the channel.',422);
 if(own&&own.id!==d.id)fail('This node is not in your channel.',403);
 const gateOpen=async dir=>{if((await db.query('SELECT 1 FROM workforce_gate WHERE cycle_id=$1 AND org_node_id=$2',[c.id,dir.id])).rowCount)fail(own?'You completed workforce planning. Reopen it to make a revision.':`${dir.name}: workforce planning was completed. The director must reopen it before changes.`,409);};
 await gateOpen(d);
 const inScope=(nodeId,dir=d)=>{const n=ctx.ix.byId.get(nodeId);if(!n||!subtree(ctx.ix,dir.id).some(x=>x.id===nodeId))fail('This node is not in your channel.',403);return n;};
 return {c,ctx,d,inScope,directorOfChannel,gateOpen,own};
}
const auditScope=(actor,d)=>({director:d.id,channel:d.segment_id,actingAs:actor.role});
const checkVer=(row,v)=>{if(v===undefined||String(row.row_version)!==String(v))fail('This record changed since you opened it. Reload before saving.',409);};
async function validateAfter(db,c){const t=await loadTree(db,c.id),e=validateTree(t.nodes,{members:t.members});if(e.length)fail(e.map(x=>x.message).join(' '),422,{errors:e});}

// VOLUME_PLAN Part 5 (D-125): a new hire joins a TEAM (its company and segment come from the team), with a city and
// a country (default Libya), the actual start date and, optionally, an end of probation set instead of the calculated
// one (start + probation months − 1 day, D-01). Audited with every field.
// D-125 / D-155: a new hire joins a team; in a plan built from Reports to (D-147) also a manager's level (the person
// they will report to), never the Director's own level
export const hireParentOk=(c,p)=>p.node_type==='TEAM'||(c.config?.structure==='REPORTS_TO'&&p.node_type==='MANAGER');
export async function addPlannedHire(actor,id,body={}){return transaction(db=>plannedHireIn(db,actor,id,body));}
// D-155: also used when the Admin approves a manager's request for a new position (same transaction as the decision)
export async function plannedHireIn(db,actor,id,{title,parent,grade,joiningDate,probationMonths,companyId,city,country,probationEnd,notes}={}){
 {
  const {c,ctx,d,inScope}=await editing(db,actor,id,{node:parent}),p=inScope(parent);
  if(!hireParentOk(c,p))fail('Choose the team the new hire joins.',422,{code:'TEAM_REQUIRED'});
  if(!String(title||'').trim())fail('Give the vacancy a title.');
  if(!GRADES.includes(grade))fail('Choose the grade: Junior, Executive Sales or Senior / Assistant.');
  if(!isDate(joiningDate))fail('Enter the actual start date.');
  if(joiningDate>String(c.forecast_end_date))fail(`The start date must be on or before ${String(c.forecast_end_date)}.`);
  if(!String(city||'').trim())fail('Enter the city.',422,{code:'CITY_REQUIRED'});
  const place={city:String(city).trim(),country:String(country||'').trim()||'Libya'};
  const pe=probationEnd===undefined||probationEnd===null||probationEnd===''?null:probationEnd;
  if(pe!==null&&(!isDate(pe)||pe<joiningDate))fail('The end of probation is a date on or after the start date.',422,{code:'PROBATION_END'});
  const company=companyOf(ctx.ix,p.id)||companyId;if(!company)fail('Choose the company for a hire placed directly under the director.');
  if(companyId&&companyOf(ctx.ix,p.id)&&companyId!==companyOf(ctx.ix,p.id))fail('The company differs from the reporting line.');
  const pm=probationMonths===undefined||probationMonths===null||probationMonths===''?null:Number(probationMonths);
  if(pm!==null&&(!Number.isInteger(pm)||pm<0||pm>12))fail('Probation is 0–12 months.');
  const m=(await db.query(`INSERT INTO workforce_member(cycle_id,kind,title,company_id,segment_id,grade,expected_joining_date,probation_months,status,created_by,city,country,probation_end_date,notes) VALUES($1,'PLANNED',$2,$3,$4,$5,$6,$7,'PLANNED',$8,$9,$10,$11,$12) RETURNING *`,
   [c.id,String(title).trim(),company,d.segment_id,grade,joiningDate,pm,actor.id,place.city,place.country,pe,String(notes||'').trim()||null])).rows[0];
  const n=(await db.query(`INSERT INTO org_node(cycle_id,parent_id,node_type,name,segment_id,company_id,workforce_member_id,effective_from) VALUES($1,$2,'EMPLOYEE_ASSIGNMENT',$3,$4,$5,$6,$7) RETURNING id`,[c.id,p.id,m.title,d.segment_id,company,m.id,joiningDate])).rows[0];
  await validateAfter(db,c);
  await cycleAudit(db,actor,{action:'PLANNED_HIRE_ADDED',entityType:'workforce_member',entityId:m.id,cycleId:c.id,version:c.current_version,after:{...m,node:n.id,parent:p.id},scope:auditScope(actor,d)});
  return {id:m.id,node:n.id};
 }
}
export async function updatePlannedHire(actor,id,memberId,{title,grade,joiningDate,probationMonths,city,country,probationEnd,notes,cancel=false,version}={}){
 return transaction(async db=>{
  const {c,ctx,d}=await editing(db,actor,id,{member:memberId});
  const m=(await db.query('SELECT * FROM workforce_member WHERE id=$1 AND cycle_id=$2 FOR UPDATE',[memberId,c.id])).rows[0];
  if(!m||m.kind!=='PLANNED'||m.segment_id!==d.segment_id)fail('Planned hire not found in your channel.',404);checkVer(m,version);
  if(cancel){
   await db.query("UPDATE workforce_member SET status='CANCELLED',updated_at=now(),row_version=row_version+1 WHERE id=$1",[m.id]);
   await db.query('UPDATE org_node SET is_active=false,row_version=row_version+1 WHERE workforce_member_id=$1',[m.id]);
  }else{
   if(grade!==undefined&&!GRADES.includes(grade))fail('Choose the grade: Junior, Executive Sales or Senior / Assistant.');
   if(joiningDate!==undefined&&(!isDate(joiningDate)||joiningDate>String(c.forecast_end_date)))fail('Enter a valid joining date in or before the planning year.');
   await db.query('UPDATE workforce_member SET title=coalesce($2,title),grade=coalesce($3,grade),expected_joining_date=coalesce($4::date,expected_joining_date),probation_months=CASE WHEN $5::boolean THEN $6 ELSE probation_months END,updated_at=now(),row_version=row_version+1 WHERE id=$1',
    [m.id,title?String(title).trim():null,grade??null,joiningDate??null,probationMonths!==undefined,probationMonths===''||probationMonths===null||probationMonths===undefined?null:Number(probationMonths)]);
   if(title)await db.query('UPDATE org_node SET name=$2 WHERE workforce_member_id=$1',[m.id,String(title).trim()]);
   // D-125: city / country / notes, and the end of probation override (null = back to the calculated one)
   if(city!==undefined&&!String(city||'').trim())fail('Enter the city.',422,{code:'CITY_REQUIRED'});
   if(probationEnd!==undefined&&probationEnd!==null&&probationEnd!==''){const start=joiningDate??String(m.expected_joining_date).slice(0,10);if(!isDate(probationEnd)||probationEnd<start)fail('The end of probation is a date on or after the start date.',422,{code:'PROBATION_END'});}
   await db.query(`UPDATE workforce_member SET city=CASE WHEN $2::boolean THEN $3 ELSE city END,country=CASE WHEN $4::boolean THEN $5 ELSE country END,
    probation_end_date=CASE WHEN $6::boolean THEN $7::date ELSE probation_end_date END,notes=CASE WHEN $8::boolean THEN $9 ELSE notes END WHERE id=$1`,
    [m.id,city!==undefined,city===undefined?null:String(city).trim(),country!==undefined,country===undefined?null:String(country||'').trim()||'Libya',
     probationEnd!==undefined,probationEnd===''||probationEnd===undefined?null:probationEnd,notes!==undefined,notes===undefined?null:String(notes||'').trim()||null]);
  }
  const after=(await db.query('SELECT * FROM workforce_member WHERE id=$1',[m.id])).rows[0];
  // D-83: a hire left with no eligible month gets 0; the levels above it split that amount again
  if(!cancel&&hireWithoutMonth(c,after)){
   const z=(await db.query('UPDATE allocation a SET value=0,volume=0,updated_by=$3,updated_at=now(),row_version=a.row_version+1 FROM org_node n WHERE n.id=a.org_node_id AND n.workforce_member_id=$2 AND a.cycle_id=$1 AND a.plan_version=$4 AND a.value>0 RETURNING a.org_node_id,a.company_channel_id',[c.id,m.id,actor.id,c.current_version])).rows;
   for(const r of z){await invalidateAbove(db,actor,c,ctx.ix,r.org_node_id,{reason:'A planned hire has no eligible month any more: its target is 0'});
    await cycleAudit(db,actor,{action:'HIRE_TARGET_ZEROED',entityType:'org_node',entityId:r.org_node_id,cycleId:c.id,version:c.current_version,after:{value:'0',cell:r.company_channel_id,member:m.id}});}
  }
  await cycleAudit(db,actor,{action:cancel?'PLANNED_HIRE_CANCELLED':'PLANNED_HIRE_CHANGED',entityType:'workforce_member',entityId:m.id,cycleId:c.id,version:c.current_version,before:m,after,scope:auditScope(actor,d)});
  return {ok:true};
 });
}
export async function createTeam(actor,id,{name,parent,companyId}={}){
 return transaction(async db=>{
  const {c,ctx,d,inScope}=await editing(db,actor,id,{node:parent}),p=inScope(parent);
  if(!['DIRECTOR','MANAGER'].includes(p.node_type))fail('A team reports to the Director or a Senior Manager.');
  if(!String(name||'').trim())fail('Give the team a name.');
  const company=p.company_id||companyId;if(!company)fail('Choose the team’s company.');
  if(p.company_id&&companyId&&companyId!==p.company_id)fail('The company differs from the manager’s.');
  const n=(await db.query(`INSERT INTO org_node(cycle_id,parent_id,node_type,name,segment_id,company_id,effective_from) VALUES($1,$2,'TEAM',$3,$4,$5,$6) RETURNING *`,[c.id,p.id,String(name).trim(),d.segment_id,company,String(c.forecast_start_date)])).rows[0];
  await validateAfter(db,c);
  await cycleAudit(db,actor,{action:'TEAM_CREATED',entityType:'org_node',entityId:n.id,cycleId:c.id,version:c.current_version,after:n,scope:auditScope(actor,d)});
  return {id:n.id};
 });
}
// VOLUME_PLAN Part 5 (D-125): the workforce as an Excel sheet per channel — team, Senior Manager, company, grade, city,
// country, start date and end of probation (dd/mm/yyyy), months with a target. Same scope as GET workforce.
export async function workforceWorkbook(actor,id,{lang='en'}={}){
 const {default:ExcelJS}=await import('exceljs'),{translate,gradeLabel}=await import('../i18n/messages.mjs');
 const L=lang==='ar'?'ar':'en',tr=(k,v)=>translate(L,k,v),w=await getWorkforce(actor,id),c=await getCycle({query},id),cells=await loadCells({query});
 const dmy=s=>s?`${s.slice(8,10)}/${s.slice(5,7)}/${s.slice(0,4)}`:'';
 const wb=new ExcelJS.Workbook();wb.creator='STAP';wb.created=new Date();
 for(const ch of w.channels){
  const ws=wb.addWorksheet(String(ch.director.name).replace(/[\\/?*[\]:]/g,' ').slice(0,31)),byId=new Map(ch.structure.map(n=>[n.id,n]));
  const head=ws.addRow(['wfx.name','wfx.kind','wfx.team','wfx.sm','wfx.company','wfx.channel','wfx.grade','wfx.city','wfx.country','wfx.start','wfx.probationEnd','wfx.months'].map(k=>tr(k,{y:c.planning_year})));
  head.font={bold:true};head.eachCell(x=>{x.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFD9D9D9'}};});
  for(const m of ch.members.filter(m=>m.status!=='CANCELLED')){
   const p=byId.get(m.parent),team=p?.type==='TEAM'?p:null,sm=[p,byId.get(p?.parent)].find(x=>x?.type==='MANAGER');
   const cell=cells.find(x=>x.company_id===m.companyId&&x.segment_id===m.channelId);
   ws.addRow([m.name,tr(m.kind==='PLANNED'?'wfx.planned':'wfx.existing'),team?.name||'',sm?.ownerName||sm?.name||'',cell?tr('company.'+cell.company_code):'',cell?.segment_code||'',
    m.grade?gradeLabel(L,m.grade):'',m.city||'',m.country||'',dmy(m.startDate),dmy(m.probationEnd),m.effectiveMonths]);
  }
  ws.columns.forEach((col,i)=>{col.width=[30,14,28,24,12,9,18,16,12,12,16,10][i]||14;});
  ws.views=[{rightToLeft:L==='ar',state:'frozen',ySplit:1}];
 }
 return Buffer.from(await wb.xlsx.writeBuffer());
}
// VOLUME_PLAN Part 3: a team moves under the Director or a Senior Manager of the SAME segment (channel and company:
// a Tika B2B team never goes under the Majaal B2B Senior Manager). The tree checks (no cycles, no orphans, same
// channel and company) run after the move; its people go with it; audited.
export async function moveTeam(actor,id,teamId,{parent,version}={}){
 return transaction(async db=>{
  const {c,ctx,d,inScope}=await editing(db,actor,id,{node:teamId}),t=inScope(teamId);
  if(t.node_type!=='TEAM')fail('Only a team moves here.');checkVer(t,version);
  const p=ctx.ix.byId.get(parent);if(!p)fail('Choose where the team reports.',404);
  if(!['DIRECTOR','MANAGER'].includes(p.node_type))fail('A team reports to the Director or a Senior Manager.');
  const pc=companyOf(ctx.ix,p.id),tc=companyOf(ctx.ix,t.id);
  if(p.segment_id!==t.segment_id||(p.node_type==='MANAGER'&&pc&&tc&&pc!==tc))fail('A team can only move under a Senior Manager of the same segment (company and channel).',422,{code:'OTHER_SEGMENT'});
  inScope(p.id);
  if(p.id===t.parent_id)return {ok:true,unchanged:true};
  await db.query('UPDATE org_node SET parent_id=$2,row_version=row_version+1 WHERE id=$1',[t.id,p.id]);
  await validateAfter(db,c);
  await cycleAudit(db,actor,{action:'TEAM_MOVED',entityType:'org_node',entityId:t.id,cycleId:c.id,version:c.current_version,before:{parent:t.parent_id},after:{parent:p.id},scope:auditScope(actor,d)});
  return {ok:true};
 });
}
// A Team Leader is an assignment on an existing employee placed in the team (§5.3): no new employee record.
export async function assignTeamLeader(actor,id,teamId,{member=null,version}={}){
 return transaction(async db=>{
  const {c,ctx,d,inScope}=await editing(db,actor,id,{node:teamId}),t=inScope(teamId);
  if(t.node_type!=='TEAM')fail('Managers lead teams.');checkVer(t,version);
  let key=null;
  if(member){
   const m=ctx.members.get(member);
   if(!m||m.kind!=='EXISTING'||!m.employee_key)fail('Choose an existing employee as Manager.');
   const placed=ctx.nodes.find(n=>n.workforce_member_id===m.id);
   if(!placed||placed.parent_id!==t.id)fail('The Manager must be a member of the team. Move them into the team first.');
   const other=ctx.nodes.find(n=>n.node_type==='TEAM'&&n.id!==t.id&&n.responsible_employee_key===m.employee_key);
   if(other)fail(`${m.title} already leads ${other.name}.`);
   key=m.employee_key;
  }
  await db.query('UPDATE org_node SET responsible_employee_key=$2,row_version=row_version+1 WHERE id=$1',[t.id,key]);
  // a filled slot ends anyone acting for it (D-73)
  if(key)for(const a of (await db.query("UPDATE acting_assignment SET ended_at=now(),ended_by=$2,ended_reason='SLOT_FILLED' WHERE cycle_id=$1 AND org_node_id=$3 AND ended_at IS NULL RETURNING *",[c.id,actor.id,t.id])).rows)
   await cycleAudit(db,actor,{action:'ACTING_ENDED',entityType:'org_node',entityId:t.id,cycleId:c.id,version:c.current_version,before:{actingEmployee:a.employee_key,actingAs:a.acting_as},after:{reason:'SLOT_FILLED',teamLeader:key},scope:auditScope(actor,d)});
  await cycleAudit(db,actor,{action:'TEAM_LEADER_ASSIGNED',entityType:'org_node',entityId:t.id,cycleId:c.id,version:c.current_version,before:{teamLeader:t.responsible_employee_key},after:{teamLeader:key},scope:auditScope(actor,d)});
  return {ok:true};
 });
}
// Planning-cycle reassignment: the placement moves; historical transactions never move (§15).
export async function moveMember(actor,id,memberId,{parent,version}={}){
 return transaction(async db=>{
  const {c,ctx,d,inScope}=await editing(db,actor,id,{node:parent}),p=inScope(parent);
  if(p.node_type==='EMPLOYEE_ASSIGNMENT')fail('Place the employee under the Director, a Senior Manager or a team.');
  const node=ctx.nodes.find(n=>n.workforce_member_id===memberId);
  const m=ctx.members.get(memberId);if(!m||m.segment_id!==d.segment_id)fail('Employee not found in your channel.',404);
  const company=companyOf(ctx.ix,p.id);if(company&&company!==m.company_id)fail('The new reporting line belongs to a different company.');
  if(node){checkVer(node,version);
   if(ctx.nodes.some(n=>n.node_type==='TEAM'&&n.responsible_employee_key===m.employee_key&&n.id!==p.id))fail('Remove the Manager assignment before moving this employee out of the team.');
   await db.query('UPDATE org_node SET parent_id=$2,row_version=row_version+1 WHERE id=$1',[node.id,p.id]);}
  else await db.query(`INSERT INTO org_node(cycle_id,parent_id,node_type,name,segment_id,company_id,workforce_member_id,effective_from) VALUES($1,$2,'EMPLOYEE_ASSIGNMENT',$3,$4,$5,$6,$7)`,[c.id,p.id,m.title,m.segment_id,m.company_id,m.id,String(c.forecast_start_date)]);
  await validateAfter(db,c);
  await cycleAudit(db,actor,{action:'EMPLOYEE_REASSIGNED',entityType:'workforce_member',entityId:m.id,cycleId:c.id,version:c.current_version,before:{parent:node?.parent_id??null},after:{parent:p.id},scope:auditScope(actor,d)});
  return {ok:true};
 });
}
// ---------------------------------------------------------------- people: edit, remove, restore, add (test readiness)
const memberFor=async(db,c,memberId)=>{const m=(await db.query('SELECT * FROM workforce_member WHERE id=$1 AND cycle_id=$2 FOR UPDATE',[memberId,c.id])).rows[0];if(!m||m.status==='CANCELLED')fail('Person not found in this cycle.',404);return m;};
const isTeamLeader=(ctx,m)=>m.employee_key&&ctx.nodes.some(n=>n.node_type==='TEAM'&&n.responsible_employee_key===m.employee_key);
// Company of a reporting line; a person directly under the director needs an explicit company.
function placement(ctx,p,companyId){
 if(p.node_type==='EMPLOYEE_ASSIGNMENT')fail('Place the person under the Director, a Senior Manager or a team.');
 const lineCompany=companyOf(ctx.ix,p.id);
 if(lineCompany&&companyId&&companyId!==lineCompany)fail('The company differs from the reporting line. Choose a team or Senior Manager of that company.');
 const company=lineCompany||companyId;if(!company)fail('Choose the company for a person placed directly under the director.');
 return company;
}
// Edit one person: grade, employment start (existing) or joining date (planned), company, channel, reporting line.
// A channel change moves the person to another director's channel: the Admin only.
export async function updateMember(actor,id,memberId,{grade,employmentStart,parent,companyId,channelId,version}={}){
 return transaction(async db=>{
  const {c,ctx,d,inScope,directorOfChannel,gateOpen,own}=await editing(db,actor,id,{member:memberId});
  const m=await memberFor(db,c,memberId);checkVer(m,version);
  if(m.status==='REMOVED')fail('Restore this person before editing.',409);
  const node=ctx.nodes.find(n=>n.workforce_member_id===m.id);
  let target=d;
  if(channelId&&channelId!==m.segment_id){
   if(own)fail('Moving a person to another channel needs the Admin.',403);
   target=directorOfChannel(channelId);await gateOpen(target);
   if(!parent)fail('Choose the reporting line in the new channel.');
  }
  const sets={};
  if(grade!==undefined&&grade!==m.grade){if(!(m.kind==='EXISTING'?EXISTING_GRADES:GRADES).includes(grade))fail(m.kind==='EXISTING'?'Choose the grade: Junior, Executive Sales, Senior / Assistant or Lead.':'Choose the grade: Junior, Executive Sales or Senior / Assistant.');sets.grade=grade;}
  if(employmentStart!==undefined&&m.kind==='EXISTING'){
   if(!isDate(employmentStart))fail('Enter the employment start date (YYYY-MM-DD).');
   if(employmentStart>String(c.historical_cutoff_date))fail('The employment start must be on or before the historical cutoff.');
   if(employmentStart!==(m.employment_start?String(m.employment_start):null)){sets.employment_start=employmentStart;sets.employment_start_inferred=false;sets.employment_start_source='ENTERED';}
  }
  let newParent=null;
  if(parent&&parent!==node?.parent_id){
   const p=inScope(parent,target);
   if(isTeamLeader(ctx,m))fail('Remove the Manager assignment before moving this person out of the team.');
   newParent=p;const company=placement(ctx,p,companyId||null);
   if(company!==m.company_id)sets.company_id=company;
   if(target.segment_id!==m.segment_id)sets.segment_id=target.segment_id;
  }else if(companyId&&companyId!==m.company_id){
   const p=node&&ctx.ix.byId.get(node.parent_id);
   if(p&&companyOf(ctx.ix,p.id))fail('The company follows the reporting line. Choose a team or Senior Manager of the other company.');
   sets.company_id=companyId;
  }
  if(!Object.keys(sets).length&&!newParent)return {ok:true,changed:false};
  if(sets.company_id||sets.segment_id){
   const seg=sets.segment_id||m.segment_id,co=sets.company_id||m.company_id;
   if(!(await db.query('SELECT 1 FROM company_channel WHERE company_id=$1 AND segment_id=$2 AND active',[co,seg])).rowCount)fail('That company does not sell in this channel.');
  }
  const cols=Object.keys(sets);
  if(cols.length)await db.query(`UPDATE workforce_member SET ${cols.map((k,i)=>`${k}=$${i+2}`).join(',')},updated_at=now(),row_version=row_version+1 WHERE id=$1`,[m.id,...cols.map(k=>sets[k])]);
  if(node&&(newParent||sets.company_id||sets.segment_id))await db.query('UPDATE org_node SET parent_id=coalesce($2,parent_id),company_id=$3,segment_id=$4,row_version=row_version+1 WHERE id=$1',[node.id,newParent?.id??null,sets.company_id||m.company_id,sets.segment_id||m.segment_id]);
  else if(!node&&newParent)await db.query(`INSERT INTO org_node(cycle_id,parent_id,node_type,name,segment_id,company_id,workforce_member_id,effective_from) VALUES($1,$2,'EMPLOYEE_ASSIGNMENT',$3,$4,$5,$6,$7)`,[c.id,newParent.id,m.title,sets.segment_id||m.segment_id,sets.company_id||m.company_id,m.id,String(c.forecast_start_date)]);
  await validateAfter(db,c);
  const after=(await db.query('SELECT * FROM workforce_member WHERE id=$1',[m.id])).rows[0];
  await cycleAudit(db,actor,{action:'WORKFORCE_MEMBER_CHANGED',entityType:'workforce_member',entityId:m.id,cycleId:c.id,version:c.current_version,before:{...m,parent:node?.parent_id??null},after:{...after,parent:newParent?.id??node?.parent_id??null},scope:auditScope(actor,target)});
  return {ok:true,changed:true};
 });
}
// Refresh a channel's people from the employee records (Admin): display names, and employment starts that are still
// inferred (D-18 revised: first sale in the daily history). Entered dates and hire dates are never touched. Audited.
export async function refreshFromRecords(actor,id,{channelId}={}){
 if(actor.role!=='Admin')fail('Only the Admin refreshes people from the employee records.',403);
 return transaction(async db=>{
  const {c,d}=await editing(db,actor,id,{channel:channelId});
  const rows=(await db.query("SELECT w.*,e.name FROM workforce_member w JOIN employee e ON e.key=w.employee_key WHERE w.cycle_id=$1 AND w.segment_id=$2 AND w.kind='EXISTING' AND w.status<>'CANCELLED' FOR UPDATE OF w",[c.id,d.segment_id])).rows;
  const changes=[];
  for(const m of rows){
   const sets={};if(m.name!==m.title)sets.title=m.name;
   if(m.employment_start_inferred){const st=await inferEmploymentStart(db,m.employee_key);const cur=m.employment_start?String(m.employment_start):null;
    if(st.start&&(st.start!==cur||st.source!==m.employment_start_source)){sets.employment_start=st.start;sets.employment_start_inferred=st.inferred;sets.employment_start_source=st.source;}}
   if(!Object.keys(sets).length)continue;
   const cols=Object.keys(sets);
   await db.query(`UPDATE workforce_member SET ${cols.map((k,i)=>`${k}=$${i+2}`).join(',')},updated_at=now(),row_version=row_version+1 WHERE id=$1`,[m.id,...cols.map(k=>sets[k])]);
   if(sets.title)await db.query('UPDATE org_node SET name=$2 WHERE workforce_member_id=$1',[m.id,sets.title]);
   changes.push({member:m.id,employee:m.employee_key,before:{title:m.title,employmentStart:m.employment_start?String(m.employment_start):null,source:m.employment_start_source},after:sets});
  }
  await cycleAudit(db,actor,{action:'WORKFORCE_REFRESHED_FROM_RECORDS',entityType:'org_node',entityId:d.id,cycleId:c.id,version:c.current_version,after:{changes},scope:auditScope(actor,d)});
  return {changed:changes.length,changes};
 });
}
// Soft removal from the cycle (history stays; restorable). A Team Leader must hand over the team first.
export async function removeMember(actor,id,memberId,{reason,version}={}){
 return transaction(async db=>{
  const {c,ctx,d}=await editing(db,actor,id,{member:memberId});
  const m=await memberFor(db,c,memberId);checkVer(m,version);
  if(m.status==='REMOVED')fail('Already removed.',409);
  if(!String(reason||'').trim())fail('Give the reason for removing this person.');
  if(isTeamLeader(ctx,m))fail('Remove the Manager assignment first.');
  await db.query("UPDATE workforce_member SET status='REMOVED',status_before_removal=status,removed_at=now(),removed_by=$2,removal_reason=$3,updated_at=now(),row_version=row_version+1 WHERE id=$1",[m.id,actor.id,String(reason).trim().slice(0,300)]);
  await db.query('UPDATE org_node SET is_active=false,row_version=row_version+1 WHERE workforce_member_id=$1',[m.id]);
  await cycleAudit(db,actor,{action:'WORKFORCE_MEMBER_REMOVED',entityType:'workforce_member',entityId:m.id,cycleId:c.id,version:c.current_version,before:{status:m.status},after:{status:'REMOVED'},comment:String(reason).trim(),scope:auditScope(actor,d)});
  return {ok:true};
 });
}
export async function restoreMember(actor,id,memberId,{version}={}){
 return transaction(async db=>{
  const {c,ctx,d}=await editing(db,actor,id,{member:memberId});
  const m=await memberFor(db,c,memberId);checkVer(m,version);
  if(m.status!=='REMOVED')fail('This person is not removed.',409);
  const back=m.status_before_removal||(m.kind==='PLANNED'?'PLANNED':'ACTIVE');
  await db.query('UPDATE workforce_member SET status=$2,status_before_removal=NULL,removed_at=NULL,removed_by=NULL,removal_reason=NULL,updated_at=now(),row_version=row_version+1 WHERE id=$1',[m.id,back]);
  const node=(await db.query('SELECT n.id,n.parent_id,p.is_active parent_active FROM org_node n LEFT JOIN org_node p ON p.id=n.parent_id WHERE n.workforce_member_id=$1',[m.id])).rows[0];
  if(node?.parent_active)await db.query('UPDATE org_node SET is_active=true,row_version=row_version+1 WHERE id=$1',[node.id]);
  await validateAfter(db,c);
  await cycleAudit(db,actor,{action:'WORKFORCE_MEMBER_RESTORED',entityType:'workforce_member',entityId:m.id,cycleId:c.id,version:c.current_version,before:{status:'REMOVED',reason:m.removal_reason},after:{status:back,placed:!!node?.parent_active},scope:auditScope(actor,d)});
  return {ok:true,placed:!!node?.parent_active};
 });
}
// Add an existing employee who is not yet in the cycle (counted once: invariant 5).
export async function addExistingMember(actor,id,{employeeKey,parent,grade,employmentStart,companyId}={}){
 return transaction(async db=>{
  const {c,ctx,d,inScope}=await editing(db,actor,id,{node:parent}),p=inScope(parent);
  const key=Number(employeeKey),e=(await db.query('SELECT * FROM employee WHERE key=$1',[key])).rows[0];
  if(!e)fail('Choose an existing employee.');
  const dup=(await db.query("SELECT status FROM workforce_member WHERE cycle_id=$1 AND employee_key=$2 AND status<>'CANCELLED'",[c.id,key])).rows[0];
  if(dup)fail(dup.status==='REMOVED'?`${e.name} was removed from this cycle: restore them instead.`:`${e.name} is already in the cycle.`,409);
  const company=placement(ctx,p,companyId||null);
  const g=grade||(await db.query('SELECT rank FROM employee_rank WHERE employee_key=$1 ORDER BY valid_from DESC LIMIT 1',[key])).rows[0]?.rank||null;
  if(g&&!EXISTING_GRADES.includes(g))fail('Choose the grade: Junior, Executive Sales, Senior / Assistant or Lead.');
  if(employmentStart&&!isDate(employmentStart))fail('Enter the employment start date (YYYY-MM-DD).');
  const start=employmentStart?{start:employmentStart,inferred:false,source:'ENTERED'}:await inferEmploymentStart(db,key);
  const m=(await db.query(`INSERT INTO workforce_member(cycle_id,kind,employee_key,title,company_id,segment_id,grade,employment_start,employment_start_inferred,employment_start_source,status,created_by) VALUES($1,'EXISTING',$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE',$10) RETURNING *`,
   [c.id,key,e.name,company,d.segment_id,g,start.start,start.inferred,start.source,actor.id])).rows[0];
  await db.query(`INSERT INTO org_node(cycle_id,parent_id,node_type,name,segment_id,company_id,workforce_member_id,effective_from) VALUES($1,$2,'EMPLOYEE_ASSIGNMENT',$3,$4,$5,$6,$7)`,[c.id,p.id,e.name,d.segment_id,company,m.id,String(c.forecast_start_date)]);
  await validateAfter(db,c);
  await cycleAudit(db,actor,{action:'WORKFORCE_MEMBER_ADDED',entityType:'workforce_member',entityId:m.id,cycleId:c.id,version:c.current_version,after:{...m,parent:p.id},scope:auditScope(actor,d)});
  return {id:m.id,warning:['Left','Inactive'].includes(e.status)?`${e.name} is marked ${e.status} in the employee records.`:null};
 });
}

// Gate checks (§15) for one director's channel.
export function gateChecks(ctx,d,cfg,year,cutoff,period=null){
 const tree=subtree(ctx.ix,d.id),ids=new Set(tree.map(n=>n.id)),problems=[],warnings=[];
 const placed=new Map(tree.filter(n=>n.workforce_member_id).map(n=>[n.workforce_member_id,n]));
 for(const m of [...ctx.members.values()].filter(m=>m.segment_id===d.segment_id&&['ACTIVE','PLANNED','FILLED'].includes(m.status))){
  if(!placed.has(m.id))problems.push({code:'UNASSIGNED',member:m.id,message:`${m.title} is not assigned to a reporting line.`});
  if(m.kind==='PLANNED'){
   if(!m.grade||!m.expected_joining_date||!m.title)problems.push({code:'INCOMPLETE_HIRE',member:m.id,message:`${m.title}: grade and joining date are required.`});
   else{const em=effectiveMonths(day(m.expected_joining_date),m.probation_months??cfg.probationMonths,cfg.effectiveMonthsPolicy,year,period,day(m.probation_end_date));if(em.months===0)warnings.push({code:'ZERO_EFFECTIVE_MONTHS',member:m.id,message:`${m.title}: no effective target month in the plan period.`});}
  }else if(!m.employment_start)warnings.push({code:'CATEGORY_UNRESOLVED',member:m.id,message:`${m.title}: no employment start date; flagged for review.`});
  if(m.kind==='EXISTING'&&!m.grade)warnings.push({code:'NO_GRADE',member:m.id,message:`${m.title} has no sales grade.`});
 }
 for(const t of tree.filter(n=>n.node_type==='TEAM'&&n.responsible_employee_key)){
  const ok=tree.some(n=>n.parent_id===t.id&&n.workforce_member_id&&ctx.members.get(n.workforce_member_id)?.employee_key===t.responsible_employee_key);
  if(!ok)problems.push({code:'TL_NOT_ELIGIBLE',node:t.id,message:`${t.name}: the Manager is not a member of the team.`});
 }
 const errors=validateTree(ctx.nodes,{members:ctx.members}).filter(e=>!e.nodeId||ids.has(e.nodeId));
 for(const e of errors)problems.push({code:e.code,node:e.nodeId,message:e.message});
 return {problems,warnings,ok:!problems.length};
}
// My Team checklist (UX slice 3, D-86): the gate's problems grouped into the four items the director sees, each with
// the people causing it (to filter the list) and plain items {code,name} the page words in EN/AR. Same check as the gate.
const CHECK_OF={UNASSIGNED:'placed',ORPHAN:'placed',INVALID_PARENT:'placed',CYCLE:'placed',CROSS_CHANNEL:'placed',CROSS_COMPANY:'placed',
 INCOMPLETE_HIRE:'hires',TL_NOT_ELIGIBLE:'leaders',DUPLICATE_MEMBER:'once',DUPLICATE_EMPLOYEE:'once'};
export function checklistOf(ctx,g){
 const who=p=>{const n=p.node?ctx.ix.byId.get(p.node):null;
  if(p.member)return {id:p.member,name:ctx.members.get(p.member)?.title??null};
  if(n?.node_type==='EMPLOYEE_ASSIGNMENT')return {id:n.workforce_member_id,name:ctx.members.get(n.workforce_member_id)?.title??n.name};
  if(n?.node_type==='TEAM'&&p.code==='TL_NOT_ELIGIBLE'){const m=[...ctx.members.values()].find(x=>x.employee_key===n.responsible_employee_key);return {id:m?.id??null,name:m?.title??n.name};}
  return {id:null,name:n?.name??null};};
 const out=['placed','hires','leaders','once'].map(key=>({key,ok:true,members:[],items:[]}));
 for(const p of g.problems){const x=out.find(o=>o.key===(CHECK_OF[p.code]||'placed')),w=who(p);x.ok=false;if(w.id&&!x.members.includes(w.id))x.members.push(w.id);x.items.push({code:p.code,name:w.name});}
 return {checklist:out,warnings:g.warnings.map(w=>({code:w.code,member:w.member,name:ctx.members.get(w.member)?.title??null}))};
}
// Complete Workforce Planning (§15): validate → snapshot → (when every director is done) compute forecasts,
// fix them on the plan version and unlock allocation.
export async function completeWorkforce(actor,id,{comment}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),ctx=await loadTree(db,c.id),d=requireDirector(actor,ctx);
  if(!['WORKFORCE_PLANNING',...SPLITTING].includes(c.status))fail('Workforce planning is not open.',409);
  if((await db.query('SELECT 1 FROM workforce_gate WHERE cycle_id=$1 AND org_node_id=$2',[c.id,d.id])).rowCount)fail('Already completed.',409);
  const cut=await effectiveCutoff(db,c),g=gateChecks(ctx,d,c.config,c.planning_year,cut.date,periodOf(c));
  if(!g.ok)fail('Workforce planning cannot be completed yet.',422,{problems:g.problems,warnings:g.warnings,...checklistOf(ctx,g)});
  const tree=subtree(ctx.ix,d.id);
  const snapshot={nodes:tree.map(n=>({id:n.id,parent:n.parent_id,type:n.node_type,name:n.name,company:n.company_id,responsible:n.responsible_employee_key,member:n.workforce_member_id})),
   members:tree.filter(n=>n.workforce_member_id).map(n=>{const m=ctx.members.get(n.workforce_member_id);return {id:m.id,kind:m.kind,employee:m.employee_key,title:m.title,grade:m.grade,start:m.employment_start,joining:m.expected_joining_date,version:m.row_version};}),warnings:g.warnings};
  await db.query('INSERT INTO workforce_gate(cycle_id,org_node_id,completed_by,snapshot) VALUES($1,$2,$3,$4)',[c.id,d.id,actor.id,JSON.stringify(snapshot)]);
  await cycleAudit(db,actor,{action:'WORKFORCE_COMPLETED',entityType:'org_node',entityId:d.id,cycleId:c.id,version:c.current_version,after:{members:snapshot.members.length,warnings:g.warnings},comment,scope:{director:d.id}});
  // D-124: this channel opens for splitting now, whatever the other channel's director is doing. The forecast run is
  // recalculated and fixed on the plan version at every completion (the top-down figures of a cell depend on that
  // cell only, so the channel already splitting keeps the same numbers); the cycle opens allocation with the first.
  const directors=ctx.nodes.filter(n=>n.node_type==='DIRECTOR'),done=(await db.query('SELECT org_node_id FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows.map(r=>r.org_node_id);
  const forecast=await runForecasts(db,actor,c,{reason:`Workforce planning completed: ${d.name}`,setOnVersion:true});
  const all=(await db.query('SELECT org_node_id,snapshot FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows;
  await db.query('UPDATE plan_version SET workforce_snapshot=$3 WHERE cycle_id=$1 AND version=$2',[c.id,c.current_version,JSON.stringify(all)]);
  for(const n of subtree(ctx.ix,d.id).filter(n=>isScope(ctx.ix,n)))await ensureScope(db,c,n);
  if(c.status==='WORKFORCE_PLANNING')await moveCycle(db,actor,c,'TARGET_ALLOCATION',{comment:`${d.name} completed workforce planning: this channel's allocation is open.`,extra:{workforce_completed_at:new Date().toISOString()}});
  return {ok:true,unlocked:true,channel:d.segment_id,allChannels:directors.every(x=>done.includes(x.id)),warnings:g.warnings,forecast:{run:forecast.run,lines:forecast.lines}};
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
  // D-124: only this channel goes back to workforce planning; the cycle does when no channel is splitting any more
  const left=(await db.query('SELECT count(*)::int n FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows[0].n;
  if(c.status!=='WORKFORCE_PLANNING'&&!left)await moveCycle(db,actor,c,'WORKFORCE_PLANNING',{comment:'Workforce revision by '+d.name});
  await cycleAudit(db,actor,{action:'WORKFORCE_REOPENED',entityType:'org_node',entityId:d.id,cycleId:c.id,version:c.current_version,before:g.snapshot,comment,after:invalidated,scope:{director:d.id}});
  return {ok:true,invalidated};
 });
}
