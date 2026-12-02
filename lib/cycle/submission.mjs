// One pre-submission check for every level (UX redesign Part A, D-83): the team leader, manager, director and the
// Admin gate all call validateScopeForSubmission, so a problem the Admin gate can find is found where it was made.
// Pure over a loaded state (allocation.mjs loadState): no database access, no formulas of its own beyond Σ / compare
// (balances come from the reconciliation engine through scopeBalance).
import {D,fixed,sum,absD,sub,mul,div} from '../engine/decimal.mjs';
import {children,cellsOf,isScope,leavesUnder,ancestors,nextApprover,allocationAuthority} from '../engine/hierarchy.mjs';
import {effectiveMonths,periodOf} from '../engine/forecast.mjs';
import {translate} from '../i18n/messages.mjs';
import {lydPlain} from '../format.mjs';
import {fail} from '../errors.mjs';
import {scopeBalance,assignedOf,flaggedRows} from './allocation.mjs';
import {absorbLimitOf,farReasonRequiredOf} from './config.mjs';
import {visibleNodes,seesAll,NODE_ROLE} from './access.mjs';
import {loadTree} from './store.mjs';

const s6=x=>fixed(x,6);
const NOT_LAUNCHED=['DRAFT','ADMIN_SETUP'];
// Amount in plain words: the one formatter (lib/format.mjs lydPlain): separators, at most 2 decimals, no ".00".
export const money=v=>v===null||v===undefined?'—':lydPlain(fixed(v,6));
const words=(code,vars)=>({en:translate('en','chk.'+code,vars),ar:translate('ar','chk.'+code,vars)});

// D-83: a planned hire with no eligible month in the plan period (joins too late) gets 0 automatically and never
// needs a target of its own.
export function hireWithoutMonth(c,m){
 if(!m||m.kind!=='PLANNED'||m.status!=='PLANNED'||!m.expected_joining_date)return false;
 return effectiveMonths(String(m.expected_joining_date),m.probation_months??c.config.probationMonths,c.config.effectiveMonthsPolicy,c.planning_year,periodOf(c)).months===0;
}
// Is the director's target published? The cycle is launched and the current reference version holds a frozen
// Value and ASP for every active company-channel of the channel (segment).
export function referenceReady(st,segmentId){
 if(NOT_LAUNCHED.includes(st.c.status))return {ready:false,missing:st.cells.filter(x=>x.segment_id===segmentId).map(x=>x.id)};
 const missing=st.cells.filter(x=>x.segment_id===segmentId).filter(x=>{const r=st.refRows?.get(x.id);return !r||r.value===null||r.asp===null||!r.frozen;}).map(x=>x.id);
 return {ready:!missing.length,missing};
}
const directorOf=(ix,node)=>node.node_type==='DIRECTOR'?node:ancestors(ix,node.id).find(a=>a.node_type==='DIRECTOR')||null;

