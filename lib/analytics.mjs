// Actual vs target, rank prognosis and an explained forecast, in the actor's scope.
// Team actual = its salespeople + its unassigned sales. Segment actual = its teams, or the segment history for
// months with no team detail. Targets are sums of seat lines. No number is shown without its working.
import {query,transaction,fail} from './db.mjs';
import {teamPredicate,employeeOf} from './segment-scope.mjs';
import {requireAdmin,GROUP_ROLES} from './policy.mjs';
import {hierarchy,wholeGroup} from './reports.mjs';
import {logActivity} from './activity.mjs';
const r3=n=>(Math.round(n*1000)/1000).toFixed(3);
const yearOf=v=>{const y=Number(v);if(!Number.isInteger(y)||y<2020||y>2100)fail('Choose a year.');return y;};
const ymKey=(y,m)=>y*12+m-1,ymText=k=>`${Math.floor(k/12)}-${String(k%12+1).padStart(2,'0')}`;
async function lookups(){return {names:new Map((await query('SELECT key,name FROM employee')).rows.map(r=>[r.key,r.name])),teamNames:new Map((await query('SELECT key,display_name FROM sales_team')).rows.map(r=>[r.key,r.display_name]))};}
// Segment history (no team detail) is visible to whoever sees the whole segment: Admin, C-level, its Director.
function segmentHistoryVisible(actor){return wholeGroup(actor)||actor.role==='Director';}

// Actual rows {segment,manager,team,month,value} for a year, in scope.
async function actualRows(actor,year){
 const params=[year],where=teamPredicate(actor,'t',params);
 const team=(await query(`SELECT g.code segment,stap.team_manager_on(a.team_key,make_date(a.year,a.month,1)) manager,a.team_key team,a.month,a.revenue::text value
  FROM actual_team_month a JOIN sales_team t ON t.key=a.team_key JOIN segment g ON g.id=t.segment_id WHERE a.year=$1 AND ${where}`,params)).rows;
 let seg=[];
 if(segmentHistoryVisible(actor)){
  const dir=actor.role==='Director'?(await query("SELECT segment_id FROM director_scope WHERE employee_key=$1",[employeeOf(actor)])).rows.map(r=>r.segment_id):null;
  seg=(await query(`SELECT g.code segment,NULL::int manager,'SEG:'||c.name||' '||g.code team,s.month,s.revenue::text value FROM actual_segment_month s JOIN company c ON c.id=s.company_id JOIN segment g ON g.id=s.segment_id
   WHERE s.year=$1 AND ($2::uuid[] IS NULL OR s.segment_id=ANY($2)) AND NOT EXISTS(SELECT 1 FROM actual_team_month a JOIN sales_team t ON t.key=a.team_key WHERE a.year=s.year AND a.month=s.month AND t.company_id=s.company_id AND t.segment_id=s.segment_id)`,[year,dir])).rows;
 }
 return [...team,...seg];
}
async function targetRows(actor,year){
 const params=[year],where=teamPredicate(actor,'t',params);
 return (await query(`SELECT v.segment_code segment,v.sales_manager_key manager,v.team_key team,v.month,sum(v.revenue)::text value FROM target_line_view v JOIN sales_team t ON t.key=v.team_key WHERE v.year=$1 AND ${where} GROUP BY 1,2,3,4`,params)).rows;
}
const rowId=r=>r.level==='team'?'T|'+r.key:`${r.level}|${r.name}`;
export async function actualVsTarget(actor,year,through){
 year=yearOf(year||2026);
 const lk=await lookups(),[a,t]=await Promise.all([actualRows(actor,year),targetRows(actor,year)]);
 const last=a.reduce((m,r)=>Math.max(m,r.month),0),upTo=through?Math.min(12,Math.max(1,Number(through))):last||12;
 for(const r of a)if(r.team.startsWith('SEG:'))lk.teamNames.set(r.team,`${r.team.slice(4)} · segment history (no team detail)`);
 const A=new Map(hierarchy(a,{...lk,group:wholeGroup(actor)}).map(r=>[rowId(r),r])),T=hierarchy(t,{...lk,group:wholeGroup(actor)});
 const ids=new Set([...T.map(rowId),...A.keys()]),byId=new Map(T.map(r=>[rowId(r),r]));
 const order=[...T.map(rowId),...[...A.keys()].filter(k=>!byId.has(k))];
 const rows=order.filter(k=>ids.has(k)).map(k=>{const tr=byId.get(k),ar=A.get(k),base=tr||ar;
  const tm=(tr?.months||Array(12).fill('0')).map(Number),am=(ar?.months||Array(12).fill(null)).map((v,i)=>ar&&i<upTo?Number(v):null);
  const tY=tm.slice(0,upTo).reduce((x,y)=>x+y,0),aY=am.slice(0,upTo).reduce((x,y)=>x+(y||0),0);
  return {level:base.level,name:base.name,key:base.key,target:tm.map(r3),actual:am.map(v=>v===null?null:r3(v)),targetYtd:r3(tY),actualYtd:r3(aY),varianceYtd:r3(aY-tY),achievement:tY?Math.round(aY/tY*1000)/10:null,targetYear:r3(tm.reduce((x,y)=>x+y,0))};});
 return {year,through:upTo,lastActualMonth:last||null,rows,
  note:`YTD = January to ${['January','February','March','April','May','June','July','August','September','October','November','December'][upTo-1]}. Variance = actual − target. A level's shortfall includes its vacant seats and its leavers' months, so it sits with the Manager, Senior Manager and Director, never with a replacement.`};
}

