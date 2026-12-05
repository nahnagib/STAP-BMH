// ADMIN_ONLY_STRUCTURE Part 1.4 (D-155): a Director or manager may still ask for a new position in a plan; only the
// Admin turns it into a planned hire (Admin › People & Teams › Requests: Approve / Reject with a comment). The request
// keeps every field of "Add a new hire" (D-125); the approval runs the same server checks as the Admin adding it.
// Scope: the level the position goes under must be one the requester sees. Every step is audited.
import {query,transaction,fail} from '../db.mjs';
import {requireStructureAdmin} from '../policy.mjs';
import {getCycle,loadTree} from './store.mjs';
import {visibleNodes,seesAll} from './access.mjs';
import {isDate} from './config.mjs';
import {cycleAudit} from './audit.mjs';
import {plannedHireIn,hireParentOk} from './workforce.mjs';

const OPEN=['ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'];
const view=r=>({id:r.id,status:r.status,plan:{id:r.cycle_id,name:r.plan},parent:{id:r.parent_node_id,name:r.parent},details:r.details,requestedBy:r.requester,requestedRole:r.requested_role,
 requestedAt:r.requested_at,decidedBy:r.decider??null,decidedAt:r.decided_at,comment:r.decision_comment,member:r.workforce_member_id,version:r.row_version});
const SELECT=`SELECT h.*,c.name plan,n.name parent,u.display_name requester,d.display_name decider FROM hire_request h JOIN planning_cycle c ON c.id=h.cycle_id JOIN org_node n ON n.id=h.parent_node_id
 JOIN app_user u ON u.id=h.requested_by LEFT JOIN app_user d ON d.id=h.decided_by`;

// Admin › People & Teams › Requests: pending first, then the last decisions
export async function requestList(db){
 return (await db.query(`${SELECT} WHERE c.deleted_at IS NULL ORDER BY (h.status='PENDING') DESC,h.requested_at DESC LIMIT 200`)).rows.map(view);
}
// GET cycles/:id/hire-requests — the Admin: all of the plan; anyone else: their own
export async function myRequests(actor,id){
 const c=await getCycle({query},id);
 const rows=(await query(`${SELECT} WHERE h.cycle_id=$1 ${seesAll(actor)&&actor.role==='Admin'?'':'AND h.requested_by=$2'} ORDER BY h.requested_at DESC`,seesAll(actor)&&actor.role==='Admin'?[c.id]:[c.id,actor.id])).rows;
 return rows.map(view);
}
// POST cycles/:id/hire-requests {parent,title,grade,joiningDate,city,country,probationEnd,notes}
export async function requestHire(actor,id,d={}){
 if(!['Director','Sales Manager','Team Leader'].includes(actor.role))fail('A new position is requested by a Director or a manager.',403);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  if(!OPEN.includes(c.status))fail('New positions can be requested while the plan is open only.',409);
  const ctx=await loadTree(db,c.id),mine=new Set(visibleNodes(actor,ctx).map(n=>n.id)),p=ctx.ix.byId.get(d.parent);
  if(!p||!mine.has(p.id)||p.node_type==='EMPLOYEE_ASSIGNMENT')fail('Choose a team or level in your own part of the plan.',403);
  if(!hireParentOk(c,p))fail('Choose the team the new position joins.',422,{code:'TEAM_REQUIRED'});
  const title=String(d.title||'').trim(),city=String(d.city||'').trim();
  if(!title)fail('Give the position a title.');
  if(!isDate(d.joiningDate))fail('Enter the start date.');
  if(d.joiningDate>String(c.forecast_end_date))fail(`The start date must be on or before ${String(c.forecast_end_date)}.`);
  if(!city)fail('Enter the city.',422,{code:'CITY_REQUIRED'});
  const details={title,grade:d.grade||'Junior',joiningDate:d.joiningDate,city,country:String(d.country||'').trim()||'Libya',probationEnd:d.probationEnd||null,notes:String(d.notes||'').trim()||null,companyId:d.companyId||null};
  const r=(await db.query('INSERT INTO hire_request(cycle_id,parent_node_id,segment_id,details,requested_by,requested_role) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[c.id,p.id,p.segment_id,JSON.stringify(details),actor.id,actor.role])).rows[0];
  await cycleAudit(db,actor,{action:'HIRE_REQUESTED',entityType:'hire_request',entityId:r.id,cycleId:c.id,version:c.current_version,after:{parent:p.id,parentName:p.name,...details},scope:{node:p.id}});
  return {id:r.id,status:r.status};
 });
}
// POST hire-requests/:id/decide {approve, comment, version} — Admin only. Approve = the planned hire is created now
// (the same checks as "Add a new hire"; a refusal leaves the request pending with the reason); Reject needs a comment.
export async function decideHire(actor,requestId,{approve,comment,version}={}){
 requireStructureAdmin(actor);
 return transaction(async db=>{
  const r=(await db.query('SELECT * FROM hire_request WHERE id=$1 FOR UPDATE',[requestId])).rows[0];if(!r)fail('Request not found.',404);
  if(r.status!=='PENDING')fail('This request was already decided.',409);
  if(version!==undefined&&String(version)!==String(r.row_version))fail('This request changed since you opened it. Reload.',409);
  const text=String(comment||'').trim();
  if(!approve&&!text)fail('Say why the request is rejected.',422,{code:'COMMENT_REQUIRED'});
  let member=null;
  if(approve){const d=r.details;member=(await plannedHireIn(db,actor,r.cycle_id,{title:d.title,parent:r.parent_node_id,grade:d.grade,joiningDate:d.joiningDate,city:d.city,country:d.country,probationEnd:d.probationEnd,notes:d.notes,companyId:d.companyId||undefined})).id;}
  await db.query('UPDATE hire_request SET status=$2,decided_by=$3,decided_at=now(),decision_comment=$4,workforce_member_id=$5,row_version=row_version+1 WHERE id=$1',[r.id,approve?'APPROVED':'REJECTED',actor.id,text||null,member]);
  await cycleAudit(db,actor,{action:approve?'HIRE_REQUEST_APPROVED':'HIRE_REQUEST_REJECTED',entityType:'hire_request',entityId:r.id,cycleId:r.cycle_id,before:{status:r.status},after:{status:approve?'APPROVED':'REJECTED',member},comment:text||null});
  return {ok:true,status:approve?'APPROVED':'REJECTED',member};
 });
}
