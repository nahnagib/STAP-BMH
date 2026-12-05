// Split my target (split-redesign, D-100): ONE table per level. The rows are my direct reports, one row per person
// (or per team without an owner), with one Target Value per company-channel cell I own — never one row per company
// for the same person. Clicking a name opens that level read-only below my own (drill-down); the server checks the
// subtree on every request (requireView). Every figure here comes from the backend engines; the page only previews.
// Saving goes through the same allocation core as before (allocation.mjs saveInCell), one scope per cell.
import {query,transaction,fail} from '../db.mjs';
import {D,fixed,sum,div} from '../engine/decimal.mjs';
import {aggregate,variance,planWarnings} from '../engine/calc.mjs';
import {distribute} from '../engine/monthly-distribution.mjs';
import {salesPcts,averagePcts} from '../engine/seasonality.mjs';
import {children,cellsOf,ancestors,allocationAuthority,isScope,leavesUnder} from '../engine/hierarchy.mjs';
import {EDITABLE_SCOPE} from '../engine/workflow.mjs';
import {getCycle,employeeNames} from './store.mjs';
import {loadState,scopeBalance,assignedOf,column,ALLOCATING_STATUSES,saveInCell,childAsp,worthView,channelOpen,requireChannelOpen} from './allocation.mjs';
import {planFromVolume,CalcError} from '../engine/calc.mjs';
import {targetFrom,customPctsOf} from './finalize.mjs';
import {invalidateAbove,ensureScope} from './workflow.mjs';
import {loadSegments,statusOf,pullBack} from './segments.mjs';
import {SEGMENT_UP} from '../engine/workflow.mjs';
import {periodOf,effectiveMonths} from '../engine/forecast.mjs';
import {profiles,monthsFor} from './split.mjs';
import {requireView,requireAllocate,canAllocate,canActFor,visibleNodes,NODE_ROLE} from './access.mjs';
import {employeeOf} from '../segment-scope.mjs';
import {cycleAudit} from './audit.mjs';
import {planWarningOf,seasonToleranceOf,forecastMethodOf} from './config.mjs';
import {prognosisFreshness} from './forecasts.mjs';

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
 const {indices}=prof(cellId),m=monthsFor(c,indices,{value:'100',volume:null});
 return m.months?m.months.map(x=>({month:x.month,pct:fixed(D(x.value),2)})):[];
}
const FIELDS={actual2024:'actual_2024',actual2025:'actual_2025',closed:'closed',forecast:'forecast'};
const pct2=list=>list.map(x=>fixed(x,2));
// D-101: a row's seasonality in a cell — its own (custom) or the default = what its parent row uses (the parent's
// own, up the tree), else the system seasonality of the cell. 12 percentages, 2 decimals.
export function seasonOf(st,prof,node,parent,cellId){
 const own=st.season?.get(`${node.id}|${cellId}`)||null,up=customPctsOf(st,parent.id,cellId);
 const def=up?pct2(up.pcts):(()=>{const sys=systemPcts(st.c,prof,cellId),a=Array(12).fill('0.00');for(const m of sys)a[m.month-1]=m.pct;return a;})();
 return {custom:!!own,pcts:own?pct2(own):def,default:def,source:own?'OWN':up?'PARENT':'SYSTEM'};
}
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
export function trendOf(st,view,plans,prof,drafts=new Map()){
 const c=st.c,out={};
 const pctsOf=(n,cell)=>{const k=`${n.id}|${cell}`;if(drafts.has(k))return drafts.get(k)??customPctsOf(st,n.parent_id,cell)?.pcts??null;return customPctsOf(st,n.id,cell)?.pcts??null;};
 for(const cell of view.cells){
  const {indices}=prof(cell.id),acc=Array(12).fill(0n),accV=Array(12).fill(0n);let any=false,vol=true;
  for(const r of view.rows){const n=r.cells[cell.id]?.nodeRef;if(!n)continue;const p=plans.get(`${n.id}|${cell.id}`);if(!p||p.value===null)continue;
   const m=monthsFor(c,indices,p,n.node_type==='EMPLOYEE_ASSIGNMENT'?targetFrom(c,memberOf(st,n)):null,pctsOf(n,cell.id));if(!m.months)continue;any=true;
   for(const x of m.months){acc[x.month-1]+=D(x.value);if(x.volume===null)vol=false;else accV[x.month-1]+=D(x.volume);}}
  if(!any){out[cell.id]={months:null,total:null};continue;}
  const total=sum(acc),months=view.months.map(mo=>({month:mo,value:s6(acc[mo-1]),volume:vol?s6(accV[mo-1]):null}));
  const pct=total>0n?distribute(HUNDRED,months.map(x=>D(x.value)),2):null;
  out[cell.id]={months:months.map((x,i)=>({...x,pct:pct?fixed(pct[i],2):null})),total:{value:s6(total),volume:vol?s6(sum(accV)):null}};
 }
 // split-redesign Part 1.4: "Both" — every cell of the view together (value; volume only when all cells share a unit)
 const parts=view.cells.map(x=>out[x.id]).filter(x=>x?.months);
 if(view.cells.length>1)out.ALL=!parts.length?{months:null,total:null}:(()=>{
  const sameUnit=new Set(view.cells.map(x=>x.company_code+'|'+x.unit_code)).size===1&&parts.every(x=>x.total.volume!==null);   // never across companies
  const months=view.months.map(mo=>{const xs=parts.map(x=>x.months.find(m=>m.month===mo));return {month:mo,value:s6(sum(xs.map(x=>D(x.value)))),volume:sameUnit?s6(sum(xs.map(x=>D(x.volume)))):null};});
  const total=sum(months.map(x=>D(x.value))),pct=total>0n?distribute(HUNDRED,months.map(x=>D(x.value)),2):null;
  return {months:months.map((x,i)=>({...x,pct:pct?fixed(pct[i],2):null})),total:{value:s6(total),volume:sameUnit?s6(sum(months.map(x=>D(x.volume)))):null}};})();
 return out;
}
// The dashed reference line of the trend: last year's actual sales by month (Y-1, the people of the view's rows in
// each cell; months after the data cutoff are null = not loaded, never 0), per cell and for "Both".
export async function lastYearOf(db,st,view){
 const c=st.c,year=c.planning_year-1,cut=c.effective_data_cutoff_date?String(c.effective_data_cutoff_date):null;
 const through=cut&&Number(cut.slice(0,4))===year?Number(cut.slice(5,7)):cut&&Number(cut.slice(0,4))<year?0:12;
 const out={},all=Array(12).fill(0n);
 for(const cell of view.cells){
  const keys=[...new Set(view.rows.flatMap(r=>{const n=r.cells[cell.id]?.nodeRef;return n?leavesUnder(st.ctx.ix,n.id):[];}).map(l=>memberOf(st,l)?.employee_key).filter(Boolean))];
  const acc=Array(12).fill(0n);
  if(keys.length)for(const r of (await db.query('SELECT month,sum(revenue)::text v FROM actual_salesperson_month WHERE year=$1 AND employee_key=ANY($2) GROUP BY month',[year,keys])).rows)acc[r.month-1]+=D(r.v);
  out[cell.id]={year,months:view.months.map(m=>({month:m,value:m<=through?s6(acc[m-1]):null}))};
  acc.forEach((x,i)=>all[i]+=x);
 }
 if(view.cells.length>1)out.ALL={year,months:view.months.map(m=>({month:m,value:m<=through?s6(all[m-1]):null}))};
 return out;
}