// Every data problem that stops `node` from being submitted, each with
//   {code, scope:{id,name}, companyChannel:{id,company,channel}|null, expected, actual, difference, messages:{en,ar}}
// plus the fields the allocation page already uses (cell, company, channel, direction, amount, pct, parent, node, name).
export function validateScopeForSubmission(st,node){
 const out=[],ix=st.ctx.ix,limit=D(absorbLimitOf(st.c.config)),tol=D(st.c.config.tolerance.value);
 const scope={id:node.id,name:node.name};
 const cc=cell=>cell?{id:cell.id,company:cell.company_code,channel:cell.segment_code}:null;
 const push=(code,cell,vars={},extra={})=>{
  const name=cell?`${cell.company_code} ${cell.segment_code}`:'';
  out.push({code,scope,companyChannel:cc(cell),...(cell?{cell:cell.id,company:cell.company_code,channel:cell.segment_code}:{}),
   expected:null,actual:null,difference:null,...extra,message:words(code,{scope:node.name,cell:name,...vars}).en,messages:words(code,{scope:node.name,cell:name,...vars})});
 };
 // rule 1: no reference target, no work
 const dir=directorOf(ix,node);
 if(dir){const r=referenceReady(st,dir.segment_id);if(!r.ready){push('TARGET_NOT_PUBLISHED',null);return out;}}
 const cells=cellsOf(ix,node.id,st.cells);
 // rule 4: children before parent (a child level with people in it must be APPROVED in this version)
 const kids=children(ix,node.id).filter(k=>isScope(ix,k)&&leavesUnder(ix,k.id).length);
 const waiting=new Set();
 for(const k of kids){const s=st.scopes.get(k.id)?.status??'NOT_STARTED';
  if(s!=='APPROVED'){waiting.add(k.id);push('CHILD_NOT_APPROVED',null,{name:k.name},{node:k.id,name:k.name,status:s,child:{id:k.id,name:k.name,status:s}});}}
 for(const cell of cells){
  const {b,assigned}=scopeBalance(st,node,cell);
  if(!assigned){const p=ix.byId.get(node.parent_id);push('NO_ASSIGNED_TARGET',cell,{parent:p?.name||''},{parent:p?{id:p.id,name:p.name}:null});continue;}
  // a director's target is the reference target of the current reference version
  if(node.node_type==='DIRECTOR'){const ref=st.refRows?.get(cell.id)?.value??null;
   if(ref!==null&&absD(sub(assigned.value,ref))>tol)push('REFERENCE_MISMATCH',cell,{expected:money(ref),actual:money(assigned.value)},{expected:s6(ref),actual:s6(assigned.value),difference:s6(sub(assigned.value,ref))});}
  // D-88 (finish-stap Step 3): a row of this split far from its forecast needs a one-line reason (config
  // farReasonRequired, default on; partly reverses D-72, which kept it optional)
  if(farReasonRequiredOf(st.c.config)){const kidIds=new Set(children(ix,node.id).map(k=>k.id));
   for(const f of flaggedRows(st,node.id,cell))if(kidIds.has(f.node)&&!String(assignedOf(st,f.node,cell.id)?.justification||'').trim())
    push('REASON_MISSING',cell,{name:f.name},{node:f.node,name:f.name,warning:f.code,pct:f.pct,basis:f.basis});}
  // the scope's own split (what this person fills in)
  if(absD(b.remaining)>limit){
   const under=b.remaining>0n,dist=b.distributed??D('0');
   push(under?'SPLIT_SHORT':'SPLIT_OVER',cell,{amount:money(absD(b.remaining)),split:money(dist),target:money(assigned.value)},
    {code:'NOT_RECONCILED',kind:under?'SPLIT_SHORT':'SPLIT_OVER',direction:under?'UNDER':'OVER',amount:s6(absD(b.remaining)),pct:s6(assigned.value===0n?null:mul(div(absD(b.remaining),assigned.value),D('100'))),
     expected:s6(assigned.value),actual:s6(dist),difference:s6(sub(dist,assigned.value))});
   continue;
  }
  // rule 3: canonical employee rows (people and planned hires), never stored subtotals — only once the levels
  // below in this cell are approved (otherwise CHILD_NOT_APPROVED already says what is missing)
  if(kids.some(k=>waiting.has(k.id)&&cellsOf(ix,k.id,st.cells).some(x=>x.id===cell.id)))continue;
  const leaves=leavesUnder(ix,node.id).filter(l=>{const m=st.ctx.members.get(l.workforce_member_id);return m&&m.company_id===cell.company_id&&m.segment_id===cell.segment_id;});
  // an empty target blocks; an explicit 0 is a target (D-83); a hire with no eligible month is 0 automatically
  const missing=leaves.filter(l=>!assignedOf(st,l.id,cell.id)&&!hireWithoutMonth(st.c,st.ctx.members.get(l.workforce_member_id)));
  for(const l of missing)push('MISSING_TARGET',cell,{name:l.name},{node:l.id,name:l.name});
  const total=sum(leaves.map(l=>assignedOf(st,l.id,cell.id)?.value??D('0')));
  const diff=sub(total,assigned.value);
  if(absD(diff)>tol)push(diff<0n?'PEOPLE_SHORT':'PEOPLE_OVER',cell,{amount:money(absD(diff)),split:money(total),target:money(assigned.value)},
   {code:'EMPLOYEE_TOTAL_MISMATCH',kind:diff<0n?'PEOPLE_SHORT':'PEOPLE_OVER',direction:diff<0n?'UNDER':'OVER',amount:s6(absD(diff)),expected:s6(assigned.value),actual:s6(total),difference:s6(diff)});
  // a planned hire with a positive target but no month to earn it (§21)
  for(const l of leaves){const m=st.ctx.members.get(l.workforce_member_id);if(m.kind!=='PLANNED'||m.status!=='PLANNED')continue;
   const v=assignedOf(st,l.id,cell.id)?.value??0n;if(v<=0n)continue;
   const em=effectiveMonths(String(m.expected_joining_date),m.probation_months??st.c.config.probationMonths,st.c.config.effectiveMonthsPolicy,st.c.planning_year,periodOf(st.c));
   if(em.months===0)push('HIRE_NO_MONTH',cell,{name:l.name},{node:l.id,name:l.name,actual:s6(v)});}
 }
 return out;
}

