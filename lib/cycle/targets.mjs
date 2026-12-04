// UX redesign slice 9 (D-94): Monthly Targets (Director / Senior Manager / Manager) and My Target (Salesperson).
// Read-only views of the monthly_target rows written by finalization (finalize.mjs) — nothing is recomputed here
// except sums of those rows in the decimal engine: a scope's months = Σ its people's months (one company-channel,
// so one unit), the annual = Σ the months, ASP = Σ value ÷ Σ volume (calc.aggregate, weighted, N/A for mixed units),
// % = each month's share of the annual (2 decimals, largest remainder, adds up to exactly 100.00).
// Before finalization the overview says who still has to approve (the CCO → CFO → CEO line of slice 7).
// Authorization: the actor's organizational scope (access.mjs); a salesperson sees only their own rows.
import ExcelJS from 'exceljs';
import {query} from '../db.mjs';
import {fail} from '../errors.mjs';
import {D,fixed} from '../engine/decimal.mjs';
import {aggregate} from '../engine/calc.mjs';
import {distribute} from '../engine/monthly-distribution.mjs';
import {periodOf} from '../engine/forecast.mjs';
import {ancestors,isScope,leavesUnder,subtree} from '../engine/hierarchy.mjs';
import {employeeOf} from '../segment-scope.mjs';
import {getCycle,employeeNames} from './store.mjs';
import {loadState,assignedOf} from './allocation.mjs';
import {visibleNodes,requireView,seesAll,ROLE_NODE} from './access.mjs';
import {executiveLine} from './tower.mjs';
import {sheetName} from './split.mjs';
import {translate,gradeLabel} from '../i18n/messages.mjs';

const s6=x=>fixed(x,6);
const HUNDRED=D('100');
// "This month" (pure): the current month when today falls in the plan period; before it, the first month of the
// period ("first"); after it, none.
export function currentMonth(today,year,period){
 const y=Number(String(today).slice(0,4)),m=Number(String(today).slice(5,7));
 if(y<year||(y===year&&m<period.from))return {month:period.from,kind:'first'};
 if(y===year&&m<=period.to)return {month:m,kind:'this'};
 return null;
}
const tripoliToday=async()=>(await query("SELECT (now() AT TIME ZONE 'Africa/Tripoli')::date::text d")).rows[0].d;
async function rowsOf(c){
 return (await query('SELECT workforce_member_id m,org_node_id n,company_channel_id cell,month,value::text v,volume::text q,unit_code u FROM monthly_target WHERE cycle_id=$1 AND plan_version=$2 ORDER BY month',[c.id,c.current_version])).rows;
}
const cycleInfo=c=>({id:c.id,name:c.name,year:c.planning_year,status:c.status,currency:c.config.currency,period:periodOf(c),
 moneyDecimals:c.config.moneyDecimals??2,volumeDecimals:c.config.volumeDecimals??2});