// VOLUME_PLAN Part 8 (D-129): the actuals behind the chart, per cell and "Consolidated", from the same data as the
// prognosis: monthly sales of the closed year (Y−1) of the people of the view's rows (their own sales, any team, D-108;
// the Odoo Sales_Monthly batch in force, else the monthly actuals) — Jan–Nov actual, December the projected average
// of December Y−3/Y−2 (Σ of each person's Closed − Jan–Nov from the run, D-106/D-108); and the annual figures from the
// forecast lines: Y−3, Y−2, Y−1 (Jan–Nov + December projected) and the prognosis. Value and volume; volumes never
// across companies (Consolidated = value only).
export async function historyOf(db,st,view){
 const c=st.c,Y=c.planning_year,cut=c.effective_data_cutoff_date?String(c.effective_data_cutoff_date):null;
 const src=(await db.query("SELECT id FROM import_batch WHERE kind='sales_monthly_source' AND state='committed' ORDER BY committed_at DESC LIMIT 1")).rows[0]?.id??null;
 // with the Odoo source in force the closed year's actuals run through November (D-20); else through the cycle's cutoff
 const through=src?11:cut&&Number(cut.slice(0,4))===Y-1?Number(cut.slice(5,7)):cut&&Number(cut.slice(0,4))<Y-1?0:11;
 const tri=(v,q)=>({value:s6(v),volume:s6(q)});
 const out={},all={months:Array.from({length:12},()=>({value:0n,volume:null})),years:null};
 for(const cell of view.cells){
  const leaves=[...new Set(view.rows.flatMap(r=>{const n=r.cells[cell.id]?.nodeRef;return n?leavesUnder(st.ctx.ix,n.id):[];}))];
  const keys=[...new Set(leaves.map(l=>memberOf(st,l)?.employee_key).filter(Boolean))],lines=leaves.map(l=>st.lines.get(l.workforce_member_id)).filter(Boolean);
  const acc=Array.from({length:12},()=>({value:0n,volume:0n}));
  if(keys.length){const q=src?await db.query('SELECT month,sum(value)::text v,sum(volume)::text q FROM sales_month_source WHERE import_batch_id=$1 AND year=$2 AND employee_key=ANY($3) GROUP BY month',[src,Y-1,keys])
    :await db.query('SELECT month,sum(revenue)::text v,sum(volume)::text q FROM actual_salesperson_month WHERE year=$1 AND employee_key=ANY($2) GROUP BY month',[Y-1,keys]);
   for(const r of q.rows){acc[r.month-1].value+=D(r.v);if(r.q!==null)acc[r.month-1].volume+=D(r.q);}}
  const L=f=>{const xs=lines.map(l=>l[f]).filter(x=>x!==null&&x!==undefined);return xs.length?sum(xs.map(x=>D(x))):null;};
  const closed=L('closed_value'),ytd=L('ytd_value'),closedQ=L('closed_volume'),ytdQ=L('ytd_volume');
  const dec=closed!==null&&ytd!==null?closed-ytd:null,decQ=closedQ!==null&&ytdQ!==null?closedQ-ytdQ:null;
  const months=view.months.map(m=>m<=through&&m<=11?{month:m,...tri(acc[m-1].value,acc[m-1].volume),projected:false}
   :m===12&&dec!==null?{month:m,...tri(dec,decQ),projected:true}:{month:m,value:null,volume:null,projected:false});
  out[cell.id]={year:Y-1,months,years:[
   {year:Y-3,...tri(L('actual_2024_value'),L('actual_2024_volume'))},{year:Y-2,...tri(L('actual_2025_value'),L('actual_2025_volume'))},
   {year:Y-1,...tri(closed,closedQ),ytd:tri(ytd,ytdQ),december:tri(dec,decQ)}],prognosis:tri(L('forecast_value'),L('forecast_volume'))};
  months.forEach((x,i)=>{if(x.value!==null)all.months[i].value+=D(x.value);});
 }
 if(view.cells.length>1){const parts=view.cells.map(x=>out[x.id]);
  const sv=f=>{const xs=parts.map(f);return xs.some(x=>x===null||x===undefined)?null:s6(sum(xs.map(x=>D(x))));};
  out.ALL={year:Y-1,months:view.months.map((m,i)=>({month:m,value:parts.every(p=>p.months[i].value!==null)?s6(sum(parts.map(p=>D(p.months[i].value)))):null,volume:null,projected:parts.some(p=>p.months[i].projected)})),
   years:parts[0].years.map((y,i)=>({year:y.year,value:sv(p=>p.years[i].value),volume:null,...(y.ytd?{ytd:{value:sv(p=>p.years[i].ytd.value),volume:null},december:{value:sv(p=>p.years[i].december.value),volume:null}}:{})})),
   prognosis:{value:sv(p=>p.prognosis.value),volume:null}};}
 return out;
}
// Build the view (rows, cells, bars) from a loaded state. Pure apart from the names / sent sets passed in.
export function buildView(actor,st,nodeId,{names,sentNodes,prof,only=null}){
 const c=st.c,ix=st.ctx.ix,node=ix.byId.get(nodeId);
 const group=groupOf(st,nodeId),owners=cellOwners(st,group);
 const vis=new Set(visibleNodes(actor,st.ctx).map(n=>n.id));
 const cells=st.cells.filter(x=>owners.has(x.id)&&(!only||x.id===only));   // D-112: one segment (Control Tower / Approve)
 const editable=ALLOCATING_STATUSES.includes(c.status)&&group.every(g=>canAllocate(actor,st.ctx,g.id)&&channelOpen(st,g.id)&&EDITABLE_SCOPE.includes(st.scopes.get(g.id)?.status??'NOT_STARTED'));
 const mine=group.every(g=>canAllocate(actor,st.ctx,g.id));
 const parentSent=group.some(g=>sentNodes.has(g.id));
 const rows=new Map();
 for(const cell of cells){const g=owners.get(cell.id);
  for(const k of scopeBalance(st,g,cell).kids){if(!vis.has(k.id))continue;
   const key=rowKey(st,k);
   if(!rows.has(key))rows.set(key,{key,name:displayName(k,names),type:k.node_type,cells:{},nodes:[]});
   const r=rows.get(key);r.nodes.push(k);
   const a=assignedOf(st,k.id,cell.id);
   // D-119: `asp` = the ASP 2027 this row's volume is priced at (the page previews value = volume × asp with it)
   r.cells[cell.id]={node:k.id,nodeRef:k,parent:g.id,company:cell.company_code,unit:cell.unit_code,asp:s6(childAsp(st,g,k,cell)),
    plan:a?{value:s6(a.value),volume:s6(a.volume),asp:s6(a.asp),justification:a.justification??null}:null,
    columns:Object.fromEntries(Object.entries(FIELDS).map(([f,col])=>[f,column(st,k.id,cell,col)])),
    state:rowState(st,k,{parentSent:sentNodes.has(g.id),sentNodes}),
    season:seasonOf(st,prof,k,g,cell.id)};
  }}
 const th=planWarningOf(c.config),ownerKey=allocationAuthority(ix,nodeId)?.employeeKey??null;
 const list=[...rows.values()].map(r=>{
  const first=r.nodes[0],m=memberOf(st,first),parts=k=>cells.filter(x=>r.cells[x.id]).map(x=>({col:r.cells[x.id].columns[k],unit:x.company_code+'|'+x.unit_code}));   // never add volumes across companies
  const totals=Object.fromEntries(Object.keys(FIELDS).map(k=>[k,rowTotal(parts(k))]));
  const planVals=cells.map(x=>r.cells[x.id]?.plan?.value).filter(v=>v!==null&&v!==undefined);
  const plan=planVals.length?sum(planVals.map(D)):null;
  const scope=isScope(ix,first),auth=scope?allocationAuthority(ix,first.id):null,open=st.ctx.acting?.get(first.id)||null;
  const state=r.nodes.map(n=>Object.values(r.cells).find(x=>x.node===n.id)?.state).filter(Boolean).sort((a,b)=>STATE_ORDER.indexOf(a)-STATE_ORDER.indexOf(b))[0]||'NOT_RECEIVED';
  const warn=planWarnings({value:plan,forecast:totals.forecast.value,closed:totals.closed.value},th).filter(w=>w.code==='ABOVE'||w.code==='BELOW').map(w=>({code:w.code,pct:s6(w.pct),basis:w.basis}));
  // REVIEWS_CCO Part 3: a person's start date and end of probation (the override, else start + probation months − 1 day)
  const start=m?(m.employment_start??m.expected_joining_date??null):null,startIso=start?String(start instanceof Date?start.toISOString():start).slice(0,10):null;
  let probationEnd=m?.probation_end_date?String(m.probation_end_date instanceof Date?m.probation_end_date.toISOString():m.probation_end_date).slice(0,10):null;
  if(!probationEnd&&startIso){try{probationEnd=effectiveMonths(startIso,m.probation_months??c.config.probationMonths,c.config.effectiveMonthsPolicy,c.planning_year).probationEnd??null;}catch{probationEnd=null;}}
  // D-147: the owner of this level's own sales ("Me (my own sales)")
  return {key:r.key,name:r.name,self:!!m&&!!ownerKey&&m.employee_key===ownerKey,type:r.type,grade:m?.grade??null,memberId:m?.id??null,planned:m?.kind==='PLANNED',start:startIso,probationEnd,companies:[...new Set(Object.values(r.cells).map(x=>x.company))],
   drill:scope?first.id:null,people:scope?leavesUnder(ix,first.id).length:null,state,
   ownerless:!!auth?.delegated,acting:open?{employee:open.employee_key,name:names.get(open.employee_key)||null,since:open.started_at}:null,
   owner:auth?{name:names.get(auth.employeeKey)||null,delegated:auth.delegated}:null,
   cells:Object.fromEntries(Object.entries(r.cells).map(([k,v])=>[k,{node:v.node,parent:v.parent,plan:v.plan,state:v.state,nodeRef:v.nodeRef,season:v.season,unit:v.unit,asp:v.asp,
    columns:Object.fromEntries(Object.entries(v.columns).map(([f,x])=>[f,triple(x)]))}])),
   totals:Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,{...triple(v),mixedUnits:v.mixedUnits}])),
   plan:s6(plan),vsForecastPct:s6(variance(plan,totals.forecast.value).pct),warnings:warn,
   justification:Object.values(r.cells).map(x=>x.plan?.justification).find(Boolean)??null};
 });
 // the Total row: Σ over every row and cell (volume only in one unit)
 const all=[...rows.values()].flatMap(r=>Object.entries(r.cells).map(([cid,x])=>{const c=cells.find(c=>c.id===cid);return {x,unit:c.company_code+'|'+c.unit_code};}));
 const total=Object.fromEntries(Object.keys(FIELDS).map(k=>{const v=rowTotal(all.map(p=>({col:p.x.columns[k],unit:p.unit})));return [k,{...triple(v),mixedUnits:v.mixedUnits}];}));
 // SPLIT_CLEANUP Part 1: the subtotal of each segment (one unit, so value + volume + weighted ASP)
 const cellTotals=Object.fromEntries(cells.map(cell=>{const xs=[...rows.values()].map(r=>r.cells[cell.id]).filter(Boolean);
  return [cell.id,Object.fromEntries(Object.keys(FIELDS).map(k=>{const v=rowTotal(xs.map(x=>({col:x.columns[k],unit:cell.company_code+'|'+cell.unit_code})));return [k,triple(v)];}))];}));
 const bars=cells.map(cell=>{const g=owners.get(cell.id),{b,assigned}=scopeBalance(st,g,cell);
  // D-119: the bar is in volume (unit of the cell); `worth` = the value of the split volume vs the value given
  return {cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,node:g.id,version:st.scopes.get(g.id)?.row_version??1,
   status:st.scopes.get(g.id)?.status??'NOT_STARTED',basis:'VOLUME',assigned:s6(b.assigned),distributed:s6(b.distributed),remaining:s6(b.remaining),ok:b.ok,
   assignedValue:s6(assigned?.value??null),worth:worthView(b.worth),asp:s6(assigned?.asp??st.refs.get(cell.id)??null)};});
 const p=periodOf(c);
 const months=Array.from({length:p.to-p.from+1},(_,i)=>p.from+i);
 const auth=allocationAuthority(ix,nodeId),owner=auth?names.get(auth.employeeKey)||null:null;
 const me=employeeOf(actor);
 const path=[...ancestors(ix,nodeId).filter(a=>vis.has(a.id)).reverse(),node].map(a=>({id:a.id,name:displayName(a,names),type:a.node_type,acting:st.ctx.acting?.get(a.id)?.employee_key===me&&!!me}));
 return {node,group,cells,rows:list,bars,months,editable,mine,parentSent,path,owner,auth,period:p,total,cellTotals};
}

