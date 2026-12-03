// Phase 3 — Top-down allocation (§16) and the six-column planning table (§13). The owner of a scope allocates its
// assigned target to its direct children, per company-channel cell. Every number is recomputed here; client
// totals are ignored. Manager plans are stored in `allocation`, never on top of forecasts (invariant 8).
import {hireWithoutMonth,validateScopeForSubmission} from './submission.mjs';
import {query,transaction,fail} from '../db.mjs';
import {D,fixed,sum,div,mul,absD,cmp,round} from '../engine/decimal.mjs';
import {resolveTriple,aggregate,variance,CalcError,planFromInput,planFromVolume,planWarnings} from '../engine/calc.mjs';
import {balance,proportional,absorbLeftover,scaleToTotal,spreadRest} from '../engine/reconcile.mjs';
import {children,leavesUnder,cellsOf,allocationAuthority,isScope,companyOf,ancestors,subtree,descendants} from '../engine/hierarchy.mjs';
import {planWarningOf,absorbLimitOf,absorbVolumeOf,volumeToleranceOf} from './config.mjs';
import {submitBlockers,submitFlags} from './approvals.mjs';
import {EDITABLE_SCOPE} from '../engine/workflow.mjs';
import {getCycle,loadTree,loadCells,employeeNames} from './store.mjs';
import {requireView,canAllocate,requireAllocate,visibleNodes,canActFor} from './access.mjs';
import {currentRun,runLines} from './forecasts.mjs';
import {cycleAudit} from './audit.mjs';
import {scopeRow,ensureScope,setScope,invalidateAbove} from './workflow.mjs';
import {loadSegments,statusOf,pullBack} from './segments.mjs';
import {SEGMENT_UP} from '../engine/workflow.mjs';
import {translate} from '../i18n/messages.mjs';