// D-95: the whole group, one sheet per company-channel = Σ every person's monthly rows of that company-channel. Only
// for those who see the whole plan (Admin, CCO, CFO, CEO: access.seesAll); everyone else is refused (403).
export const GROUP='group';
const requireGroup=actor=>{if(!seesAll(actor))fail('Only the Admin and the executives see the whole group.',403);};
function groupView(c,st,cell,rows){
 const list=rows.filter(r=>r.cell===cell.id);if(!list.length)return null;
 return {id:GROUP,name:cell.company_code+' '+cell.segment_code,cell:cell.id,unit:cell.unit_code,
  info:{plan:c.name,year:c.planning_year,company:cell.company_code,channel:cell.segment_code,level:'GROUP',owner:null,status:c.status,grade:null,people:new Set(list.map(r=>r.m)).size},
  ...sheetOf(c,list),approved:null};
}
const cellsWithRows=(st,rows)=>st.cells.filter(cell=>rows.some(r=>r.cell===cell.id)).sort((a,b)=>(a.company_code+a.segment_code).localeCompare(b.company_code+b.segment_code));
// The scopes the actor answers for (their own Director / Senior Manager / Manager node); everyone who sees the whole
// plan gets the directors (and, first, the whole group per company-channel, D-95).
function ownScopes(actor,st){
 if(seesAll(actor))return st.ctx.nodes.filter(n=>n.node_type==='DIRECTOR');
 const key=employeeOf(actor),type=ROLE_NODE[actor.role];
 return type&&key?st.ctx.ix.nodes.filter(n=>n.node_type===type&&n.responsible_employee_key===key):[];
}
// The month table of a set of monthly_target rows (one company-channel).
function sheetOf(c,list){
 const p=periodOf(c),months=[];
 for(let m=p.from;m<=p.to;m++){const a=aggregate(list.filter(r=>r.month===m).map(r=>({value:r.v,volume:r.q,unit:r.u})));months.push({month:m,value:a.value,volume:a.mixedUnits?null:a.volume});}
 const total=aggregate(list.map(r=>({value:r.v,volume:r.q,unit:r.u})));
 const pct=total.value!==null&&total.value>0n&&months.every(x=>x.value!==null)?distribute(HUNDRED,months.map(x=>x.value),2):null;
 return {months:months.map((x,i)=>({month:x.month,pct:pct?s6(pct[i]):null,value:s6(x.value),volume:s6(x.volume)})),
  total:{value:s6(total.value),volume:total.mixedUnits?null:s6(total.volume),asp:total.mixedUnits?null:s6(total.asp),mixedUnits:total.mixedUnits}};
}
const locked=async c=>({status:c.status,executive:await executiveLine(c)});
// D-116: a segment's monthly targets are published as soon as the CEO approves that segment (not only once the
// whole plan is final): the pages open when any segment is finalised and show the rows that exist.
const published=async c=>c.status==='FINALIZED'||!!(await query("SELECT 1 FROM segment_state WHERE cycle_id=$1 AND plan_version=$2 AND status='FINALIZED' LIMIT 1",[c.id,c.current_version])).rowCount;
// GET /cycles/:id/targets — what the page lists: my scopes, my people, me; or the locked state.
export async function targetsOverview(actor,id){
 const c=await getCycle({query},id),cycle=cycleInfo(c);
 if(!await published(c))return {cycle,finalized:false,locked:await locked(c)};
 const st=await loadState({query},c),rows=await rowsOf(c),names=await employeeNames({query});
 const vis=visibleNodes(actor,st.ctx),leaves=vis.filter(n=>n.node_type==='EMPLOYEE_ASSIGNMENT');
 if(actor.role==='Salesperson'&&!leaves.length)fail('No target is assigned to you in this cycle.',404);
 const byLeaf=new Map();for(const r of rows){if(!byLeaf.has(r.n))byLeaf.set(r.n,[]);byLeaf.get(r.n).push(r);}
 const cellOf=id=>st.cells.find(x=>x.id===id),key=employeeOf(actor);
 const people=leaves.filter(l=>byLeaf.has(l.id)).map(l=>{const list=byLeaf.get(l.id),cell=cellOf(list[0].cell),m=st.ctx.members.get(l.workforce_member_id),a=aggregate(list.map(r=>({value:r.v,volume:r.q,unit:r.u})));
  const up=ancestors(st.ctx.ix,l.id).find(x=>x.node_type!=='EMPLOYEE_ASSIGNMENT');
  return {id:l.id,name:l.name,grade:m?.grade??null,kind:m?.kind??null,cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,
   under:up?{id:up.id,type:up.node_type,name:up.name}:null,me:!!key&&m?.employee_key===key,annual:{value:s6(a.value),volume:a.mixedUnits?null:s6(a.volume)}};})
  .sort((a,b)=>(a.under?.name||'').localeCompare(b.under?.name||'')||a.name.localeCompare(b.name));
 const group=seesAll(actor)?cellsWithRows(st,rows).map(cell=>({id:GROUP,type:'GROUP',name:null,owner:null,cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code})):[];
 const scopes=actor.role==='Salesperson'?[]:[...group,...ownScopes(actor,st).flatMap(n=>{const ids=new Set(leavesUnder(st.ctx.ix,n.id).map(l=>l.id));
  const cells=[...new Set(rows.filter(r=>ids.has(r.n)).map(r=>r.cell))].map(cellOf).sort((a,b)=>(a.company_code+a.segment_code).localeCompare(b.company_code+b.segment_code));
  return cells.map(cell=>({id:n.id,type:n.node_type,name:n.name,owner:names.get(n.responsible_employee_key)??null,cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code}));})];
 return {cycle,finalized:true,partial:c.status!=='FINALIZED',locked:c.status!=='FINALIZED'?await locked(c):null,scopes,people,current:currentMonth(await tripoliToday(),c.planning_year,periodOf(c))};
}
// One sheet: the info block and the monthly split of a person or a scope in one company-channel.
function viewOf(c,st,node,cell,rows,names){
 const ids=new Set(leavesUnder(st.ctx.ix,node.id).map(l=>l.id)),list=rows.filter(r=>ids.has(r.n)&&r.cell===cell.id);
 if(!list.length)return null;
 const leaf=node.node_type==='EMPLOYEE_ASSIGNMENT',m=leaf?st.ctx.members.get(node.workforce_member_id):null,a=leaf?assignedOf(st,node.id,cell.id):null;
 const info={plan:c.name,year:c.planning_year,company:cell.company_code,channel:cell.segment_code,level:node.node_type,
  owner:leaf?node.name:names.get(node.responsible_employee_key)??null,status:c.status,grade:m?.grade??null,people:leaf?1:new Set(list.map(r=>r.m)).size};
 // a person's approved annual (the allocation the CEO approved), shown beside Σ months: they are equal by finalization
 return {id:node.id,name:node.name,cell:cell.id,unit:cell.unit_code,info,...sheetOf(c,list),approved:a?{value:s6(a.value),volume:s6(a.volume)}:null};
}
// GET /cycles/:id/targets/:node?cell= — a person or a scope the actor may see.
export async function targetView(actor,id,nodeId,{cell:cellId}={}){
 const c=await getCycle({query},id);
 if(nodeId===GROUP)requireGroup(actor);
 if(!await published(c))fail('Monthly targets exist once the plan has its final approval.',409);
 const st=await loadState({query},c);
 if(nodeId===GROUP){const rows=await rowsOf(c),cells=cellsWithRows(st,rows);
  if(!cells.length)fail('No monthly target is assigned here.',404);
  const cell=cells.find(x=>x.id===cellId)||cells[0];
  return {cycle:cycleInfo(c),cells:cells.map(x=>({id:x.id,company:x.company_code,channel:x.segment_code})),...groupView(c,st,cell,rows),
   current:currentMonth(await tripoliToday(),c.planning_year,periodOf(c))};}
 requireView(actor,st.ctx,nodeId);
 const node=st.ctx.ix.byId.get(nodeId);
 if(node.node_type!=='EMPLOYEE_ASSIGNMENT'&&!isScope(st.ctx.ix,node))fail('This level has no monthly targets.',404);
 const rows=await rowsOf(c),names=await employeeNames({query}),ids=new Set(leavesUnder(st.ctx.ix,node.id).map(l=>l.id));
 const cells=[...new Set(rows.filter(r=>ids.has(r.n)).map(r=>r.cell))].map(x=>st.cells.find(y=>y.id===x));
 if(!cells.length)fail('No monthly target is assigned here.',404);
 const cell=cells.find(x=>x.id===cellId)||cells[0];
 return {cycle:cycleInfo(c),cells:cells.map(x=>({id:x.id,company:x.company_code,channel:x.segment_code})),...viewOf(c,st,node,cell,rows,names),
  current:currentMonth(await tripoliToday(),c.planning_year,periodOf(c))};
}

