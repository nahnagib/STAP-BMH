// Phase 4 and executive approval (§17–§20): bottom-up submission and review along the real hierarchy, the Admin
// technical gate, CCO → CFO → CEO in order, returns with D-14 routing and invalidation, plan versions, D-12
// separation of duties, idempotency keys for submit / approve / finalize. One transaction per action.
import crypto from 'node:crypto';
import {query,transaction,fail} from '../db.mjs';
import {GROUP_ROLES} from '../policy.mjs';
import {employeeOf} from '../segment-scope.mjs';
import {D,fixed,sum,absD,mul,div} from '../engine/decimal.mjs';
import {children,subtree,descendants,ancestors,cellsOf,allocationAuthority,nextApprover,isScope,leavesUnder,validateTree} from '../engine/hierarchy.mjs';
import {EDITABLE_SCOPE,EXECUTIVE_ORDER,stageForCycle,nextStage,CYCLE_FOR_STAGE,chainOf} from '../engine/workflow.mjs';
import {effectiveMonths,periodOf} from '../engine/forecast.mjs';
import {getCycle,employeeNames} from './store.mjs';
import {canAllocate,canActFor,requireView,visibleNodes,NODE_ROLE,seesAll} from './access.mjs';
import {moveCycle} from './cycle.mjs';
import {cycleAudit} from './audit.mjs';
import {loadState,scopeBalance,assignedOf,ALLOCATING_STATUSES,flaggedRows,absorbInCell,requireChannelOpen} from './allocation.mjs';
import {absorbVolumeOf,autoApproveActingOf} from './config.mjs';
import {setScope,scopeRow,ensureScope,approvalAction,invalidateAbove} from './workflow.mjs';
import {validateScopeForSubmission,requireTargetPublished,reviewerFor,peopleWithoutTarget} from './submission.mjs';
import {translate} from '../i18n/messages.mjs';
import {planSnapshot,seasonRows} from './finalize.mjs';
import {loadSegments,statusOf as segStatusOf,segmentProblems,submitSegments,syncCycle,adminSend,executiveApprove as segmentsApprove,executiveReturn,returnSegments} from './segments.mjs';
import {SEGMENT_FOR_STAGE} from '../engine/workflow.mjs';