// Levels that have sent to their team: a recorded send in this plan version (D-102), or an earlier "Submit" (to my team)
// (audit TARGETS_SENT, D-88) for plans sent before the record existed.
export async function sentSet(db,c){
 const a=(await db.query("SELECT DISTINCT entity_id::text id FROM audit_event WHERE cycle_id=$1 AND action='TARGETS_SENT' AND created_at>coalesce((SELECT max(created_at) FROM audit_event WHERE cycle_id=$1 AND action='PLAN_RESET'),'-infinity')",[c.id])).rows;
 const b=(await db.query('SELECT DISTINCT org_node_id::text id FROM target_send WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows;
 return new Set([...a,...b].map(r=>r.id));
}
// D-102: the banner of a level whose target was changed after it was sent: the latest re-send from above that changed
// one of my nodes, if I have not sent again since. {at, by, changes (mine only)} or null.
async function bannerOf(db,c,group,sentNodes){
 const ids=new Set(group.map(g=>g.id));
 const mine=(await db.query('SELECT max(sent_at) at FROM target_send WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=ANY($3)',[c.id,c.current_version,[...ids]])).rows[0]?.at??null;
 for(const r of (await db.query("SELECT t.sent_at,t.changes,u.display_name FROM target_send t LEFT JOIN app_user u ON u.id=t.sent_by WHERE t.cycle_id=$1 AND t.plan_version=$2 AND t.kind='RESEND' ORDER BY t.sent_at DESC",[c.id,c.current_version])).rows){
  const ch=(r.changes||[]).filter(x=>ids.has(x.child));if(!ch.length)continue;
  if(mine&&new Date(mine)>new Date(r.sent_at))return null;
  return {at:r.sent_at,by:r.display_name||null,changes:ch};
 }
 return null;
}
// D-103: the roles a person works in on this screen — their own level(s) and every level they act for (an open
// acting assignment on their employee record). The role switcher in the header moves between them.
// REVIEWS_CCO Part 3: each role says its segment(s) and where it stands — Received (target given, nothing done yet),
// To split, Submitted, Approved, or Nothing to split (0 given).
export function roleState(st,n){
 const cells=cellsOf(st.ctx.ix,n.id,st.cells),given=cells.map(x=>assignedOf(st,n.id,x.id)?.volume).filter(v=>v!==null&&v!==undefined);
 const s=st.scopes.get(n.id)?.status??'NOT_STARTED';
 if(['SUBMITTED','UNDER_REVIEW'].includes(s))return 'SUBMITTED';
 if(['APPROVED','LOCKED'].includes(s))return 'APPROVED';
 if(given.length&&given.every(v=>D(String(v))===0n))return 'NOTHING';
 return s==='NOT_STARTED'?'RECEIVED':'TO_SPLIT';
}
export function rolesOf(actor,st,names){
 const me=employeeOf(actor);if(!me)return [];
 const own=new Map(),segOf=n=>cellsOf(st.ctx.ix,n.id,st.cells).map(x=>`${x.company_code} ${x.segment_code}`);
 for(const n of st.ctx.nodes)if(n.responsible_employee_key===me&&isScope(st.ctx.ix,n)&&canAllocate(actor,st.ctx,n.id)){const k=n.node_type+'|'+n.segment_id;if(!own.has(k))own.set(k,{id:n.id,kind:'OWN',type:n.node_type,name:displayName(n,names),segments:segOf(n),state:roleState(st,n)});}
 const acting=[...(st.ctx.acting||new Map()).values()].filter(a=>a.employee_key===me&&st.ctx.ix.byId.has(a.org_node_id)&&canAllocate(actor,st.ctx,a.org_node_id))
  .map(a=>{const n=st.ctx.ix.byId.get(a.org_node_id);return {id:n.id,kind:'ACTING',type:n.node_type,name:n.name,segments:segOf(n),state:roleState(st,n)};});
 return [...own.values(),...acting];
}
// REVIEWS_CCO Part 3: the level on screen is one I act for → its role, and my own plan above it ("Back to my … plan").
export function actingOf(actor,st,node,names){
 const me=employeeOf(actor),a=st.ctx.acting?.get(node.id);
 if(!me||!a||a.employee_key!==me)return null;
 const own=ancestors(st.ctx.ix,node.id).reverse().find(x=>x.responsible_employee_key===me&&isScope(st.ctx.ix,x));
 const cells=cellsOf(st.ctx.ix,node.id,st.cells),zero=cells.length>0&&cells.every(x=>{const v=assignedOf(st,node.id,x.id)?.volume;return v!==null&&v!==undefined&&D(String(v))===0n;});
 return {type:node.node_type,name:node.name,own:own?{id:own.id,type:own.node_type,name:displayName(own,names)}:null,nothing:zero};
}
// The view the actor opens by default: the highest level they split (their own, or acting), else the top of what they see.
export function defaultNode(actor,st){
 const vis=visibleNodes(actor,st.ctx),depth=n=>ancestors(st.ctx.ix,n.id).length;
 const own=vis.filter(n=>isScope(st.ctx.ix,n)&&canAllocate(actor,st.ctx,n.id)).sort((a,b)=>depth(a)-depth(b));
 if(own.length)return own[0];
 const ids=new Set(vis.map(n=>n.id));
 return vis.filter(n=>!ids.has(n.parent_id)&&isScope(st.ctx.ix,n)).sort((a,b)=>depth(a)-depth(b))[0]||null;
}
const plansOf=view=>{const m=new Map();for(const r of view.rows)for(const [cell,x] of Object.entries(r.cells))if(x.plan)m.set(`${x.node}|${cell}`,{value:x.plan.value,volume:x.plan.volume,asp:x.plan.asp});return m;};
const strip=r=>({...r,cells:Object.fromEntries(Object.entries(r.cells).map(([k,v])=>{const {nodeRef,...rest}=v;return [k,rest];}))});

// GET cycles/:id/split[/:node]
export async function splitView(actor,id,nodeId=null,{cell=null}={}){
 const c=await getCycle({query},id),st=await loadState({query},c);
 const start=nodeId?st.ctx.ix.byId.get(nodeId):defaultNode(actor,st);
 if(!start)return {none:true};
 requireView(actor,st.ctx,start.id);
 if(!isScope(st.ctx.ix,start))fail('This level has no split.',404);
 const names=await employeeNames({query}),prof=await profiles({query},c,st),sentNodes=await sentSet({query},c);
 const v=buildView(actor,st,start.id,{names,sentNodes,prof,only:cell});
 const trend=trendOf(st,v,plansOf(v),prof),lastYear=await lastYearOf({query},st,v),history=await historyOf({query},st,v);
 // D-112: a finalised segment's targets cannot change — its cells are read-only on the screen too
 const segs=await loadSegments({query},c);for(const b of v.bars){b.segment=statusOf(segs,c,b.cell);b.locked=b.segment==='FINALIZED';}
 const banner=v.mine?await bannerOf({query},c,v.group,sentNodes):null,freshness=await prognosisFreshness({query},c,st.run);
 // D-150: a level sent back to its owner — who sent it back, when and why (the open revision request), shown on top
 const returned=(await query(`SELECT r.comment,r.created_at at,r.requested_role role,u.display_name by FROM revision_request r LEFT JOIN app_user u ON u.id=r.requested_by
  WHERE r.cycle_id=$1 AND r.plan_version=$2 AND r.status='OPEN' AND r.org_node_id=ANY($3::uuid[]) ORDER BY r.created_at DESC LIMIT 1`,[c.id,c.current_version,v.group.map(g=>g.id)])).rows[0]||null;
 const ps=c.config||{},prognosisSource=ps.prognosisSource==='UPLOADED'&&ps.prognosisUpload?{kind:'UPLOADED',at:ps.prognosisUploadAt||null}:{kind:'CALCULATED'};   // D-158
 return {prognosisSource,banner,returned:returned&&{by:returned.role==='System'?null:returned.by,role:returned.role,at:returned.at,comment:returned.comment},prognosis:freshness&&{stale:freshness.stale,reason:freshness.reason,usedActuals:freshness.usedActuals,inForceAt:freshness.inForceAt,source:freshness.source},cycle:{id:c.id,name:c.name,year:c.planning_year,status:c.status,planVersion:c.current_version,referenceVersion:c.reference_version,period:v.period,
   forecastMethod:forecastMethodOf(c.config),currency:c.config.currency,moneyDecimals:c.config.moneyDecimals,volumeDecimals:c.config.volumeDecimals,tolerance:c.config.tolerance,seasonTolerance:seasonToleranceOf(c.config),effectiveCutoff:c.effective_data_cutoff_date?String(c.effective_data_cutoff_date):null},
  view:{id:start.id,name:displayName(start,names),type:start.node_type,nodes:v.group.map(g=>g.id),editable:v.editable,mine:v.mine,owner:v.owner,ownerless:!!v.auth?.delegated,
   actingAs:actingOf(actor,st,start,names),nothing:v.bars.length>0&&v.bars.every(b=>b.assigned!==null&&D(String(b.assigned))===0n),
   status:v.bars.map(b=>b.status).sort((a,b)=>DONE.includes(a)-DONE.includes(b))[0]??'NOT_STARTED',sent:v.parentSent},
  path:v.path,months:v.months,roles:rolesOf(actor,st,names),
  cells:v.cells.map(x=>({id:x.id,company:x.company_code,channel:x.segment_code,unit:x.unit_code})),
  bars:v.bars,rows:v.rows.map(strip),total:v.total,cellTotals:v.cellTotals,trend,lastYear,history,planWarning:planWarningOf(c.config)};
}

// POST cycles/:id/split/:node/preview {cells:[{cell, rows:[{child, value}]}]} — the monthly trend of a draft (nothing
// is saved; the months are the engine's, the page never computes one).
export async function previewTrend(actor,id,nodeId,{cells=[],seasonality=[]}={}){
 const c=await getCycle({query},id),st=await loadState({query},c);
 requireView(actor,st.ctx,nodeId);
 const names=await employeeNames({query}),prof=await profiles({query},c,st),sentNodes=await sentSet({query},c);
 const v=buildView(actor,st,nodeId,{names,sentNodes,prof}),plans=plansOf(v);
 const ok=new Set(v.rows.flatMap(r=>Object.entries(r.cells).map(([cell,x])=>`${x.node}|${cell}`)));
 for(const e of cells){const asp=dec(v.bars.find(b=>b.cell===e.cell)?.asp);
  for(const r of e.rows||[]){const k=`${r.child}|${e.cell}`;if(!ok.has(k))continue;
   const node=st.ctx.nodes.find(n=>n.id===r.child),cellRow=st.cells.find(x=>x.id===e.cell),parent=st.ctx.ix.byId.get(v.rows.find(x=>x.cells[e.cell]?.node===r.child)?.cells[e.cell]?.parent);
   const a=node&&parent?childAsp(st,parent,node,cellRow):asp;   // D-119: priced at the row's ASP 2027, as on save
   let t;try{t=planFromVolume({volume:r.volume,value:r.value},a,{moneyDecimals:c.config.moneyDecimals,volumeDecimals:c.config.volumeDecimals});}catch(err){if(err instanceof CalcError)fail(err.message);throw err;}
   plans.set(k,t===null?{value:null,volume:null}:{value:s6(t.value),volume:s6(t.volume),asp:s6(t.asp)});}}
 const drafts=new Map();
 for(const x of seasonality){if(!ok.has(`${x.child}|${x.cell}`))continue;drafts.set(`${x.child}|${x.cell}`,x.pcts===null?null:checkPcts(st.c,x.pcts));}
 return {trend:trendOf(st,v,plans,prof,drafts)};
}

// POST cycles/:id/split/:node/save {cells:[{cell, version, rows:[{child, value|null, justification?}]}]} — the draft of
// every cell of the view in one transaction, each through the allocation core (server recomputes, audited per cell).
// The Split screen plans in VOLUME (D-119). A row that comes with a value and no volume is from a page built before
// that (left open across a restart): it is refused, never read as a value, so a volume can't be mixed up with LYD.
export function requireVolumes(cells){
 for(const e of cells||[])for(const r of e.rows||[])if(r.volume===undefined&&r.value!==undefined&&r.value!==null&&r.value!=='')
  fail('STAP has been updated since this page was opened. Reload the page and enter the target again (in volume).',409,{code:'CLIENT_OUTDATED'});
}
export async function saveView(actor,id,nodeId,{cells=[]}={}){
 requireVolumes(cells);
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
// POST cycles/:id/split/:node/send {cells:[{cell, version, rows}], seasonality:[{child, cell, pcts|null}], confirm} —
// "Submit" — my split down to my team (D-102; renamed by SPLIT_FIXES Part 7). The figures on the screen (the draft held since the last send, or nothing before the
// first one) are applied in this transaction; every company-channel must then be split exactly (the one number rule,
// D-98). A level that already sent gets 409 CONFIRM_OVERWRITE with the changed rows (old → new, seasonality, the
// state of each person) and nothing is kept until it confirms; then only the changed rows are overwritten (scope
// versions checked, audited before/after, a submitted child reopened with a system comment) and only their people
// are told. The send is recorded in target_send.
export async function sendView(actor,id,nodeId,{cells=[],seasonality=[],confirm=false,act=false}={}){
 requireVolumes(cells);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),st=await loadState(db,c);
  requireView(actor,st.ctx,nodeId);
  const group=groupOf(st,nodeId),owners=cellOwners(st,group);
  for(const g of group)requireAllocate(actor,st.ctx,g.id);
  if(!ALLOCATING_STATUSES.includes(c.status))fail('Targets are sent while they are being split.',409);
  for(const g of group)requireChannelOpen(st,g.id);
  for(const g of group){const s=st.scopes.get(g.id);if(s&&!EDITABLE_SCOPE.includes(s.status))fail('This plan is already sent up for approval.',409);}
  const names=await employeeNames(db),sentNodes=await sentSet(db,c),sentBefore=group.some(g=>sentNodes.has(g.id));
  const kidsIn=cid=>scopeBalance(st,owners.get(cid),st.cells.find(x=>x.id===cid)).kids;
  // D-119: the plan handed down is the VOLUME; its value goes with it for the message
  const volOf=(k,cid)=>{const a=assignedOf(st,k.id,cid);return a?s6(a.volume):null;},valueOf=(k,cid)=>{const a=assignedOf(st,k.id,cid);return a?s6(a.value):null;};
  const before=new Map(),beforeV=new Map();for(const cid of owners.keys())for(const k of kidsIn(cid)){before.set(`${k.id}|${cid}`,volOf(k,cid));beforeV.set(`${k.id}|${cid}`,valueOf(k,cid));}
  const segBefore=await loadSegments(db,c);   // D-112: where each segment was before this send
  // apply the screen's figures (rolled back with the transaction if the send is refused)
  const seen=new Set();
  for(const e of cells){const g=owners.get(e.cell);if(!g)fail('This company-channel is not part of your split.');
   await saveInCell(db,actor,c,st,g.id,{cell:e.cell,rows:e.rows||[],version:e.version,check:!seen.has(g.id),segmentOk:true});seen.add(g.id);}
  const seasonChanged=new Set();
  for(const x of seasonality){const g=owners.get(x.cell);if(!g)fail('This company-channel is not part of your split.');
   const k=kidsIn(x.cell).find(y=>y.id===x.child);if(!k)fail('You can only set the seasonality of your direct reports.',403);
   if(await setSeasonIn(db,actor,c,st,g,k,x.cell,x.pcts))seasonChanged.add(`${k.id}|${x.cell}`);}
  const problems=[...owners].map(([cid,g])=>({cell:st.cells.find(x=>x.id===cid),...scopeBalance(st,g,st.cells.find(x=>x.id===cid))})).filter(x=>!x.b.ok)
   .map(x=>({code:'NOT_RECONCILED',cell:x.cell.id,company:x.cell.company_code,channel:x.cell.segment_code,unit:x.cell.unit_code,basis:'VOLUME',assigned:s6(x.b.assigned),distributed:s6(x.b.distributed),remaining:s6(x.b.remaining)}));
  if(problems.length)fail('Split your whole target before you submit it to your team.',422,{code:'NOT_BALANCED',problems});
  // D-103: never send a target into a level nobody can open — a row without an owner is worked by the sender, who is
  // asked first (ACT_FOR_MISSING) and then acts for it (an assignment on their own employee record, audited)
  const missing=[...new Map([...owners.keys()].flatMap(cid=>kidsIn(cid)).filter(k=>isScope(st.ctx.ix,k)&&allocationAuthority(st.ctx.ix,k.id)?.delegated&&!st.ctx.acting?.get(k.id)).map(k=>[k.id,k])).values()];
  if(missing.length&&!act)fail('These levels have no owner: act for them so their targets can be split.',409,{code:'ACT_FOR_MISSING',nodes:missing.map(k=>({id:k.id,name:k.name,type:k.node_type}))});
  for(const k of missing){
   if(!canActFor(actor,st.ctx,k.id))fail(`Only the nearest responsible superior can act for ${k.name}.`,403);
   const a=allocationAuthority(st.ctx.ix,k.id),actingAs=k.node_type==='MANAGER'?'MANAGER':'TEAM_LEADER';
   const row=(await db.query('INSERT INTO acting_assignment(cycle_id,org_node_id,employee_key,acting_as,started_by) VALUES($1,$2,$3,$4,$5) RETURNING *',[c.id,k.id,a.employeeKey,actingAs,actor.id])).rows[0];
   st.ctx.acting.set(k.id,row);
   await cycleAudit(db,actor,{action:'ACTING_STARTED',entityType:'org_node',entityId:k.id,cycleId:c.id,version:c.current_version,after:{actingAs,employee:a.employeeKey,level:k.name,from:'SEND'},scope:{node:k.id,actingFor:a.nodeId}});
  }
  // what changed, row by row (a value, a seasonality, or both)
  const changes=[];
  for(const cid of owners.keys()){const cell=st.cells.find(x=>x.id===cid);
   for(const k of kidsIn(cid)){const key=`${k.id}|${cid}`,o=before.get(key)??null,n=volOf(k,cid),sc=seasonChanged.has(key);
    if(o===n&&!sc)continue;
    changes.push({child:k.id,name:displayName(k,names),cell:cid,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,old:o,new:n,oldValue:beforeV.get(key)??null,newValue:valueOf(k,cid),valueChanged:o!==n,season:sc,
     state:rowState(st,k,{parentSent:sentBefore,sentNodes})});}}
  // D-112: a changed segment that is already with the Admin or an executive is taken back from them (said first)
  const ups=[...new Set(changes.map(ch=>ch.cell))].filter(cid=>SEGMENT_UP.includes(statusOf(segBefore,c,cid))).map(cid=>{const cell=st.cells.find(x=>x.id===cid);return {cell:cid,company:cell.company_code,channel:cell.segment_code,status:statusOf(segBefore,c,cid)};});
  if((sentBefore&&changes.length||ups.length)&&!confirm)fail('This plan is already with the next level. Confirm to overwrite the changed numbers and submit again.',409,{code:'CONFIRM_OVERWRITE',changes,segments:ups});
  if(ups.length)await pullBack(db,actor,c,ups.map(u=>u.cell),{reason:`Changed below after it was sent up: ${group.map(g=>g.name).join(', ')}`});
  if(sentBefore&&!changes.length)fail('Nothing changed since you sent it: your team already has these numbers.',409,{code:'NOTHING_CHANGED'});
  const kind=sentBefore?'RESEND':'FIRST',kids=new Map();
  for(const cid of owners.keys())for(const k of kidsIn(cid))kids.set(k.id,{k,g:owners.get(cid)});
  const told=kind==='FIRST'?[...kids.values()]:[...kids.values()].filter(({k})=>changes.some(ch=>ch.child===k.id));
  for(const g of group){
   const snapshot={};for(const [cid,gg] of owners)if(gg.id===g.id)for(const k of kidsIn(cid))snapshot[`${k.id}|${cid}`]={volume:volOf(k,cid),value:valueOf(k,cid),pcts:st.season.get(`${k.id}|${cid}`)?pct2(st.season.get(`${k.id}|${cid}`)):null};
   const mine=changes.filter(ch=>owners.get(ch.cell)?.id===g.id);
   if(kind==='RESEND'&&!mine.length)continue;
   await db.query('INSERT INTO target_send(cycle_id,plan_version,org_node_id,kind,snapshot,changes,sent_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[c.id,c.current_version,g.id,kind,JSON.stringify(snapshot),kind==='RESEND'?JSON.stringify(mine):null,actor.id]);
   const event=await cycleAudit(db,actor,{action:kind==='FIRST'?'TARGETS_SENT':'TARGETS_RESENT',entityType:'org_node',entityId:g.id,cycleId:c.id,version:c.current_version,
    before:kind==='RESEND'?{rows:mine.map(ch=>({child:ch.child,cell:ch.cell,volume:ch.old,value:ch.oldValue,state:ch.state}))}:null,
    after:{to:told.filter(x=>x.g.id===g.id).map(({k})=>({node:k.id,name:displayName(k,names)})),rows:kind==='RESEND'?mine.map(ch=>({child:ch.child,cell:ch.cell,volume:ch.new,value:ch.newValue,season:ch.season})):undefined},scope:{node:g.id}});
   for(const {k} of told.filter(x=>x.g.id===g.id)){
    const ch=changes.filter(x=>x.child===k.id),money=x=>x===null?'—':Number(x).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
    const title=kind==='FIRST'?`Your target for ${c.name} is ready. Open STAP to see it.`
     :ch.some(x=>x.valueChanged)?`Your target changed from ${ch.filter(x=>x.valueChanged).map(x=>`${money(x.old)} to ${money(x.new)} ${x.unit} (${money(x.newValue)} ${c.config.currency}, ${x.company} ${x.channel})`).join('; ')}. Please re-split.`
     :'Your seasonality changed. Please check your split.';
    for(const u of await recipientsOf(db,st,k))await db.query('INSERT INTO notification_outbox(event_id,recipient_user_id,template,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
     [event,u,kind==='FIRST'?'targets-sent':'targets-changed',JSON.stringify({title,planId:c.id,planCode:c.name,state:kind==='FIRST'?'TARGET_READY':'TARGET_CHANGED',changes:ch})]);
   }
  }
  // D-140: a level I act for, split to its people, is submitted and approved by me at once (two transitions)
  const {autoApproveAfterSend}=await import('./approvals.mjs');
  const autoApproved=await autoApproveAfterSend(db,actor,c,st,group);
  return {ok:true,kind,sentTo:[...new Map(told.map(({k})=>[rowKey(st,k),displayName(k,names)])).values()],changes,acting:missing.map(k=>({id:k.id,name:k.name,type:k.node_type})),autoApproved};
 });
}

// D-101: 12 monthly percentages, each 0–100 with at most 2 decimals, 0 outside the plan period, adding up to 100.00
// within the configured tolerance. Returns the decimals; refuses with the reason otherwise.
export function checkPcts(c,pcts){
 if(!Array.isArray(pcts)||pcts.length!==12)fail('A seasonality has 12 months.',422,{code:'SEASON_MONTHS'});
 const p=periodOf(c),out=pcts.map((x,i)=>{
  let v;try{v=D(String(x??'0'));}catch{fail(`Month ${i+1}: not a number.`,422,{code:'SEASON_NUMBER',month:i+1});}
  if(v<0n||v>HUNDRED)fail(`Month ${i+1}: a percentage is between 0 and 100.`,422,{code:'SEASON_RANGE',month:i+1});
  if(v!==D(fixed(v,2)))fail(`Month ${i+1}: at most 2 decimals.`,422,{code:'SEASON_DECIMALS',month:i+1});
  if((i+1<p.from||i+1>p.to)&&v!==0n)fail(`Month ${i+1} is outside the plan period.`,422,{code:'SEASON_PERIOD',month:i+1});
  return v;});
 const total=sum(out),tol=D(seasonToleranceOf(c.config)),gap=total-HUNDRED;
 if(gap>tol||-gap>tol)fail(`The months add up to ${fixed(total,2)} %, not 100.00 %.`,422,{code:'SEASON_TOTAL',total:fixed(total,2)});
 return out;
}
// POST cycles/:id/split/:node/seasonality {cell, child, pcts|null} — the user who sets a row's target sets that row's
// seasonality (null = back to the default). A separate record per plan version, node and cell; audited before/after.
// A changed seasonality is material for that row like a changed target (its submission is reopened, D-14).
export async function saveSeason(actor,id,nodeId,{cell,child,pcts}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true}),st=await loadState(db,c);
  requireView(actor,st.ctx,nodeId);
  const g=cellOwners(st,groupOf(st,nodeId)).get(cell);if(!g)fail('This company-channel is not part of your split.');
  requireAllocate(actor,st.ctx,g.id);
  if(!ALLOCATING_STATUSES.includes(c.status))fail('Seasonality is set while targets are being split.',409);
  requireChannelOpen(st,g.id);
  const scope=st.scopes.get(g.id);if(scope&&!EDITABLE_SCOPE.includes(scope.status))fail('This plan is submitted and locked until it is returned.',409);
  // D-102: once this level has sent to its team, a change is handed down only through Submit (with the
  // overwrite warning) — the screen keeps it as a draft until then
  if((await sentSet(db,c)).has(g.id))fail('Your team already has this plan: change the seasonality on the screen and submit it again.',409,{code:'SENT_USE_SEND'});
  const k=scopeBalance(st,g,st.cells.find(x=>x.id===cell)).kids.find(x=>x.id===child);if(!k)fail('You can only set the seasonality of your direct reports.',403);
  await setSeasonIn(db,actor,c,st,g,k,cell,pcts);
  await db.query('UPDATE scope_state SET row_version=row_version+1,updated_at=now() WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3',[c.id,c.current_version,g.id]);
  const prof=await profiles(db,c,st);
  return {ok:true,season:seasonOf(st,prof,k,g,cell)};
 });
}
// Store (or reset) one row's seasonality inside the caller's transaction; audited; a submitted child is reopened.
// Returns true when it changed.
async function setSeasonIn(db,actor,c,st,g,k,cell,pcts){
 const key=`${k.id}|${cell}`,before=st.season.get(key)||null,after=pcts===null||pcts===undefined?null:checkPcts(c,pcts);
 if((before?pct2(before).join():'')===(after?pct2(after).join():''))return false;
 if(after)await db.query(`INSERT INTO row_seasonality(cycle_id,plan_version,org_node_id,company_channel_id,pcts,updated_by) VALUES($1,$2,$3,$4,$5,$6)
  ON CONFLICT(cycle_id,plan_version,org_node_id,company_channel_id) DO UPDATE SET pcts=excluded.pcts,updated_by=excluded.updated_by,updated_at=now(),row_version=row_seasonality.row_version+1`,[c.id,c.current_version,k.id,cell,after.map(x=>fixed(x,2)),actor.id]);
 else await db.query('DELETE FROM row_seasonality WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3 AND company_channel_id=$4',[c.id,c.current_version,k.id,cell]);
 if(after)st.season.set(key,after);else st.season.delete(key);
 await cycleAudit(db,actor,{action:'SEASONALITY_SET',entityType:'org_node',entityId:k.id,cycleId:c.id,version:c.current_version,
  before:{pcts:before?pct2(before):null},after:{pcts:after?pct2(after):null,reset:!after},scope:{node:g.id,child:k.id,cell}});
 if(isScope(st.ctx.ix,k)){const s=await ensureScope(db,c,k);
  if(['SUBMITTED','UNDER_REVIEW','APPROVED'].includes(s.status))await invalidateAbove(db,actor,c,st.ctx.ix,k.id,{reason:`Seasonality of ${k.name} changed by the level above: please re-split.`,includeSelf:true,upward:false});}
 return true;
}

