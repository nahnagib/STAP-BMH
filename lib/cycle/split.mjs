// UX redesign slice 4 (D-88): Split Target in the style of the 2026 plan workbook. The planning table of a scope
// (allocation.mjs tableFrom) plus, read-only from the server's engines: the info block, the seasonality of the
// company-channel (seasonality profile of the plan's forecast run × eligible days of the plan period) and the monthly
// split of the scope and of each row (monthly-distribution engine, the same function as finalization). The page never
// computes a month itself. The Excel export writes the same layout, one sheet per scope and company-channel.
import ExcelJS from 'exceljs';
import {query} from '../db.mjs';
import {fail} from '../errors.mjs';
import {D,fixed,sum,ONE} from '../engine/decimal.mjs';
import {eligibleDays,weightsFor,distribute} from '../engine/monthly-distribution.mjs';
import {periodOf} from '../engine/forecast.mjs';
import {cellsOf,isScope,subtree} from '../engine/hierarchy.mjs';
import {getCycle,employeeNames} from './store.mjs';
import {loadState,tableFrom} from './allocation.mjs';
import {monthsOf,monthsByPcts,targetFrom} from './finalize.mjs';
import {requireView,visibleNodes} from './access.mjs';
import {translate} from '../i18n/messages.mjs';

const s6=x=>fixed(x,6);
const HUNDRED=D('100');
// Seasonality per cell: indices and the profile level of the forecast run fixed on the plan version.
export async function profiles(db,c,st){
 const v=st.run?.seasonality_version,out=new Map();
 if(v)for(const r of (await db.query('SELECT company_id,segment_id,level,indices FROM seasonality_profile WHERE cycle_id=$1 AND version=$2',[c.id,v])).rows){
  const cell=st.cells.find(x=>x.company_id===r.company_id&&x.segment_id===r.segment_id);if(cell)out.set(cell.id,{level:r.level,indices:r.indices.map(x=>D(x))});}
 return id=>out.get(id)||{level:'NEUTRAL',indices:Array(12).fill(ONE)};
}
// Month shares in percent (2 decimals, largest remainder: they add up to exactly 100.00) of a set of weights.
export const percents=w=>sum(w)>0n?distribute(HUNDRED,w,2):null;
// The months of one annual figure, or why there are none.
export function monthsFor(c,indices,plan,from=null,pcts=null){
 if(!plan||plan.value===null||plan.value===undefined)return {months:null,note:'NO_TARGET'};
 try{const a={value:D(plan.value),volume:plan.volume===null||plan.volume===undefined?null:D(plan.volume),asp:plan.asp===null||plan.asp===undefined?null:D(plan.asp)};
  const m=pcts?monthsByPcts(c,pcts,a,from):monthsOf(c,indices,a,from),pct=percents(m.weights),p=periodOf(c);
  return {months:m.values.map((v,i)=>({month:i+1,pct:pct?s6(pct[i]):null,value:s6(v),volume:m.volumes?s6(m.volumes[i]):null})).filter(x=>x.month>=p.from&&x.month<=p.to),
   total:{value:s6(sum(m.values)),volume:m.volumes?s6(sum(m.volumes)):null}};}
 catch(e){if(e.code==='NO_ELIGIBLE_MONTH')return {months:null,note:'NO_ELIGIBLE_MONTH'};throw e;}
}
// Everything the Split Target page shows for one scope and one company-channel.
export function splitExtras(st,t,prof){
 const c=st.c,cell=st.cells.find(x=>x.id===t.cell),{level,indices}=prof(cell.id),p=periodOf(c);
 const pct=percents(weightsFor(indices,eligibleDays(c.planning_year,null,p)));
 const months=pct?pct.map((x,i)=>({month:i+1,pct:s6(x)})).filter(x=>x.month>=p.from&&x.month<=p.to):[];
 const seasonality={level,months,total:pct?s6(sum(pct)):null,ok:!!pct&&sum(pct)===HUNDRED};
 // D-119: the bar is in volume — the scope's annual plan is its assigned volume, worth its assigned value
 const scopePlan=t.balance?.assigned!==null&&t.balance?.assigned!==undefined?{value:t.balance.worth?.assigned??null,volume:t.balance.assigned,asp:t.scopeAsp}:null;
 const rows={};
 for(const r of t.rows){const leaf=r.type==='EMPLOYEE_ASSIGNMENT',node=st.ctx.ix.byId.get(r.id);
  rows[r.id]=monthsFor(c,indices,r.plan,leaf?targetFrom(c,st.ctx.members.get(node.workforce_member_id)):null);}
 const info={plan:c.name,year:c.planning_year,company:cell.company_code,channel:cell.segment_code,level:t.node.type,
  owner:t.node.owner?.name??t.node.slot?.holder??null,status:t.scope?.status??'NOT_STARTED',
  notes:{provisional:!!t.cycle.provisional,cutoff:t.cycle.effectiveCutoff,period:t.cycle.period,sentAt:t.send?.sentAt??null}};
 return {info,seasonality,monthly:{scope:monthsFor(c,indices,scopePlan),rows}};
}
// GET scopes/:node — the planning table with the Split Target extras.
export async function splitTable(actor,id,nodeId,{cell}={}){
 const c=await getCycle({query},id),st=await loadState({query},c);
 const t=await tableFrom(actor,st,nodeId,{cell,names:await employeeNames({query})});
 return {...t,...splitExtras(st,t,await profiles({query},c,st))};
}