const s6=x=>fixed(x,6);
// Fingerprint of the data a scope approval covers (D-14 "data hash"): the scope's own split, i.e. the allocations
// of its direct children (D-76: top-down — a team's later split of its people is approved on its own).
export function scopeHash(st,nodeId){
 const ids=new Set(children(st.ctx.ix,nodeId).map(n=>n.id));
 const rows=[...st.alloc.values()].filter(a=>ids.has(a.org_node_id)).map(a=>[a.org_node_id,a.company_channel_id,s6(a.value),s6(a.volume)]).sort((a,b)=>(a[0]+a[1]).localeCompare(b[0]+b[1]));
 const season=seasonRows(st,n=>ids.has(n));   // D-101: the children's own seasonality, only when set (hash unchanged otherwise)
 return crypto.createHash('sha256').update(JSON.stringify(season.length?{rows,season}:rows)).digest('hex');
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
// D-75: the only hard rule is Value — each cell of the scope's split equals its assigned target. A leftover up to
// the absorb limit (rounding) is not a blocker: it is put on the largest row on save and on submit. Everything else
// (volume / ASP, a child without a plan, variance, empty slots) is a flag. Each problem carries its cell and figures
// and (for a level worked while acting) `within`, so the page can say exactly what to fix (D-74).
// D-83 (UX redesign Part A): the data checks are the shared validateScopeForSubmission (submission.mjs), the same
// function the Admin gate runs on every channel plan.
export const submitProblems=(st,node)=>validateScopeForSubmission(st,node);
// Things to check before submitting (D-75): never blocking.
export function submitFlags(st,node){
 const out=[],ix=st.ctx.ix,limit=D(absorbVolumeOf(st.c.config)),kidIds=new Set(children(ix,node.id).map(k=>k.id));
 for(const cell of cellsOf(ix,node.id,st.cells)){
  const {kids,b,assigned}=scopeBalance(st,node,cell),where={cell:cell.id,company:cell.company_code,channel:cell.segment_code};
  const hasWorkforce=k=>leavesUnder(ix,k.id).some(l=>{const m=st.ctx.members.get(l.workforce_member_id);return m&&m.company_id===cell.company_id&&m.segment_id===cell.segment_id;});
  for(const k of kids)if(!assignedOf(st,k.id,cell.id)&&hasWorkforce(k))out.push({code:'NO_PLAN_FOR_CHILD',...where,node:k.id,name:k.name});
  if(assigned&&b.volumeFlag)out.push({code:'VOLUME_DIFFERS',...where,amount:s6(b.volume.remaining)});
  if(assigned&&b.remaining!==null&&b.remaining!==0n&&absD(b.remaining)<=limit)out.push({code:'ROUNDING_LEFTOVER',...where,amount:s6(b.remaining),unit:cell.unit_code});
  // D-119: what the split volume is worth against the value given (people sell at different prices) — information only
  if(assigned&&b.ok&&b.worth?.gap!==null&&b.worth?.gap!==undefined&&b.worth.gap!==0n)out.push({code:'VALUE_GAP',...where,amount:s6(b.worth.gap),pct:s6(b.worth.gapPct),worth:s6(b.worth.distributed),given:s6(b.worth.assigned)});
 }
 for(const f of flaggedRows(st,node.id).filter(f=>kidIds.has(f.node)))out.push({...f,code:'FAR_FROM_FORECAST',warning:f.code});
 for(const k of children(ix,node.id).filter(k=>isScope(ix,k)&&allocationAuthority(ix,k.id)?.delegated))out.push({code:'NO_LEADER',node:k.id,name:k.name});
 return out;
}

// D-140 (REVIEWS_CCO Part 4): the role names of an acting step in the audit reason, by level (D-89).
const ROLE_OF_LEVEL={TEAM:'Manager',MANAGER:'Senior Manager',DIRECTOR:'Director'};
export const autoReason=(acted,approver)=>`Auto-approved: same person (acting ${ROLE_OF_LEVEL[acted]||acted} → ${ROLE_OF_LEVEL[approver]||approver})`;
// Is `actor` both the person working `nodeId` in an acting role and the one who approves it? (the level has no owner,
// its nearest responsible superior is the actor, and the open acting assignment is on the actor's own record)
export function sameApprover(st,actor,nodeId){
 const me=employeeOf(actor),auth=allocationAuthority(st.ctx.ix,nodeId);
 return !!me&&!!auth?.delegated&&auth.employeeKey===me&&st.ctx.acting?.get(nodeId)?.employee_key===me;
}
// D-140: the two workflow transitions of an auto-approval, in one go — the plan is Sent for approval (SUBMITTED, a SCOPE
// approval PENDING for the superior), then Approved by the superior who is the same user (AUTO_APPROVE, APPROVED), each
// through the transition tables, audited, with the scope's row version moving on. Returns the approval.
export async function autoApprove(db,actor,c,st,n,{comment=null}={}){
 const s0=(await ensureScope(db,c,n)).status;
 if(s0==='NOT_STARTED')await setScope(db,actor,c,n.id,'IN_PROGRESS');
 const h=scopeHash(st,n.id),a=allocationAuthority(st.ctx.ix,n.id),approverType=st.ctx.ix.byId.get(a.nodeId).node_type,why=autoReason(n.node_type,approverType);
 await setScope(db,actor,c,n.id,'SUBMITTED',{comment:comment||'Submitted in an acting role',extra:{submitted_by:actor.id,submitted_at:new Date().toISOString(),data_hash:h}});
 const ap=await newApproval(db,actor,c,{stage:'SCOPE',node:n.id,role:approverType,employeeKey:employeeOf(actor),hash:h});
 await approvalAction(db,actor,ap,'AUTO_APPROVE','APPROVED',why);
 await setScope(db,actor,c,n.id,'APPROVED',{comment:why});
 st.scopes.set(n.id,{...(st.scopes.get(n.id)||{}),status:'APPROVED'});
 return ap;
}
// D-140: after "Submit" (down) of a level I act for whose rows are people (nothing below waits to come back up), the
// level's plan is complete: it is submitted and auto-approved at once when it passes the shared submit check.
export async function autoApproveAfterSend(db,actor,c,st,group){
 if(!autoApproveActingOf(c.config))return [];
 const out=[];
 for(const g of group){
  if(!sameApprover(st,actor,g.id)||!EDITABLE_SCOPE.includes(st.scopes.get(g.id)?.status??'NOT_STARTED'))continue;
  if(children(st.ctx.ix,g.id).some(k=>isScope(st.ctx.ix,k)))continue;   // levels below still split and come back up
  for(const cell of cellsOf(st.ctx.ix,g.id,st.cells))await absorbInCell(db,c,st,g,cell);
  if(validateScopeForSubmission(st,g).length)continue;
  await autoApprove(db,actor,c,st,g);
  const approver=st.ctx.ix.byId.get(allocationAuthority(st.ctx.ix,g.id).nodeId);
  out.push({id:g.id,name:g.name,type:g.node_type,approverType:approver.node_type});
 }
 if(out.length)await syncCycle(db,actor,c);
 return out;
}
// D-140 (Part 4.3): the person re-opens a plan they auto-approved in an acting role to change it — the approval is
// invalidated (and, D-14, what sat above it in its segment), the plan is being split again; its next Submit
// auto-approves it again with a new approval record.
export async function reopenActing(actor,id,nodeId){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),st=await loadState(db,c);requireView(actor,st.ctx,nodeId);
  if(!ALLOCATING_STATUSES.includes(c.status))fail('Plans are re-opened while targets are being split.',409);
  if(!sameApprover(st,actor,nodeId))fail('Only the person who approved this plan in an acting role can re-open it.',403);
  if(!['APPROVED','SUBMITTED'].includes(st.scopes.get(nodeId)?.status))fail('This plan is not approved.',409);
  const out=await invalidateAbove(db,actor,c,st.ctx.ix,nodeId,{reason:'Re-opened by the same person (acting) to change it',includeSelf:true,upward:false});
  await cycleAudit(db,actor,{action:'ACTING_REOPENED',entityType:'org_node',entityId:nodeId,cycleId:c.id,version:c.current_version,before:{status:'APPROVED'},after:{status:'IN_PROGRESS',invalidated:out.approvals}});
  await syncCycle(db,actor,c);
  return {ok:true,status:'IN_PROGRESS'};
 });
}
// D-103: the levels directly or further below `node` that `actor` acts for, are still open and would pass the submit
// check on their own (counting their own collapsible levels as done): they go up with the actor's own Submit.
export function collapsible(st,actor,node,out=new Set()){
 for(const k of children(st.ctx.ix,node.id)){
  if(!isScope(st.ctx.ix,k)||!allocationAuthority(st.ctx.ix,k.id)?.delegated||!st.ctx.acting?.get(k.id)||!canAllocate(actor,st.ctx,k.id))continue;
  if(!EDITABLE_SCOPE.includes(st.scopes.get(k.id)?.status??'NOT_STARTED'))continue;
  const inner=collapsible(st,actor,k,new Set());
  const p=validateScopeForSubmission(st,k).filter(x=>!(x.code==='CHILD_NOT_APPROVED'&&inner.has(x.node)));
  if(p.length)continue;
  out.add(k.id);for(const x of inner)out.add(x);
 }
 return out;
}
// Every reason a scope cannot be submitted right now (D-74, D-75): listed on the page before Submit, and the same
// list when a submission is refused. D-83: a scope waits for every level directly below it to be approved; a level
// whose manager / Team Leader slot is empty is submitted by the superior acting for it, on its own (D-76).
// D-113: a channel director submits segments (company-channels): `cellIds` = the segments chosen (default: every
// segment of the plan); only their checks count (segmentProblems = the shared check for that cell).
export function submitBlockers(st,actor,node,cellIds=null){
 const out=[];
 if(!canAllocate(actor,st.ctx,node.id))return [canActFor(actor,st.ctx,node.id)?{code:'ACT_AS_FIRST',node:node.id,name:node.name,message:`Press "Act as" to split ${node.name}.`}:{code:'NOT_OWNER',message:'Only the owner of this scope can submit it.'}];
 if(!ALLOCATING_STATUSES.includes(st.c.status))out.push({code:'STAGE',status:st.c.status,message:`Target allocation is not open: the cycle is in ${st.c.status}.`});
 const s=st.scopes.get(node.id)?.status??'NOT_STARTED';
 if(!EDITABLE_SCOPE.includes(s))out.push({code:'ALREADY_SUBMITTED',status:s,message:`This scope is already ${s.toLowerCase().replace(/_/g,' ')}.`});
 const up=collapsible(st,actor,node);   // D-103: acted levels that go up with this Submit are not waited for
 const probs=node.node_type==='DIRECTOR'?(cellIds?st.cells.filter(x=>cellIds.includes(x.id)):cellsOf(st.ctx.ix,node.id,st.cells)).flatMap(cell=>segmentProblems(st,cell))
  .filter((p,i,a)=>a.findIndex(q=>q.code===p.code&&q.cell===p.cell&&(q.node??null)===(p.node??null))===i):submitProblems(st,node);
 out.push(...probs.filter(p=>!(p.code==='CHILD_NOT_APPROVED'&&up.has(p.node))));
 return out;
}

