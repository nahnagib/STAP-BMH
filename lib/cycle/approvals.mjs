// Phase 4 and executive approval (§17–§20): bottom-up submission and review along the real hierarchy, the Admin
// technical gate, CCO → CFO → CEO in order, returns with D-14 routing and invalidation, plan versions, D-12
// separation of duties, idempotency keys for submit / approve / finalize. One transaction per action.
import crypto from 'node:crypto';
import {query,transaction,fail} from '../db.mjs';
import {GROUP_ROLES} from '../policy.mjs';
import {employeeOf} from '../segment-scope.mjs';
import {D,fixed,sum,absD,mul,div} from '../engine/decimal.mjs';
import {children,subtree,descendants,ancestors,cellsOf,allocationAuthority,nextApprover,isScope,leavesUnder,validateTree} from '../engine/hierarchy.mjs';
import {EDITABLE_SCOPE,EXECUTIVE_ORDER,stageForCycle,nextStage,CYCLE_FOR_STAGE} from '../engine/workflow.mjs';
import {effectiveMonths} from '../engine/forecast.mjs';
import {getCycle} from './store.mjs';
import {canAllocate,requireView,visibleNodes,NODE_ROLE,seesAll} from './access.mjs';
import {moveCycle} from './cycle.mjs';
import {cycleAudit} from './audit.mjs';
import {loadState,scopeBalance,assignedOf,ALLOCATING_STATUSES,flaggedRows} from './allocation.mjs';
import {setScope,scopeRow,ensureScope,approvalAction,invalidateAbove} from './workflow.mjs';
import {planSnapshot,finalizeCycle} from './finalize.mjs';