// ------------------------------------------------------------------ Excel export (no import in this phase)
const MONEY='#,##0.00',PCT='0.00',VOL='#,##0.##';
const num=x=>x===null||x===undefined?null:Number(x);
const pctOf=(a,b)=>a===null||a===undefined||b===null||b===undefined||Number(b)===0?null:(Number(a)/Number(b)-1)*100;
export function sheetName(used,raw){
 let n=String(raw).replace(/[\\/?*[\]:]/g,' ').replace(/\s+/g,' ').trim().slice(0,31)||'Sheet';
 for(let i=2;used.has(n.toLowerCase());i++)n=`${n.slice(0,27)} (${i})`;
 used.add(n.toLowerCase());return n;
}
function writeSheet(ws,t,x,L){
 const tr=(k,v)=>translate(L,k,v);
 const head=r=>{r.font={bold:true};r.eachCell(cl=>{cl.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFD9D9D9'}};});};
 const title=s=>{const r=ws.addRow([s]);r.font={bold:true,size:12};};
 title(tr('split.x.title'));
 // 1. info block
 const st=x.info;
 for(const [k,v] of [['split.info.plan',st.plan],['split.info.year',st.year],['split.info.company',st.company],['split.info.channel',st.channel],
  ['split.info.level',tr('node.'+st.level)],['split.info.owner',st.owner||'—'],['split.info.status',tr('scope.'+st.status)],
  ['split.info.notes',st.notes.provisional?tr('split.info.provisional',{}):'']]){const r=ws.addRow([tr(k),v]);r.getCell(1).font={bold:true};}
 ws.addRow([]);
 // 2. seasonality
 title(tr('split.season.title'));head(ws.addRow([tr('split.col.month'),tr('split.col.pct')]));
 for(const m of x.seasonality.months){const r=ws.addRow([tr('month.'+m.month),num(m.pct)]);r.getCell(2).numFmt=PCT;}
 {const r=ws.addRow([tr('alloc.total'),num(x.seasonality.total),x.seasonality.ok?'OK':'']);r.font={bold:true};r.getCell(2).numFmt=PCT;}
 ws.addRow([]);
 // 3. people grid
 title(tr('split.grid.title'));
 const yr=t.cycle.year;
 // SPLIT_CLEANUP Part 2: no Grade / level column; the closed year is the "{y} Forecast" (Jan–Nov actual + December projected)
 head(ws.addRow([tr('split.col.person'),tr('split.col.company'),tr('split.col.volY',{y:yr-2}),tr('split.col.valY',{y:yr-2}),tr('split.col.fcVolY',{y:yr-1}),tr('split.col.fcValY',{y:yr-1}),
  tr('split.col.forecast'),tr('split.col.tVol'),tr('split.col.asp'),tr('split.col.tVal'),tr('split.col.vsF'),tr('split.col.reason')]));
 const first=ws.rowCount+1;
 for(const r of t.rows){const c=r.columns,row=ws.addRow([r.name,st.company,
  num(c.actual2025.volume),num(c.actual2025.value),num(c.closed.volume),num(c.closed.value),num(c.forecast.value),num(r.plan?.volume),num(r.plan?.asp??t.scopeAsp),num(r.plan?.value),pctOf(r.plan?.value,c.forecast.value),r.plan?.justification||'']);
  [4,6,7,9,10].forEach(i=>row.getCell(i).numFmt=MONEY);[3,5,8].forEach(i=>row.getCell(i).numFmt=VOL);row.getCell(11).numFmt=PCT;}
 const n=t.node.columns,tv=t.balance?.worth?.distributed??null,tot=ws.addRow([tr('alloc.total'),'',num(n.actual2025.volume),num(n.actual2025.value),num(n.closed.volume),num(n.closed.value),num(n.forecast.value),
  num(t.balance?.distributed),num(t.scopeAsp),num(tv),pctOf(tv,n.forecast.value),'']);   // D-119: volume (the plan) and what it is worth
 tot.font={bold:true};[4,6,7,9,10].forEach(i=>tot.getCell(i).numFmt=MONEY);[3,5,8].forEach(i=>tot.getCell(i).numFmt=VOL);tot.getCell(11).numFmt=PCT;
 ws.addRow([]);
 // 4. monthly split of the whole scope
 title(tr('split.month.title'));head(ws.addRow([tr('split.col.month'),tr('split.col.pct'),tr('split.col.volume'),tr('split.col.value')]));
 const sm=x.monthly.scope;
 if(sm.months){for(const m of sm.months){const r=ws.addRow([tr('month.'+m.month),num(m.pct),num(m.volume),num(m.value)]);r.getCell(2).numFmt=PCT;r.getCell(3).numFmt=VOL;r.getCell(4).numFmt=MONEY;}
  const r=ws.addRow([tr('alloc.total'),100,num(sm.total.volume),num(sm.total.value)]);r.font={bold:true};r.getCell(2).numFmt=PCT;r.getCell(3).numFmt=VOL;r.getCell(4).numFmt=MONEY;}
 else ws.addRow([tr('split.month.none')]);
 ws.getColumn(1).width=30;for(let i=2;i<=12;i++)ws.getColumn(i).width=15;ws.getColumn(12).width=36;
 ws.views=[{rightToLeft:L==='ar'}];
 return first;
}
// GET scopes/:node/export — the scope and every scope below it the actor may see, one sheet per company-channel.
export async function splitWorkbook(actor,id,nodeId,{lang='en'}={}){
 const L=lang==='ar'?'ar':'en';
 const c=await getCycle({query},id),st=await loadState({query},c);
 requireView(actor,st.ctx,nodeId);
 const node=st.ctx.ix.byId.get(nodeId);if(!isScope(st.ctx.ix,node))fail('This level has no split to export.',404);
 const vis=new Set(visibleNodes(actor,st.ctx).map(n=>n.id)),names=await employeeNames({query}),prof=await profiles({query},c,st);
 const wb=new ExcelJS.Workbook();wb.creator='STAP';wb.created=new Date();
 const used=new Set();
 for(const n of subtree(st.ctx.ix,nodeId).filter(n=>vis.has(n.id)&&isScope(st.ctx.ix,n)))for(const cell of cellsOf(st.ctx.ix,n.id,st.cells)){
  const t=await tableFrom(actor,st,n.id,{cell:cell.id,names});
  writeSheet(wb.addWorksheet(sheetName(used,`${n.name} ${cell.company_code} ${cell.segment_code}`)),t,splitExtras(st,t,prof),L);
 }
 return Buffer.from(await wb.xlsx.writeBuffer());
}