// SPLIT_CLEANUP Part 3 — POST split/:node/season-fill {cell, child, method, from?}: the percentages "Fill for me"
// suggests for one row in one segment. A preview only (nothing is stored: the screen shows old → new, Apply saves
// through POST …/seasonality). Methods:
//   SYSTEM     the system seasonality of the segment (what "Default" shows when no level above set its own)
//   SAME_2026  the row's own monthly shares of the closed year (Jan–Nov actual + December projected, as the chart)
//   AVG_3Y     the average of its shares over the three years (Y−3, Y−2 actual; Y−1 as above)
//   EQUAL      the same % each plan month (the last month takes the rounding)
//   COPY       another row's current %s (`from` = its node in this segment) or the segment's (`from` = 'SEGMENT')
// A row without usable history (a new person) gets the segment's seasonality and `fallback: true`.
export const FILL_METHODS=['SYSTEM','SAME_2026','AVG_3Y','EQUAL','COPY'];
export async function seasonFill(actor,id,nodeId,{cell,child,method,from=null}={}){
 if(!FILL_METHODS.includes(method))fail('Unknown fill method.',400);
 const c=await getCycle({query},id),st=await loadState({query},c);
 requireView(actor,st.ctx,nodeId);
 const g=cellOwners(st,groupOf(st,nodeId)).get(cell);if(!g)fail('This company-channel is not part of this split.');
 const cl=st.cells.find(x=>x.id===cell),kids=scopeBalance(st,g,cl).kids,k=kids.find(x=>x.id===child);if(!k)fail('Seasonality can be filled only for the rows of this split.',403);
 const prof=await profiles({query},c,st),cur=seasonOf(st,prof,k,g,cell),p=periodOf(c),months=Array.from({length:p.to-p.from+1},(_,i)=>p.from+i);
 const segment=customPctsOf(st,g.id,cell)?.pcts?pct2(customPctsOf(st,g.id,cell).pcts):sysArray(c,prof,cell);
 let pcts=null,fallback=false,source=method;
 if(method==='SYSTEM')pcts=sysArray(c,prof,cell);
 else if(method==='EQUAL')pcts=equalPctsOf(months);
 else if(method==='COPY'){
  if(from==='SEGMENT')pcts=segment;
  else{const o=kids.find(x=>x.id===from);if(!o)fail('Copy from a row of this split or the segment.',400);pcts=seasonOf(st,prof,o,g,cell).pcts;}}
 else{
  const Y=c.planning_year,sales=await rowSales({query},st,k,cl,[Y-3,Y-2,Y-1]);
  const y1=salesPcts(sales[Y-1],months);
  pcts=method==='SAME_2026'?y1:averagePcts([salesPcts(sales[Y-3],months),salesPcts(sales[Y-2],months),y1],months);
  if(!pcts){pcts=segment;fallback=true;source='SEGMENT';}}
 return {cell,child,method,source,fallback,months,old:cur.pcts,pcts,custom:cur.custom};
}
const sysArray=(c,prof,cell)=>{const a=Array(12).fill('0.00');for(const m of systemPcts(c,prof,cell))a[m.month-1]=m.pct;return a;};
const equalPctsOf=months=>{const out=Array(12).fill('0.00'),n=months.length,each=Math.floor(10000/n),last=10000-each*(n-1),txt=x=>`${Math.floor(x/100)}.${String(x%100).padStart(2,'0')}`;
 months.forEach((m,i)=>{out[m-1]=txt(i===n-1?last:each);});return out;};
