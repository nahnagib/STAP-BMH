// Split my target (split-redesign, D-100): ONE table per level. The rows are my direct reports, one row per person
// (or per team without an owner), with one Target Value per company-channel cell I own — never one row per company
// for the same person. Clicking a name opens that level read-only below my own (drill-down); the server checks the
// subtree on every request (requireView). Every figure here comes from the backend engines; the page only previews.
// Saving goes through the same allocation core as before (allocation.mjs saveInCell), one scope per cell.
import {query,transaction,fail} from '../db.mjs';
import {D,fixed,sum,div} from '../engine/decimal.mjs';
import {aggregate,variance,planWarnings} from '../engine/calc.mjs';
import {distribute} from '../engine/monthly-distribution.mjs';
import {children,cellsOf,ancestors,allocationAuthority,isScope,leavesUnder} from '../engine/hierarchy.mjs';
import {EDITABLE_SCOPE} from '../engine/workflow.mjs';
import {getCycle,employeeNames} from './store.mjs';
import {loadState,scopeBalance,assignedOf,column,ALLOCATING_STATUSES,saveInCell} from './allocation.mjs';
import {targetFrom} from './finalize.mjs';
import {periodOf} from '../engine/forecast.mjs';
import {profiles,monthsFor} from './split.mjs';
import {requireView,requireAllocate,canAllocate,visibleNodes,NODE_ROLE} from './access.mjs';
import {cycleAudit} from './audit.mjs';
import {planWarningOf} from './config.mjs';

const s6=x=>fixed(x,6);
const DONE=['SUBMITTED','UNDER_REVIEW','APPROVED','LOCKED'];
const HUNDRED=D('100');
const dec=x=>x===null||x===undefined||x===''?null:typeof x==='bigint'?x:D(String(x));

// The nodes one view shows together: every node of the same person at the same level and channel (a Senior Manager
// with a Tika node and a Majaal node is one view); a level without an owner is its own view.
export function groupOf(st,nodeId){
 const n=st.ctx.ix.byId.get(nodeId);
 if(!n?.responsible_employee_key)return [n];
 return st.ctx.nodes.filter(x=>x.responsible_employee_key===n.responsible_employee_key&&x.node_type===n.node_type&&x.segment_id===n.segment_id&&st.ctx.ix.byId.has(x.id)&&isScope(st.ctx.ix,x))
  .sort((a,b)=>a.id===nodeId?-1:b.id===nodeId?1:0);
}
// cell id → the node of the view that owns that cell (first wins)
function cellOwners(st,group){
 const out=new Map();
 for(const cell of st.cells)for(const g of group)if(!out.has(cell.id)&&cellsOf(st.ctx.ix,g.id,st.cells).some(x=>x.id===cell.id))out.set(cell.id,g);
 return out;
}
const memberOf=(st,n)=>n.node_type==='EMPLOYEE_ASSIGNMENT'?st.ctx.members.get(n.workforce_member_id)||null:null;
// One row per person: a scope with an owner by the owner's employee key, a person by their employee key, a level
// without an owner by its node.
function rowKey(st,n){
 if(n.node_type==='EMPLOYEE_ASSIGNMENT'){const m=memberOf(st,n);return m?.employee_key?'e:'+m.employee_key:'n:'+n.id;}
 return n.responsible_employee_key?'p:'+n.responsible_employee_key:'n:'+n.id;
}
export const displayName=(n,names)=>n.node_type!=='EMPLOYEE_ASSIGNMENT'&&n.responsible_employee_key?names.get(n.responsible_employee_key)||n.name:n.name;

// Where a row stands, for the person who gave it its target.
//   NOT_RECEIVED (nothing sent yet) · NOT_OPENED (sent, not touched) · WORKING · SENT (sent to their own team) ·
//   SUBMITTED (submitted upward or approved) · RECEIVED (a salesperson whose target was sent)
export function rowState(st,n,{parentSent,sentNodes}){
 if(n.node_type==='EMPLOYEE_ASSIGNMENT'||!isScope(st.ctx.ix,n))return parentSent?'RECEIVED':'NOT_RECEIVED';
 const s=st.scopes.get(n.id)?.status;
 if(DONE.includes(s))return 'SUBMITTED';
 if(sentNodes.has(n.id))return 'SENT';
 if(s&&s!=='NOT_STARTED')return 'WORKING';
 return parentSent?'NOT_OPENED':'NOT_RECEIVED';
}
const STATE_ORDER=['NOT_RECEIVED','NOT_OPENED','RECEIVED','WORKING','SENT','SUBMITTED'];

