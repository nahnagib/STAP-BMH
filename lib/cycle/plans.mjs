// Plan management for the Admin (D-82): several plans per year, each with a period (start month → end month of the
// planning year), active plans never overlapping. Per plan: Reset (clear the allocation work, keep settings), Archive
// (read-only, hidden from users), Delete (hidden; its working data removed; typed name; backup first). Every action
// has a preview of counts first and is written to the audit trail; the audit trail and activity log are never
// deleted (D-79). Immutable history (forecast runs, configuration versions, approval actions, monthly targets of a
// finalized plan) is kept with the hidden plan.
import {query,transaction,fail} from '../db.mjs';
import {requireAdmin} from '../policy.mjs';
import {getCycle} from './store.mjs';
import {cycleAudit} from './audit.mjs';
import {GROUP_ROLES} from '../policy.mjs';
import {confirmMatches} from './confirm-text.mjs';

const MONTH=m=>Number.isInteger(m)&&m>=1&&m<=12;
export const periodText=c=>({from:Number(String(c.forecast_start_date).slice(5,7)),to:Number(String(c.forecast_end_date).slice(5,7)),year:c.planning_year});
const stateOf=c=>c.deleted_at?'DELETED':c.archived_at?'ARCHIVED':'ACTIVE';
export const planView=(c,names=new Map())=>({id:c.id,name:c.name,planningYear:c.planning_year,period:periodText(c),stage:c.status,state:stateOf(c),
 historicalCutoff:String(c.historical_cutoff_date),createdAt:c.created_at,createdBy:names.get(c.created_by)||null,archivedAt:c.archived_at,deletedAt:c.deleted_at});

// Plans a person sees: the Admin every plan that is not deleted (archived ones read-only); everyone else the
// active ones only.
export async function listPlans(actor,{all=false}={}){
 const admin=actor.role==='Admin';
 const rows=(await query(`SELECT * FROM planning_cycle WHERE ${admin&&all?'TRUE':admin?'deleted_at IS NULL':'deleted_at IS NULL AND archived_at IS NULL'} ORDER BY planning_year DESC,forecast_start_date,created_at`)).rows;
 const names=new Map((await query('SELECT id,display_name FROM app_user WHERE id=ANY($1)',[rows.map(r=>r.created_by).filter(Boolean)])).rows.map(r=>[r.id,r.display_name]));
 return rows.map(r=>planView(r,names));
}
// A plan a non-Admin may not open (archived or deleted) is "not found" for them; a deleted plan for everyone.
export function requireVisible(actor,c){
 if(c.deleted_at)fail('This plan was deleted by the Admin.',410,{code:'PLAN_DELETED'});
 if(c.archived_at&&actor.role!=='Admin'&&!GROUP_ROLES.includes(actor.role))fail('Planning cycle not found.',404);
}
// Mutations are refused on an archived or deleted plan (read-only).
export function requireWritable(c){
 if(c.deleted_at)fail('This plan is deleted.',409);
 if(c.archived_at)fail('This plan is archived: it is read-only.',409);
}

// The period of a new plan: months of the planning year, not overlapping an active plan.
export async function checkPeriod(db,{year,from,to,except=null}){
 if(!MONTH(from)||!MONTH(to)||to<from)fail('Choose a start month and an end month (start ≤ end).');
 const start=`${year}-${String(from).padStart(2,'0')}-01`,end=(await db.query("SELECT (date_trunc('month',$1::date)+interval '1 month - 1 day')::date::text d",[`${year}-${String(to).padStart(2,'0')}-01`])).rows[0].d;
 const clash=(await db.query(`SELECT id,name,planning_year,status,forecast_start_date::text s,forecast_end_date::text e FROM planning_cycle WHERE deleted_at IS NULL AND archived_at IS NULL AND ($3::uuid IS NULL OR id<>$3)
  AND daterange(forecast_start_date,forecast_end_date,'[]') && daterange($1::date,$2::date,'[]')`,[start,end,except])).rows;
 // D-96: the screen offers "Delete the existing plan and start over" for these plans
 if(clash.length)fail(`The period overlaps the active plan "${clash[0].name}" (${clash[0].s} – ${clash[0].e}). Archive or delete it first, or choose other months.`,409,
  {code:'PERIOD_OVERLAP',plans:clash.map(x=>({id:x.id,name:x.name,planningYear:x.planning_year,stage:x.status}))});
 return {start,end};
}

