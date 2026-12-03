// Top-down forecast for a cycle (forecastMethod TOP_DOWN_TREND_2027, D-105…D-111): gathers the inputs from the
// database — the Sales_Monthly import in force (else the monthly actuals, segment from the team), the cycle's workforce
// and joining dates — and runs the pure engine lib/engine/prognosis.mjs. Nothing is stored here; forecasts.mjs stores
// the run.
import {D,fixed} from '../engine/decimal.mjs';
import {topDownPrognosis,personExplanation,cellSummary,SEGMENTS,METHOD} from '../engine/prognosis.mjs';
import {loadSource} from '../prognosis-source.mjs';
import {aspUpliftOf,closedDecemberOf} from './config.mjs';

const s6=x=>fixed(x,6);
// Monthly rows from the existing actuals when no Sales_Monthly import is committed: salesperson months (segment of
// the team), unassigned team months and segment-level months (no person).
async function actualRows(db,years){
 return (await db.query(`SELECT year,month,company,segment,employee_key,value::text v,volume::text q FROM (
   SELECT a.year,a.month,c.code company,s.code segment,a.employee_key,a.revenue value,a.volume FROM actual_salesperson_month a JOIN sales_team t ON t.key=a.team_key JOIN company c ON c.id=t.company_id JOIN segment s ON s.id=t.segment_id
   UNION ALL SELECT u.year,u.month,c.code,s.code,NULL,u.revenue,u.volume FROM actual_team_unassigned_month u JOIN sales_team t ON t.key=u.team_key JOIN company c ON c.id=t.company_id JOIN segment s ON s.id=t.segment_id
   UNION ALL SELECT g.year,g.month,c.code,s.code,NULL,g.revenue,g.volume FROM actual_segment_month g JOIN company c ON c.id=g.company_id JOIN segment s ON s.id=g.segment_id) x WHERE year=ANY($1)`,[years])).rows
  .map(r=>({year:r.year,month:r.month,company:r.company,segment:r.segment,employeeKey:r.employee_key,value:D(r.v),volume:r.q===null?null:D(r.q)}));
}
// Joining date (D-108): a non-inferred employment start (HR date or an Admin edit = the per-person override), else the
// People import (first sale), else the first month with own sales, else the inferred start.
export function joiningOf(m,source,firstSale){
 const es=m.employment_start?String(m.employment_start).slice(0,10):null;
 if(es&&!m.employment_start_inferred)return {date:es,source:'WORKFORCE'};
 const p=m.employee_key!==null?source?.people.get(m.employee_key):null;
 if(p?.joining)return {date:p.joining,source:'PEOPLE_IMPORT'};
 if(firstSale.has(m.employee_key))return {date:firstSale.get(m.employee_key),source:'FIRST_SALE'};
 return es?{date:es,source:'INFERRED'}:{date:null,source:null};
}
// members: workforce rows (EXISTING ACTIVE/FILLED, filled hires, PLANNED); cells: active company_channel rows.
export async function topDownCompute(db,cycle,{members,cells}){
 const Y=cycle.planning_year,source=await loadSource(db);
 const rows=source?source.rows:await actualRows(db,[Y-3,Y-2,Y-1]);
 const tdCells=cells.filter(c=>SEGMENTS.includes(c.segment_code)).map(c=>({id:c.id,company:c.company_code,segment:c.segment_code,unit:c.unit_code}));
 const firstSale=new Map();
 for(const r of [...rows].sort((a,b)=>a.year-b.year||a.month-b.month))if(r.employeeKey!==null&&r.value!==0n&&!firstSale.has(r.employeeKey))firstSale.set(r.employeeKey,`${r.year}-${String(r.month).padStart(2,'0')}-01`);
 const cellOfMember=m=>{const x=cells.find(c=>c.company_id===m.company_id&&c.segment_id===m.segment_id);return x&&tdCells.find(c=>c.id===x.id);};
 const people=[],joinings=new Map();
 for(const m of members){
  const cell=cellOfMember(m);if(!cell)continue;
  const planned=m.kind==='PLANNED'&&!(m.status==='FILLED'&&m.employee_key);
  const j=planned?{date:m.expected_joining_date?String(m.expected_joining_date).slice(0,10):null,source:'PLANNED'}:joiningOf(m,source,firstSale);
  joinings.set(m.id,j);
  people.push({id:m.id,employeeKey:planned?null:m.employee_key,cell:cell.id,joining:j.date,planned});
 }
 const closedDecember=closedDecemberOf(cycle.config),uplift=D(aspUpliftOf(cycle.config));
 const res=topDownPrognosis({rows,cells:tdCells,people,year:Y,uplift,closedDecember});
 const cutoff=closedDecember==='ACTUAL'?`${Y-1}-12-31`:`${Y-1}-11-30`;
 return {res,source:source?{batch:source.batch,committedAt:source.committedAt}:{batch:null,actuals:true},joinings,cutoff,provisional:closedDecember!=='ACTUAL',rowsUsed:rows.length};
}
// Forecast-line values for one person of a top-down result (cycle_forecast_line columns + explanation).
export function lineOf(p,res,joining){
 const cell=res.cells.find(c=>c.id===p.cell),flags=[...p.flags];
 if(joining?.source==='FIRST_SALE'||joining?.source==='INFERRED')flags.push('JOINING_FROM_SALES');
 return {category:'T',method:METHOD,
  actual:{y3:{value:p.actualY3??null,volume:p.actualY3Volume??null},y2:{value:p.actualY2??null,volume:p.actualY2Volume??null}},
  ytd:{value:p.ytd??null,volume:p.ytdVolume??null},closed:{value:p.closed??null,volume:p.closedVolume??null},
  forecast:{value:p.prognosis,volume:p.volume27,asp:p.asp27},
  explanation:{...personExplanation(p,cell),joiningSource:joining?.source??null},warnings:[...new Set(flags)]};
}
export {cellSummary,s6};