// Rule 1 for the API: a Director, Sales Manager or Team Leader cannot open or change their workspace before their
// channel's target is published. The Admin and the executives are not locked out.
export async function publishedSegments(db,c){
 if(NOT_LAUNCHED.includes(c.status))return new Set();
 const rows=(await db.query(`SELECT cc.segment_id,bool_and(r.value IS NOT NULL AND r.asp IS NOT NULL AND coalesce(r.frozen,false)) ok
  FROM company_channel cc LEFT JOIN reference_target r ON r.company_channel_id=cc.id AND r.cycle_id=$1 AND r.version=$2 WHERE cc.active GROUP BY cc.segment_id`,[c.id,c.reference_version])).rows;
 return new Set(rows.filter(r=>r.ok).map(r=>r.segment_id));
}
export async function requireTargetPublished(db,actor,c){
 if(seesAll(actor)||actor.role==='Salesperson')return;
 const ctx=await loadTree(db,c.id),segs=new Set(visibleNodes(actor,ctx).map(n=>n.segment_id).filter(Boolean));
 if(!segs.size)return;
 const ok=await publishedSegments(db,c);
 if([...segs].some(s=>!ok.has(s)))fail(translate('en','chk.TARGET_NOT_PUBLISHED',{}),409,{code:'TARGET_NOT_PUBLISHED',
  problems:[{code:'TARGET_NOT_PUBLISHED',scope:null,companyChannel:null,expected:null,actual:null,difference:null,messages:words('TARGET_NOT_PUBLISHED',{}),message:translate('en','chk.TARGET_NOT_PUBLISHED',{})}]});
}

// UX slice 5 (D-90): who reviews a scope once it is submitted, named. A director submits to the Admin (the active
// Admin logins are named); a level split by a superior acting for it is approved with that submission (auto).
export async function reviewerFor(db,ix,nodeId){
 if(allocationAuthority(ix,nodeId)?.delegated)return {role:null,name:null,auto:true};
 const a=nextApprover(ix,nodeId);if(!a)return null;
 if(a.role==='ADMIN'){
  const r=(await db.query("SELECT DISTINCT u.display_name n FROM app_user u JOIN role_assignment r ON r.user_id=u.id WHERE u.active AND r.active AND r.role='Admin' ORDER BY 1")).rows;
  return {role:'Admin',name:r.map(x=>x.n).filter(Boolean).join(', ')||null,auto:false};
 }
 const n=(await db.query('SELECT name FROM employee WHERE key=$1',[a.employeeKey])).rows[0]?.name??null;
 return {role:NODE_ROLE[a.role]??null,name:n,auto:false};
}
