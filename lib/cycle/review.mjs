// UX slice 6 (D-91): Reviews, problems first — read-only. The plans that come to me for review (same rule as Home's
// "waiting on others" / the summary's hasReviews) with their status and a problem count, and one plan's review page:
// its problems (the shared submit check `submitProblems` → validateScopeForSubmission, D-83, plus "changed since it
// was submitted" from the approval's data hash, plus far-from-forecast rows `flaggedRows`) — never re-checked in
// the UI — each with the person/team it concerns and the path to it, and a compact comparison per company-channel
// (their total vs what I gave them, growth vs last year, vs forecast, the biggest changes vs forecast) computed with
// the engine functions. Approve / Send back stay approvals.approveScope / returnScope (workflow engine).
import {query} from '../db.mjs';
import {fail} from '../errors.mjs';
import {employeeOf} from '../segment-scope.mjs';
import {children,ancestors,cellsOf,isScope} from '../engine/hierarchy.mjs';
import {fixed,absD,cmp,sub} from '../engine/decimal.mjs';
import {variance} from '../engine/calc.mjs';
import {getCycle,employeeNames} from './store.mjs';
import {loadState,scopeBalance,assignedOf,flaggedRows,column,ALLOCATING_STATUSES} from './allocation.mjs';
import {submitProblems,scopeHash,isApprover} from './approvals.mjs';
import {requireView} from './access.mjs';
import {reportsTo} from './home.mjs';
import {timelineOf} from './tower.mjs';
import {sentSet} from './split-view.mjs';

const s6=x=>x===null||x===undefined?null:fixed(x,6);
const NOT_SENT=['NOT_STARTED','IN_PROGRESS','READY_FOR_SUBMISSION'];
const BIGGEST=3;

// The live scope approval of a node in the current version (pending or given), else its latest one.
export async function approvalsOf(db,c){
 const rows=(await db.query(`SELECT a.*,u.display_name submitted_by_name,d.display_name decided_by_name FROM approval a LEFT JOIN app_user u ON u.id=a.submitted_by LEFT JOIN app_user d ON d.id=a.decided_by
  WHERE a.cycle_id=$1 AND a.plan_version=$2 AND a.stage='SCOPE' ORDER BY a.submitted_at,a.id`,[c.id,c.current_version])).rows;
 const out=new Map();
 for(const a of rows){const cur=out.get(a.org_node_id);if(!cur||['PENDING','APPROVED'].includes(a.status)||!['PENDING','APPROVED'].includes(cur.status))out.set(a.org_node_id,a);}
 return out;
}
// Problems of one submitted plan: red = would block it (the shared check) or it changed after it was submitted;
// amber = a row far from its forecast (D-72 / D-88). Each names the row (`node`) and the path to it inside the plan.
export function reviewProblems(st,node,approval=null){
 const ix=st.ctx.ix,out=[];
 const pathOf=id=>{const p=[];for(const a of ancestors(ix,id)){if(a.id===node.id)break;p.push(a.id);}return p;};
 const add=(p,severity)=>{const at=p.node&&ix.byId.has(p.node)?p.node:node.id;out.push({...p,severity,node:at,name:p.name??ix.byId.get(at)?.name??node.name,path:at===node.id?[]:pathOf(at)});};
 if(approval?.status==='PENDING'&&scopeHash(st,node.id)!==approval.data_hash)add({code:'CHANGED_SINCE_SUBMIT',node:node.id},'red');
 for(const p of submitProblems(st,node))add(p,'red');
 for(const f of flaggedRows(st,node.id))add({...f,code:'FAR_FROM_FORECAST',warning:f.code,reason:assignedOf(st,f.node,st.cells.find(x=>x.company_code===f.company&&x.segment_code===f.channel)?.id)?.justification||null},'amber');
 return out;
}
// Their total vs what I gave them, growth vs last year (Closed), vs forecast, and the rows that moved most vs forecast.
function comparisonOf(st,node){
 const ix=st.ctx.ix;
 return cellsOf(ix,node.id,st.cells).map(cell=>{
  // D-119: the split is checked in volume (off = a volume difference); the value columns say what it is worth
  const {b,assigned}=scopeBalance(st,node,cell),total=b.worth?.distributed??null,given=assigned?.value??null;
  const gv=assigned?.volume??null,tv=b.distributed??null;
  const last=column(st,node.id,cell,'closed').value,fc=column(st,node.id,cell,'forecast').value;
  const moves=children(ix,node.id).map(k=>{const a=assignedOf(st,k.id,cell.id);if(!a)return null;const f=column(st,k.id,cell,'forecast').value,v=variance(a.value,f);
    return v.abs===null?null:{node:k.id,name:k.name,plan:s6(a.value),forecast:s6(f),abs:v.abs,pct:v.pct};}).filter(Boolean)
   .sort((x,y)=>cmp(absD(y.abs),absD(x.abs))).slice(0,BIGGEST).map(m=>({...m,abs:s6(m.abs),pct:s6(m.pct)}));
  return {cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,given:s6(given),total:s6(total),
   difference:s6(total!==null&&given!==null?sub(total,given):null),givenVolume:s6(gv),totalVolume:s6(tv),differenceVolume:s6(tv!==null&&gv!==null?sub(tv,gv):null),off:!!assigned&&!b.ok,lastYear:s6(last),growth:s6(variance(total,last).pct),forecast:s6(fc),vsForecast:s6(variance(total,fc).pct),biggest:moves};
 });
}
const view=(a,names)=>a?{id:a.id,status:a.status,submittedBy:a.submitted_by_name,submittedAt:a.submitted_at,decidedBy:a.decided_by_name,decidedAt:a.decided_at,comment:a.comment}:null;