// System seasonality of a cell in percent (period months only, 2 decimals adding to exactly 100.00).
export function systemPcts(c,prof,cellId){
 const {indices}=prof(cellId),m=monthsFor(c,indices,{value:HUNDRED,volume:null});
 return m.months?m.months.map(x=>({month:x.month,pct:fixed(D(x.value),2)})):[];
}
const FIELDS={actual2025:'actual_2025',closed:'closed',forecast:'forecast'};
const triple=x=>({value:s6(x?.value??null),volume:s6(x?.volume??null),asp:s6(x?.asp??null)});
// Σ over a row's cells of one history column: value always (one currency); volume / ASP only when every cell has the
// same unit (CLAUDE.md rule 5: never add different units).
function rowTotal(parts){
 const rows=parts.filter(p=>p.col.value!==null).map(p=>({value:p.col.value,volume:p.col.volume,unit:p.unit}));
 if(!rows.length)return {value:null,volume:null,asp:null,mixedUnits:false};
 const a=aggregate(rows);return {value:a.value,volume:a.mixedUnits?null:a.volume,asp:a.mixedUnits?null:a.asp,mixedUnits:a.mixedUnits};
}

// Monthly trend of a view: Σ over rows and cells of (row target × that row's months). `plans` = Map("rowNode|cell" →
// {value, volume} as decimal text, like the saved plan); returns per cell {months:[{month,pct,value,volume}], total} (pct adds to exactly 100.00).
export function trendOf(st,view,plans,prof){
 const c=st.c,out={};
 for(const cell of view.cells){
  const {indices}=prof(cell.id),acc=Array(12).fill(0n),accV=Array(12).fill(0n);let any=false,vol=true;
  for(const r of view.rows){const n=r.cells[cell.id]?.nodeRef;if(!n)continue;const p=plans.get(`${n.id}|${cell.id}`);if(!p||p.value===null)continue;
   const m=monthsFor(c,indices,p,n.node_type==='EMPLOYEE_ASSIGNMENT'?targetFrom(c,memberOf(st,n)):null);if(!m.months)continue;any=true;
   for(const x of m.months){acc[x.month-1]+=D(x.value);if(x.volume===null)vol=false;else accV[x.month-1]+=D(x.volume);}}
  if(!any){out[cell.id]={months:null,total:null};continue;}
  const total=sum(acc),months=view.months.map(mo=>({month:mo,value:s6(acc[mo-1]),volume:vol?s6(accV[mo-1]):null}));
  const pct=total>0n?distribute(HUNDRED,months.map(x=>D(x.value)),2):null;
  out[cell.id]={months:months.map((x,i)=>({...x,pct:pct?fixed(pct[i],2):null})),total:{value:s6(total),volume:vol?s6(sum(accV)):null}};
 }
 return out;
}

