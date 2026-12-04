// UX slice 7 (D-92): the executives' Approve page and the Admin's Control Tower — read-only views over the loaded
// state. Problems are never re-checked here: every level's own problems come from the shared submit check
// (validateScopeForSubmission, D-83) run on each plan where it is made (so a gap is found where it comes from, not
// only on the director's plan), plus "changed since it was submitted" (approval data hash) and the far-from-forecast
// rows (flaggedRows, amber). The company × channel tiles compare the reference target with Σ of the canonical
// employee rows (D-83 rule 3), Σ / difference in the decimal engine. Approve, Send back and the gate stay
// approvals.executiveApprove / returnScope / adminGate (workflow engine, D-12, D-14, stale hash, idempotency).
import {volumeToleranceOf} from './config.mjs';
import {query} from '../db.mjs';
import {fail} from '../errors.mjs';
import {GROUP_ROLES} from '../policy.mjs';
import {sum,sub,absD,fixed,D,round} from '../engine/decimal.mjs';
import {ancestors,cellsOf,isScope,leavesUnder} from '../engine/hierarchy.mjs';
import {EXECUTIVE_ORDER,SEGMENT_FOR_STAGE,chainOf} from '../engine/workflow.mjs';
import {getCycle,employeeNames} from './store.mjs';
import {loadState,assignedOf,flaggedRows,ALLOCATING_STATUSES} from './allocation.mjs';
import {scopeHash,ownerOf,gateChecks} from './approvals.mjs';
import {validateScopeForSubmission,referenceReady} from './submission.mjs';
import {approvalsOf} from './review.mjs';
import {NODE_ROLE} from './access.mjs';
import {stepperFor,currentStep} from '../ux/flow.mjs';
import {segmentsOverview} from './segments.mjs';
import {prognosisFreshness} from './forecasts.mjs';

const s6=x=>x===null||x===undefined?null:fixed(x,6);
const RETURNABLE=['SUBMITTED','UNDER_REVIEW','APPROVED'];
const SPLIT=['NOT_RECONCILED','NO_ASSIGNED_TARGET','TARGET_NOT_PUBLISHED'];
// a level's people total is off only because a level below has its own problem in that cell → shown there, not twice
const DERIVED='EMPLOYEE_TOTAL_MISMATCH';

const scopeView=(st,n)=>({id:n.id,name:n.name,type:n.node_type,status:st.scopes.get(n.id)?.status??'NOT_STARTED',version:st.scopes.get(n.id)?.row_version??null});
const ownerView=(st,id,names)=>{const o=ownerOf(st,id);return o?{node:o.node,employeeKey:o.employeeKey,role:o.role,name:names.get(o.employeeKey)??o.name,acting:o.acting??null}:null;};
// director → … → the row, top-down (the drill-down path of a problem)
const pathOf=(st,id)=>{const ix=st.ctx.ix;return [...ancestors(ix,id).reverse(),ix.byId.get(id)].filter(Boolean).map(x=>({id:x.id,name:x.name,type:x.node_type}));};