// Achievement by rank and months in seat (salesperson actual vs that person's seat target, same team and month).
export async function prognosis(actor){
 const params=[],where=teamPredicate(actor,'t',params);
 const rows=(await query(`WITH x AS (
   SELECT v.employee_key,v.employee_name,v.team_key,v.year,v.month,v.revenue target,a.revenue actual,v.employee_rank rank,coalesce(v.employee_rank_assumed,false) assumed,
    (v.year*12+v.month)-(SELECT min(w.year*12+w.month) FROM target_line w JOIN seat s ON s.key=w.seat_key WHERE w.employee_key=v.employee_key AND s.team_key=v.team_key)+1 months_in_seat
   FROM target_line_view v JOIN actual_salesperson_month a ON a.year=v.year AND a.month=v.month AND a.employee_key=v.employee_key AND a.team_key=v.team_key JOIN sales_team t ON t.key=v.team_key
   WHERE v.employee_key IS NOT NULL AND ${where})
  SELECT *,CASE WHEN months_in_seat<=3 THEN '1–3' WHEN months_in_seat<=6 THEN '4–6' WHEN months_in_seat<=12 THEN '7–12' ELSE '13+' END bucket FROM x`,params)).rows;
 const groups=new Map(),people=new Map();
 for(const r of rows){const k=`${r.rank||'No rank'}|${r.bucket}`;if(!groups.has(k))groups.set(k,{rank:r.rank||'No rank',bucket:r.bucket,personMonths:0,assumedMonths:0,actual:0,target:0});const g=groups.get(k);g.personMonths++;g.actual+=Number(r.actual);g.target+=Number(r.target);if(r.assumed)g.assumedMonths++;
  if(r.assumed){if(!people.has(r.employee_key))people.set(r.employee_key,{name:r.employee_name,rank:r.rank,months:0});people.get(r.employee_key).months++;}}
 const RANK=['Junior','Mid','Senior','Lead','No rank'],BUCKET=['1–3','4–6','7–12','13+'];
 const out=[...groups.values()].sort((a,b)=>RANK.indexOf(a.rank)-RANK.indexOf(b.rank)||BUCKET.indexOf(a.bucket)-BUCKET.indexOf(b.bucket)).map(g=>({...g,actual:r3(g.actual),target:r3(g.target),achievement:g.target?Math.round(g.actual/g.target*1000)/10:null}));
 const byRank=RANK.map(rank=>{const gs=out.filter(g=>g.rank===rank);const a=gs.reduce((x,g)=>x+Number(g.actual),0),t=gs.reduce((x,g)=>x+Number(g.target),0);return {rank,personMonths:gs.reduce((x,g)=>x+g.personMonths,0),assumedMonths:gs.reduce((x,g)=>x+g.assumedMonths,0),achievement:t?Math.round(a/t*1000)/10:null};}).filter(r=>r.personMonths);
 return {rows:out,byRank,assumed:[...people.values()],
  note:'Achievement = the person\'s actual ÷ their seat target, for months with both. Months in seat count from the person\'s first target month in that team. Ranks marked assumed were set by the owner, not recorded in Rank_History.'};
}