// Build the view (rows, cells, bars) from a loaded state. Pure apart from the names / sent sets passed in.
export function buildView(actor,st,nodeId,{names,sentNodes,prof}){
 const c=st.c,ix=st.ctx.ix,node=ix.byId.get(nodeId);
 const group=groupOf(st,nodeId),owners=cellOwners(st,group);
 const vis=new Set(visibleNodes(actor,st.ctx).map(n=>n.id));
 const cells=st.cells.filter(x=>owners.has(x.id));
 const editable=ALLOCATING_STATUSES.includes(c.status)&&group.every(g=>canAllocate(actor,st.ctx,g.id)&&EDITABLE_SCOPE.includes(st.scopes.get(g.id)?.status??'NOT_STARTED'));
 const mine=group.every(g=>canAllocate(actor,st.ctx,g.id));
 const parentSent=group.some(g=>sentNodes.has(g.id));
 const rows=new Map();
 for(const cell of cells){const g=owners.get(cell.id);
  for(const k of scopeBalance(st,g,cell).kids){if(!vis.has(k.id))continue;
   const key=rowKey(st,k);
   if(!rows.has(key))rows.set(key,{key,name:displayName(k,names),type:k.node_type,cells:{},nodes:[]});
   const r=rows.get(key);r.nodes.push(k);
   const a=assignedOf(st,k.id,cell.id);
   r.cells[cell.id]={node:k.id,nodeRef:k,parent:g.id,company:cell.company_code,
    plan:a?{value:s6(a.value),volume:s6(a.volume),asp:s6(a.asp),justification:a.justification??null}:null,
    columns:Object.fromEntries(Object.entries(FIELDS).map(([f,col])=>[f,column(st,k.id,cell,col)])),
    state:rowState(st,k,{parentSent:sentNodes.has(g.id),sentNodes})};
  }}
 const th=planWarningOf(c.config);
 const list=[...rows.values()].map(r=>{
  const first=r.nodes[0],m=memberOf(st,first),parts=k=>cells.filter(x=>r.cells[x.id]).map(x=>({col:r.cells[x.id].columns[k],unit:x.unit_code}));
  const totals=Object.fromEntries(Object.keys(FIELDS).map(k=>[k,rowTotal(parts(k))]));
  const planVals=cells.map(x=>r.cells[x.id]?.plan?.value).filter(v=>v!==null&&v!==undefined);
  const plan=planVals.length?sum(planVals.map(D)):null;
  const scope=isScope(ix,first),auth=scope?allocationAuthority(ix,first.id):null,open=st.ctx.acting?.get(first.id)||null;
  const state=r.nodes.map(n=>Object.values(r.cells).find(x=>x.node===n.id)?.state).filter(Boolean).sort((a,b)=>STATE_ORDER.indexOf(a)-STATE_ORDER.indexOf(b))[0]||'NOT_RECEIVED';
  const warn=planWarnings({value:plan,forecast:totals.forecast.value,closed:totals.closed.value},th).filter(w=>w.code==='ABOVE'||w.code==='BELOW').map(w=>({code:w.code,pct:s6(w.pct),basis:w.basis}));
  return {key:r.key,name:r.name,type:r.type,grade:m?.grade??null,memberId:m?.id??null,companies:[...new Set(Object.values(r.cells).map(x=>x.company))],
   drill:scope?first.id:null,people:scope?leavesUnder(ix,first.id).length:null,state,
   ownerless:!!auth?.delegated,acting:open?{employee:open.employee_key,name:names.get(open.employee_key)||null,since:open.started_at}:null,
   owner:auth?{name:names.get(auth.employeeKey)||null,delegated:auth.delegated}:null,
   cells:Object.fromEntries(Object.entries(r.cells).map(([k,v])=>[k,{node:v.node,parent:v.parent,plan:v.plan,state:v.state,nodeRef:v.nodeRef,
    columns:Object.fromEntries(Object.entries(v.columns).map(([f,x])=>[f,triple(x)]))}])),
   totals:Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,{...triple(v),mixedUnits:v.mixedUnits}])),
   plan:s6(plan),vsForecastPct:s6(variance(plan,totals.forecast.value).pct),warnings:warn,
   justification:Object.values(r.cells).map(x=>x.plan?.justification).find(Boolean)??null};
 });
 // the Total row: Σ over every row and cell (volume only in one unit)
 const all=[...rows.values()].flatMap(r=>Object.entries(r.cells).map(([cid,x])=>({x,unit:cells.find(c=>c.id===cid).unit_code})));
 const total=Object.fromEntries(Object.keys(FIELDS).map(k=>{const v=rowTotal(all.map(p=>({col:p.x.columns[k],unit:p.unit})));return [k,{...triple(v),mixedUnits:v.mixedUnits}];}));
 const bars=cells.map(cell=>{const g=owners.get(cell.id),{b,assigned}=scopeBalance(st,g,cell);
  return {cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,node:g.id,version:st.scopes.get(g.id)?.row_version??1,
   status:st.scopes.get(g.id)?.status??'NOT_STARTED',assigned:s6(b.assigned),distributed:s6(b.distributed),remaining:s6(b.remaining),ok:b.ok,
   asp:s6(assigned?.asp??st.refs.get(cell.id)??null)};});
 const p=periodOf(c);
 const months=Array.from({length:p.to-p.from+1},(_,i)=>p.from+i);
 const auth=allocationAuthority(ix,nodeId),owner=auth?names.get(auth.employeeKey)||null:null;
 const path=[...ancestors(ix,nodeId).filter(a=>vis.has(a.id)).reverse(),node].map(a=>({id:a.id,name:displayName(a,names),type:a.node_type}));
 return {node,group,cells,rows:list,bars,months,editable,mine,parentSent,path,owner,auth,period:p,total};
}