// Every problem of the plan, each at the level where it is made, with the owner who fixes it and the path to it.
export function planProblems(st,aps,names){
 const ix=st.ctx.ix,out=[];
 const cellOf=(co,ch)=>st.cells.find(x=>x.company_code===co&&x.segment_code===ch)||null;
 const put=(p,scope,severity)=>{const row=p.node&&ix.byId.has(p.node)?p.node:scope.id;
  out.push({code:p.code,severity,kind:p.kind??null,amount:p.amount??null,unit:p.unit??null,pct:p.pct??null,basis:p.basis??null,reason:p.reason??null,warning:p.warning??null,
   cell:p.cell??null,company:p.company??null,channel:p.channel??null,expected:p.expected??null,actual:p.actual??null,difference:p.difference??null,
   node:row,name:p.name??ix.byId.get(row)?.name??scope.name,scope:scopeView(st,scope),owner:ownerView(st,scope.id,names),path:pathOf(st,row),
   message:p.message??null,messages:p.messages??null});};
 for(const s of st.ctx.nodes.filter(n=>isScope(ix,n))){
  const a=aps.get(s.id);
  if(a?.status==='PENDING'&&scopeHash(st,s.id)!==a.data_hash)put({code:'CHANGED_SINCE_SUBMIT',node:s.id},s,'red');
  for(const p of validateScopeForSubmission(st,s)){
   if(p.code==='CHILD_NOT_APPROVED')continue;                                  // the Control Tower rows show who is not done
   if(p.code==='TARGET_NOT_PUBLISHED'&&s.node_type!=='DIRECTOR')continue;      // once, on the channel plan
   put(p,s,'red');
  }
 }
 const below=(scopeId,cell)=>out.some(p=>p.code!==DERIVED&&p.severity==='red'&&p.cell===cell&&p.scope.id!==scopeId&&ancestors(ix,p.scope.id).some(a=>a.id===scopeId));
 const red=out.filter(p=>!(p.code===DERIVED&&below(p.scope.id,p.cell)));
 // amber: a row far from its forecast, at the level that set it (its parent's split)
 const amber=[];
 for(const d of st.ctx.nodes.filter(n=>n.node_type==='DIRECTOR'))for(const f of flaggedRows(st,d.id)){
  if(f.node===d.id)continue;                                                   // the channel target is the Admin's reference
  const setter=ix.byId.get(ix.byId.get(f.node)?.parent_id);if(!setter)continue;
  const cell=cellOf(f.company,f.channel);
  const n=out.length;put({...f,code:'FAR_FROM_FORECAST',cell:cell?.id??null,warning:f.code,reason:cell?assignedOf(st,f.node,cell.id)?.justification||null:null},setter,'amber');amber.push(out.splice(n,1)[0]);
 }
 return [...red,...amber].map(p=>({...p,cells:cellsOfProblem(st,p)}));
}
// The cells a problem belongs to (a problem without a cell, e.g. "changed since sent", counts in all the plan's cells).
const cellsOfProblem=(st,p)=>p.cell?[p.cell]:cellsOf(st.ctx.ix,p.scope.id,st.cells).map(c=>c.id);