const s6=x=>fixed(x,6);
export const ALLOCATING_STATUSES=['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'];
export async function loadAllocations(db,c,version=c.current_version){
 const m=new Map();
 for(const r of (await db.query('SELECT *,value::text v,volume::text q,planned_asp::text a FROM allocation WHERE cycle_id=$1 AND plan_version=$2',[c.id,version])).rows)
  m.set(`${r.org_node_id}|${r.company_channel_id}`,{...r,value:D(r.v),volume:r.q===null?null:D(r.q),asp:r.a===null?null:D(r.a)});
 return m;
}
// Everything the table and the checks need, loaded once.
export async function loadState(db,c){
 const ctx=await loadTree(db,c.id),cells=(await loadCells(db)).filter(x=>x.active),alloc=await loadAllocations(db,c);
 const run=await currentRun(db,c),lines=run?await runLines(db,run.id):new Map();
 const scopes=new Map((await db.query('SELECT * FROM scope_state WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows.map(s=>[s.org_node_id,s]));
 const refRows=new Map((await db.query('SELECT company_channel_id,value::text v,asp::text a,volume::text q,frozen FROM reference_target WHERE cycle_id=$1 AND version=$2',[c.id,c.reference_version])).rows.map(r=>[r.company_channel_id,{value:r.v===null?null:D(r.v),asp:r.a?D(r.a):null,volume:r.q===null?null:D(r.q),frozen:r.frozen}]));
 const refs=new Map([...refRows].map(([k,r])=>[k,r.asp]));
 // D-101: rows with their own seasonality (12 percentages) in this plan version
 const season=new Map((await db.query('SELECT org_node_id,company_channel_id,pcts::text[] p FROM row_seasonality WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows.map(r=>[`${r.org_node_id}|${r.company_channel_id}`,r.p.map(x=>D(x))]));
 const gates=await gatesOf(db,c);   // VOLUME_PLAN Part 4: the channels whose director completed workforce planning
 return {c,ctx,cells,alloc,run,lines,scopes,refs,refRows,season,gates};
}
// VOLUME_PLAN Part 4 (D-124): B2B and B2C move independently. A channel splits as soon as ITS director's workforce
// gate passed (the cycle opens allocation with the first channel); the other channel waits for its own director only.
export const gatesOf=async(db,c)=>new Set((await db.query('SELECT org_node_id FROM workforce_gate WHERE cycle_id=$1',[c.id])).rows.map(r=>r.org_node_id));
export function directorOfNode(ix,nodeId){const n=ix.byId.get(nodeId);return !n?null:n.node_type==='DIRECTOR'?n:ancestors(ix,nodeId).find(a=>a.node_type==='DIRECTOR')||null;}
export function channelOpen(st,nodeId){const d=directorOfNode(st.ctx.ix,nodeId);return !d||!st.gates||st.gates.has(d.id);}
export const splitOpen=(st,nodeId)=>ALLOCATING_STATUSES.includes(st.c.status)&&channelOpen(st,nodeId);
export function requireChannelOpen(st,nodeId){
 if(channelOpen(st,nodeId))return;
 const d=directorOfNode(st.ctx.ix,nodeId);
 fail(`Splitting opens for this channel when ${d?.name||'its director'} has completed workforce planning.`,409,{code:'CHANNEL_WAITING',director:d?{id:d.id,name:d.name}:null});
}
const memberCell=(st,leaf)=>{const m=st.ctx.members.get(leaf.workforce_member_id);return m&&st.cells.find(x=>x.company_id===m.company_id&&x.segment_id===m.segment_id);};
const leavesIn=(st,nodeId,cellId)=>leavesUnder(st.ctx.ix,nodeId).filter(l=>memberCell(st,l)?.id===cellId);
// One of the five reference columns for a node in a cell: Σ over its employee rows (skip members without it).
export function column(st,nodeId,cell,field){
 const rows=leavesIn(st,nodeId,cell.id).map(l=>st.lines.get(l.workforce_member_id)).filter(Boolean);
 const pick=rows.map(r=>({value:r[field+'_value']===null?null:D(r[field+'_value']),aspValue:r[field+'_asp_basis']==null?null:D(r[field+'_asp_basis']),volume:r[field+'_volume']===null?null:D(r[field+'_volume']),unit:cell.unit_code})).filter(r=>r.value!==null);
 if(!pick.length)return {value:null,volume:null,asp:null,count:0};
 const a=aggregate(pick);return {value:a.value,volume:a.volume,asp:a.asp,count:pick.length,partial:pick.length<rows.length};
}
const FIELDS={actual2024:'actual_2024',actual2025:'actual_2025',ytd:'ytd',closed:'closed',forecast:'forecast'};
const triple=x=>x?{value:s6(x.value),volume:s6(x.volume),asp:s6(x.asp)}:{value:null,volume:null,asp:null};
// D-111: ASP 2027 of a person row (EMPLOYEE_ASSIGNMENT) from its top-down forecast line; null otherwise.
export function personAsp(st,k){
 if(k.node_type!=='EMPLOYEE_ASSIGNMENT')return null;
 const l=st.lines.get(k.workforce_member_id);return l?.category==='T'&&l.forecast_asp!==null&&l.forecast_asp!==undefined&&D(l.forecast_asp)>0n?D(l.forecast_asp):null;
}
// D-119: the ASP 2027 a row's volume is priced at (its value = volume × this): a person at their own ASP 2027 (a
// planned hire: the cell's ASP 2026 × uplift, both on the top-down line); a team / manager / senior manager row at
// the weighted ASP of its people (Σ prognosis value ÷ Σ prognosis volume, never an average of ASPs). null when the
// forecast has no top-down line for it (the caller falls back to the parent's ASP).
export function rowAsp(st,k,cell){
 const p=personAsp(st,k);if(p||k.node_type==='EMPLOYEE_ASSIGNMENT')return p;
 const ls=leavesIn(st,k.id,cell.id).map(l=>st.lines.get(l.workforce_member_id)).filter(l=>l?.category==='T');
 const v=sum(ls.filter(l=>l.forecast_volume!==null&&l.forecast_value!==null).map(l=>D(l.forecast_value))),q=sum(ls.filter(l=>l.forecast_volume!==null&&l.forecast_value!==null).map(l=>D(l.forecast_volume)));
 if(q!==null&&q>0n)return div(v,q);
 const h=ls.find(l=>l.forecast_asp!==null&&l.forecast_asp!==undefined&&D(l.forecast_asp)>0n);   // only planned hires: the cell's ASP 2027
 return h?D(h.forecast_asp):null;
}
// The ASP a child row of `node` is planned at in a cell: its own ASP 2027, else the parent's (assigned) ASP, else the
// cell's reference ASP.
export const childAsp=(st,node,k,cell)=>rowAsp(st,k,cell)??assignedOf(st,node.id,cell.id)?.asp??st.refs.get(cell.id)??null;
export const assignedOf=(st,nodeId,cellId)=>st.alloc.get(`${nodeId}|${cellId}`)||null;
// The plan a node carries in a cell: its own allocation, else (for a node whose children were allocated but the
// node itself has none — never in a valid tree) the Σ of its children.
export function scopeBalance(st,node,cell){
 const kids=children(st.ctx.ix,node.id).filter(k=>cellsOf(st.ctx.ix,k.id,st.cells).some(x=>x.id===cell.id)||(k.node_type==='EMPLOYEE_ASSIGNMENT'&&memberCell(st,k)?.id===cell.id));
 const a=assignedOf(st,node.id,cell.id);
 // D-119: the plan is made in volume — the bar and the one blocking check are in volume units, value is information
 const b=balance({assigned:a&&{value:a.value,volume:a.volume},children:kids.map(k=>{const x=assignedOf(st,k.id,cell.id);return {value:x?.value??null,volume:x?.volume??null,unit:cell.unit_code};}),
  referenceAsp:st.refs.get(cell.id)??null,tolerance:st.c.config.tolerance.value,volumeTolerance:volumeToleranceOf(st.c.config),basis:'VOLUME'});
 return {cell,kids,assigned:a,b};
}
const worthView=w=>w?{assigned:s6(w.assigned),distributed:s6(w.distributed),gap:s6(w.gap),gapPct:s6(w.gapPct)}:null;
export {worthView};
const balanceView=x=>({cell:x.cell.id,basis:x.b.basis||'VALUE',assigned:s6(x.b.assigned),distributed:s6(x.b.distributed),remaining:s6(x.b.remaining),completion:s6(x.b.completion),status:x.b.status,ok:x.b.ok,worth:worthView(x.b.worth),
 referenceAsp:s6(x.b.referenceAsp),plannedAsp:s6(x.b.plannedAsp),assignedAsp:s6(x.assigned?.asp??null),unit:x.cell.unit_code,
 volume:x.b.volume&&{assigned:s6(x.b.volume.assigned),distributed:s6(x.b.volume.distributed),remaining:s6(x.b.volume.remaining),ok:x.b.volume.ok},volumeFlag:x.b.volumeFlag});
// D-75 / D-119: a rounding leftover (|remaining| ≤ the cycle's volume absorb limit, default 1 unit) is put on the
// largest row of the cell, so the volume split is exact; that row's value follows (volume × its ASP). Returns what
// moved (audited by the caller) or null.
export async function absorbInCell(db,c,st,node,cell){
 const {kids,b}=scopeBalance(st,node,cell);
 // SPLIT_FIXES Part 3 (D-137): within the volume tolerance the leftover is never left for the user — it goes on the largest row
 const lim=[absorbVolumeOf(c.config),volumeToleranceOf(c.config)].map(D).reduce((a,x)=>x>a?x:a),vols=kids.map(k=>assignedOf(st,k.id,cell.id)?.volume??null),hit=absorbLeftover(b.remaining,vols,fixed(lim,6));
 if(!hit)return null;
 const k=kids[hit.index],old=assignedOf(st,k.id,cell.id),volume=old.volume+hit.amount,value=old.asp?round(mul(volume,old.asp),c.config.moneyDecimals):old.value;
 await db.query('UPDATE allocation SET value=$5,volume=$6,updated_at=now(),row_version=row_version+1 WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3 AND company_channel_id=$4',[c.id,c.current_version,k.id,cell.id,s6(value),s6(volume)]);
 st.alloc.set(`${k.id}|${cell.id}`,{...old,value,volume});
 return {child:k.id,name:k.name,cell:cell.id,amount:s6(hit.amount),before:s6(old.volume),after:s6(volume),value:s6(value),node:k};
}
// D-72: a difference from the forecast or history never blocks; comments are optional and rows far from the
// forecast are flagged (planWarnings, D-71). The only hard rule is that each scope reconciles to its target.
// Who splits a level, and whether the actor may act for it while its manager / Team Leader slot is empty (D-73).
function slotOf(st,actor,node,names){
 if(node.node_type==='EMPLOYEE_ASSIGNMENT'||!isScope(st.ctx.ix,node))return {};
 const a=allocationAuthority(st.ctx.ix,node.id),open=st.ctx.acting?.get(node.id)||null;
 const actingAs=a?.delegated?(st.ctx.ix.byId.get(a.nodeId)?.node_type==='DIRECTOR'?'MANAGER':'TEAM_LEADER'):null;
 return {slot:a?.delegated?{empty:true,actingAs,canAct:canActFor(actor,st.ctx,node.id)&&splitOpen(st,node.id),
   acting:open?{employee:open.employee_key,name:names.get(open.employee_key)||null,since:open.started_at,mine:canActFor(actor,st.ctx,node.id)&&open.employee_key===a.employeeKey}:null,
   submittedWith:st.ctx.ix.byId.get(a.nodeId)?.name??null,by:st.ctx.ix.byId.get(a.nodeId)?.node_type??null}
  :{empty:false,holder:a?names.get(a.employeeKey)||null:null}};
}
function rowView(st,actor,node,cell,{names}){
 const cols=Object.fromEntries(Object.entries(FIELDS).map(([k,f])=>[k,column(st,node.id,cell,f)]));
 const plan=assignedOf(st,node.id,cell.id),scope=st.scopes.get(node.id),leaf=node.node_type==='EMPLOYEE_ASSIGNMENT';
 const m=leaf?st.ctx.members.get(node.workforce_member_id):null,line=leaf?st.lines.get(node.workforce_member_id):null;
 const vf=variance(plan?.value??null,cols.forecast.value),vc=variance(plan?.value??null,cols.closed.value);
 const auth=isScope(st.ctx.ix,node)?allocationAuthority(st.ctx.ix,node.id):null;
 // a child scope's own split (e.g. a team's people), and amber warnings on the saved plan (D-71)
 const own=!leaf&&isScope(st.ctx.ix,node)?scopeBalance(st,node,cell):null;
 const warn=planWarnings({value:plan?.value??null,forecast:cols.forecast.value,closed:cols.closed.value},planWarningOf(st.c.config)).map(w=>({code:w.code,pct:s6(w.pct??null),basis:w.basis,base:s6(w.base??null)}));
 return {id:node.id,type:node.node_type,name:node.name,companyId:companyOf(st.ctx.ix,node.id),hasChildren:children(st.ctx.ix,node.id).length>0,
  isScope:!leaf&&isScope(st.ctx.ix,node),people:leaf?null:leavesUnder(st.ctx.ix,node.id).length,warnings:warn,
  childBalance:own?{status:own.b.status,assigned:s6(own.b.assigned),distributed:s6(own.b.distributed),remaining:s6(own.b.remaining)}:null,
  scopeStatus:scope?.status??null,owner:auth?{employee:auth.employeeKey,name:names.get(auth.employeeKey)||null,delegated:auth.delegated}:null,
  teamLeader:node.node_type==='TEAM'?(node.responsible_employee_key?names.get(node.responsible_employee_key)||String(node.responsible_employee_key):null):undefined,
  columns:Object.fromEntries(Object.entries(cols).map(([k,v])=>[k,{...triple(v),partial:!!v.partial}])),
  plan:plan?{value:s6(plan.value),volume:s6(plan.volume),asp:s6(plan.asp),mode:plan.input_mode,justification:plan.justification,version:plan.row_version}:null,
  variance:{vsForecast:s6(vf.abs),vsForecastPct:s6(vf.pct),growthVsClosedPct:s6(vc.pct)},
  ...slotOf(st,actor,node,names),
  member:m?{id:m.id,kind:m.kind,grade:m.grade,category:line?.category??null,employmentStart:m.employment_start?String(m.employment_start):null,
   joining:m.expected_joining_date?String(m.expected_joining_date):null,targetStart:line?.explanation?.targetStart??null,effectiveMonths:line?.explanation?.effectiveMonths??(m.kind==='EXISTING'?12:null),warnings:line?.warnings||[]}:null};
}
// D-76: top-down progress of a scope — 1. its own split submitted, 2. the levels below split to their people.
function stepsOf(st,node){
 const DONE=['SUBMITTED','UNDER_REVIEW','APPROVED','LOCKED'],own=st.scopes.get(node.id)?.status??'NOT_STARTED';
 const below=descendants(st.ctx.ix,node.id).filter(n=>isScope(st.ctx.ix,n)&&children(st.ctx.ix,n.id).some(k=>k.node_type==='EMPLOYEE_ASSIGNMENT'));   // the levels that split to people
 return {own:{status:own,done:DONE.includes(own)},below:{total:below.length,done:below.filter(n=>DONE.includes(st.scopes.get(n.id)?.status)).length,childType:below[0]?.node_type??null}};
}
// The planning table for one scope node and one cell: the node's row, its direct children's rows, the Balance Bar.
export async function scopeTable(actor,id,nodeId,{cell:cellId}={}){
 const c=await getCycle({query},id),st=await loadState({query},c);
 return tableFrom(actor,st,nodeId,{cell:cellId,names:await employeeNames({query})});
}
// The same table from a loaded state (the Split Target page and its Excel export build several from one load).
export async function tableFrom(actor,st,nodeId,{cell:cellId,names}={}){
 const c=st.c;
 requireView(actor,st.ctx,nodeId);
 const node=st.ctx.ix.byId.get(nodeId);
 const cells=node.node_type==='EMPLOYEE_ASSIGNMENT'?[memberCell(st,node)].filter(Boolean):cellsOf(st.ctx.ix,node.id,st.cells);
 const cell=cells.find(x=>x.id===cellId)||cells[0];if(!cell)fail('This node has no company-channel.',404);
 const visible=new Set(visibleNodes(actor,st.ctx).map(n=>n.id));
 const bal=isScope(st.ctx.ix,node)?scopeBalance(st,node,cell):null;
 const scope=st.scopes.get(node.id),editable=canAllocate(actor,st.ctx,node.id)&&splitOpen(st,node.id)&&(!scope||EDITABLE_SCOPE.includes(scope.status));
 const path=ancestors(st.ctx.ix,node.id).filter(a=>visible.has(a.id)).reverse().map(a=>({id:a.id,name:a.name,type:a.node_type}));
 const rows=(bal?bal.kids:[]).filter(k=>visible.has(k.id)).map(k=>rowView(st,actor,k,cell,{names}));
 const DONE=['SUBMITTED','UNDER_REVIEW','APPROVED','LOCKED'],scopes=rows.filter(r=>r.isScope);
 const scopeAsp=bal?(assignedOf(st,node.id,cell.id)?.asp??st.refs.get(cell.id)??null):null;
 return {cycle:{id:c.id,name:c.name,year:c.planning_year,status:c.status,planVersion:c.current_version,referenceVersion:c.reference_version,period:{from:Number(String(c.forecast_start_date).slice(5,7)),to:Number(String(c.forecast_end_date).slice(5,7))},currency:c.config.currency,moneyDecimals:c.config.moneyDecimals,volumeDecimals:c.config.volumeDecimals,effectiveCutoff:c.effective_data_cutoff_date?String(c.effective_data_cutoff_date):null,provisional:!!c.provisional_accepted_at||(c.effective_data_cutoff_date&&String(c.effective_data_cutoff_date)<String(c.historical_cutoff_date)),varianceJustificationPct:c.config.varianceJustificationPct,tolerance:c.config.tolerance},
  cells:cells.map(x=>({id:x.id,company:x.company_code,channel:x.segment_code,unit:x.unit_code})),cell:cell.id,
  node:rowView(st,actor,node,cell,{names}),parent:node.parent_id&&visible.has(node.parent_id)?{id:node.parent_id,name:st.ctx.ix.byId.get(node.parent_id).name}:null,
  scope:scope?{status:scope.status,version:scope.row_version,submittedAt:scope.submitted_at}:null,editable,
  balance:bal?balanceView(bal):null,balances:isScope(st.ctx.ix,node)?cells.map(x=>balanceView(scopeBalance(st,node,x))):[],
  rows,path,summary:{children:rows.length,scopes:scopes.length,submitted:scopes.filter(r=>DONE.includes(r.scopeStatus)).length,childType:rows[0]?.type??null},
  scopeAsp:s6(scopeAsp),planWarning:planWarningOf(c.config),
  noTarget:bal&&bal.b.assigned===null?{parent:path.at(-1)||null}:null,
  submit:isScope(st.ctx.ix,node)?{blockers:submitBlockers(st,actor,node),flags:submitFlags(st,node)}:null,
  steps:isScope(st.ctx.ix,node)?stepsOf(st,node):null,
  // D-88: "Submit" (to my team) applies when someone below splits their own part; when it was last sent
  send:isScope(st.ctx.ix,node)&&children(st.ctx.ix,node.id).some(k=>isScope(st.ctx.ix,k)&&k.responsible_employee_key)?{sentAt:await lastSent({query},c,node.id)}:null};
}
// Save the owner's allocation to direct children in one cell (drafts may be unbalanced, §16).
// rows: [{child, value|null (null clears), asp?, volume?, justification?}]
export async function saveAllocations(actor,id,nodeId,{cell:cellId,rows=[],version}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),st=await loadState(db,c);
  return saveInCell(db,actor,c,st,nodeId,{cell:cellId,rows,version});
 });
}
// The save of one scope's split in one cell, inside the caller's transaction and loaded state (the Split screen saves
// several cells of a view at once, split-view.mjs). `version` = the scope version the screen showed; `check:false`
// skips that check for a second cell of the same scope in the same request (its version moved with the first).
// D-112: `segmentOk` = the caller already asked "this segment is with the Admin / an executive, change it anyway?"
// (sendView's warning); without it a change in a segment that is up is refused (SEGMENT_UP) and nothing is kept.
export async function saveInCell(db,actor,c,st,nodeId,{cell:cellId,rows=[],version,check=true,segmentOk=false}={}){
 {
  requireAllocate(actor,st.ctx,nodeId);
  if(!ALLOCATING_STATUSES.includes(c.status))fail(c.status==='WORKFORCE_PLANNING'?'Allocation opens when the director of this channel has completed workforce planning.':'Allocation is closed at this stage.',409);
  requireChannelOpen(st,nodeId);
  const node=st.ctx.ix.byId.get(nodeId);
  const scope=await ensureScope(db,c,node);
  if(check&&String(scope.row_version)!==String(version))fail('Someone changed this scope since you opened it. Reload to see the latest numbers.',409,{currentVersion:scope.row_version,code:'STALE_SCOPE'});
  if(!EDITABLE_SCOPE.includes(scope.status))fail('This scope is submitted or approved and is locked until it is returned.',409);
  const cell=cellsOf(st.ctx.ix,node.id,st.cells).find(x=>x.id===cellId);if(!cell)fail('This company-channel is not part of the scope.');
  const seg=statusOf(await loadSegments(db,c),c,cell.id);
  if(seg==='FINALIZED')fail(translate('en','seg.err.finalized'),409,{code:'SEGMENT_FINALIZED',cell:cell.id});
  const kids=new Map(children(st.ctx.ix,node.id).map(k=>[k.id,k]));
  const before=[],after=[],changedChildren=[];
  for(const r of rows){
   const k=kids.get(r.child);if(!k)fail('You can only allocate to your direct subordinates.',403);
   const kCells=k.node_type==='EMPLOYEE_ASSIGNMENT'?[memberCell(st,k)?.id]:cellsOf(st.ctx.ix,k.id,st.cells).map(x=>x.id);
   if(!kCells.includes(cell.id))fail(`${k.name} is not in this company-channel.`);
   const old=assignedOf(st,k.id,cell.id);before.push(old&&{child:k.id,value:s6(old.value),volume:s6(old.volume),asp:s6(old.asp)});
   const blank=x=>x===undefined||x===null||x==='';
   if(blank(r.volume)&&blank(r.value)){if(old){await db.query('DELETE FROM allocation WHERE id=$1',[old.id]);st.alloc.delete(`${k.id}|${cell.id}`);changedChildren.push(k);}after.push({child:k.id,volume:null});continue;}
   // D-119: the plan is made in VOLUME. The row's volume (volume precision) is priced at the row's ASP 2027 — a person
   // at their own, a team / manager row at the weighted ASP of its people, else the parent's ASP: Value = Volume × ASP
   // at the money precision. A value sent instead (older screens, imports) is turned into volume at that ASP first.
   const asp=childAsp(st,node,k,cell);
   let t;try{t=planFromVolume({volume:r.volume,value:r.value,asp:r.asp},asp,{moneyDecimals:c.config.moneyDecimals,volumeDecimals:c.config.volumeDecimals});}catch(e){if(e instanceof CalcError)fail(`${k.name}: ${e.message}`);throw e;}
   const just=String(r.justification||'').trim()||null;
   const same=old&&old.value===t.value&&old.volume===t.volume&&old.asp===t.asp&&(old.justification||null)===just;
   if(same){after.push(before.at(-1));continue;}
   await db.query(`INSERT INTO allocation(cycle_id,plan_version,org_node_id,company_channel_id,source,value,volume,planned_asp,unit_code,input_mode,justification,updated_by) VALUES($1,$2,$3,$4,'ALLOCATION',$5,$6,$7,$8,'VOLUME',$9,$10)
    ON CONFLICT(cycle_id,plan_version,org_node_id,company_channel_id) DO UPDATE SET value=excluded.value,volume=excluded.volume,planned_asp=excluded.planned_asp,input_mode=excluded.input_mode,justification=excluded.justification,updated_by=excluded.updated_by,updated_at=now(),row_version=allocation.row_version+1`,
    [c.id,c.current_version,k.id,cell.id,s6(t.value),s6(t.volume),s6(t.asp),cell.unit_code,just,actor.id]);
   st.alloc.set(`${k.id}|${cell.id}`,{...(old||{}),value:t.value,volume:t.volume,asp:t.asp,justification:just});
   after.push({child:k.id,volume:s6(t.volume),value:s6(t.value),asp:s6(t.asp),mode:'VOLUME',typed:t.typed,justification:just});
   if(!old||old.value!==t.value||old.volume!==t.volume)changedChildren.push(k);
  }
  // D-83: a planned hire with no eligible month gets 0 automatically (whatever was typed for it)
  const zeroed=[];
  for(const k of kids.values()){
   if(k.node_type!=='EMPLOYEE_ASSIGNMENT'||memberCell(st,k)?.id!==cell.id||!hireWithoutMonth(c,st.ctx.members.get(k.workforce_member_id)))continue;
   const old=assignedOf(st,k.id,cell.id);if(old&&old.value===0n&&old.volume===0n)continue;
   await db.query(`INSERT INTO allocation(cycle_id,plan_version,org_node_id,company_channel_id,source,value,volume,planned_asp,unit_code,input_mode,justification,updated_by) VALUES($1,$2,$3,$4,'ALLOCATION',0,0,$5,$6,'VALUE',NULL,$7)
    ON CONFLICT(cycle_id,plan_version,org_node_id,company_channel_id) DO UPDATE SET value=0,volume=0,input_mode='VALUE',updated_by=excluded.updated_by,updated_at=now(),row_version=allocation.row_version+1`,[c.id,c.current_version,k.id,cell.id,s6(childAsp(st,node,k,cell)),cell.unit_code,actor.id]);
   st.alloc.set(`${k.id}|${cell.id}`,{...(old||{}),value:0n,volume:0n,asp:childAsp(st,node,k,cell)});
   const i=after.findIndex(x=>x?.child===k.id);if(i>=0)after.splice(i,1);
   after.push({child:k.id,value:'0.000000',auto:'NO_ELIGIBLE_MONTH'});zeroed.push({child:k.id,name:k.name});if(old&&!changedChildren.includes(k))changedChildren.push(k);
  }
  const absorbed=await absorbInCell(db,c,st,node,cell);
  if(absorbed){after.push({child:absorbed.child,volume:absorbed.after,value:absorbed.value,absorbed:absorbed.amount});if(!changedChildren.includes(absorbed.node))changedChildren.push(absorbed.node);}
  // D-112: a changed number in a segment that is already up takes it back from the approvers (asked first)
  if(changedChildren.length&&SEGMENT_UP.includes(seg)){
   if(!segmentOk)fail(translate('en','seg.warn.up',{cell:`${cell.company_code} ${cell.segment_code}`,stage:translate('en','seg.stage.'+seg)}),409,{code:'SEGMENT_UP',segments:[{cell:cell.id,company:cell.company_code,channel:cell.segment_code,status:seg}]});
   await pullBack(db,actor,c,[cell.id],{reason:`Changed below by ${actor.role}: ${node.name}`});
  }
  // A changed assigned target is material for the child's own scope: its approvals are invalidated (D-14). The
  // levels above keep their own split (D-76); consolidated approvals never survive.
  for(const k of changedChildren)if(isScope(st.ctx.ix,k)){
   const s=await ensureScope(db,c,k);
   if(['SUBMITTED','UNDER_REVIEW','APPROVED'].includes(s.status))await invalidateAbove(db,actor,c,st.ctx.ix,k.id,{reason:`Assigned target of ${k.name} changed`,includeSelf:true,upward:false});
  }
  // In progress, or ready for submission when every cell of the scope balances.
  const ready=cellsOf(st.ctx.ix,node.id,st.cells).every(x=>scopeBalance(st,node,x).b.ok);
  const target=ready?'READY_FOR_SUBMISSION':'IN_PROGRESS';
  const now=await scopeRow(db,c,node.id);
  if(now.status!==target)await setScope(db,actor,c,node.id,target,{comment:'Allocation saved'});
  await db.query('UPDATE scope_state SET row_version=row_version+1,updated_at=now() WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3',[c.id,c.current_version,node.id]);
  await cycleAudit(db,actor,{action:'ALLOCATION_SAVED',entityType:'org_node',entityId:node.id,cycleId:c.id,version:c.current_version,before,after,scope:{node:node.id,cell:cell.id}});
  const fresh=await scopeRow(db,c,node.id);
  return {ok:true,status:fresh.status,version:fresh.row_version,balance:balanceView(scopeBalance(st,node,cell)),absorbed:absorbed&&{child:absorbed.child,name:absorbed.name,amount:absorbed.amount},zeroed,changed:changedChildren.map(k=>k.id),before,after};
 }
}
// "Act as" for one level whose manager / Team Leader slot is empty (D-73): start or stop, audited. It lets the
// nearest responsible superior split that level in this cycle only; roles and approvals are unchanged (the level is
// approved with the superior's own submission, D-43).
export async function setActing(actor,id,nodeId,{action}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),ctx=await loadTree(db,c.id);
  requireView(actor,ctx,nodeId);
  const n=ctx.ix.byId.get(nodeId);if(!isScope(ctx.ix,n))fail('This level has nobody to split a target for.',404);
  if(action==='start')requireChannelOpen({ctx,gates:await gatesOf(db,c)},nodeId);
  const a=allocationAuthority(ctx.ix,nodeId);
  if(!a?.delegated)fail('This level has its own Senior Manager or Manager; nobody acts for it.',409);
  if(!canActFor(actor,ctx,nodeId))fail('Only the nearest responsible Director or Senior Manager can act for this level.',403);
  const open=(await db.query('SELECT * FROM acting_assignment WHERE cycle_id=$1 AND org_node_id=$2 AND ended_at IS NULL FOR UPDATE',[c.id,nodeId])).rows[0];
  const actingAs=ctx.ix.byId.get(a.nodeId).node_type==='DIRECTOR'?'MANAGER':'TEAM_LEADER',scope={node:nodeId,actingFor:a.nodeId};
  if(action==='start'){
   if(!ALLOCATING_STATUSES.includes(c.status))fail('You can act for a level while targets are being allocated.',409);
   if(open)return {ok:true,acting:true};
   await db.query('INSERT INTO acting_assignment(cycle_id,org_node_id,employee_key,acting_as,started_by) VALUES($1,$2,$3,$4,$5)',[c.id,nodeId,a.employeeKey,actingAs,actor.id]);
   await cycleAudit(db,actor,{action:'ACTING_STARTED',entityType:'org_node',entityId:nodeId,cycleId:c.id,version:c.current_version,after:{actingAs,employee:a.employeeKey,level:n.name},scope});
   return {ok:true,acting:true};
  }
  if(action==='stop'){
   if(!open)fail('You are not acting for this level.',409);
   await db.query("UPDATE acting_assignment SET ended_at=now(),ended_by=$2,ended_reason='STOPPED' WHERE id=$1",[open.id,actor.id]);
   await cycleAudit(db,actor,{action:'ACTING_ENDED',entityType:'org_node',entityId:nodeId,cycleId:c.id,version:c.current_version,before:{actingAs:open.acting_as,employee:open.employee_key,since:open.started_at},after:{reason:'STOPPED'},scope});
   return {ok:true,acting:false};
  }
  fail('Choose start or stop.');
 });
}
// Allocated rows at or below a node whose plan is far from its forecast (else Closed) — shown to approvers so they
// can ask (D-72); never blocking.
export function flaggedRows(st,nodeId,onlyCell=null){
 const th=planWarningOf(st.c.config),out=[];
 for(const n of subtree(st.ctx.ix,nodeId))for(const cell of onlyCell?[onlyCell]:st.cells){
  const a=assignedOf(st,n.id,cell.id);if(!a)continue;
  const w=planWarnings({value:a.value,forecast:column(st,n.id,cell,'forecast').value,closed:column(st,n.id,cell,'closed').value},th).find(x=>x.code!=='VOLUME_LOOKS_LIKE_VALUE');
  if(w)out.push({node:n.id,name:n.name,type:n.node_type,company:cell.company_code,channel:cell.segment_code,plan:s6(a.value),code:w.code,pct:s6(w.pct),basis:w.basis,base:s6(w.base)});
 }
 return out;
}
// VOLUME_PLAN Part 7 (D-128): "Fill for me" works on volume, exactly four options — ACCEPT_PROGNOSIS (each row's
// prognosis volume 2027, scaled so the rows add up to the assigned volume; exactly the prognosis when the assigned
// volume is the Σ of them), MANUAL (the screen clears the numbers), HISTORY (in proportion to Closed volume) and EQUAL.
// The rounding residual goes to the largest row. CLEAR / RESET stay for the older planning table.
export const ASSIST=['ACCEPT_PROGNOSIS','HISTORY','EQUAL','CLEAR','RESET','REST_EQUAL'];
// Assist actions (§16): a PREVIEW of proposed child VOLUMES for one cell (D-119: the plan is made in volume), each
// with what it is worth at the row's ASP 2027. Nothing is saved; the owner confirms by saving. Proportional splits
// sum exactly to the assigned volume (largest remainder at the volume precision).
export async function assist(actor,id,nodeId,{cell:cellId,method,rows:draft=null}={}){
 const c=await getCycle({query},id),st=await loadState({query},c);
 requireAllocate(actor,st.ctx,nodeId);
 if(!ASSIST.includes(method))fail('Choose an assist action.');
 const node=st.ctx.ix.byId.get(nodeId),cell=cellsOf(st.ctx.ix,node.id,st.cells).find(x=>x.id===cellId);if(!cell)fail('This company-channel is not part of the scope.');
 const {kids,assigned}=scopeBalance(st,node,cell),dp=c.config.volumeDecimals,notes=[];
 const fc=kids.map(k=>{const x=column(st,k.id,cell,'forecast').volume;return x===null?null:round(x,dp);}),hist=kids.map(k=>column(st,k.id,cell,'closed').volume);
 let vols;
 // SPLIT_FIXES Part 4 (D-137): "Split the rest equally" works on the screen's current figures (the draft sent along),
 // spreads what is left or over equally over every row of the segment and returns the exactly balanced result
 if(method==='REST_EQUAL'){
  if(!assigned||assigned.volume===null)fail('This scope has no assigned target in this company-channel yet.');
  const typed=new Map((Array.isArray(draft)?draft:[]).map(r=>[r.child,r.volume===null||r.volume===undefined||r.volume===''?null:D(String(r.volume))]));
  const now=kids.map(k=>typed.has(k.id)?typed.get(k.id):assignedOf(st,k.id,cell.id)?.volume??null);
  const rem=assigned.volume-sum(now.map(x=>x??0n)),r=spreadRest(rem,now,dp);
  if(!r)fail(rem===0n?'This segment is already balanced.':'There is more over than the rows hold.',409,{code:rem===0n?'ALREADY_BALANCED':'OVER_TOO_LARGE'});
  vols=r.values;if(r.capped.length)notes.push('REST_CAPPED');
  const worthR=(k,q)=>{const a=childAsp(st,node,k,cell);return q===null||a===null?null:round(mul(q,a),c.config.moneyDecimals);};
  return {method,cell:cell.id,basis:'VOLUME',notes,remaining:s6(rem),capped:r.capped.map(i=>({child:kids[i].id,name:kids[i].name})),
   rows:kids.map((k,i)=>({child:k.id,name:k.name,volume:s6(vols[i]),value:s6(worthR(k,vols[i])),current:s6(now[i])}))};
 }
 if(method==='CLEAR')vols=kids.map(()=>D('0'));
 else if(method==='RESET')vols=kids.map(k=>assignedOf(st,k.id,cell.id)?.volume??null);
 else{
  if(!assigned||assigned.volume===null)fail('This scope has no assigned target in this company-channel yet.');
  if(method==='ACCEPT_PROGNOSIS'&&fc.some(x=>x===null))notes.push('NO_FORECAST_FOR_SOME');
  // the assigned volume is exactly the Σ of the rows' prognosis volumes (Admin "Use prognosis"): each row gets its own
  if(method==='ACCEPT_PROGNOSIS'&&fc.every(x=>x!==null)&&sum(fc)===round(assigned.volume,dp))vols=fc;
  else{const w=method==='EQUAL'?kids.map(()=>D('1')):method==='ACCEPT_PROGNOSIS'?fc:hist;
   const p=scaleToTotal(assigned.volume,w,dp);vols=p.values;if(p.equal&&method!=='EQUAL')notes.push('NO_BASIS_EQUAL_SPLIT');}
 }
 const worth=(k,q)=>{const a=childAsp(st,node,k,cell);return q===null||a===null?null:round(mul(q,a),c.config.moneyDecimals);};
 return {method,cell:cell.id,basis:'VOLUME',notes,rows:kids.map((k,i)=>({child:k.id,name:k.name,volume:s6(vols[i]),value:s6(worth(k,vols[i])),current:s6(assignedOf(st,k.id,cell.id)?.volume??null)}))};
}
// The scopes the actor works in: the ones they allocate (incl. TL-less teams they cover), and for read-only roles
// the top of what they can see.
export async function myScopes(actor,id){
 const c=await getCycle({query},id),st=await loadState({query},c),vis=visibleNodes(actor,st.ctx),ids=new Set(vis.map(n=>n.id));
 const mine=vis.filter(n=>isScope(st.ctx.ix,n)&&canAllocate(actor,st.ctx,n.id));
 const tops=vis.filter(n=>!ids.has(n.parent_id));
 const list=[...new Map([...mine,...tops].map(n=>[n.id,n])).values()];
 // D-90: splitDone = the shared check finds nothing left to split in my own scope (drives the stepper's Submit step)
 const SPLIT=['NOT_RECONCILED','NO_ASSIGNED_TARGET','TARGET_NOT_PUBLISHED'];
 return list.map(n=>({id:n.id,name:n.name,type:n.node_type,companyId:n.company_id,channelId:n.segment_id,status:st.scopes.get(n.id)?.status??null,allocates:mine.includes(n),
  splitDone:mine.includes(n)?!validateScopeForSubmission(st,n).some(p=>SPLIT.includes(p.code)):null}));
}