async function sentSet(db,c){
 return new Set((await db.query("SELECT DISTINCT entity_id FROM audit_event WHERE cycle_id=$1 AND action='TARGETS_SENT'",[c.id])).rows.map(r=>String(r.entity_id)));
}
// The view the actor opens by default: the highest level they split (their own, or acting), else the top of what they see.
export function defaultNode(actor,st){
 const vis=visibleNodes(actor,st.ctx),depth=n=>ancestors(st.ctx.ix,n.id).length;
 const own=vis.filter(n=>isScope(st.ctx.ix,n)&&canAllocate(actor,st.ctx,n.id)).sort((a,b)=>depth(a)-depth(b));
 if(own.length)return own[0];
 const ids=new Set(vis.map(n=>n.id));
 return vis.filter(n=>!ids.has(n.parent_id)&&isScope(st.ctx.ix,n)).sort((a,b)=>depth(a)-depth(b))[0]||null;
}
const plansOf=view=>{const m=new Map();for(const r of view.rows)for(const [cell,x] of Object.entries(r.cells))if(x.plan)m.set(`${x.node}|${cell}`,{value:x.plan.value,volume:x.plan.volume});return m;};
const strip=r=>({...r,cells:Object.fromEntries(Object.entries(r.cells).map(([k,v])=>{const {nodeRef,...rest}=v;return [k,rest];}))});

// GET cycles/:id/split[/:node]
export async function splitView(actor,id,nodeId=null){
 const c=await getCycle({query},id),st=await loadState({query},c);
 const start=nodeId?st.ctx.ix.byId.get(nodeId):defaultNode(actor,st);
 if(!start)return {none:true};
 requireView(actor,st.ctx,start.id);
 if(!isScope(st.ctx.ix,start))fail('This level has no split.',404);
 const names=await employeeNames({query}),prof=await profiles({query},c,st),sentNodes=await sentSet({query},c);
 const v=buildView(actor,st,start.id,{names,sentNodes,prof});
 const trend=trendOf(st,v,plansOf(v),prof);
 return {cycle:{id:c.id,name:c.name,year:c.planning_year,status:c.status,planVersion:c.current_version,referenceVersion:c.reference_version,period:v.period,
   currency:c.config.currency,moneyDecimals:c.config.moneyDecimals,volumeDecimals:c.config.volumeDecimals,tolerance:c.config.tolerance,effectiveCutoff:c.effective_data_cutoff_date?String(c.effective_data_cutoff_date):null},
  view:{id:start.id,name:displayName(start,names),type:start.node_type,nodes:v.group.map(g=>g.id),editable:v.editable,mine:v.mine,owner:v.owner,ownerless:!!v.auth?.delegated,
   status:v.bars.map(b=>b.status).sort((a,b)=>DONE.includes(a)-DONE.includes(b))[0]??'NOT_STARTED',sent:v.parentSent},
  path:v.path,months:v.months,
  cells:v.cells.map(x=>({id:x.id,company:x.company_code,channel:x.segment_code,unit:x.unit_code})),
  bars:v.bars,rows:v.rows.map(strip),total:v.total,trend,planWarning:planWarningOf(c.config)};
}

// POST cycles/:id/split/:node/preview {cells:[{cell, rows:[{child, value}]}]} — the monthly trend of a draft (nothing
// is saved; the months are the engine's, the page never computes one).
export async function previewTrend(actor,id,nodeId,{cells=[]}={}){
 const c=await getCycle({query},id),st=await loadState({query},c);
 requireView(actor,st.ctx,nodeId);
 const names=await employeeNames({query}),prof=await profiles({query},c,st),sentNodes=await sentSet({query},c);
 const v=buildView(actor,st,nodeId,{names,sentNodes,prof}),plans=plansOf(v);
 const ok=new Set(v.rows.flatMap(r=>Object.entries(r.cells).map(([cell,x])=>`${x.node}|${cell}`)));
 for(const e of cells){const asp=dec(v.bars.find(b=>b.cell===e.cell)?.asp);
  for(const r of e.rows||[]){const k=`${r.child}|${e.cell}`;if(!ok.has(k))continue;const value=dec(r.value);
   if(value!==null&&value<0n)fail('A target cannot be negative.');
   plans.set(k,value===null?{value:null,volume:null}:{value:s6(value),volume:asp?s6(div(value,asp)):null});}}
 return {trend:trendOf(st,v,plans,prof)};
}