// ------------------------------------------------------------------ submit
export async function submitScope(actor,id,nodeId,{comment=null,version,planVersion,referenceVersion,idempotencyKey,cells}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  return idempotent(db,actor,'submit:'+nodeId,idempotencyKey,{nodeId,version,planVersion,referenceVersion,cells:cells??null},async()=>{
   await requireTargetPublished(db,actor,c);
   // a stale screen cannot submit: the page carries the plan version and the reference version it was built on
   if(String(planVersion??'')!==String(c.current_version)||String(referenceVersion??'')!==String(c.reference_version))
    fail(translate('en','chk.STALE'),409,{problems:[{code:'STALE_VERSION',scope:{id:nodeId},companyChannel:null,expected:{planVersion:c.current_version,referenceVersion:c.reference_version},actual:{planVersion:planVersion??null,referenceVersion:referenceVersion??null},difference:null,
     message:translate('en','chk.STALE'),messages:{en:translate('en','chk.STALE'),ar:translate('ar','chk.STALE')}}]});
   const st=await loadState(db,c);requireView(actor,st.ctx,nodeId);
   const node=st.ctx.ix.byId.get(nodeId);
   if(!isScope(st.ctx.ix,node)||!canAllocate(actor,st.ctx,nodeId))fail(canActFor(actor,st.ctx,nodeId)?`Press "Act as" before you split ${node.name}.`:'Only the owner of this scope can submit it.',403);
   if(!ALLOCATING_STATUSES.includes(c.status))fail('Submissions are closed at this stage of the cycle.',409);
   requireChannelOpen(st,nodeId);
   const scope=await ensureScope(db,c,node);
   if(version!==undefined&&String(scope.row_version)!==String(version))fail('This scope changed since you opened it. Reload before submitting.',409);
   if(!EDITABLE_SCOPE.includes(scope.status))fail('This scope is already submitted.',409);
   // D-113: a channel plan goes up per segment — the chosen ones still being split (default: all of them)
   const dir=node.node_type==='DIRECTOR';
   let chosen=null;
   if(dir){
    const segs=await loadSegments(db,c),open=cellsOf(st.ctx.ix,nodeId,st.cells).filter(x=>segStatusOf(segs,c,x.id)==='BEING_SPLIT');
    const want=cells===undefined||cells===null?null:(Array.isArray(cells)?cells:[cells]).map(String);
    if(want&&want.some(w=>!open.some(x=>x.id===w)))fail(translate('en','seg.err.notOpen'),409,{code:'SEGMENT_NOT_OPEN'});
    chosen=want?open.filter(x=>want.includes(x.id)):open;
    if(!chosen.length)fail(translate('en','seg.err.noneChosen'),422,{code:'NO_SEGMENT'});
   }
   const inChosen=n=>!chosen||cellsOf(st.ctx.ix,n.id,st.cells).some(x=>chosen.some(y=>y.id===x.id));
   // D-103: the levels below that I act for and that are ready go up with my own Submit (deepest first, each
   // approved automatically, D-76); one that is not ready stays a CHILD_NOT_APPROVED blocker naming it, as before
   const depth=n=>ancestors(st.ctx.ix,n.id).length;
   for(const n of [...collapsible(st,actor,node)].map(id=>st.ctx.ix.byId.get(id)).filter(inChosen).sort((a,b)=>depth(b)-depth(a))){
    for(const cell of cellsOf(st.ctx.ix,n.id,st.cells))await absorbInCell(db,c,st,n,cell);
    await autoApprove(db,actor,c,st,n,{comment:'Submitted with the level above (acting)'});   // D-140: the same two transitions
   }
   // a rounding leftover is put on the largest row first (D-75), audited
   for(const cell of chosen||cellsOf(st.ctx.ix,nodeId,st.cells)){
    const x=await absorbInCell(db,c,st,node,cell);
    if(x)await cycleAudit(db,actor,{action:'ROUNDING_ABSORBED',entityType:'org_node',entityId:nodeId,cycleId:c.id,version:c.current_version,before:{child:x.child,value:x.before},after:{child:x.child,value:x.after,amount:x.amount},scope:{node:nodeId,cell:cell.id}});
   }
   const problems=submitBlockers(st,actor,node,chosen?chosen.map(x=>x.id):null);
   if(problems.length)fail('The scope cannot be submitted yet: '+problems.map(p=>p.message).join(' '),422,{problems});
   if(dir){
    // D-113: each chosen segment goes to the Admin with its own approval; the channel plan counts as submitted once
    // every one of its segments is up
    if(c.status==='TARGET_ALLOCATION')await moveCycle(db,actor,c,'ORGANIZATIONAL_REVIEW',{comment:'First scope submitted'});
    await submitSegments(db,actor,c,st,chosen);
    const ids=chosen.map(x=>x.id);
    await db.query("UPDATE revision_request SET status='RESOLVED',resolved_at=now(),resolved_version=$4 WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3 AND status='OPEN' AND (company_channel_id IS NULL OR company_channel_id=ANY($5))",[c.id,c.current_version,nodeId,c.current_version,ids]);
    const segs=await loadSegments(db,c),all=cellsOf(st.ctx.ix,nodeId,st.cells).every(x=>segStatusOf(segs,c,x.id)!=='BEING_SPLIT');
    let now=(await scopeRow(db,c,nodeId)).status;
    if(all){if(now==='NOT_STARTED'){await setScope(db,actor,c,nodeId,'IN_PROGRESS');now='IN_PROGRESS';}
     await setScope(db,actor,c,nodeId,'SUBMITTED',{comment,extra:{submitted_by:actor.id,submitted_at:new Date().toISOString(),data_hash:scopeHash(st,nodeId)}});}
    await syncCycle(db,actor,c);
    return {ok:true,status:all?'SUBMITTED':'PARTLY_SUBMITTED',segments:ids,approver:'ADMIN',reviewer:await reviewerFor(db,st.ctx.ix,nodeId)};
   }
   const open=(await db.query("SELECT 1 FROM revision_request WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3 AND status='OPEN'",[c.id,c.current_version,nodeId])).rowCount;
   const hash=scopeHash(st,nodeId),auth=allocationAuthority(st.ctx.ix,nodeId);
   await setScope(db,actor,c,nodeId,'SUBMITTED',{comment,extra:{submitted_by:actor.id,submitted_at:new Date().toISOString(),data_hash:hash}});
   if(open)await db.query("UPDATE revision_request SET status='RESOLVED',resolved_at=now(),resolved_version=$4 WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3 AND status='OPEN'",[c.id,c.current_version,nodeId,c.current_version]);
   if(c.status==='TARGET_ALLOCATION')await moveCycle(db,actor,c,'ORGANIZATIONAL_REVIEW',{comment:'First scope submitted'});
   // a level split by the superior acting for it is approved by that superior's own submission (no fictional step)
   // D-140: its approver is the same person → approved at once (AUTO_APPROVE, reason "Auto-approved: same person …")
   const na=auth.delegated?null:nextApprover(st.ctx.ix,nodeId),self=!!na?.employeeKey&&na.employeeKey===employeeOf(actor)&&autoApproveActingOf(c.config);
   if(auth.delegated||self){
    // the approver's level: the superior acting for an ownerless level, else the next approver (the same person above)
    const approverType=auth.delegated?st.ctx.ix.byId.get(auth.nodeId).node_type:na.role,why=autoReason(node.node_type,approverType);
    const a=await newApproval(db,actor,c,{stage:'SCOPE',node:nodeId,role:approverType,employeeKey:employeeOf(actor),hash});
    await approvalAction(db,actor,a,'AUTO_APPROVE','APPROVED',why);
    await setScope(db,actor,c,nodeId,'APPROVED',{comment:why});
    await syncCycle(db,actor,c);
    return {ok:true,approval:a.id,approver:null,status:'APPROVED',reviewer:{role:null,name:null,auto:true}};
   }
   const next=nextApprover(st.ctx.ix,nodeId);
   const a=await newApproval(db,actor,c,{stage:'SCOPE',node:nodeId,role:next.role,employeeKey:next.employeeKey,hash});
   await syncCycle(db,actor,c);
   return {ok:true,approval:a.id,approver:next.role,status:'SUBMITTED',reviewer:await reviewerFor(db,st.ctx.ix,nodeId)};   // D-90: named
  });
 });
}
// ------------------------------------------------------------------ approve (scope stage)
export function isApprover(actor,st,a){
 if(a.approver_role==='ADMIN')return actor.role==='Admin';
 const key=employeeOf(actor);
 return !!key&&key===a.approver_employee_key&&NODE_ROLE[a.approver_role]===actor.role;
}
// D-91: `version` (optional) = the scope's row version the review page was built on; a changed scope is refused.
export async function approveScope(actor,id,nodeId,{comment=null,idempotencyKey,version}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  return idempotent(db,actor,'approve:'+nodeId,idempotencyKey,{nodeId,version},async()=>{
   const st=await loadState(db,c);requireView(actor,st.ctx,nodeId);
   await checkSeen(db,c,nodeId,version);
   const a=await liveApproval(db,c,'SCOPE',nodeId);
   if(!a||a.status!=='PENDING')fail(a?.status==='APPROVED'?'This scope is already approved.':'Nothing is waiting for approval here.',409);
   if(a.approver_role==='ADMIN')fail('Channel plans are approved through the Admin technical gate.',409);
   if(!isApprover(actor,st,a))fail('Only the next approval authority can approve this scope.',403);
   if(a.submitted_by===actor.id)fail('You cannot approve a scope you submitted (separation of duties).',403);
   if(scopeHash(st,nodeId)!==a.data_hash)fail('The scope changed after it was submitted; the approval is stale.',409);
   await approvalAction(db,actor,a,'APPROVE','APPROVED',comment);
   await setScope(db,actor,c,nodeId,'APPROVED',{comment});
   await syncCycle(db,actor,c);
   return {ok:true,status:'APPROVED'};
  });
 });
}
// ------------------------------------------------------------------ plan versions (§20)
// A return after the Admin gate changes approved data: a new plan version is created, copying allocations, scope
// states and the approvals still valid; the previous version and its snapshot are preserved (SUPERSEDED).
export async function newVersion(db,actor,c,reason){
 const st=await loadState(db,c),snap=planSnapshot(st),from=c.current_version,to=from+1;
 const old=(await db.query('SELECT * FROM plan_version WHERE cycle_id=$1 AND version=$2',[c.id,from])).rows[0];
 await db.query("UPDATE plan_version SET status='SUPERSEDED',approved_snapshot=$3,approved_hash=$4 WHERE cycle_id=$1 AND version=$2",[c.id,from,JSON.stringify(snap.rows),snap.hash]);
 await db.query('INSERT INTO plan_version(cycle_id,version,reason,parent_version,forecast_run_id,workforce_snapshot,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[c.id,to,reason,from,old.forecast_run_id,old.workforce_snapshot===null?null:JSON.stringify(old.workforce_snapshot),actor.id]);
 await db.query(`INSERT INTO allocation(cycle_id,plan_version,org_node_id,company_channel_id,source,value,volume,planned_asp,unit_code,input_mode,justification,updated_by)
  SELECT cycle_id,$3,org_node_id,company_channel_id,source,value,volume,planned_asp,unit_code,input_mode,justification,updated_by FROM allocation WHERE cycle_id=$1 AND plan_version=$2`,[c.id,from,to]);
 await db.query(`INSERT INTO scope_state(cycle_id,plan_version,org_node_id,status,owner_employee_key,submitted_by,submitted_at,data_hash)
  SELECT cycle_id,$3,org_node_id,status,owner_employee_key,submitted_by,submitted_at,data_hash FROM scope_state WHERE cycle_id=$1 AND plan_version=$2`,[c.id,from,to]);
 await db.query(`INSERT INTO row_seasonality(cycle_id,plan_version,org_node_id,company_channel_id,pcts,updated_by,updated_at)
  SELECT cycle_id,$3,org_node_id,company_channel_id,pcts,updated_by,updated_at FROM row_seasonality WHERE cycle_id=$1 AND plan_version=$2`,[c.id,from,to]);   // D-101
 await db.query(`INSERT INTO target_send(cycle_id,plan_version,org_node_id,kind,snapshot,changes,sent_by,sent_at)
  SELECT cycle_id,$3,org_node_id,kind,snapshot,changes,sent_by,sent_at FROM target_send WHERE cycle_id=$1 AND plan_version=$2`,[c.id,from,to]);   // D-102: what was sent stays sent
 for(const a of (await db.query("SELECT * FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND status IN ('PENDING','APPROVED')",[c.id,from])).rows){
  const n=(await db.query('INSERT INTO approval(cycle_id,plan_version,org_node_id,stage,approver_role,approver_employee_key,status,data_hash,submitted_by,submitted_at,decided_by,decided_at,comment,company_channel_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *',
   [c.id,to,a.org_node_id,a.stage,a.approver_role,a.approver_employee_key,a.status,a.data_hash,a.submitted_by,a.submitted_at,a.decided_by,a.decided_at,a.comment,a.company_channel_id??null])).rows[0];   // D-112: a segment approval stays the segment's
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
// D-91: the review page sends the scope's row version it showed; a scope changed since then is refused (409).
async function checkSeen(db,c,nodeId,version){
 if(version===undefined||version===null)return;
 const s=await scopeRow(db,c,nodeId);
 if(String(s?.row_version??'')!==String(version))fail(translate('en','chk.STALE_REVIEW'),409,{problems:[{code:'STALE_VERSION',scope:{id:nodeId},expected:{version:s?.row_version??null},actual:{version},
  message:translate('en','chk.STALE_REVIEW'),messages:{en:translate('en','chk.STALE_REVIEW'),ar:translate('ar','chk.STALE_REVIEW')}}]});
}
export async function returnScope(actor,id,{node:target,comment,cell=null,member=null,allocation=null,version,idempotencyKey}={}){
 if(!String(comment||'').trim())fail('A return needs a comment.');
 // D-114: an executive returns segments to the Admin, never to a scope owner — the segments of this plan that are
 // waiting for them
 if(GROUP_ROLES.includes(actor.role)){
  const c=await getCycle({query},id),st=await loadState({query},c),t=st.ctx.ix.byId.get(target);
  if(!t||!isScope(st.ctx.ix,t))fail('Choose the affected scope.',422);
  const segs=await loadSegments({query},c),mine=(cell?[cell]:cellsOf(st.ctx.ix,t.id,st.cells).map(x=>x.id)).filter(x=>segStatusOf(segs,c,x)===SEGMENT_FOR_STAGE[actor.role]);
  if(!mine.length)fail(`The plan is not waiting for the ${actor.role}.`,403);
  for(const x of mine)await executiveReturn(actor,id,{cell:x,comment});
  return {ok:true,returnedTo:'Admin',segments:mine};
 }
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  let st=await loadState(db,c);
  const t=st.ctx.ix.byId.get(target);if(!t||!isScope(st.ctx.ix,t))fail('Choose the affected scope.',422);
  const stage=actor.role==='Admin'?'ADMIN':null;
  // D-112: the Admin sends back segments that are with them (a level inside one, or the channel plan for one segment)
  const affected=actor.role==='Admin'?(cell?[cell]:cellsOf(st.ctx.ix,t.id,st.cells).map(x=>x.id)):null;
  if(actor.role==='Admin'){
   const segs=await loadSegments(db,c);
   if(!affected.some(x=>segStatusOf(segs,c,x)==='AT_ADMIN'))fail(translate('en','seg.err.adminReturn'),409,{code:'NOT_AT_ADMIN'});
   if(affected.some(x=>!['AT_ADMIN','BEING_SPLIT'].includes(segStatusOf(segs,c,x))))fail(translate('en','seg.err.adminReturn'),409,{code:'NOT_AT_ADMIN'});
  }
  else{
   // a manager or director returns a scope below one they are responsible for, once it came up to them
   requireView(actor,st.ctx,target);
   const key=employeeOf(actor),mine=ancestors(st.ctx.ix,target).some(a=>a.responsible_employee_key===key&&NODE_ROLE[a.node_type]===actor.role);
   if(!mine)fail('You can return scopes below your own only.',403);
   if(!['ORGANIZATIONAL_REVIEW','TARGET_ALLOCATION'].includes(c.status))fail('The plan is with the Admin or the executives.',409);
  }
  await checkSeen(db,c,target,version);
  const ts=await scopeRow(db,c,target);
  // a channel plan sent up segment by segment may still be open for its other segments (D-113)
  const okFrom=t.node_type==='DIRECTOR'&&actor.role==='Admin'?['SUBMITTED','UNDER_REVIEW','APPROVED','IN_PROGRESS','READY_FOR_SUBMISSION','RETURNED_FOR_REVISION']:['SUBMITTED','UNDER_REVIEW','APPROVED'];
  if(!ts||!okFrom.includes(ts.status))fail('Only a submitted or approved scope can be returned.',409);
  const own=await liveApproval(db,c,'SCOPE',target);
  // a pending approval is returned; an approval already given is invalidated (D-14)
  if(own)await approvalAction(db,actor,own,own.status==='PENDING'?'RETURN':'INVALIDATE',own.status==='PENDING'?'RETURNED':'INVALIDATED',comment);
  // D-112: the Admin's return closes the segment's Admin approval first (returned, not invalidated), then the
  // approvals above the scope are redone (D-83 / D-14) — only in the affected segments
  if(affected)await returnSegments(db,actor,c,affected,comment);
  const inv=await invalidateAbove(db,actor,c,st.ctx.ix,target,{reason:`Returned: ${comment}`,cells:affected??undefined});
  if(ts.status!=='RETURNED_FOR_REVISION')await setScope(db,actor,c,target,'RETURNED_FOR_REVISION',{comment});
  const rr=(await db.query('INSERT INTO revision_request(cycle_id,plan_version,org_node_id,company_id,segment_id,allocation_id,workforce_member_id,stage,comment,requested_by,requested_role,company_channel_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id',
   [c.id,c.current_version,target,t.company_id,t.segment_id,allocation,member,stage||'SCOPE',comment,actor.id,actor.role,affected?.length===1?affected[0]:cell])).rows[0];
  await syncCycle(db,actor,c);
  await cycleAudit(db,actor,{action:'RETURNED_FOR_REVISION',entityType:'org_node',entityId:target,cycleId:c.id,version:c.current_version,after:{revision:rr.id,invalidated:inv,cell,member,segments:affected},comment});
  return {ok:true,revision:rr.id,version:c.current_version,invalidated:inv};
 });
}
// ------------------------------------------------------------------ Admin technical gate (§17)
export async function gateChecks(db,c,st){
 const checks=[],add=(code,ok,detail,problems=null)=>checks.push({code,ok,detail,...(problems?{problems}:{})});
 const directors=st.ctx.nodes.filter(n=>n.node_type==='DIRECTOR');
 const notIn=directors.filter(d=>!['SUBMITTED','APPROVED'].includes(st.scopes.get(d.id)?.status));   // APPROVED = unaffected by a return, approval kept
 add('CHANNEL_PLANS_RECEIVED',!notIn.length,notIn.length?`Waiting for ${notIn.map(d=>d.name).join(', ')}.`:'Every channel plan is submitted.');
 // D-92: the lines behind a failing check, each with its owner (the Control Tower names them and links to them)
 const item=n=>({node:n.id,name:n.name,type:n.node_type,status:st.scopes.get(n.id)?.status??'NOT_STARTED',version:st.scopes.get(n.id)?.row_version??null,owner:ownerOf(st,n.id)});
 checks[checks.length-1].items=notIn.map(item);
 const scopes=st.ctx.nodes.filter(n=>isScope(st.ctx.ix,n)&&n.node_type!=='DIRECTOR'),open=scopes.filter(n=>st.scopes.get(n.id)?.status!=='APPROVED');
 add('APPROVALS_COMPLETE',!open.length,open.length?`${open.length} scope(s) not approved: ${open.slice(0,5).map(n=>n.name).join(', ')}.`:'Every scope below the directors is approved.');
 checks[checks.length-1].items=open.map(item);
 // D-83: the same check as every submit (validateScopeForSubmission), run on every channel plan — reference =
 // director target = Σ employee and planned-hire targets per company-channel, from the employee rows
 const problems=directors.flatMap(d=>validateScopeForSubmission(st,d)).map(p=>({...p,owner:ownerOf(st,p.scope?.id)}));
 const grp=codes=>problems.filter(p=>codes.includes(p.code));
 const recon=grp(['TARGET_NOT_PUBLISHED','NO_ASSIGNED_TARGET','REFERENCE_MISMATCH','NOT_RECONCILED','EMPLOYEE_TOTAL_MISMATCH']);
 add('RECONCILIATION',!recon.length,recon.length?recon.map(p=>p.message).join(' '):'Group, companies and channels reconcile with the matrix at employee level.',recon);
 // D-98: people without a target row count as 0 — information only, never a gate failure
 const missing=directors.flatMap(d=>peopleWithoutTarget(st,d));
 add('ALLOCATION_COMPLETE',true,missing.length?`${missing.length} employee(s) without a target count as 0: ${missing.slice(0,5).map(p=>p.name).join(', ')}.`:'Every employee and planned hire has a target.');
 checks[checks.length-1].info=missing;
 const gates=(await db.query('SELECT count(*)::int n FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows[0].n;
 add('WORKFORCE_COMPLETE',gates===directors.length,gates===directors.length?'Workforce planning completed in every channel.':'Workforce planning is reopened.');
 const errs=validateTree(st.ctx.nodes,{members:st.ctx.members});
 add('DATA_INTEGRITY',!errs.length,errs.length?errs[0].message:'The hierarchy is valid; every employee is counted once.');
 const rr=(await db.query("SELECT count(*)::int n FROM revision_request WHERE cycle_id=$1 AND status='OPEN'",[c.id])).rows[0].n;
 add('NO_OPEN_REVISIONS',!rr,rr?`${rr} open revision request(s).`:'No open revision requests.');
 checks[checks.length-1].n=rr;
 // blocking warning: a positive annual target with no eligible month (§21)
 const blocked=grp(['HIRE_NO_MONTH']);
 add('NO_BLOCKING_WARNINGS',!blocked.length,blocked.length?`Positive target without an eligible month: ${blocked.map(p=>p.name).join(', ')}.`:'No blocking warnings.',blocked);
 // D-92: name the person behind every owner (the Control Tower and the gate list say who fixes what)
 const names=await employeeNames(db),person=o=>o?{...o,person:o.employeeKey?names.get(o.employeeKey)??null:null}:o;
 for(const x of checks)for(const i of x.items||[])i.owner=person(i.owner);
 for(const p of problems){p.owner=person(p.owner);if(p.scope?.id)p.scope={...p.scope,status:st.scopes.get(p.scope.id)?.status??'NOT_STARTED',version:st.scopes.get(p.scope.id)?.row_version??null};}
 return {checks,ok:checks.every(x=>x.ok),problems};
}
// Who fixes a problem: the responsible person of the scope, else of the nearest level above with one.
export function ownerOf(st,nodeId){
 const n=st.ctx.ix.byId.get(nodeId);if(!n)return null;
 const r=n.responsible_employee_key?n:ancestors(st.ctx.ix,n.id).find(a=>a.responsible_employee_key);
 // D-103: a level worked by someone acting for it names that person "(acting Manager)"
 const act=!n.responsible_employee_key?st.ctx.acting?.get(n.id):null;
 if(act)return {node:n.id,name:n.name,employeeKey:act.employee_key,role:NODE_ROLE[r?.node_type]||null,acting:n.node_type};
 return r?{node:r.id,name:r.name,employeeKey:r.responsible_employee_key,role:NODE_ROLE[r.node_type]||null}:null;
}
export async function getGate(actor,id){
 if(actor.role!=='Admin'&&!GROUP_ROLES.includes(actor.role))fail('The technical gate is for the Admin and the executives.',403);
 const c=await getCycle({query},id),st=await loadState({query},c);return gateChecks({query},c,st);
}
// D-112: the Admin's gate is per segment now (segments.adminSend). POST gate = "Send all ready segments to the CCO"
// (D-115 keeps the route); nothing ready → 422 with each segment's reasons.
export const adminGate=(actor,id,{comment=null,idempotencyKey}={})=>adminSend(actor,id,{comment,idempotencyKey});
// ------------------------------------------------------------------ executives (§18): CCO → CFO → CEO, per segment
// POST executive/approve = "Approve all" the segments waiting for me (D-115); `cells` narrows it.
export const executiveApprove=(actor,id,{comment=null,idempotencyKey,cells}={})=>segmentsApprove(actor,id,{comment,idempotencyKey,cells});
// ------------------------------------------------------------------ inbox and timeline
export async function inbox(actor,id){
 const c=await getCycle({query},id),st=await loadState({query},c),vis=new Set(visibleNodes(actor,st.ctx).map(n=>n.id));
 const all=(await query('SELECT a.*,u.display_name submitted_by_name FROM approval a LEFT JOIN app_user u ON u.id=a.submitted_by WHERE a.cycle_id=$1 ORDER BY a.submitted_at',[c.id])).rows;
 const cur=all.filter(a=>a.plan_version===c.current_version);
 const name=n=>st.ctx.ix.byId.get(n)?.name||null;
 const view=a=>({id:a.id,stage:a.stage,node:a.org_node_id,nodeName:name(a.org_node_id),status:a.status,approverRole:a.approver_role,submittedBy:a.submitted_by_name,submittedAt:a.submitted_at,decidedAt:a.decided_at,comment:a.comment,version:a.plan_version,canAct:false});
 const waiting=cur.filter(a=>a.status==='PENDING').filter(a=>a.stage==='SCOPE'?a.approver_role!=='ADMIN'&&isApprover(actor,st,a):a.stage===actor.role).map(a=>({...view(a),canAct:true,flags:flaggedRows(st,a.org_node_id).slice(0,50)}));
 const mine=st.ctx.nodes.filter(n=>isScope(st.ctx.ix,n)&&canAllocate(actor,st.ctx,n.id)).map(n=>({node:n.id,name:n.name,status:st.scopes.get(n.id)?.status??'NOT_STARTED',problems:EDITABLE_SCOPE.includes(st.scopes.get(n.id)?.status??'NOT_STARTED')?submitProblems(st,n).length:0,version:st.scopes.get(n.id)?.row_version??null}));
 const revisions=(await query("SELECT r.*,u.display_name by_name FROM revision_request r LEFT JOIN app_user u ON u.id=r.requested_by WHERE r.cycle_id=$1 ORDER BY r.created_at DESC",[c.id])).rows
  .filter(r=>seesAll(actor)||vis.has(r.org_node_id)).map(r=>({id:r.id,node:r.org_node_id,nodeName:name(r.org_node_id),comment:r.comment,stage:r.stage,by:r.by_name,role:r.requested_role,status:r.status,createdAt:r.created_at,version:r.plan_version}));
 const timeline=(await query(`SELECT x.*,a.stage,a.org_node_id,a.plan_version,u.display_name actor_name FROM approval_action x JOIN approval a ON a.id=x.approval_id LEFT JOIN app_user u ON u.id=x.actor_user_id WHERE a.cycle_id=$1 ORDER BY x.created_at,x.id`,[c.id])).rows
  .filter(x=>seesAll(actor)||!x.org_node_id||vis.has(x.org_node_id)).map(x=>({at:x.created_at,action:x.action,from:x.from_status,to:x.to_status,actor:x.actor_name,role:x.actor_role,comment:x.comment,stage:x.stage,node:x.org_node_id,nodeName:name(x.org_node_id),version:x.plan_version}));
 const subordinates=st.ctx.nodes.filter(n=>vis.has(n.id)&&isScope(st.ctx.ix,n)&&st.scopes.get(n.id)).map(n=>({node:n.id,name:n.name,type:n.node_type,status:st.scopes.get(n.id).status}));
 // the Admin and the executives review the whole plan: every flagged row (D-72)
 const flags=seesAll(actor)?st.ctx.nodes.filter(n=>n.node_type==='DIRECTOR').flatMap(d=>flaggedRows(st,d.id)).slice(0,200):[];
 return {cycle:{id:c.id,status:c.status,version:c.current_version,planVersion:c.current_version,referenceVersion:c.reference_version},stage:stageForCycle(c.status),waiting,mine,revisions,timeline,scopes:subordinates,flags,
  executive:chainOf(c.config).map(s=>{const a=cur.find(x=>x.stage===s&&['PENDING','APPROVED'].includes(x.status))||[...cur].reverse().find(x=>x.stage===s);return {stage:s,status:a?.status??null,decidedAt:a?.decided_at??null};}),
  versions:(await query('SELECT version,status,reason,created_at,approved_hash FROM plan_version WHERE cycle_id=$1 ORDER BY version',[c.id])).rows};
}