// One tile per active company-channel: reference target vs Σ of the employee rows; red when a problem would block it
// or the people's VOLUME does not add up to the target volume (D-119, the volume tolerance); the value is what that
// volume is worth (information). Missing data stays null (N/A), never 0.
export function tilesOf(st,problems){
 const tol=D(volumeToleranceOf(st.c.config)),ix=st.ctx.ix;
 return st.cells.map(cell=>{
  const target=st.refRows?.get(cell.id)?.value??null;
  const leaves=st.ctx.nodes.filter(n=>n.node_type==='EMPLOYEE_ASSIGNMENT'&&(m=>m&&m.company_id===cell.company_id&&m.segment_id===cell.segment_id)(st.ctx.members.get(n.workforce_member_id)));
  const vals=leaves.map(l=>assignedOf(st,l.id,cell.id)?.value).filter(v=>v!==undefined&&v!==null);
  const vols=leaves.map(l=>assignedOf(st,l.id,cell.id)?.volume).filter(v=>v!==undefined&&v!==null),targetVolume=st.refRows?.get(cell.id)?.volume??null;
  const planned=vals.length?sum(vals):null,plannedVolume=vols.length?sum(vols):null,valueGap=planned!==null&&target!==null?sub(planned,target):null;
  // compared at the volume precision: plans saved before D-119 carry 6-decimal volumes derived from value
  const vdp=st.c.config.volumeDecimals??2,gap=plannedVolume!==null&&targetVolume!==null?sub(round(plannedVolume,vdp),round(targetVolume,vdp)):null;
  const ps=problems.filter(p=>p.cells.includes(cell.id)),red=ps.filter(p=>p.severity==='red').length,amber=ps.length-red;
  const off=gap!==null&&absD(gap)>tol;
  const director=st.ctx.nodes.find(n=>n.node_type==='DIRECTOR'&&n.segment_id===cell.segment_id&&cellsOf(ix,n.id,st.cells).some(x=>x.id===cell.id))||null;
  return {cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,target:s6(target),planned:s6(planned),gap:s6(gap),
   targetVolume:s6(targetVolume),plannedVolume:s6(plannedVolume),valueGap:s6(valueGap),
   direction:gap===null?null:!off?'on':gap<0n?'short':'over',amount:s6(gap===null?null:absD(gap)),
   state:target===null?'na':red||off?'red':planned===null?'na':'green',red,amber,people:leaves.length,director:director?{id:director.id,name:director.name}:null};
 });
}
async function holdersOf(role){
 return (await query('SELECT DISTINCT u.display_name n FROM app_user u JOIN role_assignment r ON r.user_id=u.id WHERE u.active AND r.active AND r.role=$1 ORDER BY 1',[role])).rows.map(r=>r.n).filter(Boolean);
}
// CCO → CFO → CEO in the current plan version: who holds each step, its status, who decided and when.
// D-112: per segment, the plan-level line says a step is done once every segment passed it (the segment pages show
// each segment's own line); current = some segment waits there.
export async function executiveLine(c){
 const rows=(await query(`SELECT a.stage,a.status,a.company_channel_id,a.submitted_at,a.decided_at,a.comment,d.display_name decided_by_name FROM approval a LEFT JOIN app_user d ON d.id=a.decided_by
  WHERE a.cycle_id=$1 AND a.plan_version=$2 AND a.stage = ANY($3) ORDER BY a.submitted_at,a.id`,[c.id,c.current_version,chainOf(c.config)])).rows;
 const cells=(await query('SELECT id FROM company_channel WHERE active')).rows.map(r=>r.id);
 const out=[];
 for(const s of chainOf(c.config)){   // D-141: only the configured chain (default: the CCO)
  const mine=rows.filter(x=>x.stage===s),live=mine.filter(x=>['PENDING','APPROVED'].includes(x.status));
  const allDone=cells.length&&cells.every(id=>live.some(x=>x.company_channel_id===id&&x.status==='APPROVED'))||live.some(x=>!x.company_channel_id&&x.status==='APPROVED');
  const a=allDone?[...live].reverse().find(x=>x.status==='APPROVED'):live.find(x=>x.status==='PENDING')||[...mine].reverse().find(x=>!['APPROVED','PENDING'].includes(x.status))||null;
  out.push({stage:s,status:allDone?'APPROVED':a?.status==='APPROVED'?null:a?.status??null,by:a?.decided_by_name??null,at:a?.decided_at??null,since:a?.submitted_at??null,comment:a?.comment??null,holders:await holdersOf(s)});
 }
 return out;
}
// Can the executive approve now (some segment waits at their stage)? The server's approve decides; this only says
// why the button is disabled.
async function approveState(actor,c){
 if(!GROUP_ROLES.includes(actor.role)||!chainOf(c.config).includes(actor.role))return {can:false,reason:null};
 if(c.status==='FINALIZED')return {can:false,reason:'FINALIZED'};
 const waiting=(await query('SELECT company_channel_id FROM segment_state WHERE cycle_id=$1 AND plan_version=$2 AND status=$3',[c.id,c.current_version,SEGMENT_FOR_STAGE[actor.role]])).rows.map(r=>r.company_channel_id);
 if(!waiting.length)return {can:false,reason:'NOT_YOUR_TURN'};
 const mine=(await query("SELECT DISTINCT company_channel_id FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND decided_by=$3 AND status='APPROVED' AND stage IN ('CCO','CFO','CEO') AND company_channel_id=ANY($4)",[c.id,c.current_version,actor.id,waiting])).rowCount;
 if(mine===waiting.length&&!c.config.allowDualExecutiveRoles)return {can:false,reason:'DUAL_ROLE'};
 return {can:true,reason:null};
}
async function canSendBackOf(actor,c){
 const at=GROUP_ROLES.includes(actor.role)?SEGMENT_FOR_STAGE[actor.role]:actor.role==='Admin'?'AT_ADMIN':null;
 return !!at&&!!(await query('SELECT 1 FROM segment_state WHERE cycle_id=$1 AND plan_version=$2 AND status=$3',[c.id,c.current_version,at])).rowCount;
}
const cycleView=c=>({id:c.id,status:c.status,planVersion:c.current_version,currency:c.config.currency,launchedAt:c.launched_at??null});
const scopesOf=(st,names)=>st.ctx.nodes.filter(n=>isScope(st.ctx.ix,n)).map(n=>({...scopeView(st,n),parent:n.parent_id,holder:n.responsible_employee_key?names.get(n.responsible_employee_key)??null:null,owner:ownerView(st,n.id,names)}));

// GET /cycles/:id/approve — the executives (and the Admin, read-only) see the whole plan, problems first.
export async function approveOverview(actor,id){
 if(!GROUP_ROLES.includes(actor.role)&&actor.role!=='Admin')fail('The Approve page is for the CCO, CFO, CEO and the Admin.',403);
 const c=await getCycle({query},id),st=await loadState({query},c),names=await employeeNames({query});
 const problems=planProblems(st,await approvalsOf({query},c),names);
 const ap=await approveState(actor,c);
 const seg=await segmentsOverview(actor,id);   // D-112: the segments waiting for me, one row each
 return {cycle:cycleView(c),stage:GROUP_ROLES.includes(actor.role)?actor.role:null,tiles:tilesOf(st,problems),problems,executive:await executiveLine(c),segments:seg.segments,summary:seg.summary,mine:seg.mine,
  canApprove:ap.can,approveReason:ap.reason,canSendBack:await canSendBackOf(actor,c),returnable:RETURNABLE,scopes:scopesOf(st,names)};
}

