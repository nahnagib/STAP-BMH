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
import {scopeBalance,assignedOf} from './allocation.mjs';
import {volumeToleranceOf} from './config.mjs';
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

// D-98 (fix-delete-split Part 3): the only number check is Σ targets = assigned target per company-channel (own
// split: NOT_RECONCILED; canonical employee rows: EMPLOYEE_TOTAL_MISMATCH), within tolerance. The rest is workflow
// order / structure (TARGET_NOT_PUBLISHED, CHILD_NOT_APPROVED, NO_ASSIGNED_TARGET, REFERENCE_MISMATCH) or a value
// the monthly split could not place (HIRE_NO_MONTH, the same rule that blocks finalization).
// Every data problem that stops `node` from being submitted, each with
//   {code, scope:{id,name}, companyChannel:{id,company,channel}|null, expected, actual, difference, messages:{en,ar}}
// plus the fields the allocation page already uses (cell, company, channel, direction, amount, pct, parent, node, name).
export function validateScopeForSubmission(st,node){
 const out=[],ix=st.ctx.ix,tol=D(st.c.config.tolerance.value),vtol=D(volumeToleranceOf(st.c.config));
 const qty=v=>v===null||v===undefined?'—':lydPlain(fixed(v,6));   // a volume in plain words (same separators, no unit)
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
  // D-98: a row far from its forecast is information only (amber flag, optional reason) — never a blocker here
  // the scope's own split (what this person fills in). D-119: the plan is made in volume — the one number check is
  // Σ volume = assigned volume within the volume tolerance (units); a value gap from the price mix never blocks.
  const unit={unit:cell.unit_code};
  if(b.remaining!==null&&absD(b.remaining)>vtol){
   const under=b.remaining>0n,dist=b.distributed??D('0'),av=assigned.volume;
   push(under?'SPLIT_SHORT':'SPLIT_OVER',cell,{amount:qty(absD(b.remaining)),split:qty(dist),target:qty(av),...unit},
    {code:'NOT_RECONCILED',kind:under?'SPLIT_SHORT':'SPLIT_OVER',direction:under?'UNDER':'OVER',amount:s6(absD(b.remaining)),pct:s6(av===null||av===0n?null:mul(div(absD(b.remaining),av),D('100'))),
     expected:s6(av),actual:s6(dist),difference:s6(sub(dist,av)),...unit,basis:'VOLUME'});
   continue;
  }
  // rule 3: canonical employee rows (people and planned hires), never stored subtotals — only once the levels
  // below in this cell are approved (otherwise CHILD_NOT_APPROVED already says what is missing)
  if(kids.some(k=>waiting.has(k.id)&&cellsOf(ix,k.id,st.cells).some(x=>x.id===cell.id)))continue;
  const leaves=leavesUnder(ix,node.id).filter(l=>{const m=st.ctx.members.get(l.workforce_member_id);return m&&m.company_id===cell.company_id&&m.segment_id===cell.segment_id;});
  // D-98: an empty target is not a blocker; it counts as 0 in the balance (submitFlags says so, nothing is written)
  const total=sum(leaves.map(l=>assignedOf(st,l.id,cell.id)?.volume??D('0')));
  const diff=assigned.volume===null?null:sub(total,assigned.volume);
  if(diff!==null&&absD(diff)>vtol)push(diff<0n?'PEOPLE_SHORT':'PEOPLE_OVER',cell,{amount:qty(absD(diff)),split:qty(total),target:qty(assigned.volume),...unit},
   {code:'EMPLOYEE_TOTAL_MISMATCH',kind:diff<0n?'PEOPLE_SHORT':'PEOPLE_OVER',direction:diff<0n?'UNDER':'OVER',amount:s6(absD(diff)),expected:s6(assigned.volume),actual:s6(total),difference:s6(diff),...unit,basis:'VOLUME'});
  // a planned hire with a positive target but no month to earn it (§21)
  for(const l of leaves){const m=st.ctx.members.get(l.workforce_member_id);if(m.kind!=='PLANNED'||m.status!=='PLANNED')continue;
   const v=assignedOf(st,l.id,cell.id)?.value??0n;if(v<=0n)continue;
   const em=effectiveMonths(String(m.expected_joining_date),m.probation_months??st.c.config.probationMonths,st.c.config.effectiveMonthsPolicy,st.c.planning_year,periodOf(st.c));
   if(em.months===0)push('HIRE_NO_MONTH',cell,{name:l.name},{node:l.id,name:l.name,actual:s6(v)});}
 }
 return out;
}

// D-98: people under `node` with no target row (hires with no eligible month excluded) — information only, they count as 0.
export function peopleWithoutTarget(st,node){
 return leavesUnder(st.ctx.ix,node.id).filter(l=>{const m=st.ctx.members.get(l.workforce_member_id),cell=m&&st.cells.find(x=>x.company_id===m.company_id&&x.segment_id===m.segment_id);
  return cell&&!assignedOf(st,l.id,cell.id)&&!hireWithoutMonth(st.c,m);}).map(l=>({node:l.id,name:l.name}));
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