// GET /cycles/:id/reviews — the plans that come to me: status pill and problem count (null = not sent yet).
// SPLIT_FIXES Part 6 (D-138): where a plan below me stands, in the words of the Reviews list.
export function reviewState(status,{received}){
 if(['APPROVED','LOCKED'].includes(status))return 'APPROVED';
 if(['SUBMITTED','UNDER_REVIEW'].includes(status))return 'SENT_FOR_APPROVAL';
 if(status==='RETURNED_FOR_REVISION')return 'RETURNED';
 return received?'WORKING':'NOT_RECEIVED';
}
export async function reviewList(actor,id){
 const c=await getCycle({query},id),st=await loadState({query},c),me=employeeOf(actor);
 const nodes=me?reportsTo(actor,st.ctx,me):[],aps=await approvalsOf({query},c),names=await employeeNames({query}),sent=await sentSet({query},c);
 const plans=nodes.map(n=>{const scope=st.scopes.get(n.id),status=scope?.status??'NOT_STARTED',a=aps.get(n.id)??null,isSent=!NOT_SENT.includes(status);
  const probs=isSent?reviewProblems(st,n,a):null,waiting=a?.status==='PENDING'&&isApprover(actor,st,a);
  const state=reviewState(status,{received:sent.has(n.parent_id)});
  // one row per segment of the plan: what I gave them (volume, its worth) and their total so far
  const segments=cellsOf(st.ctx.ix,n.id,st.cells).map(cell=>{const {b,assigned}=scopeBalance(st,n,cell);
   return {cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,given:s6(assigned?.volume??null),givenValue:s6(assigned?.value??null),
    total:s6(b.distributed??null),totalValue:s6(b.worth?.distributed??null)};});
  return {node:n.id,name:n.name,type:n.node_type,holder:n.responsible_employee_key?names.get(n.responsible_employee_key)??null:null,status,state,segments,
   problems:probs?probs.length:null,red:probs?probs.filter(p=>p.severity==='red').length:null,
   waiting,since:waiting?a.submitted_at:scope?.updated_at??c.launched_at??null,approval:view(a)};});
 const rank=p=>p.waiting?0:p.status==='RETURNED_FOR_REVISION'?1:p.problems===null?3:2;
 plans.sort((x,y)=>rank(x)-rank(y)||x.name.localeCompare(y.name));
 return {cycle:{id:c.id,status:c.status,planVersion:c.current_version,currency:c.config.currency},plans};
}

// GET /cycles/:id/reviews/:node — one plan's review page.
export async function reviewPage(actor,id,nodeId){
 const c=await getCycle({query},id),st=await loadState({query},c);
 requireView(actor,st.ctx,nodeId);
 const ix=st.ctx.ix,node=ix.byId.get(nodeId);
 if(!isScope(ix,node))fail('This is not a plan that can be reviewed.',404);
 const scope=st.scopes.get(node.id),status=scope?.status??'NOT_STARTED',a=(await approvalsOf({query},c)).get(node.id)??null,names=await employeeNames({query});
 const canAct=!!a&&a.status==='PENDING'&&a.approver_role!=='ADMIN'&&isApprover(actor,st,a)&&a.submitted_by!==actor.id&&ALLOCATING_STATUSES.includes(c.status);
 const sentBack=(await query(`SELECT r.comment,r.created_at,r.status,u.display_name FROM revision_request r LEFT JOIN app_user u ON u.id=r.requested_by
   WHERE r.cycle_id=$1 AND r.plan_version=$2 AND r.org_node_id=$3 ORDER BY r.created_at DESC LIMIT 1`,[c.id,c.current_version,node.id])).rows.map(r=>({comment:r.comment,at:r.created_at,status:r.status,by:r.display_name}))[0]??null;
 return {cycle:{id:c.id,status:c.status,planVersion:c.current_version,currency:c.config.currency,moneyDecimals:c.config.moneyDecimals??2},
  node:{id:node.id,name:node.name,type:node.node_type,holder:node.responsible_employee_key?names.get(node.responsible_employee_key)??null:null},
  scope:{status,version:scope?.row_version??null},approval:view(a),canAct,
  problems:NOT_SENT.includes(status)?[]:reviewProblems(st,node,a),comparison:comparisonOf(st,node),
  sentBack:status==='RETURNED_FOR_REVISION'?sentBack:null,timeline:await timelineOf(c,node.id)};   // D-92: compact approval timeline
}
