// Phase E — reporting (§21 reports, §22 audit, §24 dashboards). Every figure is aggregated from employee-level rows
// (monthly_target, allocation leaves, forecast lines), within the actor's scope; nothing is stored twice.
import ExcelJS from 'exceljs';
import {query,fail} from '../db.mjs';
import {D,fixed,sum,div,mul} from '../engine/decimal.mjs';
import {aggregate,variance} from '../engine/calc.mjs';
import {ancestors,isScope,leavesUnder} from '../engine/hierarchy.mjs';
import {effectiveMonths,periodOf,strengthScore} from '../engine/forecast.mjs';
import {getCycle,loadCells,employeeNames} from './store.mjs';
import {visibleNodes,seesAll} from './access.mjs';
import {loadState,assignedOf} from './allocation.mjs';
import {historyLines} from './forecasts.mjs';
import {gradeWeight} from './config.mjs';

const s6=x=>fixed(x,6);
const LEVELS=['employee','team','manager','director','company','channel','group'];
// Employee rows the actor may see: leaf nodes of their scope (a salesperson: their own).
function visibleLeaves(actor,st){
 return visibleNodes(actor,st.ctx).filter(n=>n.node_type==='EMPLOYEE_ASSIGNMENT');
}
function groupKey(st,leaf,level,cell){
 const up=ancestors(st.ctx.ix,leaf.id),find=t=>up.find(a=>a.node_type===t);
 switch(level){
  case 'employee':return {key:leaf.id,name:leaf.name};
  case 'team':{const t=find('TEAM');return t?{key:t.id,name:t.name}:{key:'-',name:'—'};}
  case 'manager':{const m=find('MANAGER');return m?{key:m.id,name:m.name}:{key:'-',name:'—'};}
  case 'director':{const d=find('DIRECTOR');return {key:d.id,name:d.name};}
  case 'company':return {key:cell.company_id,name:cell.company_code,label:cell.company_name};
  case 'channel':return {key:cell.segment_id,name:cell.segment_code};
  default:return {key:'group',name:'GROUP'};
 }
}
// Monthly targets by level (§21): Σ employee rows per month, Value and Volume per unit.
export async function monthlyReport(actor,id,{level='employee'}={}){
 if(!LEVELS.includes(level))fail('Choose a level.');
 const c=await getCycle({query},id);
 // D-116: open once any segment is finalised (only finalised segments have monthly rows)
 if(c.status!=='FINALIZED'&&!(await query('SELECT 1 FROM monthly_target WHERE cycle_id=$1 AND plan_version=$2 LIMIT 1',[c.id,c.current_version])).rowCount)return {finalized:false,level,rows:[]};
 const st=await loadState({query},c),leaves=visibleLeaves(actor,st);
 if(actor.role==='Salesperson'&&!leaves.length)fail('No target is assigned to you in this cycle.',404);
 const rows=(await query('SELECT workforce_member_id m,org_node_id n,company_channel_id cell,month,value::text v,volume::text q,unit_code FROM monthly_target WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows;
 const byLeaf=new Map();for(const r of rows){if(!byLeaf.has(r.n))byLeaf.set(r.n,[]);byLeaf.get(r.n).push(r);}
 const groups=new Map();
 for(const leaf of leaves){
  const list=byLeaf.get(leaf.id)||[];if(!list.length)continue;
  const cell=st.cells.find(x=>x.id===list[0].cell),g=groupKey(st,leaf,level,cell),k=g.key;
  if(!groups.has(k))groups.set(k,{...g,months:Array.from({length:12},()=>[]),members:0});
  const G=groups.get(k);G.members++;for(const r of list)G.months[r.month-1].push({value:r.v,volume:r.q,unit:r.unit_code});
 }
 const out=[...groups.values()].map(g=>{const months=g.months.map(list=>aggregate(list));const annual=aggregate(g.months.flat());
  return {key:g.key,name:g.name,...(g.label?{label:g.label}:{}),members:g.members,annual:{value:s6(annual.value),volume:s6(annual.volume),asp:s6(annual.asp),mixedUnits:annual.mixedUnits},
   months:months.map(m=>({value:s6(m.value),volume:s6(m.volume),asp:s6(m.asp)}))};}).sort((a,b)=>a.name.localeCompare(b.name));
 const total=aggregate(out.map(r=>({value:r.annual.value,volume:r.annual.volume,unit:'*'})));
 return {finalized:true,level,currency:c.config.currency,rows:out,total:s6(total.value)};
}
export async function monthlyWorkbook(actor,id,{level='employee'}={}){
 const r=await monthlyReport(actor,id,{level});if(!r.finalized)fail('Monthly targets exist once the plan is finalized.',409);
 const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('Monthly targets');
 const M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 ws.addRow(['Name','Annual value',...M.map(m=>m+' value'),'Annual volume',...M.map(m=>m+' volume')]);
 for(const x of r.rows)ws.addRow([x.label||x.name,Number(x.annual.value),...x.months.map(m=>Number(m.value)),x.annual.volume===null?null:Number(x.annual.volume),...x.months.map(m=>m.volume===null?null:Number(m.volume))]);
 ws.getRow(1).font={bold:true};ws.views=[{state:'frozen',xSplit:1,ySplit:1}];
 return Buffer.from(await wb.xlsx.writeBuffer());
}
// KPI cards and chart series (§24) for the actor's scope.
export async function dashboard(actor,id){
 const c=await getCycle({query},id),st=await loadState({query},c),leaves=visibleLeaves(actor,st),all=seesAll(actor);
 // Before the first forecast run the history columns come straight from the sales records (no forecast yet).
 const hist=st.run?null:await historyLines({query},c),lines=st.run?st.lines:hist.lines;
 const line=l=>lines.get(l.workforce_member_id);
 const col=(list,f)=>{const v=list.map(l=>line(l)?.[f+'_value']).filter(x=>x!==null&&x!==undefined);return v.length?sum(v.map(D)):null;};
 const plan=list=>{const v=list.map(l=>st.cells.map(cell=>assignedOf(st,l.id,cell.id)?.value).find(Boolean)).filter(Boolean);return v.length?sum(v):null;};
 const refs=(await query('SELECT r.value::text v,cc.company_id,cc.segment_id FROM reference_target r JOIN company_channel cc ON cc.id=r.company_channel_id WHERE r.cycle_id=$1 AND r.version=$2',[c.id,c.reference_version])).rows;
 const visibleCells=new Set(leaves.map(l=>{const m=st.ctx.members.get(l.workforce_member_id);return m.company_id+'|'+m.segment_id;}));
 const reference=sum(refs.filter(r=>all||visibleCells.has(r.company_id+'|'+r.segment_id)).map(r=>r.v===null?null:D(r.v)),{skipMissing:true});
 const k={reference,actual2024:col(leaves,'actual_2024'),actual2025:col(leaves,'actual_2025'),ytd:col(leaves,'ytd'),closed:col(leaves,'closed'),forecast:col(leaves,'forecast'),plan:plan(leaves)};
 const members=leaves.map(l=>st.ctx.members.get(l.workforce_member_id));
 const cfg=c.config,capacity=sum(members.map(m=>{const months=m.kind==='PLANNED'?effectiveMonths(String(m.expected_joining_date),m.probation_months??cfg.probationMonths,cfg.effectiveMonthsPolicy,c.planning_year,periodOf(c)).months:periodOf(c).to-periodOf(c).from+1;return strengthScore(gradeWeight(cfg,m.grade),months);}),{skipMissing:true});
 const scopes=visibleNodes(actor,st.ctx).filter(n=>isScope(st.ctx.ix,n));
 const approved=scopes.filter(n=>['APPROVED','LOCKED'].includes(st.scopes.get(n.id)?.status)).length;
 const by=keyFn=>{const m=new Map();for(const l of leaves){const mem=st.ctx.members.get(l.workforce_member_id),key=keyFn(mem,l);if(!m.has(key))m.set(key,[]);m.get(key).push(l);}
  return [...m].map(([key,list])=>({key,actual2024:s6(col(list,'actual_2024')),actual2025:s6(col(list,'actual_2025')),ytd:s6(col(list,'ytd')),closed:s6(col(list,'closed')),forecast:s6(col(list,'forecast')),plan:s6(plan(list)),count:list.length}));};
 const code=(id,f)=>st.cells.find(x=>x[f]===id)?.[f==='company_id'?'company_code':'segment_code'];
 const monthly=c.status==='FINALIZED'?(await query('SELECT month,sum(value)::text v FROM monthly_target WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=ANY($3) GROUP BY month ORDER BY month',[c.id,c.current_version,leaves.map(l=>l.id)])).rows.map(r=>r.v):null;
 // Why a figure is empty, so the screen can say what fills it instead of a bare N/A.
 const why={},hasHistory=lines.size>0,early=['DRAFT','ADMIN_SETUP','WORKFORCE_PLANNING'].includes(c.status);
 if(k.reference===null)why.reference=['DRAFT','ADMIN_SETUP'].includes(c.status)?'NO_REFERENCE':'NO_REFERENCE_IN_SCOPE';
 for(const f of ['actual2024','actual2025','ytd','closed'])if(k[f]===null)why[f]=!leaves.length?'NO_PEOPLE':hasHistory?'NOT_IN_HISTORY':'NO_HISTORY';
 if(k.forecast===null)why.forecast=st.run?'NO_FORECAST_VALUES':'NO_FORECAST_RUN';
 if(k.plan===null)why.plan=early?'PLAN_AFTER_LAUNCH':'NOT_ALLOCATED';
 if(k.plan===null||k.closed===null)why.plannedGrowthPct=why.plan||why.closed;
 if(k.plan===null||k.forecast===null)why.forecastVariancePct=why.plan||why.forecast;
 if(k.plan===null||!k.reference)why.allocationCompletionPct=why.plan||why.reference;
 const source={history:st.run?'FORECAST_RUN':'SALES_HISTORY',run:st.run?{id:st.run.id,createdAt:st.run.created_at,provisional:st.run.provisional}:null,
  effectiveCutoff:st.run?String(st.run.effective_cutoff):hist.cutoff,provisional:st.run?st.run.provisional:hist.provisional};
 return {cycle:{status:c.status,currency:cfg.currency,planningYear:c.planning_year},source,why,
  kpis:{reference:s6(k.reference),actual2024:s6(k.actual2024),actual2025:s6(k.actual2025),ytd:s6(k.ytd),closed:s6(k.closed),forecast:s6(k.forecast),plan:s6(k.plan),
   plannedGrowthPct:s6(variance(k.plan,k.closed).pct),forecastVariance:s6(variance(k.plan,k.forecast).abs),forecastVariancePct:s6(variance(k.plan,k.forecast).pct),
   allocationCompletionPct:s6(k.plan!==null&&k.reference?mul(div(k.plan,k.reference),D('100')):null),
   headcount:members.filter(m=>m.kind==='EXISTING').length,plannedHires:members.filter(m=>m.kind==='PLANNED').length,effectiveCapacity:s6(capacity),
   approvalProgress:{approved,total:scopes.length}},
  charts:{byCompany:by(m=>code(m.company_id,'company_id')),byChannel:by(m=>code(m.segment_id,'segment_id')),
   byCategory:by((m,l)=>line(l)?.category||'—'),byGrade:by(m=>m.grade||'—'),
   recruitment:members.filter(m=>m.kind==='PLANNED').map(m=>({title:m.title,joining:String(m.expected_joining_date),grade:m.grade})),monthly}};
}
// Audit trail (§22): filters by user, action, entity, date range, version; Admin and executives see the cycle,
// directors and managers their own scope.
export async function auditTrail(actor,id,f={}){
 if(!['Admin','CCO','CFO','CEO','Director','Sales Manager'].includes(actor.role))fail('The audit trail is not available to this role.',403);
 const c=await getCycle({query},id);
 const where=['cycle_id=$1'],p=[c.id];
 const add=(sql,v)=>{p.push(v);where.push(sql.replace('?','$'+p.length));};
 if(f.action)add('action=?',f.action);if(f.user)add('actor_user_id::text=?',f.user);if(f.entity)add('entity_type=?',f.entity);
 if(f.version)add('plan_version=?',Number(f.version));if(f.from)add('created_at>=?::date',f.from);if(f.to)add("created_at<?::date+interval '1 day'",f.to);
 let rows=(await query(`SELECT id,created_at,actor_name,acting_role,action,entity_type,entity_id,plan_version,before,after,comment,scope,correlation_id FROM audit_event WHERE ${where.join(' AND ')} ORDER BY created_at DESC,id LIMIT 2000`,p)).rows;
 if(!seesAll(actor)){
  const st=await loadState({query},c),vis=new Set(visibleNodes(actor,st.ctx).map(n=>n.id));
  rows=rows.filter(r=>vis.has(r.entity_id)||vis.has(r.scope?.node)||vis.has(r.scope?.director));
 }
 if(f.company||f.channel){
  const st=await loadState({query},c);
  rows=rows.filter(r=>{const n=st.ctx.ix.byId.get(r.entity_id)||st.ctx.ix.byId.get(r.scope?.node);return n&&(!f.channel||n.segment_id===f.channel)&&(!f.company||n.company_id===f.company);});
 }
 return {rows:rows.slice(0,500),actions:[...new Set(rows.map(r=>r.action))].sort()};
}
// A salesperson's own annual and monthly target (§23), and forecast when the cycle allows it.
export async function myTargets(actor,id){
 const c=await getCycle({query},id),st=await loadState({query},c),leaves=visibleLeaves(actor,st);
 const names=await employeeNames({query});
 // D-116: a person's months are shown as soon as their segment is finalised (only finalised segments have rows)
 const rows=await Promise.all(leaves.map(async l=>{
  const m=st.ctx.members.get(l.workforce_member_id),cell=st.cells.find(x=>x.company_id===m.company_id&&x.segment_id===m.segment_id),a=assignedOf(st,l.id,cell.id),line=st.lines.get(m.id);
  const months=(await query('SELECT month,value::text v,volume::text q FROM monthly_target WHERE cycle_id=$1 AND plan_version=$2 AND workforce_member_id=$3 ORDER BY month',[c.id,c.current_version,m.id])).rows,done=c.status==='FINALIZED'||months.length>0;
  return {name:m.title,employee:names.get(m.employee_key)||m.title,company:cell.company_code,channel:cell.segment_code,finalized:done,
   history:{actual2025:line?.actual_2025_value??null,ytd:line?.ytd_value??null,closed:line?.closed_value??null},
   forecast:c.config.salespersonCanViewForecast||actor.role!=='Salesperson'?line?.forecast_value??null:undefined,
   annual:done&&a?{value:s6(a.value),volume:s6(a.volume),asp:s6(a.asp)}:null,months:months.map(r=>({month:r.month,value:r.v,volume:r.q}))};
 }));
 return {finalized:c.status==='FINALIZED'||rows.some(x=>x.finalized),year:c.planning_year,currency:c.config.currency,rows};
}