// What an action would touch, for the preview (counts only).
async function impact(db,c){
 const n=async(sql,p=[c.id])=>(await db.query(sql,p)).rows[0].n;
 return {allocations:await n("SELECT count(*)::int n FROM allocation WHERE cycle_id=$1 AND source<>'REFERENCE'"),assignedTargets:await n("SELECT count(*)::int n FROM allocation WHERE cycle_id=$1 AND source='REFERENCE'"),
  allocationTotal:(await db.query('SELECT coalesce(sum(value),0)::text v FROM allocation WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows[0].v,
  scopeStatuses:await n('SELECT count(*)::int n FROM scope_state WHERE cycle_id=$1'),
  actingPeriods:await n('SELECT count(*)::int n FROM acting_assignment WHERE cycle_id=$1'),
  approvals:await n('SELECT count(*)::int n FROM approval WHERE cycle_id=$1'),
  approvalActions:await n('SELECT count(*)::int n FROM approval_action x JOIN approval a ON a.id=x.approval_id WHERE a.cycle_id=$1'),
  revisionRequests:await n('SELECT count(*)::int n FROM revision_request WHERE cycle_id=$1'),
  referenceTargets:await n('SELECT count(*)::int n FROM reference_target WHERE cycle_id=$1'),
  monthlyTargets:await n('SELECT count(*)::int n FROM monthly_target WHERE cycle_id=$1'),
  planVersions:await n('SELECT count(*)::int n FROM plan_version WHERE cycle_id=$1'),
  peopleWithTargets:await n("SELECT count(DISTINCT org_node_id)::int n FROM allocation WHERE cycle_id=$1 AND value IS NOT NULL"),
  kept:{auditEvents:await n('SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1'),forecastRuns:await n('SELECT count(*)::int n FROM cycle_forecast_run WHERE cycle_id=$1'),
   workforce:await n('SELECT count(*)::int n FROM workforce_member WHERE cycle_id=$1'),orgNodes:await n('SELECT count(*)::int n FROM org_node WHERE cycle_id=$1')}};
}
// Why an action is not possible on this plan (shown in the preview, enforced on confirm).
function refusal(kind,c,x){
 if(c.deleted_at)return 'DELETED';
 if(kind==='reset'&&c.archived_at)return 'ARCHIVED';
 if(kind==='reset'&&['DRAFT','ADMIN_SETUP','WORKFORCE_PLANNING'].includes(c.status))return 'NOT_ALLOCATING';
 // D-96: the Admin may delete a plan at any stage, finalized included (safety by preview, typed name and backup)
 if(kind==='reset'&&['FINALIZING','FINALIZED'].includes(c.status))return 'FINALIZED';
 if(kind==='archive'&&c.archived_at)return 'ALREADY_ARCHIVED';
 return null;
}
export async function previewAction(actor,id,kind){
 requireAdmin(actor);if(!['reset','archive','delete','unarchive'].includes(kind))fail('Choose reset, archive or delete.');
 const c=await getCycle({query},id),x=await impact({query},c);
 return {plan:planView(c),action:kind,counts:x,refused:kind==='unarchive'?(c.archived_at?null:'NOT_ARCHIVED'):refusal(kind,c,x),newVersion:kind==='reset'&&x.approvalActions>0,
  finalized:['FINALIZING','FINALIZED'].includes(c.status)};
}

// Reset: clear the allocation work of the plan (allocations, scope statuses, act-as periods, open approvals and
// revision requests); settings, reference targets, workforce and forecasts stay. With approval history (immutable),
// the reset opens a new plan version instead of deleting (the old version is kept as SUPERSEDED).
export async function resetPlan(actor,id,{version}={}){
 requireAdmin(actor);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true,any:true});
  if(version!==undefined&&String(c.row_version)!==String(version))fail('This plan changed since the preview. Open the preview again.',409);
  const x=await impact(db,c),why=refusal('reset',c,x);if(why)fail(`This plan cannot be reset (${why}).`,409);
  const removed={allocations:(await db.query("SELECT org_node_id,company_channel_id,plan_version,value::text,volume::text,updated_by,updated_at FROM allocation WHERE cycle_id=$1 AND plan_version=$2 AND source<>'REFERENCE'",[c.id,c.current_version])).rows,
   scopeStatuses:(await db.query('SELECT org_node_id,plan_version,status FROM scope_state WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows,
   actingPeriods:(await db.query('SELECT org_node_id,employee_key,acting_as,started_at,ended_at FROM acting_assignment WHERE cycle_id=$1',[c.id])).rows};
  let newVersion=null;
  await db.query('DELETE FROM acting_assignment WHERE cycle_id=$1',[c.id]);
  if(x.approvalActions>0){
   // immutable approval history: a fresh plan version, the old one superseded (kept)
   const to=c.current_version+1,old=(await db.query('SELECT forecast_run_id,workforce_snapshot FROM plan_version WHERE cycle_id=$1 AND version=$2',[c.id,c.current_version])).rows[0];
   await db.query("UPDATE plan_version SET status='SUPERSEDED' WHERE cycle_id=$1 AND version=$2",[c.id,c.current_version]);
   await db.query('INSERT INTO plan_version(cycle_id,version,reason,parent_version,forecast_run_id,workforce_snapshot,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[c.id,to,'Reset by the Admin',c.current_version,old?.forecast_run_id??null,old?.workforce_snapshot===null||old?.workforce_snapshot===undefined?null:JSON.stringify(old.workforce_snapshot),actor.id]);
   await db.query("UPDATE revision_request SET status='RESOLVED',resolved_at=now(),resolved_version=$2 WHERE cycle_id=$1 AND status='OPEN'",[c.id,to]);
   await db.query(`INSERT INTO allocation(cycle_id,plan_version,org_node_id,company_channel_id,source,value,volume,planned_asp,unit_code,input_mode,updated_by)
    SELECT cycle_id,$3,org_node_id,company_channel_id,source,value,volume,planned_asp,unit_code,input_mode,$4 FROM allocation WHERE cycle_id=$1 AND plan_version=$2 AND source='REFERENCE'`,[c.id,c.current_version,to,actor.id]);
   await db.query('UPDATE planning_cycle SET current_version=$2 WHERE id=$1',[c.id,to]);newVersion=to;
  }else{
   await db.query('DELETE FROM revision_request WHERE cycle_id=$1',[c.id]);
   await db.query('DELETE FROM approval WHERE cycle_id=$1',[c.id]);
   await db.query("DELETE FROM allocation WHERE cycle_id=$1 AND source<>'REFERENCE'",[c.id]);   // the directors' assigned targets (reference) stay
   await db.query('DELETE FROM scope_state WHERE cycle_id=$1',[c.id]);
   await db.query('DELETE FROM row_seasonality WHERE cycle_id=$1',[c.id]);   // D-101: rows' own seasonality is allocation work
   await db.query('DELETE FROM target_send WHERE cycle_id=$1',[c.id]);   // D-102
  }
  await db.query("UPDATE planning_cycle SET status='TARGET_ALLOCATION',row_version=row_version+1 WHERE id=$1",[c.id]);
  await cycleAudit(db,actor,{action:'PLAN_RESET',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:newVersion??c.current_version,
   before:{status:c.status,version:c.current_version,counts:x,removed},after:{status:'TARGET_ALLOCATION',newVersion},comment:'Reset by the Admin: allocations, scope statuses and act-as periods cleared; settings kept.'});
  return {ok:true,newVersion,counts:x};
 });
}
export async function archivePlan(actor,id,{archive=true,version}={}){
 requireAdmin(actor);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true,any:true});
  if(version!==undefined&&String(c.row_version)!==String(version))fail('This plan changed since the preview. Open the preview again.',409);
  if(c.deleted_at)fail('This plan is deleted.',409);
  if(archive){if(c.archived_at)fail('This plan is already archived.',409);
   await db.query('UPDATE planning_cycle SET archived_at=now(),archived_by=$2,row_version=row_version+1 WHERE id=$1',[c.id,actor.id]);}
  else{if(!c.archived_at)fail('This plan is not archived.',409);
   await checkPeriod(db,{year:c.planning_year,...periodText(c),except:c.id});   // it must not overlap an active plan
   await db.query('UPDATE planning_cycle SET archived_at=NULL,archived_by=NULL,row_version=row_version+1 WHERE id=$1',[c.id]);}
  await cycleAudit(db,actor,{action:archive?'PLAN_ARCHIVED':'PLAN_UNARCHIVED',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:c.current_version,before:{archivedAt:c.archived_at},after:{archived:archive}});
  return {ok:true};
 });
}
// Delete (D-97): the typed name must match; a backup of the database is taken first (no backup → nothing deleted,
// with the reason). Then ONE transaction removes the plan and everything that belongs to it (stap.purge_plan,
// migration 021): versions, reference targets, workforce and snapshots, forecasts, allocations, approvals with their
// actions, revision requests, monthly targets, configuration versions, queued notifications. Sales history,
// employees, users, the organisation outside the plan and the audit trail stay (D-79). The year is free at once.
// Every refusal carries a code (details.code) so the screen can say it in English and Arabic.
const refuse=(message,status,code,extra={})=>fail(message,status,{code,...extra});
async function takeBackup(){
 const {backup}=await import('../../scripts/backup.mjs');
 try{return await backup(process.env.STAP_INSTANCE==='UAT'?'uat':process.env.STAP_TEST==='1'?'test':'main');}
 catch(e){refuse(`The database backup failed, so nothing was deleted. ${String(e.message||e).replace(/postgresql:\/\/\S+/g,'[database]').slice(0,300)}`,503,'BACKUP_FAILED',{reason:String(e.message||e).slice(0,300)});}
}
export async function deletePlan(actor,id,{name,version}={}){
 requireAdmin(actor);
 const pre=await getCycle({query},id);
 if(!confirmMatches(name,{name:pre.name,planningYear:pre.planning_year}))refuse(`Type the plan name exactly to delete it: ${pre.name}`,422,'CONFIRM_MISMATCH',{name:pre.name});
 const why=refusal('delete',pre,null);if(why)refuse(`This plan cannot be deleted (${why}). Archive it instead.`,409,'REFUSED_'+why);
 const b=await takeBackup();
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true,any:true});
  if(version!==undefined&&String(c.row_version)!==String(version))refuse('This plan changed since the preview. Open the preview again.',409,'PLAN_CHANGED');
  if(refusal('delete',c,null))refuse('This plan cannot be deleted.',409,'REFUSED_'+refusal('delete',c,null));
  const x=await impact(db,c);
  // all of it or nothing: any failure rolls the whole transaction back and says why
  let removed;
  try{removed=(await db.query('SELECT stap.purge_plan($1) r',[c.id])).rows[0].r;}
  catch(e){refuse(`Deleting the plan failed, so nothing was deleted. ${String(e.message||e).slice(0,300)}`,500,'DELETE_FAILED',{reason:String(e.message||e).slice(0,300)});}
  await cycleAudit(db,actor,{action:'PLAN_DELETED',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:c.current_version,
   before:{name:c.name,planningYear:c.planning_year,period:periodText(c),status:c.status,counts:x},after:{deleted:true,backup:b.name,removed},
   comment:`Deleted by the Admin at stage ${c.status} (typed confirmation). Backup ${b.name}. Every row of the plan removed; audit trail and activity log kept (D-79, D-97).`});
  return {ok:true,backup:b.name,counts:x,removed};
 });
}
// Cutoff and reference targets stay editable while nothing has been submitted or approved (D-82).
export async function nothingSubmitted(db,c){
 return !(await db.query("SELECT 1 FROM approval WHERE cycle_id=$1 LIMIT 1",[c.id])).rowCount
  &&!(await db.query("SELECT 1 FROM scope_state WHERE cycle_id=$1 AND status IN ('SUBMITTED','UNDER_REVIEW','APPROVED','LOCKED') LIMIT 1",[c.id])).rowCount;
}
