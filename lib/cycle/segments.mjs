// Per-segment approval (split-redesign Part 7, D-112…D-117). A segment = one company-channel cell (Majaal B2B, …). Each
// segment moves on its own through the workflow engine: being split → at the Admin → CCO → CFO → CEO → finalised.
//  * the channel director submits a segment (one, or several together); nothing in one segment blocks another
//  * the Admin approves it and sends it to the CCO, or sends it back to its owner (comment required)
//  * each executive approves only at their own stage, in order; a return goes back to the Admin (D-114) and restarts
//    the segment at the CCO
//  * the CEO's approval finalises the segment: its monthly targets are created and published at once (D-116); the
//    plan is finalised when every segment is
//  * a change below a segment that is already up pulls it back (warning first, D-102 / Part 7)
// One approval record per segment, stage and plan version (approval.company_channel_id), explicit transitions
// (SEGMENT table), data hash per segment, optimistic concurrency (the state's row version), audit before/after.
// The plan's status is the summary of its segments (D-115, cycleStatusOf).
import crypto from 'node:crypto';
import {query,transaction,fail} from '../db.mjs';
import {GROUP_ROLES} from '../policy.mjs';
import {D,fixed,sum,sub,absD,cmp} from '../engine/decimal.mjs';
import {planWarningOf} from './config.mjs';
import {variance} from '../engine/calc.mjs';
import {SEGMENT,SEGMENT_UP,SEGMENT_FOR_STAGE,SEGMENT_ORDER,CYCLE,EXECUTIVE_ORDER,assertTransition,canTransition,cycleStatusOf,nextStage,chainOf} from '../engine/workflow.mjs';
import {cellsOf,children,leavesUnder,isScope,validateTree,ancestors} from '../engine/hierarchy.mjs';
import {getCycle,employeeNames} from './store.mjs';
import {cycleAudit} from './audit.mjs';
import {moveCycle} from './cycle.mjs';
import {approvalAction} from './workflow.mjs';
import {loadState,scopeBalance,assignedOf,column,flaggedRows} from './allocation.mjs';
import {validateScopeForSubmission,peopleWithoutTarget} from './submission.mjs';
import {seasonRows,finalizeSegment,closeCycle} from './finalize.mjs';
import {NODE_ROLE} from './access.mjs';
import {translate} from '../i18n/messages.mjs';
import {lydPlain} from '../format.mjs';

const s6=x=>x===null||x===undefined?null:fixed(x,6);
const STAGE_OF={AT_ADMIN:'ADMIN',PENDING_CCO:'CCO',PENDING_CFO:'CFO',PENDING_CEO:'CEO'};
const cellName=cell=>`${cell.company_code} ${cell.segment_code}`;
const words=(key,vars)=>({en:translate('en',key,vars),ar:translate('ar',key,vars)});