// POST cycles/:id/split/:node/save {cells:[{cell, version, rows:[{child, value|null, justification?}]}]} — the draft of
// every cell of the view in one transaction, each through the allocation core (server recomputes, audited per cell).
export async function saveView(actor,id,nodeId,{cells=[]}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),st=await loadState(db,c);
  requireView(actor,st.ctx,nodeId);
  const owners=cellOwners(st,groupOf(st,nodeId)),seen=new Set(),out=[];
  for(const e of cells){const g=owners.get(e.cell);if(!g)fail('This company-channel is not part of your split.');
   out.push({cell:e.cell,...await saveInCell(db,actor,c,st,g.id,{cell:e.cell,rows:e.rows||[],version:e.version,check:!seen.has(g.id)})});seen.add(g.id);}
  return {ok:true,cells:out.map(x=>({cell:x.cell,status:x.status,version:x.version,absorbed:x.absorbed,zeroed:x.zeroed}))};
 });
}

// Who gets the "your target is ready" message for a row node: the owner of a level (in the role of that level), or the
// salesperson themself. A level without an owner has nobody to tell (its acting superior works it, D-73).
export async function recipientsOf(db,st,n){
 const m=memberOf(st,n);
 const [key,role]=n.node_type==='EMPLOYEE_ASSIGNMENT'?[m?.employee_key,'Salesperson']:[n.responsible_employee_key,NODE_ROLE[n.node_type]];
 if(!key||!role)return [];
 return (await db.query('SELECT DISTINCT u.id FROM role_assignment r JOIN app_user u ON u.id=r.user_id WHERE r.active AND u.active AND r.employee_key=$1 AND r.role=$2',[key,role])).rows.map(r=>r.id);
}
// POST cycles/:id/split/:node/send — "Send it to the team": every company-channel of the view must be split exactly
// (the one number rule, D-98); the targets go to the rows' owners (audited, outbox message).
export async function sendView(actor,id,nodeId){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),st=await loadState(db,c);
  requireView(actor,st.ctx,nodeId);
  const group=groupOf(st,nodeId),owners=cellOwners(st,group);
  for(const g of group)requireAllocate(actor,st.ctx,g.id);
  if(!ALLOCATING_STATUSES.includes(c.status))fail('Targets are sent while they are being split.',409);
  for(const g of group){const s=st.scopes.get(g.id);if(s&&!EDITABLE_SCOPE.includes(s.status))fail('This plan is already sent up for approval.',409);}
  const problems=[...owners].map(([cid,g])=>({cell:st.cells.find(x=>x.id===cid),...scopeBalance(st,g,st.cells.find(x=>x.id===cid))})).filter(x=>!x.b.ok)
   .map(x=>({code:'NOT_RECONCILED',cell:x.cell.id,company:x.cell.company_code,channel:x.cell.segment_code,assigned:s6(x.b.assigned),distributed:s6(x.b.distributed),remaining:s6(x.b.remaining)}));
  if(problems.length)fail('Split your whole target before you send it to your team.',422,{code:'NOT_BALANCED',problems});
  const names=await employeeNames(db),kids=new Map();
  for(const [cid,g] of owners)for(const k of scopeBalance(st,g,st.cells.find(x=>x.id===cid)).kids)kids.set(k.id,{k,g});
  const sentTo=[...new Map([...kids.values()].map(({k})=>[rowKey(st,k),displayName(k,names)])).values()];
  for(const g of group){
   const mine=[...kids.values()].filter(x=>x.g.id===g.id).map(x=>x.k);
   const event=await cycleAudit(db,actor,{action:'TARGETS_SENT',entityType:'org_node',entityId:g.id,cycleId:c.id,version:c.current_version,
    after:{to:mine.map(k=>({node:k.id,name:displayName(k,names)}))},scope:{node:g.id}});
   for(const k of mine)for(const u of await recipientsOf(db,st,k))await db.query('INSERT INTO notification_outbox(event_id,recipient_user_id,template,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [event,u,'targets-sent',JSON.stringify({title:`Your target for ${c.name} is ready. Open STAP to see it.`,planId:c.id,planCode:c.name,state:'TARGET_READY'})]);
  }
  return {ok:true,sentTo};
 });
}