// GET /cycles/:id/tower — the Admin's Control Tower: where every director / senior manager / manager is on their
// stepper and since when, the problems by owner, the tiles and the technical gate (pass = adminGate).
export async function controlTower(actor,id){
 if(actor.role!=='Admin')fail('The Control Tower is the Admin’s.',403);
 const c=await getCycle({query},id),st=await loadState({query},c),names=await employeeNames({query}),ix=st.ctx.ix;
 const problems=planProblems(st,await approvalsOf({query},c),names);
 const gates=new Set((await query('SELECT org_node_id FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows.map(r=>r.org_node_id));
 const rows=st.ctx.nodes.filter(n=>isScope(ix,n)&&n.responsible_employee_key&&NODE_ROLE[n.node_type]).map(n=>{
  const dir=n.node_type==='DIRECTOR'?n:ancestors(ix,n.id).find(a=>a.node_type==='DIRECTOR')||null,s=st.scopes.get(n.id),status=s?.status??null;
  const published=dir?referenceReady(st,dir.segment_id).ready:false,cells=cellsOf(ix,n.id,st.cells);
  const steps=stepperFor(NODE_ROLE[n.node_type],{status:c.status,published,scopeStatus:status,workforceDone:dir?gates.has(dir.id):false,channelOpen:dir?gates.has(dir.id):true,
   targetShown:cells.some(x=>assignedOf(st,n.id,x.id)),splitDone:published&&ALLOCATING_STATUSES.includes(c.status)?!validateScopeForSubmission(st,n).some(p=>SPLIT.includes(p.code)):false});
  const step=currentStep(steps)??(steps.every(x=>x.state==='done')?'done':null);
  const note=steps.find(x=>x.state==='current')?.note??null;
  return {node:n.id,name:n.name,type:n.node_type,role:NODE_ROLE[n.node_type],holder:names.get(n.responsible_employee_key)??null,employeeKey:n.responsible_employee_key,
   status:status??'NOT_STARTED',step,note,since:s?.updated_at??c.launched_at??null,parent:n.parent_id,depth:ancestors(ix,n.id).length,
   problems:problems.filter(p=>p.owner?.employeeKey===n.responsible_employee_key).length,leaves:leavesUnder(ix,n.id).length,
   cells:cells.map(x=>x.id)};   // D-112: the Segment column, and the filter when a tile is open
 }).sort((a,b)=>a.depth-b.depth||a.name.localeCompare(b.name));
 const gate=await gateChecks({query},c,st);
 // D-112: one stage per segment; "Send all ready segments" replaces the all-or-nothing gate
 const seg=await segmentsOverview(actor,id);
 return {cycle:cycleView(c),rows,problems,tiles:tilesOf(st,problems),executive:await executiveLine(c),gate:{checks:gate.checks,ok:gate.ok,problems:gate.problems},
  segments:seg.segments,summary:seg.summary,ready:seg.ready,
  canPass:seg.ready.length>0,atGate:seg.segments.some(x=>x.status==='AT_ADMIN'),canSendBack:await canSendBackOf(actor,c),returnable:RETURNABLE,scopes:scopesOf(st,names),
  prognosis:await prognosisFreshness({query},c,st.run)};   // D-126: the Admin sees when the prognosis on screen is not from the source in force
}

// D-92: the approval timeline of one plan (all plan versions, newest first) — restored for field roles on Reviews
// and Submit, compact. Only called after the caller checked the person may see the plan.
export async function timelineOf(c,nodeId,limit=20){
 return (await query(`SELECT x.created_at,x.action,x.actor_role,x.comment,a.plan_version,a.stage,u.display_name FROM approval_action x JOIN approval a ON a.id=x.approval_id
  LEFT JOIN app_user u ON u.id=x.actor_user_id WHERE a.cycle_id=$1 AND a.org_node_id=$2 ORDER BY x.created_at DESC,x.id DESC LIMIT $3`,[c.id,nodeId,limit])).rows
  .map(r=>({at:r.created_at,action:r.action,role:r.actor_role,actor:r.display_name,comment:r.comment,version:r.plan_version,stage:r.stage}));
}