// UX slice 4 (D-88): "Submit" (to my team) — once every company-channel of this scope is split exactly, tell the people
// below who split their own part that their target is ready. Targets are visible to them as soon as they are saved
// (top-down, D-76); this is the explicit hand-over: audited, emailed through the outbox, shown as "Sent on …".
export async function sendToTeam(actor,id,nodeId){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),st=await loadState(db,c);
  requireAllocate(actor,st.ctx,nodeId);
  if(!ALLOCATING_STATUSES.includes(c.status))fail('Targets are sent while they are being split.',409);
  requireChannelOpen(st,nodeId);
  const node=st.ctx.ix.byId.get(nodeId),scope=st.scopes.get(nodeId);
  if(scope&&!EDITABLE_SCOPE.includes(scope.status))fail('This plan is already sent up for approval.',409);
  const problems=cellsOf(st.ctx.ix,node.id,st.cells).map(cell=>scopeBalance(st,node,cell)).filter(x=>!x.b.ok)
   .map(x=>({code:'NOT_RECONCILED',cell:x.cell.id,company:x.cell.company_code,channel:x.cell.segment_code,assigned:s6(x.b.assigned),distributed:s6(x.b.distributed),remaining:s6(x.b.remaining)}));
  if(problems.length)fail('Split your whole target before you submit it to your team.',422,{code:'NOT_BALANCED',problems});
  const below=children(st.ctx.ix,node.id).filter(k=>isScope(st.ctx.ix,k)&&k.responsible_employee_key);
  if(!below.length)fail('Nobody below you splits their own part: send your plan for approval instead.',409,{code:'NOBODY_BELOW'});
  const ROLE={MANAGER:'Sales Manager',TEAM:'Team Leader'},to=[];
  for(const k of below)for(const r of (await db.query('SELECT DISTINCT u.id FROM role_assignment r JOIN app_user u ON u.id=r.user_id WHERE r.active AND u.active AND r.employee_key=$1 AND r.role=$2',[k.responsible_employee_key,ROLE[k.node_type]])).rows)to.push({user:r.id,node:k});
  const event=await cycleAudit(db,actor,{action:'TARGETS_SENT',entityType:'org_node',entityId:node.id,cycleId:c.id,version:c.current_version,
   after:{to:below.map(k=>({node:k.id,name:k.name})),recipients:to.length},scope:{node:node.id}});
  for(const x of to)await db.query('INSERT INTO notification_outbox(event_id,recipient_user_id,template,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
   [event,x.user,'targets-sent',JSON.stringify({title:`Your target for ${x.node.name} (${c.name}) is ready. Open STAP to split it.`,planId:c.id,planCode:c.name,state:'TARGET_READY'})]);
  return {ok:true,sentTo:below.map(k=>k.name),recipients:to.length};
 });
}
export const lastSent=async(db,c,nodeId)=>(await db.query("SELECT max(created_at) at FROM audit_event WHERE cycle_id=$1 AND action='TARGETS_SENT' AND entity_id=$2",[c.id,nodeId])).rows[0]?.at??null;
