// Phase B: the forecasting service on the database — categories, Closed 2026, new hires per cell, explanation,
// scope, immutability and reproducibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {D,fixed,sub,add,root,mul,div} from '../lib/engine/decimal.mjs';
import {call,ok,planWorld} from './plan-world.mjs';

let S,id,cycle;
const run=()=>ok(call(`cycles/${id}/forecasts/run`,{method:'POST',data:{reason:'test'},s:S.Admin}),'run');
test.before(async()=>{
 S=await planWorld();
 // History: Abdelraheam (3) sells 10,000 a month in 2025 and 12,000 a month Jan–Nov 2026 (data through 30 Nov).
 for(let m=1;m<=12;m++)await query("INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) VALUES(2025,$1,3,'MJ-WST-BB',10000,100)",[m]);
 for(let m=1;m<=11;m++)await query("INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) VALUES(2026,$1,3,'MJ-WST-BB',12000,100)",[m]);
 // Mohammad (47) joined 10 May 2026 and grows; Samar (63) sells steadily in both years.
 await query("UPDATE employee SET hire_date='2026-05-10' WHERE key=47");
 for(const [m,v] of [[5,4000],[6,9000],[7,10000],[8,11000],[9,12000],[10,13000],[11,14000]])await query("INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) VALUES(2026,$1,47,'MJ-BEN-BC-01',$2::numeric,$2::numeric/50)",[m,v]);
 for(const y of [2025,2026])for(let m=1;m<=(y===2025?12:11);m++)await query("INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) VALUES($1,$2,63,'MJ-BEN-BC-01',20000,400)",[y,m]);
 id=(await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11'},s:S.Admin}),'create')).id;
 const c=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle;
 // these tests cover the §11/§12 method (Category A/B/C), kept behind forecastMethod (D-107)
 await ok(call(`cycles/${id}/config`,{method:'POST',data:{version:c.version,config:{forecastMethod:'CATEGORY_ABC',gradeWeights:{Junior:'0.75',Mid:'1.00',Senior:'1.25'}}},s:S.Admin}),'old method');
 const c1=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle;
 await ok(call(`cycles/${id}/begin-setup`,{method:'POST',data:{version:c1.version},s:S.Admin}),'seed');
 cycle=(await ok(call('cycles/'+id,{s:S.Admin}),'read'));
 // Reference target Majaal-B2C 1,000,000 at ASP 50, and one planned Senior hire joining 1 Jan 2027 there.
 const cell=cycle.cells.find(x=>x.company==='MAJAAL'&&x.channel==='B2C');
 await query('UPDATE reference_target SET value=1000000,asp=50 WHERE cycle_id=$1 AND company_channel_id=$2',[id,cell.id]);
 await query(`INSERT INTO workforce_member(cycle_id,kind,title,company_id,segment_id,grade,expected_joining_date,status) VALUES($1,'PLANNED','Showroom seller',$2,$3,'Senior','2027-01-01','PLANNED')`,[id,cell.companyId,cell.channelId]);
});

test('the effective cutoff follows the data (30 Nov) and is provisional against 11 Dec (D-09, D-23)', ()=>{
 assert.equal(cycle.cycle.effectiveCutoff,'2026-11-30');assert.equal(cycle.cycle.provisional,true);
});
test('only the Admin (or a Director during workforce planning) recalculates', async()=>{
 assert.equal((await call(`cycles/${id}/forecasts/run`,{method:'POST',data:{},s:S.Mohamed})).status,403);
 assert.equal((await call(`cycles/${id}/forecasts/run`,{method:'POST',data:{},s:S.CCO})).status,403);
});
test('categories A, B and C with the numbers of the engines', async()=>{
 const r=await run();assert.equal(r.lines,10);assert.equal(r.effectiveCutoff,'2026-11-30');assert.equal(r.provisional,true);
 const f=await ok(call(`cycles/${id}/forecasts`,{s:S.Admin}),'read');
 const byName=async name=>{const m=(await query('SELECT id FROM workforce_member WHERE cycle_id=$1 AND title=$2',[id,name])).rows[0].id;return f.lines.find(l=>l.member===m);};
 // Abdelraheam: ≥ 12 months (inferred start Jan 2025), 2024 not loaded → CAGR on 2025
 const a=await byName('Abdelraheam Benkhayal');
 assert.equal(a.category,'A');assert.equal(a.method,'CAGR_2025');
 assert.equal(a.actual2024.value,null,'2024 is not loaded: N/A, never 0');
 assert.equal(a.actual2025.value,'120000.000000');assert.equal(a.ytd.value,'132000.000000');
 // Closed = YTD + daily × Dec index × 31 days. The 90 days 2 Sep – 30 Nov hold 11,600 + 12,000 + 12,000 = 35,600.
 const detail=await ok(call(`cycles/${id}/forecasts/${a.member}`,{s:S.Admin}),'explain');
 const e=detail.line.explanation;
 assert.equal(e.lookback.days,90);assert.equal(e.lookback.start,'2026-09-02');assert.equal(e.remainingDays,31);
 assert.equal(e.dailyAverage.value,fixed(div(D('35600'),D('90')),6));
 // (the explanation shows the Dec index at 6 places; the engine keeps 18, so compare to the cent)
 const near=(x,y,what)=>assert.ok((D(x)>D(y)?D(x)-D(y):D(y)-D(x))<D('0.01'),`${what}: ${x} vs ${y}`);
 const closed=add(D('132000'),mul(mul(div(D('35600'),D('90')),D(e.decIndex)),D('31')));
 near(a.closed.value,fixed(closed,6),'closed');
 const g=sub(div(D(a.closed.value),D('120000')),D('1'));
 near(e.cagr,fixed(g,6),'cagr');near(a.forecast.value,fixed(mul(D(a.closed.value),add(D('1'),g)),6),'forecast');
 assert.ok(a.warnings.includes('PROVISIONAL')&&a.warnings.includes('HIRE_DATE_INFERRED'));
 assert.equal(e.seasonality.level,'COMPANY_CHANNEL');
 // Mohammad: joined May 2026 → Category B (CMGR), first month normalized for 22 of 31 days
 const b=await byName('Mohammad Al-Araibi');
 assert.equal(b.category,'B');assert.equal(b.method,'CMGR');
 const be=(await ok(call(`cycles/${id}/forecasts/${b.member}`,{s:S.Admin}),'explain b')).line.explanation;
 assert.equal(be.cmgrSeries[0].month,'2026-05');assert.equal(be.cmgrSeries[0].normalized,fixed(mul(D('4000'),div(D('31'),D('22'))),6));
 assert.equal(be.cmgrIntervals,7);assert.equal(be.monthly.length,12);
 // Planned Senior hire in Majaal-B2C: remaining = 1,000,000 − Σ A/B of the cell; one hire takes all of it
 const hire=f.lines.find(l=>l.category==='C');
 const cell=f.cells.find(x=>x.company==='MAJAAL'&&x.channel==='B2C');
 assert.equal(cell.remaining,fixed(sub(D('1000000'),D(cell.categoryAB)),6));
 assert.equal(hire.forecast.value,cell.remaining);
 assert.equal(hire.forecast.volume,fixed(div(D(cell.remaining),D('50')),6));
 const he=(await ok(call(`cycles/${id}/forecasts/${hire.member}`,{s:S.Admin}),'explain c')).line.explanation;
 assert.deepEqual([he.effectiveMonths,he.targetStart,he.strengthScore],[9,'2027-04-01','0.937500']);
 // cells without a reference target: new hires N/A, not invented
 assert.ok(f.cells.filter(x=>x.reference===null).every(x=>x.remaining===null));
});
test('scope: a Team Leader sees her team’s forecasts only; executives see everything', async()=>{
 const all=(await ok(call(`cycles/${id}/forecasts`,{s:S.CFO}),'cfo')).lines.length;
 assert.equal(all,10);
 const samar=(await ok(call(`cycles/${id}/forecasts`,{s:S.Samar}),'samar')).lines;
 assert.equal(samar.length,2);
 const other=(await query("SELECT id FROM workforce_member WHERE cycle_id=$1 AND title='Abdelraheam Benkhayal'",[id])).rows[0].id;
 assert.equal((await call(`cycles/${id}/forecasts/${other}`,{s:S.Samar})).status,403);
});
test('runs are immutable and reproducible from stored inputs', async()=>{
 const runs=(await query('SELECT id,input_hash FROM cycle_forecast_run WHERE cycle_id=$1 ORDER BY created_at',[id])).rows;
 await run();
 const again=(await query('SELECT id,input_hash FROM cycle_forecast_run WHERE cycle_id=$1 ORDER BY created_at',[id])).rows;
 assert.equal(again.length,runs.length+1);assert.equal(again.at(-1).input_hash,runs.at(-1).input_hash);
 const same=(await query(`SELECT count(*)::int n FROM cycle_forecast_line a JOIN cycle_forecast_line b ON a.workforce_member_id=b.workforce_member_id AND a.forecast_value IS NOT DISTINCT FROM b.forecast_value WHERE a.run_id=$1 AND b.run_id=$2`,[runs.at(-1).id,again.at(-1).id])).rows[0].n;
 assert.equal(same,10);
 await assert.rejects(query('UPDATE cycle_forecast_line SET forecast_value=0 WHERE run_id=$1',[runs[0].id]),/append-only|permission denied/);
 const prof=(await query('SELECT count(*)::int n FROM seasonality_profile WHERE cycle_id=$1',[id])).rows[0].n;assert.ok(prof>=4);
});