// ------------------------------------------------------------------ Excel export: one sheet per scope / person
const MONEY='#,##0.00',PCT='0.00',VOL='#,##0.##';
const num=x=>x===null||x===undefined?null:Number(x);
function writeSheet(ws,v,L,cur){
 const tr=(k,p)=>translate(L,k,p||{});
 const head=r=>{r.font={bold:true};r.eachCell(cl=>{cl.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFD9D9D9'}};});};
 {const r=ws.addRow([tr('mt.x.title')]);r.font={bold:true,size:12};}
 const i=v.info;
 for(const [k,val] of [['split.info.plan',i.plan],['split.info.year',i.year],['split.info.company',i.company],['split.info.channel',i.channel],
  ['split.info.level',tr('node.'+i.level)],['split.info.owner',i.owner||'—'],...(i.grade?[['split.col.grade',gradeLabel(L,i.grade)]]:[]),['split.info.status',tr('status.'+i.status)]]){const r=ws.addRow([tr(k),val]);r.getCell(1).font={bold:true};}
 ws.addRow([]);
 head(ws.addRow([tr('split.col.month'),tr('split.col.pct'),`${tr('split.col.volume')} (${v.unit})`,`${tr('split.col.value')} (${cur})`]));
 for(const m of v.months){const r=ws.addRow([tr('month.'+m.month),num(m.pct),num(m.volume),num(m.value)]);r.getCell(2).numFmt=PCT;r.getCell(3).numFmt=VOL;r.getCell(4).numFmt=MONEY;}
 const t=ws.addRow([tr('alloc.total'),v.months.every(m=>m.pct!==null)?100:null,num(v.total.volume),num(v.total.value)]);t.font={bold:true};t.getCell(2).numFmt=PCT;t.getCell(3).numFmt=VOL;t.getCell(4).numFmt=MONEY;
 ws.getColumn(1).width=24;for(let k=2;k<=4;k++)ws.getColumn(k).width=18;
 ws.views=[{rightToLeft:L==='ar'}];
}
// GET /cycles/:id/targets/export?lang=&node= — my scopes (or the given node) and every person below I may see.
export async function targetsWorkbook(actor,id,{lang='en',node:nodeId=null}={}){
 const L=lang==='ar'?'ar':'en';
 const c=await getCycle({query},id);
 if(!await published(c))fail('Monthly targets exist once the plan has its final approval.',409);
 if(nodeId===GROUP)requireGroup(actor);
 const st=await loadState({query},c);if(nodeId&&nodeId!==GROUP)requireView(actor,st.ctx,nodeId);
 const vis=new Set(visibleNodes(actor,st.ctx).map(n=>n.id)),rows=await rowsOf(c),names=await employeeNames({query});
 const wb=new ExcelJS.Workbook();wb.creator='STAP';wb.created=new Date();
 const used=new Set();
 // D-95: the whole group first (Admin and executives), one sheet per company-channel
 if(seesAll(actor)&&(!nodeId||nodeId===GROUP))for(const cell of cellsWithRows(st,rows))
  writeSheet(wb.addWorksheet(sheetName(used,`${translate(L,'mt.group')} ${cell.company_code} ${cell.segment_code}`)),groupView(c,st,cell,rows),L,c.config.currency);
 if(nodeId===GROUP)return Buffer.from(await wb.xlsx.writeBuffer());
 const roots=nodeId?[st.ctx.ix.byId.get(nodeId)]:actor.role==='Salesperson'?st.ctx.ix.nodes.filter(n=>vis.has(n.id)):ownScopes(actor,st);
 const nodes=[...new Map(roots.flatMap(r=>subtree(st.ctx.ix,r.id)).filter(n=>vis.has(n.id)&&(n.node_type==='EMPLOYEE_ASSIGNMENT'||roots.includes(n))).map(n=>[n.id,n])).values()];
 if(!nodes.length&&!wb.worksheets.length)fail('No monthly target is assigned to you in this cycle.',404);
 for(const n of nodes)for(const cell of st.cells){const v=viewOf(c,st,n,cell,rows,names);if(!v)continue;
  const ws=wb.addWorksheet(sheetName(used,n.node_type==='EMPLOYEE_ASSIGNMENT'?n.name:`${n.name} ${cell.company_code} ${cell.segment_code}`));
  writeSheet(ws,v,L,c.config.currency);
 }
 if(!wb.worksheets.length)fail('No monthly target is assigned to you in this cycle.',404);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