// ------------------------------------------------------------------ forecast
// For each active team: forecast(month) = base × seasonality(month) × trend × rank mix.
//  base         average deseasonalised monthly actual over the last 12 months with actuals
//  seasonality  per company + segment from all history: each month's actual ÷ that year's monthly average,
//               averaged over the years (normalised to an average of 1); months without history use the target pattern
//  trend        last 3 months deseasonalised ÷ base, limited to 0.80 … 1.25 (1.00 with fewer than 6 months of history)
//  rank mix     average rank achievement of the team's current seats ÷ that of its history months (1.00 without ranks)
export async function runForecast(actor){
 requireAdmin(actor);
 const actual=(await query(`SELECT a.team_key,a.year,a.month,a.revenue::float8 v,c.name company,g.code segment FROM actual_team_month a JOIN sales_team t ON t.key=a.team_key JOIN company c ON c.id=t.company_id JOIN segment g ON g.id=t.segment_id`)).rows;
 const segHist=(await query(`SELECT c.name company,g.code segment,s.year,s.month,s.revenue::float8 v FROM actual_segment_month s JOIN company c ON c.id=s.company_id JOIN segment g ON g.id=s.segment_id`)).rows;
 if(!actual.length)fail('Import sales history (salesperson or team rows) before running a forecast.');
 const last=Math.max(...actual.map(r=>ymKey(r.year,r.month))),asOf=ymText(last),lastYear=Math.floor(last/12);
 const horizon=[];for(let k=last+1;k<=ymKey(lastYear+1,12);k++)horizon.push(k);
 // seasonality per company+segment
 const csTotals=new Map();
 for(const r of [...actual,...segHist]){const k=`${r.company}|${r.segment}`;if(!csTotals.has(k))csTotals.set(k,new Map());const m=csTotals.get(k),key=ymKey(r.year,r.month);m.set(key,(m.get(key)||0)+r.v);}
 const tgtPattern=new Map((await query(`SELECT c.name||'|'||g.code k,v.month,sum(v.revenue)::float8 v FROM target_line_view v JOIN company c ON c.id=v.company_id JOIN segment g ON g.id=v.segment_id WHERE v.year=(SELECT max(year) FROM target_line WHERE year<=$1) GROUP BY 1,2`,[lastYear])).rows.reduce((m,r)=>{if(!m.has(r.k))m.set(r.k,Array(12).fill(0));m.get(r.k)[r.month-1]=r.v;return m;},new Map()));
 const seasonality=new Map();
 for(const k of new Set([...csTotals.keys(),...tgtPattern.keys()])){
  const tot=csTotals.get(k)||new Map(),years=new Map();for(const [ym,v] of tot){const y=Math.floor(ym/12);if(!years.has(y))years.set(y,[]);years.get(y).push([ym%12,v]);}
  const idx=Array(12).fill(null),n=Array(12).fill(0);
  for(const vals of years.values()){if(vals.length<3)continue;const avg=vals.reduce((a,[,v])=>a+v,0)/vals.length;if(!avg)continue;for(const [m,v] of vals){idx[m]=(idx[m]||0)+v/avg;n[m]++;}}
  const tp=tgtPattern.get(k),tAvg=tp?tp.reduce((a,b)=>a+b,0)/12:0;
  const raw=idx.map((v,m)=>n[m]?v/n[m]:(tAvg?tp[m]/tAvg:1)),mean=raw.reduce((a,b)=>a+b,0)/12||1;
  seasonality.set(k,{index:raw.map(v=>v/mean),source:idx.map((v,m)=>n[m]?`history (${n[m]} year${n[m]>1?'s':''})`:tAvg?'target pattern':'flat')});
 }
 // rank achievement (all history) and each team's current seats
 const prog=await prognosis({role:'Admin'}),rankAch=new Map(prog.byRank.filter(r=>r.achievement).map(r=>[r.rank,r.achievement/100]));
 const seatYear=(await query('SELECT max(year) y FROM target_line')).rows[0].y;
 const seats=(await query(`SELECT v.team_key,v.employee_rank rank FROM target_line_view v WHERE v.year=$1 AND v.month=12`,[seatYear])).rows;
 const histRanks=(await query(`SELECT a.team_key,r.rank FROM actual_salesperson_month a LEFT JOIN employee_rank r ON r.employee_key=a.employee_key AND make_date(a.year,a.month,1) BETWEEN r.valid_from AND r.valid_to`)).rows;
 const teams=(await query(`SELECT t.key,t.display_name,c.name company,g.code segment FROM sales_team t JOIN company c ON c.id=t.company_id JOIN segment g ON g.id=t.segment_id WHERE t.active`)).rows;
 const avgAch=list=>{const xs=list.map(r=>rankAch.get(r)).filter(Boolean);return xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;};
 const lines=[];
 for(const t of teams){
  const own=actual.filter(r=>r.team_key===t.key).map(r=>({k:ymKey(r.year,r.month),v:r.v})).sort((a,b)=>a.k-b.k);if(!own.length)continue;
  const S=seasonality.get(`${t.company}|${t.segment}`)||{index:Array(12).fill(1),source:Array(12).fill('flat')};
  const window=own.slice(-12),des=window.map(r=>r.v/(S.index[r.k%12]||1)),base=des.reduce((a,b)=>a+b,0)/des.length;
  let trend=1,trendNote='fewer than 6 months of history: no trend';
  if(own.length>=6&&base>0){const last3=des.slice(-3);trend=Math.min(1.25,Math.max(0.8,last3.reduce((a,b)=>a+b,0)/last3.length/base));trendNote=`last 3 months deseasonalised ÷ base, limited to 0.80…1.25`;}
  const cur=avgAch(seats.filter(s=>s.team_key===t.key).map(s=>s.rank)),hist=avgAch(histRanks.filter(h=>h.team_key===t.key).map(h=>h.rank));
  const rankMix=cur&&hist?cur/hist:1;
  for(const k of horizon){const m=k%12,v=base*S.index[m]*trend*rankMix;
   lines.push({level:'team',scope_key:t.key,year:Math.floor(k/12),month:m+1,revenue:r3(v),explanation:{formula:'base × seasonality × trend × rank mix',
    base:{value:r3(base),months:window.length,from:ymText(window[0].k),to:ymText(window.at(-1).k)},seasonality:{index:Math.round(S.index[m]*1e6)/1e6,source:S.source[m],scope:`${t.company} ${t.segment}`},
    trend:{factor:Math.round(trend*1e6)/1e6,note:trendNote},rankMix:{factor:Math.round(rankMix*1e6)/1e6,currentSeats:seats.filter(s=>s.team_key===t.key).map(s=>s.rank||'no rank'),note:cur&&hist?'current seats vs history months, by rank achievement':'no rank achievement yet: 1.00'}}});}
 }
 return transaction(async db=>{
  const run=(await db.query('INSERT INTO forecast_run(year,as_of,method,created_by) VALUES($1,$2,$3,$4) RETURNING id',[lastYear+1,asOf,JSON.stringify({formula:'base × seasonality × trend × rank mix',horizon:[ymText(horizon[0]),ymText(horizon.at(-1))],teams:new Set(lines.map(l=>l.scope_key)).size}),actor.id])).rows[0];
  if(lines.length)await db.query(`INSERT INTO forecast_line(run_id,level,scope_key,year,month,revenue,explanation) SELECT $1,level,scope_key,year,month,revenue,explanation FROM jsonb_to_recordset($2) AS x(level text,scope_key text,year int,month int,revenue numeric,explanation jsonb)`,[run.id,JSON.stringify(lines)]);
  await logActivity(db,actor,'forecast_run',{comment:`Forecast from actuals up to ${asOf}: ${lines.length} team-months (${ymText(horizon[0])} to ${ymText(horizon.at(-1))}).`});
  return {id:run.id,asOf,lines:lines.length};
 });
}
// The latest forecast in scope: team lines with their working, and level totals as sums of the teams.
export async function latestForecast(actor){
 const run=(await query('SELECT * FROM forecast_run ORDER BY created_at DESC LIMIT 1')).rows[0];if(!run)return {run:null};
 const params=[run.id],where=teamPredicate(actor,'t',params);
 const lines=(await query(`SELECT f.scope_key team,f.year,f.month,f.revenue::text value,f.explanation,g.code segment,stap.team_manager_on(t.key,make_date(f.year,f.month,1)) manager
  FROM forecast_line f JOIN sales_team t ON t.key=f.scope_key JOIN segment g ON g.id=t.segment_id WHERE f.run_id=$1 AND f.level='team' AND ${where} ORDER BY f.scope_key,f.year,f.month`,params)).rows;
 const lk=await lookups(),years=[...new Set(lines.map(l=>l.year))].sort();
 return {run:{id:run.id,asOf:run.as_of,createdAt:run.created_at,method:run.method},
  years:years.map(y=>({year:y,rows:hierarchy(lines.filter(l=>l.year===y),{...lk,group:wholeGroup(actor)})})),
  detail:lines.map(l=>({team:l.team,name:lk.teamNames.get(l.team),year:l.year,month:l.month,value:l.value,explanation:l.explanation})),
  note:'Each team-month = base × seasonality × trend × rank mix (open a team to see every factor). Segment and group rows are sums of the teams.'};
}
export const canRunForecast=actor=>actor.role==='Admin';
export {GROUP_ROLES};