// The monthly sales of a row (the people under it in this segment) per year: 12 decimals, null = month not loaded.
// From the Odoo Sales_Monthly batch in force (filtered to the segment's company and channel), else the monthly
// actuals (by person). The closed year runs through the data cutoff; its December is the projected one of the
// forecast lines (Closed − Jan–Nov), as on the chart (historyOf).
async function rowSales(db,st,k,cl,years){
 const c=st.c,Y=c.planning_year,cut=c.effective_data_cutoff_date?String(c.effective_data_cutoff_date):null;
 const leaves=leavesUnder(st.ctx.ix,k.id),keys=[...new Set(leaves.map(l=>memberOf(st,l)?.employee_key).filter(Boolean))];
 const out=Object.fromEntries(years.map(y=>[y,Array(12).fill(null)]));if(!keys.length)return out;
 const src=(await db.query("SELECT id FROM import_batch WHERE kind='sales_monthly_source' AND state='committed' ORDER BY committed_at DESC LIMIT 1")).rows[0]?.id??null;
 const rows=src?(await db.query('SELECT year,month,sum(value)::text v FROM sales_month_source WHERE import_batch_id=$1 AND year=ANY($2) AND employee_key=ANY($3) AND company_code=$4 AND segment=$5 GROUP BY year,month',[src,years,keys,cl.company_code,cl.segment_code])).rows
  :(await db.query('SELECT year,month,sum(revenue)::text v FROM actual_salesperson_month WHERE year=ANY($1) AND employee_key=ANY($2) GROUP BY year,month',[years,keys])).rows;
 const through=y=>y<Y-1?12:src?11:cut&&Number(cut.slice(0,4))===y?Math.min(11,Number(cut.slice(5,7))):cut&&Number(cut.slice(0,4))<y?0:11;
 for(const y of years)for(let m=1;m<=through(y);m++)out[y][m-1]=D('0');   // loaded months without a sale are 0, never missing
 for(const r of rows)if(r.month<=through(r.year))out[r.year][r.month-1]=D(r.v);
 const lines=leaves.map(l=>st.lines.get(l.workforce_member_id)).filter(Boolean),L=f=>{const xs=lines.map(l=>l[f]).filter(x=>x!==null&&x!==undefined);return xs.length?sum(xs.map(x=>D(x))):null;};
 const closed=L('closed_value'),ytd=L('ytd_value');if(years.includes(Y-1)&&closed!==null&&ytd!==null)out[Y-1][11]=closed-ytd;
 return out;
}