// ------------------------------------------------------------------ state
export async function loadSegments(db,c){
 return new Map((await db.query('SELECT * FROM segment_state WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows.map(r=>[r.company_channel_id,r]));
}
// a plan finalised before per-segment approval counts as every segment finalised
export const statusOf=(segs,c,cellId)=>segs.get(cellId)?.status??(c.status==='FINALIZED'?'FINALIZED':'BEING_SPLIT');
// The director (channel plan) a segment belongs to.
export const directorOf=(st,cellId)=>st.ctx.nodes.find(n=>n.node_type==='DIRECTOR'&&cellsOf(st.ctx.ix,n.id,st.cells).some(x=>x.id===cellId))||null;
// The company-channel cells a node's numbers belong to (an employee row: its member's cell).
export async function nodeCellIds(db,node){
 if(!node)return [];
 if(node.node_type==='EMPLOYEE_ASSIGNMENT')return (await db.query('SELECT cc.id FROM company_channel cc JOIN workforce_member m ON m.company_id=cc.company_id AND m.segment_id=cc.segment_id WHERE m.id=$1',[node.workforce_member_id])).rows.map(r=>r.id);
 return (await db.query('SELECT id FROM company_channel WHERE active AND segment_id=$1 AND ($2::uuid IS NULL OR company_id=$2)',[node.segment_id,node.company_id])).rows.map(r=>r.id);
}
// Move one segment (explicit transition, row version, audit before/after). Returns the audit event id.
export async function setSegment(db,actor,c,cellId,to,{comment=null,extra={},version}={}){
 const row=(await db.query('SELECT * FROM segment_state WHERE cycle_id=$1 AND plan_version=$2 AND company_channel_id=$3 FOR UPDATE',[c.id,c.current_version,cellId])).rows[0]||null;
 const from=row?.status??'BEING_SPLIT';
 if(version!==undefined&&version!==null&&String(row?.row_version??0)!==String(version))fail(translate('en','seg.err.stale'),409,{code:'STALE_SEGMENT'});
 try{assertTransition(SEGMENT,'The segment',from,to);}catch(e){fail(e.message,409);}
 const keys=Object.keys(extra),sets=keys.map((k,i)=>`,${k}=$${i+5}`).join('');
 if(row)await db.query(`UPDATE segment_state SET status=$4,updated_at=now(),row_version=row_version+1${sets} WHERE cycle_id=$1 AND plan_version=$2 AND company_channel_id=$3`,[c.id,c.current_version,cellId,to,...keys.map(k=>extra[k])]);
 else await db.query(`INSERT INTO segment_state(cycle_id,plan_version,company_channel_id,status${keys.map(k=>','+k).join('')}) VALUES($1,$2,$3,$4${keys.map((k,i)=>',$'+(i+5)).join('')})`,[c.id,c.current_version,cellId,to,...keys.map(k=>extra[k])]);
 return cycleAudit(db,actor,{action:'SEGMENT_STATUS',entityType:'company_channel',entityId:cellId,cycleId:c.id,version:c.current_version,before:{status:from},after:{status:to,...extra},comment,scope:{cell:cellId}});
}
const liveOf=async(db,c,cellId,stage)=>(await db.query(`SELECT * FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND company_channel_id=$3 AND status IN ('PENDING','APPROVED')${stage?' AND stage=$4':''} FOR UPDATE`,stage?[c.id,c.current_version,cellId,stage]:[c.id,c.current_version,cellId])).rows;
async function newApproval(db,actor,c,{stage,cell,hash,submittedBy=actor.id}){
 const a=(await db.query('INSERT INTO approval(cycle_id,plan_version,company_channel_id,stage,approver_role,data_hash,submitted_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[c.id,c.current_version,cell,stage,stage,hash,submittedBy])).rows[0];
 await db.query("INSERT INTO approval_action(approval_id,action,from_status,to_status,actor_user_id,actor_role) VALUES($1,'SUBMIT',NULL,'PENDING',$2,$3)",[a.id,actor.id,actor.role]);
 await cycleAudit(db,actor,{action:'APPROVAL_SUBMIT',entityType:'approval',entityId:a.id,cycleId:c.id,version:c.current_version,after:{stage,cell,hash},scope:{cell}});
 return a;
}
// Fingerprint of what a segment's approval covers: every row of the cell (people split, levels) and the rows' own
// seasonality in that cell (their monthly split).
export function segmentHash(st,cellId){
 const rows=[...st.alloc.values()].filter(a=>a.company_channel_id===cellId).map(a=>[a.org_node_id,s6(a.value),s6(a.volume)]).sort((a,b)=>a[0].localeCompare(b[0]));
 const season=seasonRows(st,()=>true).filter(([k])=>k.endsWith('|'+cellId));
 return crypto.createHash('sha256').update(JSON.stringify({cell:cellId,rows,season})).digest('hex');
}
// A segment approval still covers the figures: per-segment hash, or (carried over by migration 025) the hash of the
// whole channel plan the director submitted.
async function sameData(st,a,cellId){
 if(!a.data_hash.startsWith('scope:'))return a.data_hash===segmentHash(st,cellId);
 const {scopeHash}=await import('./approvals.mjs');const d=directorOf(st,cellId);
 return !!d&&'scope:'+scopeHash(st,d.id)===a.data_hash;
}

// The plan's status follows its segments (D-115); every segment finalised closes the plan.
export async function syncCycle(db,actor,c){
 const cells=(await db.query('SELECT id FROM company_channel WHERE active')).rows.map(r=>r.id),segs=await loadSegments(db,c);
 const to=cycleStatusOf(c.status,cells.map(id=>statusOf(segs,c,id)));
 if(to===c.status)return c.status;
 if(to==='FINALIZED'){await closeCycle(db,actor,c);return c.status;}
 // the shortest path through the plan's transition table (a summary moves one step at a time in practice)
 const prev=new Map([[c.status,null]]),q=[c.status];
 while(q.length&&!prev.has(to)){const s=q.shift();for(const n of CYCLE[s]||[])if(!prev.has(n)){prev.set(n,s);q.push(n);}}
 if(!prev.has(to))fail(`The plan cannot move from ${c.status} to ${to}.`,409);
 const path=[];for(let s=to;s!==c.status;s=prev.get(s))path.unshift(s);
 for(const s of path)await moveCycle(db,actor,c,s,{comment:'Follows its segments (D-115)'});
 return c.status;
}

// A change below a segment that is already up takes it back (D-112, Part 7 "Changes after sending up"): its live
// approvals are invalidated, it is being split again, the Admin and the executives who had it are told. A finalised
// segment never changes. Returns the segments pulled back.
export async function pullBack(db,actor,c,cellIds,{reason}){
 const out=[];
 for(const cellId of [...new Set(cellIds)]){
  const row=(await db.query('SELECT status FROM segment_state WHERE cycle_id=$1 AND plan_version=$2 AND company_channel_id=$3 FOR UPDATE',[c.id,c.current_version,cellId])).rows[0];
  const from=row?.status??(c.status==='FINALIZED'?'FINALIZED':'BEING_SPLIT');
  if(from==='BEING_SPLIT')continue;
  if(from==='FINALIZED')fail(translate('en','seg.err.finalized'),409,{code:'SEGMENT_FINALIZED',cell:cellId});
  const live=await liveOf(db,c,cellId);
  for(const a of live)await approvalAction(db,actor,a,'INVALIDATE','INVALIDATED',reason);
  const ev=await setSegment(db,actor,c,cellId,'BEING_SPLIT',{comment:reason});
  const roles=['Admin',...new Set(live.map(a=>a.stage).filter(s=>GROUP_ROLES.includes(s)))];
  const cell=(await db.query('SELECT cc.id,c.code company_code,s.code segment_code FROM company_channel cc JOIN company c ON c.id=cc.company_id JOIN segment s ON s.id=cc.segment_id WHERE cc.id=$1',[cellId])).rows[0];
  await notify(db,ev,roles,'segment-pulled-back',{title:`${cell?cellName(cell):'A segment'} was changed below and taken back from the approvers: it needs approval again from the CCO.`,planId:c.id,cell:cellId,from,reason});
  out.push({cell:cellId,from});
 }
 if(out.length)await syncCycle(db,actor,c);
 return out;
}
async function notify(db,event,roles,template,payload){
 const users=(await db.query('SELECT DISTINCT u.id FROM app_user u JOIN role_assignment r ON r.user_id=u.id WHERE u.active AND r.active AND r.role=ANY($1)',[roles])).rows;
 for(const u of users)await db.query('INSERT INTO notification_outbox(event_id,recipient_user_id,template,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[event,u.id,template,JSON.stringify(payload)]);
}

// ------------------------------------------------------------------ checks
// The shared submit check (validateScopeForSubmission, D-83) of the segment's channel plan, for this cell only.
export function segmentProblems(st,cell){
 const d=directorOf(st,cell.id);if(!d)return [];
 const ix=st.ctx.ix;
 return validateScopeForSubmission(st,d).filter(p=>p.code==='TARGET_NOT_PUBLISHED'
  ||(p.code==='CHILD_NOT_APPROVED'?cellsOf(ix,p.node,st.cells).some(x=>x.id===cell.id):!p.cell||p.cell===cell.id));
}
const NUMBERS=['NOT_RECONCILED','EMPLOYEE_TOTAL_MISMATCH','NO_ASSIGNED_TARGET','REFERENCE_MISMATCH','TARGET_NOT_PUBLISHED'];
// Everything that keeps a segment at the Admin from going to the CCO, plus the plain-words checks list.
async function readiness(db,c,st,segs,cell,{names,revisions,gates}){
 const status=statusOf(segs,c,cell.id),d=directorOf(st,cell.id),probs=segmentProblems(st,cell);
 const owner=d?.responsible_employee_key?names.get(d.responsible_employee_key)??null:null;
 const ix=st.ctx.ix,inCell=n=>n.id===d?.id||cellsOf(ix,n.id,st.cells).some(x=>x.id===cell.id);
 const open=revisions.filter(r=>r.status==='OPEN'&&(r.company_channel_id===cell.id||(!r.company_channel_id&&inCell(ix.byId.get(r.org_node_id)||{id:null}))));
 const adminAp=status==='AT_ADMIN'?(await db.query("SELECT * FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND company_channel_id=$3 AND stage='ADMIN' AND status='PENDING'",[c.id,c.current_version,cell.id])).rows[0]:null;
 const changed=status!=='BEING_SPLIT'&&status!=='FINALIZED'&&adminAp?!(await sameData(st,adminAp,cell.id)):false;
 const missing=d?peopleWithoutTarget(st,d).filter(p=>{const m=st.ctx.members.get(ix.byId.get(p.node)?.workforce_member_id);return m&&m.company_id===cell.company_id&&m.segment_id===cell.segment_id;}):[];
 const below=probs.filter(p=>p.code==='CHILD_NOT_APPROVED');
 const checks=[
  {code:'BALANCED',ok:!probs.some(p=>NUMBERS.includes(p.code)),problems:probs.filter(p=>NUMBERS.includes(p.code))},
  {code:'APPROVED_BELOW',ok:!below.length,items:below.map(p=>({node:p.node,name:p.name,status:p.status}))},
  {code:'NO_MISSING_PEOPLE',ok:!missing.length,info:true,items:missing},
  {code:'MONTHS',ok:!probs.some(p=>p.code==='HIRE_NO_MONTH'),problems:probs.filter(p=>p.code==='HIRE_NO_MONTH')},
  {code:'WORKFORCE',ok:!!d&&gates.has(d.id)},
  {code:'NO_OPEN_REVISIONS',ok:!open.length,n:open.length},
  {code:'UNCHANGED',ok:!changed},
 ];
 const blocking=checks.filter(x=>!x.ok&&!x.info);
 let why=null;
 if(status==='BEING_SPLIT')why={key:'seg.why.waitingOwner',params:{name:owner||d?.name||'—',cell:cellName(cell)}};
 else if(status!=='AT_ADMIN')why={key:'seg.why.notAtAdmin',params:{stage:status}};
 else if(blocking.length)why={key:'seg.why.checks',params:{n:blocking.length}};
 return {status,ready:status==='AT_ADMIN'&&!blocking.length,why,checks,problems:probs,owner,director:d,changed};
}
// D-119: the segment is split in volume — off = a volume difference; the value columns say what it is worth.
const tileState=(st,cell)=>{
 const d=directorOf(st,cell.id),target=st.refRows?.get(cell.id)?.value??null,targetVolume=st.refRows?.get(cell.id)?.volume??null;
 const leaves=st.ctx.nodes.filter(n=>n.node_type==='EMPLOYEE_ASSIGNMENT'&&(m=>m&&m.company_id===cell.company_id&&m.segment_id===cell.segment_id)(st.ctx.members.get(n.workforce_member_id)));
 const vals=leaves.map(l=>assignedOf(st,l.id,cell.id)?.value).filter(v=>v!==undefined&&v!==null);
 const planned=vals.length?sum(vals):null;
 const bal=d?scopeBalance(st,d,cell).b:null,total=bal?.worth?.distributed??null,totalVolume=bal?.distributed??null;
 const pv=leaves.map(l=>assignedOf(st,l.id,cell.id)?.volume).filter(v=>v!==undefined&&v!==null),plannedVolume=pv.length?sum(pv):null;
 const last=d?column(st,d.id,cell,'closed').value:null,fc=d?column(st,d.id,cell,'forecast').value:null;
 return {target:s6(target),total:s6(total),planned:s6(planned),difference:s6(total!==null&&target!==null?sub(total,target):null),
  unit:cell.unit_code,targetVolume:s6(targetVolume),totalVolume:s6(totalVolume),plannedVolume:s6(plannedVolume),differenceVolume:s6(totalVolume!==null&&targetVolume!==null?sub(totalVolume,targetVolume):null),off:!!bal&&bal.assigned!==null&&!bal.ok,
  lastYear:s6(last),vsLastYear:s6(variance(total,last).pct),forecast:s6(fc),vsForecast:s6(variance(total,fc).pct),people:leaves.length};
};

// REVIEWS_CCO Part 8.3: the far-from-forecast limits (planWarning, D-71) on the segment's vs last year / vs forecast,
// and the row (team or person) anywhere in the segment whose plan moved most from its forecast, in % (value vs value).
const far=(c,x)=>{const w=planWarningOf(c.config),f=p=>p!==null&&p!==undefined&&(cmp(D(String(p)),D(w.abovePct))>0||cmp(D(String(p)),-D(w.belowPct))<0);
 return {...x,farLastYear:f(x.vsLastYear),farForecast:f(x.vsForecast)};};
function biggestIn(st,d,cell){
 if(!d)return null;let best=null;
 const ids=new Set([d.id]),nodes=st.ctx.nodes.filter(n=>{for(const a of ancestors(st.ctx.ix,n.id))if(a.id===d.id)return true;return false;});
 for(const n of nodes){const a=assignedOf(st,n.id,cell.id);if(!a)continue;const v=variance(a.value,column(st,n.id,cell,'forecast').value);if(v.pct===null)continue;
  if(!best||cmp(absD(v.pct),absD(best.pct))>0)best={node:n.id,name:n.name,pct:v.pct};}
 void ids;return best&&{...best,pct:s6(best.pct)};
}
// ------------------------------------------------------------------ views
async function context(db,c){
 const st=await loadState(db,c),segs=await loadSegments(db,c),names=await employeeNames(db);
 const revisions=(await db.query('SELECT * FROM revision_request WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows;
 const gates=new Set((await db.query('SELECT org_node_id FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows.map(r=>r.org_node_id));
 const aps=(await db.query(`SELECT a.*,u.display_name submitted_by_name,x.display_name decided_by_name FROM approval a LEFT JOIN app_user u ON u.id=a.submitted_by LEFT JOIN app_user x ON x.id=a.decided_by
  WHERE a.cycle_id=$1 AND a.plan_version=$2 AND a.company_channel_id IS NOT NULL ORDER BY a.submitted_at,a.id`,[c.id,c.current_version])).rows;
 const holders=new Map();
 for(const r of (await db.query("SELECT DISTINCT r.role,u.display_name n FROM app_user u JOIN role_assignment r ON r.user_id=u.id WHERE u.active AND r.active AND r.role IN ('Admin','CCO','CFO','CEO') ORDER BY 2")).rows){if(!holders.has(r.role))holders.set(r.role,[]);if(r.n)holders.get(r.role).push(r.n);}
 return {st,segs,names,revisions,gates,aps,holders};
}
// What the actor may do with this segment right now (the server decides again on the action).
function rights(actor,c,status,aps,cellId){
 const stage=GROUP_ROLES.includes(actor.role)&&chainOf(c.config).includes(actor.role)?actor.role:null;   // D-141: only roles in the chain act
 const mineTurn=!!stage&&status===SEGMENT_FOR_STAGE[stage];
 const dual=mineTurn&&!c.config.allowDualExecutiveRoles&&aps.some(a=>a.company_channel_id===cellId&&a.status==='APPROVED'&&a.decided_by===actor.id&&EXECUTIVE_ORDER.includes(a.stage));
 return {canApprove:mineTurn&&!dual,approveWhy:dual?'DUAL_ROLE':null,canReturn:mineTurn,
  canSend:actor.role==='Admin'&&status==='AT_ADMIN',canSendBack:actor.role==='Admin'&&status==='AT_ADMIN'};
}
function segmentRow(actor,c,x,cell,r){
 const {st,segs,aps,holders,names}=x,row=segs.get(cell.id),status=r.status;
 const mine=aps.filter(a=>a.company_channel_id===cell.id);
 const live=mine.filter(a=>['PENDING','APPROVED'].includes(a.status));
 const waiting=STAGE_OF[status]?live.find(a=>a.stage===STAGE_OF[status]&&a.status==='PENDING'):null;
 const line=chainOf(c.config).map(s=>{const a=live.find(y=>y.stage===s)||[...mine].reverse().find(y=>y.stage===s);return {stage:s,status:a?.status??null,by:a?.decided_by_name??null,at:a?.decided_at??null,since:a?.submitted_at??null,comment:a?.comment??null,holders:holders.get(s)||[]};});
 const rt=rights(actor,c,status,aps,cell.id);
 return {cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,status,version:row?.row_version??0,
  since:row?.updated_at??null,submittedAt:row?.submitted_at??null,
  waitingFor:status==='BEING_SPLIT'?{role:'Director',names:r.owner?[r.owner]:[]}:STAGE_OF[status]?{role:STAGE_OF[status]==='ADMIN'?'Admin':STAGE_OF[status],names:holders.get(STAGE_OF[status]==='ADMIN'?'Admin':STAGE_OF[status])||[],since:waiting?.submitted_at??row?.updated_at??null}:null,
  returned:row?.returned_role&&status==='AT_ADMIN'?{role:row.returned_role,at:row.returned_at,comment:row.return_comment}:null,
  director:r.director?{id:r.director.id,name:r.director.name,holder:r.owner,employeeKey:r.director.responsible_employee_key}:null,
  ready:r.ready,why:r.why,problemCount:r.problems.length,executive:line,...far(c,tileState(st,cell)),biggest:biggestIn(st,r.director,cell),...rt};
}
async function rowsOf(actor,c,x){
 const out=[];
 for(const cell of x.st.cells){const r=await readiness({query},c,x.st,x.segs,cell,x);out.push(segmentRow(actor,c,x,cell,r));}
 return out;
}
export const summaryOf=rows=>Object.fromEntries(SEGMENT_ORDER.map(s=>[s,rows.filter(r=>r.status===s).length]).filter(([,n])=>n));
const allowed=actor=>{if(actor.role!=='Admin'&&!GROUP_ROLES.includes(actor.role))fail(translate('en','seg.err.forbidden'),403);};

// GET /cycles/:id/segments — one row per segment: its stage pill, who it waits for, the figures, ready or why not.
export async function segmentsOverview(actor,id){
 allowed(actor);
 const c=await getCycle({query},id),x=await context({query},c),rows=await rowsOf(actor,c,x);
 return {cycle:{id:c.id,status:c.status,planVersion:c.current_version,currency:c.config.currency},segments:rows,summary:summaryOf(rows),
  ready:rows.filter(r=>r.ready).map(r=>r.cell),mine:GROUP_ROLES.includes(actor.role)?rows.filter(r=>r.canApprove).map(r=>r.cell):[]};
}
// GET /cycles/:id/segments/:cell — one segment's plan for the Admin or an executive (read-only figures; the Split
// screen shows the rows, drill-down, seasonality and the trend for this cell).
export async function segmentPage(actor,id,cellId){
 allowed(actor);
 const c=await getCycle({query},id),x=await context({query},c),cell=x.st.cells.find(y=>y.id===cellId);
 if(!cell)fail(translate('en','seg.err.unknown'),404);
 const r=await readiness({query},c,x.st,x.segs,cell,x),row=segmentRow(actor,c,x,cell,r);
 const flags=r.director?flaggedRows(x.st,r.director.id,cell).filter(f=>f.node!==r.director.id):[];
 const timeline=(await query(`SELECT x.created_at,x.action,x.actor_role,x.comment,a.stage,u.display_name FROM approval_action x JOIN approval a ON a.id=x.approval_id LEFT JOIN app_user u ON u.id=x.actor_user_id
  WHERE a.cycle_id=$1 AND a.company_channel_id=$2 ORDER BY x.created_at DESC,x.id DESC LIMIT 30`,[c.id,cellId])).rows.map(t=>({at:t.created_at,action:t.action,role:t.actor_role,actor:t.display_name,comment:t.comment,stage:t.stage}));
 return {cycle:{id:c.id,status:c.status,planVersion:c.current_version,currency:c.config.currency},segment:row,checks:r.checks,problems:r.problems,flags,timeline};
}

// ------------------------------------------------------------------ actions
async function idempotent(db,actor,command,key,request,fn){
 if(!key)return fn();
 const hash=crypto.createHash('sha256').update(JSON.stringify(request)).digest('hex');
 const hit=(await db.query('SELECT request_hash,response FROM idempotency_record WHERE actor_user_id=$1 AND command=$2 AND key=$3',[actor.id,command,String(key)])).rows[0];
 if(hit){if(hit.request_hash!==hash)fail('This idempotency key was used for a different request.',409);return {...hit.response,replayed:true};}
 const r=await fn();
 await db.query('INSERT INTO idempotency_record(actor_user_id,command,key,request_hash,response) VALUES($1,$2,$3,$4,$5)',[actor.id,command,String(key),hash,JSON.stringify(r)]);
 return r;
}
const cellsArg=v=>v===undefined||v===null?null:(Array.isArray(v)?v:[v]).map(String);

// The channel director submits one or more segments (D-113): called by submitScope inside its transaction, after the
// shared checks of those cells passed. Each goes to the Admin with its own approval record.
export async function submitSegments(db,actor,c,st,cells){
 const out=[];
 for(const cell of cells){
  await setSegment(db,actor,c,cell.id,'AT_ADMIN',{comment:'Submitted by the channel director',extra:{submitted_by:actor.id,submitted_at:new Date().toISOString(),returned_by:null,returned_role:null,returned_at:null,return_comment:null}});
  await newApproval(db,actor,c,{stage:'ADMIN',cell:cell.id,hash:segmentHash(st,cell.id)});
  out.push(cell.id);
 }
 return out;
}

// POST /cycles/:id/segments/send {cells, comment?, versions?} — the Admin approves segments and sends them to the CCO.
// `cells` omitted = every ready segment ("Send all ready segments", also POST gate).
export async function adminSend(actor,id,{cells,comment=null,versions={},idempotencyKey}={}){
 if(actor.role!=='Admin')fail(translate('en','seg.err.adminOnly'),403);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),want=cellsArg(cells);
  return idempotent(db,actor,'segments-send',idempotencyKey,{cells:want,v:c.current_version},async()=>{
   const x=await context(db,c),list=[];
   for(const cell of x.st.cells){if(want&&!want.includes(cell.id))continue;list.push({cell,r:await readiness(db,c,x.st,x.segs,cell,x)});}
   if(want&&list.length!==want.length)fail(translate('en','seg.err.unknown'),404);
   const go=want?list:list.filter(y=>y.r.ready);
   if(!go.length)fail(translate('en','seg.err.noneReady'),422,{code:'NONE_READY',segments:list.map(y=>({cell:y.cell.id,status:y.r.status,why:y.r.why,checks:y.r.checks.filter(k=>!k.ok&&!k.info)}))});
   for(const {cell,r} of go){
    if(r.status!=='AT_ADMIN')fail(translate('en','seg.err.notAtAdmin',{cell:cellName(cell)}),409,{code:'NOT_AT_ADMIN',cell:cell.id,status:r.status});
    if(!r.ready)fail(translate('en','seg.err.notReady',{cell:cellName(cell)}),422,{code:'NOT_READY',cell:cell.id,checks:r.checks.filter(k=>!k.ok&&!k.info),problems:r.problems});
    const [a]=await liveOf(db,c,cell.id,'ADMIN');
    if(!a||a.status!=='PENDING')fail(translate('en','seg.err.notAtAdmin',{cell:cellName(cell)}),409);
    if(a.submitted_by===actor.id)fail('You cannot approve a segment you submitted (separation of duties).',403);
    await approvalAction(db,actor,a,'APPROVE','APPROVED',comment);
    await newApproval(db,actor,c,{stage:'CCO',cell:cell.id,hash:segmentHash(x.st,cell.id)});
    await setSegment(db,actor,c,cell.id,'PENDING_CCO',{comment:comment||'Approved by the Admin, sent to the CCO',version:versions?.[cell.id],extra:{returned_by:null,returned_role:null,returned_at:null,return_comment:null}});
   }
   await syncCycle(db,actor,c);
   return {ok:true,sent:go.map(y=>y.cell.id),status:c.status};
  });
 });
}

// POST /cycles/:id/segments/approve {cells?, comment?} — the CCO / CFO / CEO approves segments at their own stage, in
// order per segment (D-112). Without `cells`: every segment waiting for me ("Approve all"). CEO = finalise (D-116).
export async function executiveApprove(actor,id,{cells,comment=null,idempotencyKey}={}){
 if(!GROUP_ROLES.includes(actor.role))fail('Executive approval is for the CCO.',403);
 const stage=actor.role,at=SEGMENT_FOR_STAGE[stage];
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),want=cellsArg(cells);
  return idempotent(db,actor,'segments-approve:'+stage,idempotencyKey,{cells:want,v:c.current_version},async()=>{
   if(c.status==='FINALIZED')fail('The plan is already finalized.',409);
   const chain=chainOf(c.config);
   if(!chain.includes(stage))fail(translate('en','seg.err.notInChain',{role:stage}),403,{code:'NOT_IN_CHAIN',messages:words('seg.err.notInChain',{role:stage})});   // D-141
   const st=await loadState(db,c),segs=await loadSegments(db,c);
   const list=st.cells.filter(cell=>want?want.includes(cell.id):statusOf(segs,c,cell.id)===at);
   if(!list.length)fail(want?translate('en','seg.err.unknown'):'Nothing is waiting for your approval.',want?404:409);
   const done=[],finalized=[];
   for(const cell of list){
    const s=statusOf(segs,c,cell.id),name=cellName(cell);
    if(s==='FINALIZED')fail(translate('en','seg.err.finalized'),409,{code:'SEGMENT_FINALIZED',cell:cell.id});
    if(s!==at){
     const ahead=SEGMENT_ORDER.indexOf(s)>SEGMENT_ORDER.indexOf(at);
     if(ahead)fail(translate('en','seg.err.alreadyApproved',{cell:name,stage}),409,{code:'ALREADY_APPROVED',cell:cell.id});
     const prev=chain[chain.indexOf(stage)-1]||'Admin';
     fail(translate('en','seg.err.order',{cell:name,stage,prev}),403,{code:'NOT_YOUR_TURN',cell:cell.id,status:s,messages:words('seg.err.order',{cell:name,stage,prev})});
    }
    const [a]=await liveOf(db,c,cell.id,stage);
    if(!a||a.status!=='PENDING')fail('Nothing is waiting for your approval.',409);
    // D-12 per segment: one person approves one executive step of a segment, unless configured otherwise
    const mine=(await db.query("SELECT 1 FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND company_channel_id=$3 AND decided_by=$4 AND status='APPROVED' AND stage IN ('CCO','CFO','CEO')",[c.id,c.current_version,cell.id,actor.id])).rowCount;
    if(mine&&!c.config.allowDualExecutiveRoles)fail('You already approved another executive step of this segment; the configuration does not allow one person to approve two steps.',403);
    if(a.data_hash!==segmentHash(st,cell.id))fail(translate('en','seg.err.changed',{cell:name}),409,{code:'STALE_SEGMENT',cell:cell.id});
    await approvalAction(db,actor,a,'APPROVE','APPROVED',comment);
    const next=nextStage(stage,chain);   // D-141: the last step of the configured chain finalises the segment
    if(next){await newApproval(db,actor,c,{stage:next,cell:cell.id,hash:a.data_hash});await setSegment(db,actor,c,cell.id,SEGMENT_FOR_STAGE[next],{comment:`${stage} approved`});}
    else{finalized.push(await finalizeSegment(db,actor,c,st,cell,{hash:a.data_hash}));await setSegment(db,actor,c,cell.id,'FINALIZED',{comment:`${stage} approved: finalised and published (final approval)`,extra:{finalized_at:new Date().toISOString()}});}
    done.push(cell.id);
   }
   await syncCycle(db,actor,c);
   return {ok:true,approved:done,finalized,status:c.status};
  });
 });
}

// POST /cycles/:id/segments/return {cell, comment} — an executive returns a segment to the Admin (D-114). Every
// approval of the segment is redone: it restarts at the CCO once the Admin sends it again.
export async function executiveReturn(actor,id,{cell:cellId,comment,idempotencyKey}={}){
 if(!GROUP_ROLES.includes(actor.role))fail('Executive returns are for the CCO.',403);
 if(!String(comment||'').trim())fail('A return needs a comment.');
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  return idempotent(db,actor,'segments-return:'+actor.role,idempotencyKey,{cellId,comment,v:c.current_version},async()=>{
   const st=await loadState(db,c),segs=await loadSegments(db,c),cell=st.cells.find(x=>x.id===cellId);
   if(!cell)fail(translate('en','seg.err.unknown'),404);
   const s=statusOf(segs,c,cell.id);
   if(!chainOf(c.config).includes(actor.role))fail(translate('en','seg.err.notInChain',{role:actor.role}),403,{code:'NOT_IN_CHAIN'});   // D-141
   if(s!==SEGMENT_FOR_STAGE[actor.role])fail(translate('en','seg.err.notYours',{cell:cellName(cell),stage:actor.role}),403,{code:'NOT_YOUR_TURN'});
   const live=await liveOf(db,c,cell.id);
   const admin=live.find(a=>a.stage==='ADMIN');
   for(const a of live)await approvalAction(db,actor,a,a.status==='PENDING'?'RETURN':'INVALIDATE',a.status==='PENDING'?'RETURNED':'INVALIDATED',comment);
   const ev=await setSegment(db,actor,c,cell.id,'AT_ADMIN',{comment,extra:{returned_by:actor.id,returned_role:actor.role,returned_at:new Date().toISOString(),return_comment:comment}});
   await newApproval(db,actor,c,{stage:'ADMIN',cell:cell.id,hash:segmentHash(st,cell.id),submittedBy:admin?.submitted_by??actor.id});
   await notify(db,ev,['Admin'],'segment-returned',{title:`${actor.role} returned ${cellName(cell)}: ${comment}`,planId:c.id,cell:cell.id,by:actor.role,comment});
   await syncCycle(db,actor,c);
   return {ok:true,cell:cell.id,status:'AT_ADMIN'};
  });
 });
}

// The Admin sends a segment back to its owner (or to a level below in it): called by returnScope inside its
// transaction once the scope part is done. The segment is being split again; the return is recorded per segment.
export async function returnSegments(db,actor,c,cellIds,comment){
 const segs=await loadSegments(db,c);
 for(const id of cellIds){
  const s=statusOf(segs,c,id);
  if(s==='BEING_SPLIT')continue;
  if(s!=='AT_ADMIN')fail(translate('en','seg.err.notAtAdmin',{cell:id}),409,{code:'NOT_AT_ADMIN'});
  for(const a of await liveOf(db,c,id))await approvalAction(db,actor,a,a.status==='PENDING'?'RETURN':'INVALIDATE',a.status==='PENDING'?'RETURNED':'INVALIDATED',comment);
  await setSegment(db,actor,c,id,'BEING_SPLIT',{comment});
 }
 await syncCycle(db,actor,c);
}
export {SEGMENT_UP};
