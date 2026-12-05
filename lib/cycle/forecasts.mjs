// Forecasting service: loads history and workforce, runs the pure engines (lib/engine/forecast.mjs,
// seasonality.mjs) and stores an immutable run (cycle_forecast_run / cycle_forecast_line). A run is never edited;
// recalculation creates a new run. The plan version points at the run its workforce gate produced (§12.4).
import crypto from 'node:crypto';
import {fail} from '../errors.mjs';
import {D,fixed,sum,div} from '../engine/decimal.mjs';
import {addDays} from '../engine/dates.mjs';
import {resolveProfile,seriesFrom} from '../engine/seasonality.mjs';
import {forecastExisting,newHireForecasts,closedYear,periodActual,periodOf} from '../engine/forecast.mjs';
import {aggregate} from '../engine/calc.mjs';
import {gradeWeight,forecastMethodOf} from './config.mjs';
import {METHOD as TOP_DOWN} from '../engine/prognosis.mjs';
import {topDownCompute,lineOf,cellSummary} from './topdown.mjs';
import {sourceInForce} from '../prognosis-source.mjs';
import {query,transaction} from '../db.mjs';
import {loadCells,cellOf,getCycle,loadTree} from './store.mjs';
import {visibleNodes,directorNodeOf,seesAll} from './access.mjs';
import {effectiveCutoff} from './cycle.mjs';
import {cycleAudit} from './audit.mjs';

const s6=x=>fixed(x,6);
// ASP basis stored only when it differs from the value (D-51); null = the whole value has a known volume.
const basis=t=>t?.aspBasis===null||t?.aspBasis===undefined||t.aspBasis===t.value?null:s6(t.aspBasis);
// Months loaded per year (max month with any actual), only months that start on or before the cutoff.
export async function loadedMonths(db,cutoff){
 const rows=(await db.query(`SELECT year,max(month) m FROM (SELECT year,month FROM actual_salesperson_month UNION ALL SELECT year,month FROM actual_team_unassigned_month UNION ALL SELECT year,month FROM actual_segment_month) x
  WHERE make_date(year,month,1)<=$1::date GROUP BY year`,[cutoff])).rows;
 return Object.fromEntries(rows.map(r=>[r.year,r.m]));
}
// Monthly sales per company-channel (team actuals + segment-level history), for seasonality (§10).
async function cellSales(db,years){
 return (await db.query(`SELECT company_id,segment_id,year,month,sum(revenue)::text value FROM (
   SELECT t.company_id,t.segment_id,a.year,a.month,a.revenue FROM actual_team_month a JOIN sales_team t ON t.key=a.team_key
   UNION ALL SELECT company_id,segment_id,year,month,revenue FROM actual_segment_month) x WHERE year=ANY($1) GROUP BY 1,2,3,4`,[years])).rows;
}
export async function buildProfiles(db,cycle,cells,loaded){
 const years=cycle.config.referenceYears,rows=await cellSales(db,years);
 const pick=f=>rows.filter(f);
 const profiles=new Map();
 for(const c of cells){
  const candidates=[
   {level:'COMPANY_CHANNEL',series:seriesFrom(pick(r=>r.company_id===c.company_id&&r.segment_id===c.segment_id),years,loaded)},
   {level:'CHANNEL',series:seriesFrom(pick(r=>r.segment_id===c.segment_id),years,loaded)},
   {level:'COMPANY',series:seriesFrom(pick(r=>r.company_id===c.company_id),years,loaded)},
   {level:'GROUP',series:seriesFrom(rows,years,loaded)}];
  profiles.set(c.id,resolveProfile(candidates,years));
 }
 return profiles;
}
// A person's monthly history (employee performance follows the person across teams, D-42).
async function personMonths(db,keys){
 const out=new Map(keys.map(k=>[k,new Map()]));
 for(const r of (await db.query('SELECT employee_key,year,month,sum(revenue)::text v,CASE WHEN bool_and(volume IS NOT NULL) THEN sum(volume)::text END q,sum(volume_unknown_value)::text u FROM actual_salesperson_month WHERE employee_key=ANY($1) GROUP BY 1,2,3',[keys])).rows)
  out.get(r.employee_key).set(`${r.year}-${String(r.month).padStart(2,'0')}`,{value:D(r.v),volume:r.q===null?null:D(r.q),...(r.u!==null?{unknown:D(r.u)}:{})});
 return out;
}
// A person's daily rows inside the lookback window (D-15 revised), with the range the daily import covers. Only
// days on or before the cutoff are read; null when no daily import covers the person.
async function personDays(db,keys,from,through){
 const cover=(await db.query("SELECT (summary->>'firstDate') f,(summary->>'coveredThrough') t FROM import_batch WHERE kind='sales_daily' AND state='committed' ORDER BY committed_at DESC LIMIT 1")).rows[0];
 const out=new Map();if(!cover||!keys.length)return out;
 const covered=new Set((await db.query('SELECT DISTINCT employee_key FROM actual_salesperson_day WHERE employee_key=ANY($1)',[keys])).rows.map(r=>r.employee_key));
 for(const k of covered)out.set(k,{from:cover.f,through:cover.t<through?cover.t:through,days:new Map()});
 for(const r of (await db.query('SELECT employee_key,sale_date::text d,value::text v,volume::text q FROM actual_salesperson_day WHERE employee_key=ANY($1) AND sale_date BETWEEN $2::date AND $3::date',[[...covered],from,through])).rows)
  out.get(r.employee_key).days.set(r.d,{value:D(r.v),volume:r.q===null?null:D(r.q)});
 return out;
}