const s6=x=>fixed(x,6);
// Fingerprint of the data a scope approval covers: every allocation in its subtree (D-14 "data hash").
export function scopeHash(st,nodeId){
 const ids=new Set(subtree(st.ctx.ix,nodeId).map(n=>n.id));
 const rows=[...st.alloc.values()].filter(a=>ids.has(a.org_node_id)).map(a=>[a.org_node_id,a.company_channel_id,s6(a.value),s6(a.volume)]).sort((a,b)=>(a[0]+a[1]).localeCompare(b[0]+b[1]));
 return crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
// Idempotency (§26): the same key and request returns the first response; the same key with a different request
// is refused. Stored in idempotency_record inside the action's transaction.
async function idempotent(db,actor,command,key,request,fn){
 if(!key)return fn();
 const hash=crypto.createHash('sha256').update(JSON.stringify(request)).digest('hex');
 const hit=(await db.query('SELECT request_hash,response FROM idempotency_record WHERE actor_user_id=$1 AND command=$2 AND key=$3',[actor.id,command,String(key)])).rows[0];
 if(hit){if(hit.request_hash!==hash)fail('This idempotency key was used for a different request.',409);return {...hit.response,replayed:true};}
 const r=await fn();
 await db.query('INSERT INTO idempotency_record(actor_user_id,command,key,request_hash,response) VALUES($1,$2,$3,$4,$5)',[actor.id,command,String(key),hash,JSON.stringify(r)]);
 return r;
}
const liveApproval=async(db,c,stage,nodeId=null)=>(await db.query(`SELECT * FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND stage=$3 AND ${nodeId?'org_node_id=$4':'org_node_id IS NULL'} AND status IN ('PENDING','APPROVED') FOR UPDATE`,nodeId?[c.id,c.current_version,stage,nodeId]:[c.id,c.current_version,stage])).rows[0]||null;
async function newApproval(db,actor,c,{stage,node=null,role,employeeKey=null,hash}){
 const a=(await db.query('INSERT INTO approval(cycle_id,plan_version,org_node_id,stage,approver_role,approver_employee_key,data_hash,submitted_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[c.id,c.current_version,node,stage,role,employeeKey,hash,actor.id])).rows[0];
 await db.query("INSERT INTO approval_action(approval_id,action,from_status,to_status,actor_user_id,actor_role) VALUES($1,'SUBMIT',NULL,'PENDING',$2,$3)",[a.id,actor.id,actor.role]);
 await cycleAudit(db,actor,{action:'APPROVAL_SUBMIT',entityType:'approval',entityId:a.id,cycleId:c.id,version:c.current_version,after:{stage,node,approverRole:role,hash}});
 return a;
}

// ------------------------------------------------------------------ submission checks (§17)
// Each problem carries its cell, the figures and (for a level submitted with this one) `within`, so the page can
// say exactly what to fix (D-74).
export function submitProblems(st,node,within=null){
 const out=[],ix=st.ctx.ix,w=within?{within:{id:within.id,name:within.name}}:{};
 for(const cell of cellsOf(ix,node.id,st.cells)){
  const {kids,b,assigned}=scopeBalance(st,node,cell),where={cell:cell.id,company:cell.company_code,channel:cell.segment_code,...w};
  if(!assigned)out.push({code:'NO_ASSIGNED_TARGET',...where,parent:ix.byId.get(node.parent_id)?{id:node.parent_id,name:ix.byId.get(node.parent_id).name}:null,message:`${node.name}: no assigned target in ${cell.company_code} ${cell.segment_code}.`});
  // mandatory: every child with workforce in this cell (empty structural nodes may stay without a target)
  const hasWorkforce=k=>leavesUnder(ix,k.id).some(l=>{const m=st.ctx.members.get(l.workforce_member_id);return m&&m.company_id===cell.company_id&&m.segment_id===cell.segment_id;});
  for(const k of kids){const a=assignedOf(st,k.id,cell.id);
   if(!a&&hasWorkforce(k))out.push({code:'MISSING_ALLOCATION',...where,node:k.id,name:k.name,message:`${k.name} has no allocation in ${cell.company_code} ${cell.segment_code}.`});}   // a difference from the forecast never blocks (D-72)
  if(assigned&&!b.ok)out.push({code:'NOT_RECONCILED',...where,direction:b.status==='OVER_ALLOCATED'?'OVER':b.status==='UNDER_ALLOCATED'?'UNDER':'VOLUME',
   amount:s6(absD(b.remaining)),pct:s6(assigned.value===0n?null:mul(div(absD(b.remaining),assigned.value),D('100'))),message:`${node.name} ${cell.company_code} ${cell.segment_code}: ${b.status.toLowerCase().replace(/_/g,' ')}, remaining ${s6(b.remaining)}.`});
 }
 return out;
}
// Child scopes that the submitter allocates themselves (TL-less teams): no separate approval step (§17).
const delegatedChildren=(st,node)=>children(st.ctx.ix,node.id).filter(k=>isScope(st.ctx.ix,k)&&allocationAuthority(st.ctx.ix,k.id)?.delegated&&allocationAuthority(st.ctx.ix,k.id)?.nodeId===allocationAuthority(st.ctx.ix,node.id)?.nodeId);

// Every reason a scope cannot be submitted right now (D-74): listed on the page before Submit, and the same list
// when a submission is refused. A level worked while acting is submitted with its superior's scope (D-43, D-73).
export function submitBlockers(st,actor,node){
 const ix=st.ctx.ix,out=[],a=allocationAuthority(ix,node.id);
 if(a?.delegated)return [{code:'SUBMITTED_WITH_PARENT',parent:{id:a.nodeId,name:ix.byId.get(a.nodeId)?.name??null},message:`${node.name} is submitted together with ${ix.byId.get(a.nodeId)?.name}.`}];
 if(!canAllocate(actor,st.ctx,node.id))return [{code:'NOT_OWNER',message:'Only the owner of this scope can submit it.'}];
 if(!ALLOCATING_STATUSES.includes(st.c.status))out.push({code:'STAGE',status:st.c.status,message:`Target allocation is not open: the cycle is in ${st.c.status}.`});
 const s=st.scopes.get(node.id)?.status??'NOT_STARTED';
 if(!EDITABLE_SCOPE.includes(s))out.push({code:'ALREADY_SUBMITTED',status:s,message:`This scope is already ${s.toLowerCase().replace(/_/g,' ')}.`});
 out.push(...submitProblems(st,node));
 const dk=delegatedChildren(st,node);for(const k of dk)out.push(...submitProblems(st,k,k));
 for(const k of children(ix,node.id).filter(k=>isScope(ix,k)&&!dk.includes(k)&&st.scopes.get(k.id)?.status!=='APPROVED')){
  const ks=st.scopes.get(k.id)?.status??'NOT_STARTED';
  out.push({code:'CHILD_NOT_APPROVED',node:k.id,name:k.name,childStatus:ks,waitingFor:['SUBMITTED','UNDER_REVIEW'].includes(ks)?'YOUR_APPROVAL':'SUBMIT',message:`${k.name} is not approved yet.`});
 }
 return out;
}

// ------------------------------------------------------------------ submit
export async function submitScope(actor,id,nodeId,{comment=null,version,idempotencyKey}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  return idempotent(db,actor,'submit:'+nodeId,idempotencyKey,{nodeId,version},async()=>{
   const st=await loadState(db,c);requireView(actor,st.ctx,nodeId);
   const node=st.ctx.ix.byId.get(nodeId);
   if(!isScope(st.ctx.ix,node)||!canAllocate(actor,st.ctx,nodeId))fail('Only the owner of this scope can submit it.',403);
   if(allocationAuthority(st.ctx.ix,nodeId).delegated)fail('This team has no Team Leader: it is submitted together with your own scope.',409);
   if(!ALLOCATING_STATUSES.includes(c.status))fail('Submissions are closed at this stage of the cycle.',409);
   const scope=await ensureScope(db,c,node);
   if(version!==undefined&&String(scope.row_version)!==String(version))fail('This scope changed since you opened it. Reload before submitting.',409);
   if(!EDITABLE_SCOPE.includes(scope.status))fail('This scope is already submitted.',409);
   const problems=submitBlockers(st,actor,node);
   const open=(await db.query("SELECT 1 FROM revision_request WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3 AND status='OPEN'",[c.id,c.current_version,nodeId])).rowCount;
   if(problems.length)fail('The scope cannot be submitted yet: '+problems.map(p=>p.message).join(' '),422,{problems});
   // TL-less teams allocated by the submitter are approved with this submission (AUTO_APPROVE, no fictional step).
   for(const k of delegatedChildren(st,node)){
    const ks=await ensureScope(db,c,k);
    if(ks.status!=='APPROVED'){
     if(ks.status!=='SUBMITTED')await setScope(db,actor,c,k.id,'SUBMITTED',{comment:'Submitted with '+node.name,extra:{submitted_by:actor.id,submitted_at:new Date().toISOString(),data_hash:scopeHash(st,k.id)}});
     const a=await newApproval(db,actor,c,{stage:'SCOPE',node:k.id,role:st.ctx.ix.byId.get(allocationAuthority(st.ctx.ix,k.id).nodeId).node_type,employeeKey:employeeOf(actor),hash:scopeHash(st,k.id)});
     await approvalAction(db,actor,a,'AUTO_APPROVE','APPROVED','Allocated by the nearest responsible superior; approved with their submission.');
     await setScope(db,actor,c,k.id,'APPROVED');
    }
   }
   const hash=scopeHash(st,nodeId),next=nextApprover(st.ctx.ix,nodeId);
   await setScope(db,actor,c,nodeId,'SUBMITTED',{comment,extra:{submitted_by:actor.id,submitted_at:new Date().toISOString(),data_hash:hash}});
   const a=await newApproval(db,actor,c,{stage:'SCOPE',node:nodeId,role:next.role,employeeKey:next.employeeKey,hash});
   if(open)await db.query("UPDATE revision_request SET status='RESOLVED',resolved_at=now(),resolved_version=$4 WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3 AND status='OPEN'",[c.id,c.current_version,nodeId,c.current_version]);
   if(c.status==='TARGET_ALLOCATION')await moveCycle(db,actor,c,'ORGANIZATIONAL_REVIEW',{comment:'First scope submitted'});
   // every channel plan with the Admin → Admin review
   const directors=st.ctx.nodes.filter(n=>n.node_type==='DIRECTOR');
   const withAdmin=(await db.query("SELECT org_node_id FROM scope_state WHERE cycle_id=$1 AND plan_version=$2 AND status IN ('SUBMITTED','APPROVED') AND org_node_id=ANY($3)",[c.id,c.current_version,directors.map(d=>d.id)])).rows.length;
   if(withAdmin===directors.length&&c.status==='ORGANIZATIONAL_REVIEW')await moveCycle(db,actor,c,'ADMIN_REVIEW',{comment:'Every channel plan submitted to the Admin'});
   return {ok:true,approval:a.id,approver:next.role,status:'SUBMITTED'};
  });
 });
}
// ------------------------------------------------------------------ approve (scope stage)
function isApprover(actor,st,a){
 if(a.approver_role==='ADMIN')return actor.role==='Admin';
 const key=employeeOf(actor);
 return !!key&&key===a.approver_employee_key&&NODE_ROLE[a.approver_role]===actor.role;
}
export async function approveScope(actor,id,nodeId,{comment=null,idempotencyKey}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  return idempotent(db,actor,'approve:'+nodeId,idempotencyKey,{nodeId},async()=>{
   const st=await loadState(db,c);requireView(actor,st.ctx,nodeId);
   const a=await liveApproval(db,c,'SCOPE',nodeId);
   if(!a||a.status!=='PENDING')fail(a?.status==='APPROVED'?'This scope is already approved.':'Nothing is waiting for approval here.',409);
   if(a.approver_role==='ADMIN')fail('Channel plans are approved through the Admin technical gate.',409);
   if(!isApprover(actor,st,a))fail('Only the next approval authority can approve this scope.',403);
   if(a.submitted_by===actor.id)fail('You cannot approve a scope you submitted (separation of duties).',403);
   if(scopeHash(st,nodeId)!==a.data_hash)fail('The scope changed after it was submitted; the approval is stale.',409);
   await approvalAction(db,actor,a,'APPROVE','APPROVED',comment);
   await setScope(db,actor,c,nodeId,'APPROVED',{comment});
   return {ok:true,status:'APPROVED'};
  });
 });
}
// ------------------------------------------------------------------ plan versions (§20)
// A return after the Admin gate changes approved data: a new plan version is created, copying allocations, scope
// states and the approvals still valid; the previous version and its snapshot are preserved (SUPERSEDED).
async function newVersion(db,actor,c,reason){
 const st=await loadState(db,c),snap=planSnapshot(st),from=c.current_version,to=from+1;
 const old=(await db.query('SELECT * FROM plan_version WHERE cycle_id=$1 AND version=$2',[c.id,from])).rows[0];
 await db.query("UPDATE plan_version SET status='SUPERSEDED',approved_snapshot=$3,approved_hash=$4 WHERE cycle_id=$1 AND version=$2",[c.id,from,JSON.stringify(snap.rows),snap.hash]);
 await db.query('INSERT INTO plan_version(cycle_id,version,reason,parent_version,forecast_run_id,workforce_snapshot,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[c.id,to,reason,from,old.forecast_run_id,old.workforce_snapshot===null?null:JSON.stringify(old.workforce_snapshot),actor.id]);
 await db.query(`INSERT INTO allocation(cycle_id,plan_version,org_node_id,company_channel_id,source,value,volume,planned_asp,unit_code,input_mode,justification,updated_by)
  SELECT cycle_id,$3,org_node_id,company_channel_id,source,value,volume,planned_asp,unit_code,input_mode,justification,updated_by FROM allocation WHERE cycle_id=$1 AND plan_version=$2`,[c.id,from,to]);
 await db.query(`INSERT INTO scope_state(cycle_id,plan_version,org_node_id,status,owner_employee_key,submitted_by,submitted_at,data_hash)
  SELECT cycle_id,$3,org_node_id,status,owner_employee_key,submitted_by,submitted_at,data_hash FROM scope_state WHERE cycle_id=$1 AND plan_version=$2`,[c.id,from,to]);
 for(const a of (await db.query("SELECT * FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND status IN ('PENDING','APPROVED')",[c.id,from])).rows){
  const n=(await db.query('INSERT INTO approval(cycle_id,plan_version,org_node_id,stage,approver_role,approver_employee_key,status,data_hash,submitted_by,submitted_at,decided_by,decided_at,comment) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *',
   [c.id,to,a.org_node_id,a.stage,a.approver_role,a.approver_employee_key,a.status,a.data_hash,a.submitted_by,a.submitted_at,a.decided_by,a.decided_at,a.comment])).rows[0];
  await approvalAction(db,actor,a,'SUPERSEDE','SUPERSEDED',`Carried into version ${to}`);
  await db.query("INSERT INTO approval_action(approval_id,action,from_status,to_status,actor_user_id,actor_role,comment) VALUES($1,'SUBMIT',NULL,$2,$3,$4,$5)",[n.id,n.status,actor.id,actor.role,`Carried over from version ${from}`]);
 }
 await db.query('UPDATE planning_cycle SET current_version=$2,row_version=row_version+1 WHERE id=$1',[c.id,to]);
 await cycleAudit(db,actor,{action:'PLAN_VERSION_CREATED',entityType:'plan_version',entityId:c.id,cycleId:c.id,version:to,before:{version:from,hash:snap.hash},after:{version:to},comment:reason});
 c.current_version=to;
 return to;
}
// ------------------------------------------------------------------ return for revision (§20, D-14)
// Any approver returns, with a comment, to the owner of the exact affected scope. Approvals above that scope in the
// version become INVALIDATED; unaffected sibling scopes keep theirs. Executive approvals never survive.
export async function returnScope(actor,id,{node:target,comment,cell=null,member=null,allocation=null}={}){
 if(!String(comment||'').trim())fail('A return needs a comment.');
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  let st=await loadState(db,c);
  const t=st.ctx.ix.byId.get(target);if(!t||!isScope(st.ctx.ix,t))fail('Choose the affected scope.',422);
  const stage=stageForCycle(c.status);   // ADMIN / CCO / CFO / CEO at the consolidated stages
  if(GROUP_ROLES.includes(actor.role)){if(stage!==actor.role)fail(`The plan is not waiting for the ${actor.role}.`,403);}
  else if(actor.role==='Admin'){if(c.status!=='ADMIN_REVIEW')fail('The Admin returns plans during the Admin review.',409);}
  else{
   // a manager or director returns a scope below one they are responsible for, once it came up to them
   requireView(actor,st.ctx,target);
   const key=employeeOf(actor),mine=ancestors(st.ctx.ix,target).some(a=>a.responsible_employee_key===key&&NODE_ROLE[a.node_type]===actor.role);
   if(!mine)fail('You can return scopes below your own only.',403);
   if(!['ORGANIZATIONAL_REVIEW','TARGET_ALLOCATION'].includes(c.status))fail('The plan is with the Admin or the executives.',409);
  }
  const ts=await scopeRow(db,c,target);
  if(!ts||!['SUBMITTED','UNDER_REVIEW','APPROVED'].includes(ts.status))fail('Only a submitted or approved scope can be returned.',409);
  // returns after the Admin gate change approved data → new plan version (§20)
  const atExecutive=['PENDING_CCO','PENDING_CFO','PENDING_CEO'].includes(c.status);
  if(atExecutive){
   const exec=await liveApproval(db,c,stage);if(exec)await approvalAction(db,actor,exec,'RETURN','RETURNED',comment);
   await newVersion(db,actor,c,`Returned by ${actor.role}: ${comment}`);
   st=await loadState(db,c);
  }
  const own=await liveApproval(db,c,'SCOPE',target);
  // a pending approval is returned; an approval already given is invalidated (D-14)
  if(own)await approvalAction(db,actor,own,own.status==='PENDING'?'RETURN':'INVALIDATE',own.status==='PENDING'?'RETURNED':'INVALIDATED',comment);
  const inv=await invalidateAbove(db,actor,c,st.ctx.ix,target,{reason:`Returned: ${comment}`});
  await setScope(db,actor,c,target,'RETURNED_FOR_REVISION',{comment});
  const rr=(await db.query('INSERT INTO revision_request(cycle_id,plan_version,org_node_id,company_id,segment_id,allocation_id,workforce_member_id,stage,comment,requested_by,requested_role) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id',
   [c.id,c.current_version,target,t.company_id,t.segment_id,allocation,member,stage||'SCOPE',comment,actor.id,actor.role])).rows[0];
  if(!['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status))await moveCycle(db,actor,c,'ORGANIZATIONAL_REVIEW',{comment:`Returned to ${t.name}`});
  await cycleAudit(db,actor,{action:'RETURNED_FOR_REVISION',entityType:'org_node',entityId:target,cycleId:c.id,version:c.current_version,after:{revision:rr.id,invalidated:inv,cell,member},comment});
  return {ok:true,revision:rr.id,version:c.current_version,invalidated:inv};
 });
}
// ------------------------------------------------------------------ Admin technical gate (§17)
export async function gateChecks(db,c,st){
 const checks=[],add=(code,ok,detail)=>checks.push({code,ok,detail});
 const directors=st.ctx.nodes.filter(n=>n.node_type==='DIRECTOR');
 const notIn=directors.filter(d=>!['SUBMITTED','APPROVED'].includes(st.scopes.get(d.id)?.status));   // APPROVED = unaffected by a return, approval kept
 add('CHANNEL_PLANS_RECEIVED',!notIn.length,notIn.length?`Waiting for ${notIn.map(d=>d.name).join(', ')}.`:'Every channel plan is submitted.');
 const scopes=st.ctx.nodes.filter(n=>isScope(st.ctx.ix,n)&&n.node_type!=='DIRECTOR'),open=scopes.filter(n=>st.scopes.get(n.id)?.status!=='APPROVED');
 add('APPROVALS_COMPLETE',!open.length,open.length?`${open.length} scope(s) not approved: ${open.slice(0,5).map(n=>n.name).join(', ')}.`:'Every scope below the directors is approved.');
 // reconciliation: director (reference) = Σ employee-level allocations per cell = reference target; group/companies/channels
 const refs=new Map((await db.query('SELECT company_channel_id,value::text v FROM reference_target WHERE cycle_id=$1 AND version=$2',[c.id,c.reference_version])).rows.map(r=>[r.company_channel_id,r.v===null?null:D(r.v)]));
 const bad=[],tol=D(c.config.tolerance.value);
 for(const cell of st.cells){
  const ref=refs.get(cell.id);if(ref===null||ref===undefined)continue;
  const leaves=st.ctx.nodes.filter(n=>n.node_type==='EMPLOYEE_ASSIGNMENT').filter(l=>{const m=st.ctx.members.get(l.workforce_member_id);return m.company_id===cell.company_id&&m.segment_id===cell.segment_id;});
  const total=sum(leaves.map(l=>assignedOf(st,l.id,cell.id)?.value??D('0')));
  const diff=total-ref;if((diff<0n?-diff:diff)>tol)bad.push(`${cell.company_code} ${cell.segment_code}: employee targets ${s6(total)} vs reference ${s6(ref)}`);
  for(const d of directors.filter(d=>d.segment_id===cell.segment_id)){const b=scopeBalance(st,d,cell).b;if(!b.ok)bad.push(`${d.name} ${cell.company_code}: ${b.status}`);}
 }
 add('RECONCILIATION',!bad.length,bad.length?bad.join('; '):'Group, companies and channels reconcile with the matrix at employee level.');
 const missing=st.ctx.nodes.filter(n=>n.node_type==='EMPLOYEE_ASSIGNMENT'&&!st.cells.some(cell=>assignedOf(st,n.id,cell.id)));
 add('ALLOCATION_COMPLETE',!missing.length,missing.length?`${missing.length} employee(s) without a target: ${missing.slice(0,5).map(n=>n.name).join(', ')}.`:'Every employee and planned hire has a target.');
 const gates=(await db.query('SELECT count(*)::int n FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows[0].n;
 add('WORKFORCE_COMPLETE',gates===directors.length,gates===directors.length?'Workforce planning completed in every channel.':'Workforce planning is reopened.');
 const errs=validateTree(st.ctx.nodes,{members:st.ctx.members});
 add('DATA_INTEGRITY',!errs.length,errs.length?errs[0].message:'The hierarchy is valid; every employee is counted once.');
 const rr=(await db.query("SELECT count(*)::int n FROM revision_request WHERE cycle_id=$1 AND status='OPEN'",[c.id])).rows[0].n;
 add('NO_OPEN_REVISIONS',!rr,rr?`${rr} open revision request(s).`:'No open revision requests.');
 // blocking warning: a positive annual target with no eligible month (§21)
 const blocked=st.ctx.nodes.filter(n=>n.node_type==='EMPLOYEE_ASSIGNMENT').filter(n=>{const m=st.ctx.members.get(n.workforce_member_id);if(m.kind!=='PLANNED'||m.status!=='PLANNED')return false;
  const em=effectiveMonths(String(m.expected_joining_date),m.probation_months??c.config.probationMonths,c.config.effectiveMonthsPolicy,c.planning_year);
  return em.months===0&&st.cells.some(cell=>(assignedOf(st,n.id,cell.id)?.value??0n)>0n);});
 add('NO_BLOCKING_WARNINGS',!blocked.length,blocked.length?`Positive target without an eligible month: ${blocked.map(n=>n.name).join(', ')}.`:'No blocking warnings.');
 return {checks,ok:checks.every(x=>x.ok)};
}
export async function getGate(actor,id){
 if(actor.role!=='Admin'&&!GROUP_ROLES.includes(actor.role))fail('The technical gate is for the Admin and the executives.',403);
 const c=await getCycle({query},id),st=await loadState({query},c);return gateChecks({query},c,st);
}
export async function adminGate(actor,id,{comment=null,idempotencyKey}={}){
 if(actor.role!=='Admin')fail('The technical gate is the Admin’s.',403);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  return idempotent(db,actor,'admin-gate',idempotencyKey,{v:c.current_version},async()=>{
   if(c.status!=='ADMIN_REVIEW')fail('The plan is not waiting for the Admin review.',409);
   const st=await loadState(db,c),g=await gateChecks(db,c,st);
   if(!g.ok)fail('The technical gate did not pass. Nothing was sent to the executives.',422,{checks:g.checks});
   for(const d of st.ctx.nodes.filter(n=>n.node_type==='DIRECTOR')){
    const a=await liveApproval(db,c,'SCOPE',d.id);
    if(a.status==='APPROVED'){if(scopeHash(st,d.id)!==a.data_hash)fail(`${d.name} changed after its approval.`,409);continue;}   // kept (D-14)
    if(a.submitted_by===actor.id)fail('You cannot approve a channel plan you submitted (separation of duties).',403);
    if(scopeHash(st,d.id)!==a.data_hash)fail(`${d.name} changed after it was submitted.`,409);
    await approvalAction(db,actor,a,'APPROVE','APPROVED',comment);await setScope(db,actor,c,d.id,'APPROVED');
   }
   const hash=planSnapshot(st).hash;
   const admin=await newApproval(db,actor,c,{stage:'ADMIN',role:'Admin',hash});await approvalAction(db,actor,admin,'APPROVE','APPROVED',comment||'Technical gate passed');
   await newApproval(db,actor,c,{stage:'CCO',role:'CCO',hash});
   await moveCycle(db,actor,c,'PENDING_CCO',{comment:'Technical gate passed: consolidated plan sent to the CCO'});
   return {ok:true,checks:g.checks,status:'PENDING_CCO'};
  });
 });
}
// ------------------------------------------------------------------ executives (§18): CCO → CFO → CEO
export async function executiveApprove(actor,id,{comment=null,idempotencyKey}={}){
 if(!GROUP_ROLES.includes(actor.role))fail('Executive approval is for the CCO, CFO and CEO.',403);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  return idempotent(db,actor,'exec:'+actor.role,idempotencyKey,{v:c.current_version,role:actor.role},async()=>{
   if(c.status!==CYCLE_FOR_STAGE[actor.role])fail(c.status==='FINALIZED'?'The plan is already finalized.':`The plan is not waiting for the ${actor.role}: it is ${c.status}.`,409);
   const a=await liveApproval(db,c,actor.role);if(!a||a.status!=='PENDING')fail('Nothing is waiting for your approval.',409);
   // D-12: one person approves each step separately, and may hold two executive roles only if configured
   const mine=(await db.query("SELECT stage FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND decided_by=$3 AND status='APPROVED' AND stage IN ('CCO','CFO','CEO')",[c.id,c.current_version,actor.id])).rows;
   if(mine.length&&!c.config.allowDualExecutiveRoles)fail('You already approved another executive step of this plan; the configuration does not allow one person to approve two steps.',403);
   const st=await loadState(db,c),hash=planSnapshot(st).hash;
   if(hash!==a.data_hash)fail('The plan changed after it was sent; the approval is stale.',409);
   await approvalAction(db,actor,a,'APPROVE','APPROVED',comment);
   const next=nextStage(actor.role);
   if(next){await newApproval(db,actor,c,{stage:next,role:next,hash});await moveCycle(db,actor,c,CYCLE_FOR_STAGE[next],{comment:`${actor.role} approved`});return {ok:true,status:c.status};}
   const f=await finalizeCycle(db,actor,c);
   return {ok:true,status:'FINALIZED',...f};
  });
 });
}
// ------------------------------------------------------------------ inbox and timeline
export async function inbox(actor,id){
 const c=await getCycle({query},id),st=await loadState({query},c),vis=new Set(visibleNodes(actor,st.ctx).map(n=>n.id));
 const all=(await query('SELECT a.*,u.display_name submitted_by_name FROM approval a LEFT JOIN app_user u ON u.id=a.submitted_by WHERE a.cycle_id=$1 ORDER BY a.submitted_at',[c.id])).rows;
 const cur=all.filter(a=>a.plan_version===c.current_version);
 const name=n=>st.ctx.ix.byId.get(n)?.name||null;
 const view=a=>({id:a.id,stage:a.stage,node:a.org_node_id,nodeName:name(a.org_node_id),status:a.status,approverRole:a.approver_role,submittedBy:a.submitted_by_name,submittedAt:a.submitted_at,decidedAt:a.decided_at,comment:a.comment,version:a.plan_version,canAct:false});
 const waiting=cur.filter(a=>a.status==='PENDING').filter(a=>a.stage==='SCOPE'?a.approver_role!=='ADMIN'&&isApprover(actor,st,a):a.stage===actor.role).map(a=>({...view(a),canAct:true,flags:flaggedRows(st,a.org_node_id).slice(0,50)}));
 const mine=st.ctx.nodes.filter(n=>isScope(st.ctx.ix,n)&&canAllocate(actor,st.ctx,n.id)&&!allocationAuthority(st.ctx.ix,n.id).delegated).map(n=>({node:n.id,name:n.name,status:st.scopes.get(n.id)?.status??'NOT_STARTED',problems:EDITABLE_SCOPE.includes(st.scopes.get(n.id)?.status??'NOT_STARTED')?submitProblems(st,n).length:0,version:st.scopes.get(n.id)?.row_version??null}));
 const revisions=(await query("SELECT r.*,u.display_name by_name FROM revision_request r LEFT JOIN app_user u ON u.id=r.requested_by WHERE r.cycle_id=$1 ORDER BY r.created_at DESC",[c.id])).rows
  .filter(r=>seesAll(actor)||vis.has(r.org_node_id)).map(r=>({id:r.id,node:r.org_node_id,nodeName:name(r.org_node_id),comment:r.comment,stage:r.stage,by:r.by_name,role:r.requested_role,status:r.status,createdAt:r.created_at,version:r.plan_version}));
 const timeline=(await query(`SELECT x.*,a.stage,a.org_node_id,a.plan_version,u.display_name actor_name FROM approval_action x JOIN approval a ON a.id=x.approval_id LEFT JOIN app_user u ON u.id=x.actor_user_id WHERE a.cycle_id=$1 ORDER BY x.created_at,x.id`,[c.id])).rows
  .filter(x=>seesAll(actor)||!x.org_node_id||vis.has(x.org_node_id)).map(x=>({at:x.created_at,action:x.action,from:x.from_status,to:x.to_status,actor:x.actor_name,role:x.actor_role,comment:x.comment,stage:x.stage,node:x.org_node_id,nodeName:name(x.org_node_id),version:x.plan_version}));
 const subordinates=st.ctx.nodes.filter(n=>vis.has(n.id)&&isScope(st.ctx.ix,n)&&st.scopes.get(n.id)).map(n=>({node:n.id,name:n.name,type:n.node_type,status:st.scopes.get(n.id).status}));
 // the Admin and the executives review the whole plan: every flagged row (D-72)
 const flags=seesAll(actor)?st.ctx.nodes.filter(n=>n.node_type==='DIRECTOR').flatMap(d=>flaggedRows(st,d.id)).slice(0,200):[];
 return {cycle:{id:c.id,status:c.status,version:c.current_version},stage:stageForCycle(c.status),waiting,mine,revisions,timeline,scopes:subordinates,flags,
  executive:EXECUTIVE_ORDER.map(s=>{const a=cur.find(x=>x.stage===s&&['PENDING','APPROVED'].includes(x.status))||[...cur].reverse().find(x=>x.stage===s);return {stage:s,status:a?.status??null,decidedAt:a?.decided_at??null};}),
  versions:(await query('SELECT version,status,reason,created_at,approved_hash FROM plan_version WHERE cycle_id=$1 ORDER BY version',[c.id])).rows};
}