// Closed 2026 per company-channel cell over the cycle's existing workforce (no run is stored): Σ members' Closed
// value and volume, with the ASP basis (D-51). Used for the suggested reference targets in Admin setup.
export async function closedByCell(db,cycle){
 const cut=await effectiveCutoff(db,cycle);if(!cut.date)return {cutoff:null,provisional:true,cells:new Map()};
 const cfg=cycle.config,cells=(await loadCells(db)).filter(c=>c.active);
 const members=(await db.query("SELECT * FROM workforce_member WHERE cycle_id=$1 AND kind='EXISTING' AND status IN ('ACTIVE','FILLED')",[cycle.id])).rows;
 if(forecastMethodOf(cfg)===TOP_DOWN){   // D-106: the cell's own Closed 2026 (Jan–Nov + avg December), not a sum of people
  const td=await topDownCompute(db,cycle,{members,cells}),out=new Map();
  for(const c of td.res.cells)out.set(c.id,{members:c.people,value:c.closed,volume:c.closedVolume,aspValue:c.closed,asp:div(c.closed,c.closedVolume)});
  return {cutoff:td.cutoff,provisional:td.provisional,cells:out};
 }
 const loaded=await loadedMonths(db,cut.date),profiles=await buildProfiles(db,cycle,cells,loaded);
 const keys=members.map(m=>m.employee_key),hist=await personMonths(db,keys),days=await personDays(db,keys,addDays(cut.date,-(Number(cfg.lookbackDays)||90)),cut.date);
 const ctx={year:cycle.planning_year,effectiveCutoff:cut.date,provisional:cut.provisional,loaded,config:cfg,period:periodOf(cycle)};
 const out=new Map();
 for(const cell of cells){
  const rows=members.filter(m=>m.company_id===cell.company_id&&m.segment_id===cell.segment_id).map(m=>{
   const r=closedYear({employmentStart:m.employment_start?String(m.employment_start):null,months:hist.get(m.employee_key)||new Map(),daily:days.get(m.employee_key)||null},{...ctx,profile:profiles.get(cell.id)});
   return {value:r.closed.value,volume:r.closed.volume,aspValue:r.closed.aspBasis??r.closed.value,unit:cell.unit_code};}).filter(r=>r.value!==null);
  const a=rows.length?aggregate(rows):null;
  out.set(cell.id,{members:rows.length,value:a?.value??null,volume:a?.volume??null,aspValue:a?sum(rows.map(r=>r.aspValue)):null,asp:a?.asp??null});
 }
 return {cutoff:cut.date,provisional:cut.provisional,cells:out};
}
// History per existing member while no forecast run exists (Admin setup): Actual Y−3, Actual Y−2, YTD and the
// Closed Y−1 estimate, from the same engine functions a run uses (annualActual, closedYear). Nothing is stored;
// the forecast stays N/A until a run. Lines have the shape of cycle_forecast_line so reports read them alike.
export async function historyLines(db,cycle){
 const cut=await effectiveCutoff(db,cycle);if(!cut.date)return {cutoff:null,provisional:true,lines:new Map()};
 const cfg=cycle.config,Y=cycle.planning_year,cells=(await loadCells(db)).filter(c=>c.active);
 const members=(await db.query("SELECT * FROM workforce_member WHERE cycle_id=$1 AND kind='EXISTING' AND status IN ('ACTIVE','FILLED')",[cycle.id])).rows;
 if(forecastMethodOf(cfg)===TOP_DOWN){
  const td=await topDownCompute(db,cycle,{members,cells}),lines=new Map();
  for(const p of td.res.people){const l=lineOf(p,td.res,td.joinings.get(p.id));
   lines.set(p.id,{workforce_member_id:p.id,company_channel_id:p.cell,category:null,method:'HISTORY_ONLY',actual_2024_value:s6(l.actual.y3.value),actual_2024_volume:s6(l.actual.y3.volume),
    actual_2025_value:s6(l.actual.y2.value),actual_2025_volume:s6(l.actual.y2.volume),ytd_value:s6(l.ytd.value),ytd_volume:s6(l.ytd.volume),
    closed_value:s6(l.closed.value),closed_volume:s6(l.closed.volume),forecast_value:null,forecast_volume:null,warnings:l.warnings});}
  return {cutoff:td.cutoff,provisional:td.provisional,lines};
 }
 const loaded=await loadedMonths(db,cut.date),profiles=await buildProfiles(db,cycle,cells,loaded);
 const keys=members.map(m=>m.employee_key),hist=await personMonths(db,keys),days=await personDays(db,keys,addDays(cut.date,-(Number(cfg.lookbackDays)||90)),cut.date);
 const ctx={year:Y,effectiveCutoff:cut.date,provisional:cut.provisional,loaded,config:cfg,period:periodOf(cycle)};
 const lines=new Map();
 for(const m of members){
  const cell=cellOf(cells,m.company_id,m.segment_id);if(!cell)continue;
  const months=hist.get(m.employee_key)||new Map(),a2=periodActual(months,Y-3,loaded,ctx.period),a1=periodActual(months,Y-2,loaded,ctx.period);
  const r=closedYear({employmentStart:m.employment_start?String(m.employment_start):null,months,daily:days.get(m.employee_key)||null},{...ctx,profile:profiles.get(cell.id)});
  lines.set(m.id,{workforce_member_id:m.id,company_channel_id:cell.id,category:null,method:'HISTORY_ONLY',
   actual_2024_value:s6(a2.value),actual_2024_volume:s6(a2.volume),actual_2025_value:s6(a1.value),actual_2025_volume:s6(a1.volume),
   ytd_value:s6(r.ytd.value),ytd_volume:s6(r.ytd.volume),closed_value:s6(r.closed.value),closed_volume:s6(r.closed.volume),forecast_value:null,forecast_volume:null,warnings:r.warnings});
 }
 return {cutoff:cut.date,provisional:cut.provisional,lines};
}
// Compute every member's forecast and store a new run. Returns the run id and a summary.
export async function runForecasts(db,actor,cycle,{reason='Recalculated',setOnVersion=false}={}){
 const cut=await effectiveCutoff(db,cycle),cfg=cycle.config,topDown=forecastMethodOf(cfg)===TOP_DOWN;
 // top-down: the engine reads the Sales_Monthly import (or the actuals) itself and reports missing months (D-106)
 if(!cut.date&&!topDown)fail('No sales history is loaded: the forecast needs data up to the cutoff.');
 const cells=(await loadCells(db)).filter(c=>c.active),loaded=await loadedMonths(db,cut.date||`${cycle.planning_year-1}-12-31`);
 const profiles=await buildProfiles(db,cycle,cells,loaded);
 const members=(await db.query("SELECT * FROM workforce_member WHERE cycle_id=$1 AND status IN ('ACTIVE','PLANNED','FILLED') ORDER BY kind,title",[cycle.id])).rows;
 if(topDown)return runTopDown(db,actor,cycle,{cells,members,profiles,reason,setOnVersion});
 const keys=members.filter(m=>m.employee_key).map(m=>m.employee_key),hist=await personMonths(db,keys);
 const days=await personDays(db,keys,addDays(cut.date,-(Number(cfg.lookbackDays)||90)),cut.date);
 const refs=new Map((await db.query('SELECT company_channel_id,value::text v,asp::text a FROM reference_target WHERE cycle_id=$1 AND version=$2',[cycle.id,cycle.reference_version])).rows.map(r=>[r.company_channel_id,r]));
 const ctxBase={year:cycle.planning_year,effectiveCutoff:cut.date,provisional:cut.provisional,loaded,config:cfg,configVersion:cycle.config_version,period:periodOf(cycle)};
 const lines=[];
 // Categories A and B
 for(const m of members.filter(x=>x.kind==='EXISTING'||(x.kind==='PLANNED'&&x.status==='FILLED'&&x.employee_key))){
  const cell=cellOf(cells,m.company_id,m.segment_id);if(!cell)continue;
  const profile=profiles.get(cell.id);
  const r=forecastExisting({kind:'EXISTING',employmentStart:m.employment_start?String(m.employment_start):null,employmentStartInferred:m.employment_start_inferred,months:hist.get(m.employee_key)||new Map(),daily:days.get(m.employee_key)||null},{...ctxBase,profile});
  if(profile.lowConfidence)r.warnings.push('SEASONALITY_LOW_CONFIDENCE');
  lines.push({member:m,cell,r});
 }
 // Category C per company-channel cell (D-04)
 const cellSummaries=[];
 for(const cell of cells){
  const hires=members.filter(x=>x.kind==='PLANNED'&&x.status==='PLANNED'&&x.company_id===cell.company_id&&x.segment_id===cell.segment_id);
  const existing=lines.filter(l=>l.cell.id===cell.id),ref=refs.get(cell.id);
  const missing=existing.filter(l=>l.r.forecast.value===null).length;
  const ab=sum(existing.map(l=>l.r.forecast.value),{skipMissing:true})??D('0');
  const refValue=ref?.v===null||ref?.v===undefined?null:D(ref.v);
  const remaining=refValue===null?null:refValue-ab;
  const out=newHireForecasts(hires.map(h=>({id:h.id,gradeWeight:gradeWeight(cfg,h.grade),joining:String(h.expected_joining_date),probationMonths:h.probation_months??cfg.probationMonths})),
   {remaining,year:cycle.planning_year,probationMonths:cfg.probationMonths,policy:cfg.effectiveMonthsPolicy,period:ctxBase.period});
  const profile=profiles.get(cell.id);
  cellSummaries.push({cell:cell.id,company:cell.company_code,channel:cell.segment_code,reference:s6(refValue),categoryAB:s6(ab),existingWithoutForecast:missing,
   remaining:s6(remaining),surplus:s6(out.cell.surplus),unresolvedGap:s6(out.cell.unresolvedGap),totalScore:s6(out.cell.totalScore),flags:out.cell.flags,
   seasonality:{level:profile.level,lowConfidence:profile.lowConfidence,years:profile.years,decIndex:s6(profile.decIndex),indices:profile.indices.map(s6)}});
  const refAsp=ref?.a?D(ref.a):null;
  for(const h of out.hires){
   const m=hires.find(x=>x.id===h.id),volume=h.value===null||refAsp===null?null:div(h.value,refAsp);
   const warnings=[...h.warnings,...out.cell.flags.filter(f=>f!=='SURPLUS'),...(missing?['INCOMPLETE_EXISTING_FORECASTS']:[]),...(ctxBase.provisional?['PROVISIONAL']:[])];
   lines.push({member:m,cell,r:{category:'C',method:'NEW_HIRE_SHARE',actual:{},ytd:{value:null,volume:null},closed:{value:null,volume:null},forecast:{value:h.value,volume},
    explanation:{category:'C',method:'NEW_HIRE_SHARE',grade:m.grade,gradeWeight:s6(gradeWeight(cfg,m.grade)),joining:String(m.expected_joining_date),probationMonths:m.probation_months??cfg.probationMonths,
     probationEnd:h.probationEnd,targetStart:h.targetStart,effectiveMonths:h.effectiveMonths,effectiveMonthsPolicy:h.policy,strengthScore:s6(h.score),
     cell:{reference:s6(refValue),categoryAB:s6(ab),remaining:s6(remaining),totalScore:s6(out.cell.totalScore),surplus:s6(out.cell.surplus),unresolvedGap:s6(out.cell.unresolvedGap)},
     referenceAsp:s6(refAsp),effectiveCutoff:cut.date,provisional:ctxBase.provisional,configVersion:cycle.config_version,
     seasonality:{level:profile.level,lowConfidence:profile.lowConfidence}},
    warnings:[...new Set(warnings)]}});
  }
 }
 const inputs={cutoff:cut.date,loaded,config:cfg,refs:[...refs.entries()],members:members.map(m=>[m.id,m.row_version]),hist:[...hist].map(([k,v])=>[k,[...v].map(([ym,x])=>[ym,s6(x.value),s6(x.volume),s6(x.unknown??null)])]),
  days:[...days].map(([k,v])=>[k,v.through,[...v.days].map(([d,x])=>[d,s6(x.value),s6(x.volume)])])};
 const hash=crypto.createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
 const seasonVersion=Number((await db.query('SELECT count(*) n FROM cycle_forecast_run WHERE cycle_id=$1',[cycle.id])).rows[0].n)+1;
 const run=(await db.query(`INSERT INTO cycle_forecast_run(cycle_id,plan_version,config_version,seasonality_version,effective_cutoff,provisional,input_hash,reason,created_by,cells) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
  [cycle.id,cycle.current_version,cycle.config_version,seasonVersion,cut.date,ctxBase.provisional,hash,reason,actor?.id||null,JSON.stringify(cellSummaries)])).rows[0];
 await storeProfiles(db,actor,cycle,cells,profiles,seasonVersion,run.id);
 for(const {member:m,cell,r} of lines){
  const a=y=>r.actual?.[y]||{};
  await db.query(`INSERT INTO cycle_forecast_line(run_id,workforce_member_id,company_channel_id,category,method,actual_2024_value,actual_2024_volume,actual_2025_value,actual_2025_volume,ytd_value,ytd_volume,closed_value,closed_volume,forecast_value,forecast_volume,explanation,warnings,
   actual_2024_asp_basis,actual_2025_asp_basis,ytd_asp_basis,closed_asp_basis)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
   [run.id,m.id,cell.id,r.category,r.method,s6(a(cycle.planning_year-3).value??null),s6(a(cycle.planning_year-3).volume??null),s6(a(cycle.planning_year-2).value??null),s6(a(cycle.planning_year-2).volume??null),
    s6(r.ytd.value),s6(r.ytd.volume),s6(r.closed.value),s6(r.closed.volume),s6(r.forecast.value),s6(r.forecast.volume),JSON.stringify(r.explanation),r.warnings,
    basis(a(cycle.planning_year-3)),basis(a(cycle.planning_year-2)),basis(r.ytd),basis(r.closed)]);
 }
 if(setOnVersion)await db.query('UPDATE plan_version SET forecast_run_id=$3 WHERE cycle_id=$1 AND version=$2',[cycle.id,cycle.current_version,run.id]);
 await cycleAudit(db,actor,{action:'FORECAST_RECALCULATED',entityType:'cycle_forecast_run',entityId:run.id,cycleId:cycle.id,version:cycle.current_version,
  after:{run:run.id,lines:lines.length,effectiveCutoff:cut.date,provisional:ctxBase.provisional,inputHash:hash,categories:{A:lines.filter(l=>l.r.category==='A').length,B:lines.filter(l=>l.r.category==='B').length,C:lines.filter(l=>l.r.category==='C').length}},comment:reason});
 return {run:run.id,lines:lines.length,cells:cellSummaries,effectiveCutoff:cut.date,provisional:ctxBase.provisional};
}
// Seasonality profiles of a run (§10), stored with every run whatever the forecast method: monthly distribution uses them.
async function storeProfiles(db,actor,cycle,cells,profiles,seasonVersion,runId){
 for(const cell of cells){const p=profiles.get(cell.id);
  await db.query(`INSERT INTO seasonality_profile(cycle_id,company_id,segment_id,level,version,method,reference_years,indices,dec_index,details,created_by) VALUES($1,$2,$3,$4,$5,'DAILY_RATE_INDEX',$6,$7,$8,$9,$10)`,
   [cycle.id,cell.company_id,cell.segment_id,p.level,seasonVersion,p.years.map(Number),JSON.stringify(p.indices.map(s6)),s6(p.decIndex),JSON.stringify({lowConfidence:p.lowConfidence,decIndexFallback:!!p.decIndexFallback,requestedYears:cycle.config.referenceYears,run:runId}),actor?.id||null]);}
}
// Top-down run (forecastMethod TOP_DOWN_TREND_2027, D-105…D-111): one engine call for every cell and person, stored
// as an immutable run like any other. The cell summaries carry the cell panel (S24, S25, YTD, Decembers, Δ, trend, P27,
// growth, ASP 2026 / 2027, Volume 2027) and the company / segment / group roll-ups.
async function runTopDown(db,actor,cycle,{cells,members,profiles,reason,setOnVersion}){
 const td=await topDownCompute(db,cycle,{members,cells}),res=td.res;
 const lines=res.people.map(p=>({member:members.find(m=>m.id===p.id),cell:cells.find(c=>c.id===p.cell),r:lineOf(p,res,td.joinings.get(p.id))}));
 const roll=x=>({key:x.key,closed:s6(x.closed),prognosis:s6(x.prognosis),growth:s6(x.growth),volume27:s6(x.volume27),asp27:s6(x.asp27),volumeNA:x.volumeNA});
 const cellSummaries=[...res.cells.map(cellSummary),{rollups:{company:res.rollups.company.map(roll),segment:res.rollups.segment.map(roll),group:roll({key:'GROUP',...res.rollups.group})},
  source:td.source,missingMonths:res.missingMonths,excluded:{rows:res.excluded.rows,value:s6(res.excluded.value)},closedDecember:res.closedDecember,uplift:s6(res.uplift)}];
 const inputs={method:TOP_DOWN,source:td.source,rows:td.rowsUsed,config:{aspUplift:cycle.config.aspUplift,closedDecember:cycle.config.closedDecember},
  members:members.map(m=>[m.id,m.row_version]),cells:res.cells.map(c=>[c.id,s6(c.closed),s6(c.prognosis)]),people:res.people.map(p=>[p.id,s6(p.prognosis),s6(p.volume27)])};
 const hash=crypto.createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
 const seasonVersion=Number((await db.query('SELECT count(*) n FROM cycle_forecast_run WHERE cycle_id=$1',[cycle.id])).rows[0].n)+1;
 const run=(await db.query(`INSERT INTO cycle_forecast_run(cycle_id,plan_version,config_version,seasonality_version,effective_cutoff,provisional,input_hash,reason,created_by,cells) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
  [cycle.id,cycle.current_version,cycle.config_version,seasonVersion,td.cutoff,td.provisional,hash,reason,actor?.id||null,JSON.stringify(cellSummaries)])).rows[0];
 await storeProfiles(db,actor,cycle,cells,profiles,seasonVersion,run.id);
 for(const {member:m,cell,r} of lines)
  await db.query(`INSERT INTO cycle_forecast_line(run_id,workforce_member_id,company_channel_id,category,method,actual_2024_value,actual_2024_volume,actual_2025_value,actual_2025_volume,ytd_value,ytd_volume,closed_value,closed_volume,forecast_value,forecast_volume,forecast_asp,explanation,warnings)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
   [run.id,m.id,cell.id,r.category,r.method,s6(r.actual.y3.value),s6(r.actual.y3.volume),s6(r.actual.y2.value),s6(r.actual.y2.volume),s6(r.ytd.value),s6(r.ytd.volume),
    s6(r.closed.value),s6(r.closed.volume),s6(r.forecast.value),s6(r.forecast.volume),s6(r.forecast.asp),JSON.stringify(r.explanation),r.warnings]);
 if(setOnVersion)await db.query('UPDATE plan_version SET forecast_run_id=$3 WHERE cycle_id=$1 AND version=$2',[cycle.id,cycle.current_version,run.id]);
 await cycleAudit(db,actor,{action:'FORECAST_RECALCULATED',entityType:'cycle_forecast_run',entityId:run.id,cycleId:cycle.id,version:cycle.current_version,
  after:{run:run.id,method:TOP_DOWN,lines:lines.length,effectiveCutoff:td.cutoff,provisional:td.provisional,inputHash:hash,source:td.source,
   closed:s6(res.rollups.group.closed),prognosis:s6(res.rollups.group.prognosis)},comment:reason});
 return {run:run.id,method:TOP_DOWN,lines:lines.length,cells:cellSummaries,effectiveCutoff:td.cutoff,provisional:td.provisional};
}
// The run in force for the cycle: the plan version's (after the workforce gate), else the latest preview run.
export async function currentRun(db,cycle){
 const v=(await db.query('SELECT forecast_run_id FROM plan_version WHERE cycle_id=$1 AND version=$2',[cycle.id,cycle.current_version])).rows[0]?.forecast_run_id;
 if(v)return (await db.query('SELECT * FROM cycle_forecast_run WHERE id=$1',[v])).rows[0];
 return (await db.query('SELECT * FROM cycle_forecast_run WHERE cycle_id=$1 ORDER BY created_at DESC LIMIT 1',[cycle.id])).rows[0]||null;
}
// VOLUME_PLAN Part 2b: Closed 2026 and Prognosis 2027 per cell (value, volume, ASP) for the Admin's reference matrix —
// the top-down run in force when there is one, else the same engine computed read-only (nothing stored). Map cell →
// {closed:{value,volume,asp}, prognosis:{value,volume,asp}} (decimals); empty when the cycle is not top-down.
export async function prognosisByCell(db,cycle){
 const out=new Map();if(forecastMethodOf(cycle.config)!==TOP_DOWN)return {cells:out,source:null};
 const run=await currentRun(db,cycle),stored=(run?.cells||[]).filter(x=>x.method===TOP_DOWN&&x.cell);
 // a stored run made from another sales source than the one in force is not the prognosis any more (D-126)
 const fresh=run&&stored.length?await prognosisFreshness(db,cycle,run):null;
 let list=stored,source=run&&stored.length&&!fresh?.stale?{run:run.id,createdAt:run.created_at}:null;
 if(!source){
  const cells=(await loadCells(db)).filter(c=>c.active);
  const members=(await db.query("SELECT * FROM workforce_member WHERE cycle_id=$1 AND status IN ('ACTIVE','PLANNED','FILLED')",[cycle.id])).rows;
  if(!members.length)return {cells:out,source:null};
  list=(await topDownCompute(db,cycle,{members,cells})).res.cells.map(cellSummary);source={computed:true};
 }
 const d=x=>x===null||x===undefined?null:D(x);
 const up=await (await import('../prognosis-upload.mjs')).uploadedCells(db,cycle.config);   // D-158: the uploaded prognosis when the plan uses it
 if(up)source={...(source||{}),uploaded:cycle.config.prognosisUpload};
 for(const x of list){const cv=d(x.closed),cq=d(x.closedVolume),u=up?up.get(x.cell):undefined,pv=up?(u?u.value:null):d(x.prognosis),pq=up?(u?u.volume:null):d(x.volume27);
  out.set(x.cell,{closed:{value:cv,volume:cq,asp:cv!==null&&cq?div(cv,cq):null},prognosis:{value:pv,volume:pq,asp:pv!==null&&pq?div(pv,pq):null}});}
 return {cells:out,source};
}
// D-158: when the plan uses an uploaded prognosis, its figures replace the calculated prognosis in the lines every
// screen reads (a copy: the stored run is never changed, rule 6); `calculated: true` reads the run as it is.
export async function runLines(db,runId,{calculated=false}={}){
 const lines=new Map((await db.query('SELECT * FROM cycle_forecast_line WHERE run_id=$1',[runId])).rows.map(r=>[r.workforce_member_id,r]));
 if(calculated)return lines;
 const cfg=(await db.query('SELECT c.config FROM cycle_forecast_run r JOIN planning_cycle c ON c.id=r.cycle_id WHERE r.id=$1',[runId])).rows[0]?.config;
 return (await import('../prognosis-upload.mjs')).overlayLines(db,cfg,lines);
}

// ---------------------------------------------------------------- API
// Who may recalculate: the Admin any time before the plan is under executive review; a Director while the
// workforce is being planned (their changes move the new-hire forecasts).
export async function recalculate(actor,id,{reason}={}){
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  if(actor.role==='Director'){const ctx=await loadTree(db,c.id),d=directorNodeOf(actor,ctx),open=d&&!(await db.query('SELECT 1 FROM workforce_gate WHERE cycle_id=$1 AND org_node_id=$2',[c.id,d.id])).rowCount;
   if(!d||!open||!['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status))fail('Directors recalculate forecasts during their own workforce planning only.',403);}   // D-124: per channel
  else if(actor.role!=='Admin')fail('Only the Admin or a Director can recalculate forecasts.',403);
  if(!['ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION'].includes(c.status))fail('Forecasts are fixed once the plan is under review.',409);
  return runForecasts(db,actor,c,{reason:String(reason||'Recalculated on request').slice(0,300),setOnVersion:false});
 });
}
// VOLUME_PLAN Part 6a (D-126): is the top-down run fixed on the plan version still the prognosis of the sales source in
// force? A run made from the monthly actuals (no Odoo Sales_Monthly batch yet) or from an older batch is stale: the
// Split screen, reviews and exports would show other numbers than the engine gives on the source now.
export async function prognosisFreshness(db,c,run=undefined){
 if(forecastMethodOf(c.config)!==TOP_DOWN)return null;
 const r=run===undefined?await currentRun(db,c):run;if(!r)return null;
 const meta=(r.cells||[]).find(x=>x.source)?.source||null,now=await sourceInForce(db);
 const used=meta?.batch??null,inForce=now?.batch??null;
 // SPLIT_FIXES Part 2: a run made from the daily actuals while no Odoo source is loaded at all is flagged too
 // (NO_SOURCE: import the source, then recalculate) — never used silently as if it were the prognosis
 const noSource=!!meta?.actuals&&!inForce,stale=used!==inForce||noSource;
 // SPLIT_CLEANUP Part 6.6: where the figures on screen come from — the uploaded sales history (when, which months) or the
 // daily history (loaded through which day)
 let source=null;
 if(used){const b=(await db.query("SELECT committed_at,file_name,(SELECT min(year*100+month) FROM sales_month_source WHERE import_batch_id=$1) a,(SELECT max(year*100+month) FROM sales_month_source WHERE import_batch_id=$1) z FROM import_batch WHERE id=$1",[used])).rows[0];
  if(b)source={kind:'UPLOAD',at:b.committed_at,file:b.file_name,from:b.a?{year:Math.floor(b.a/100),month:b.a%100}:null,to:b.z?{year:Math.floor(b.z/100),month:b.z%100}:null};}
 else if(meta?.actuals){const t=(await db.query('SELECT max(covered_through)::text d FROM actual_salesperson_month')).rows[0]?.d??null;source={kind:'ACTUALS',through:t};}
 return {run:r.id,runAt:r.created_at,usedBatch:used,usedActuals:!!meta?.actuals,inForceBatch:inForce,inForceAt:now?.committed_at??null,stale,reason:noSource?'NO_SOURCE':stale?'NEW_SOURCE':null,source};
}
// D-126: the Admin recalculates the prognosis of the plan in force (e.g. after importing the Odoo Sales_Monthly source)
// while targets are being split. A new run is stored and fixed on the plan version; the plans (allocations) are not
// touched — every screen then reads the new prognosis, and new saves price each row at its new ASP 2027. Audited with
// the cell totals before and after.
export async function refreshPrognosis(actor,id,{reason}={}){
 return transaction(async db=>{
  if(actor.role!=='Admin')fail('Only the Admin recalculates the prognosis of the plan.',403);
  const c=await getCycle(db,id,{lock:true});
  if(forecastMethodOf(c.config)!==TOP_DOWN)fail('This plan uses the older forecast method.',409);
  if(!['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status))fail('The prognosis is refreshed while targets are being planned or split.',409);
  const before=await currentRun(db,c),cellsOf=r=>(r?.cells||[]).filter(x=>x.cell).map(x=>({cell:x.cell,company:x.company,channel:x.channel,closed:x.closed,prognosis:x.prognosis,volume27:x.volume27}));
  const r=await runForecasts(db,actor,c,{reason:String(reason||'Prognosis refreshed for the plan in force').slice(0,300),setOnVersion:true});
  await cycleAudit(db,actor,{action:'PROGNOSIS_REFRESHED',entityType:'plan_version',entityId:c.id,cycleId:c.id,version:c.current_version,
   before:{run:before?.id??null,source:(before?.cells||[]).find(x=>x.source)?.source??null,cells:cellsOf(before)},after:{run:r.run,source:(r.cells||[]).find(x=>x.source)?.source??null,cells:cellsOf({cells:r.cells})},comment:reason||null});
  return {ok:true,run:r.run,cells:cellsOf({cells:r.cells})};
 });
}
const lineView=(l,{explain=false}={})=>({member:l.workforce_member_id,cell:l.company_channel_id,category:l.category,method:l.method,
 actual2024:{value:l.actual_2024_value,volume:l.actual_2024_volume},actual2025:{value:l.actual_2025_value,volume:l.actual_2025_volume},
 ytd:{value:l.ytd_value,volume:l.ytd_volume},closed:{value:l.closed_value,volume:l.closed_volume},forecast:{value:l.forecast_value,volume:l.forecast_volume,asp:l.forecast_asp??null},
 warnings:l.warnings,...(explain?{explanation:l.explanation}:{})});
// Forecast lines the actor may see (members under their visible nodes). Salespeople see their own only when the
// cycle allows it (D-37).
export async function readForecasts(actor,id,memberId=null){
 const c=await getCycle({query},id),run=await currentRun({query},c);
 if(actor.role==='Salesperson'&&!c.config.salespersonCanViewForecast)fail('Forecasts are not shared with salespeople in this cycle.',403);
 if(!run)return {run:null,lines:[],cells:[]};
 const ctx=await loadTree({query},c.id),allowed=new Set(visibleNodes(actor,ctx).map(n=>n.workforce_member_id).filter(Boolean));
 const all=seesAll(actor),lines=[...(await runLines({query},run.id)).values()].filter(l=>all||allowed.has(l.workforce_member_id));
 const meta={id:run.id,createdAt:run.created_at,effectiveCutoff:String(run.effective_cutoff),provisional:run.provisional,configVersion:run.config_version,reason:run.reason,inputHash:run.input_hash};
 if(memberId){const l=lines.find(x=>x.workforce_member_id===memberId);if(!l)fail('This forecast is outside your scope.',403);return {run:meta,line:lineView(l,{explain:true}),cell:(run.cells||[]).find(x=>x.cell===l.company_channel_id&&x.method===TOP_DOWN)||null};}
 const cellsSeen=new Set(lines.map(l=>l.company_channel_id));
 return {run:meta,freshness:await prognosisFreshness({query},c,run),lines:lines.map(l=>lineView(l)),cells:(run.cells||[]).filter(x=>all||cellsSeen.has(x.cell))};
}
