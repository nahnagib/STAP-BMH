// Daily sales history import (D-50…D-53) and the engine's use of daily data (D-15 revised, D-51): cleaning rules,
// matching, comparison, commit, effective cutoff, real-day lookback, ASP basis, rollback.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {query,transaction} from '../lib/db.mjs';
import {D,fixed} from '../lib/engine/decimal.mjs';
import {cleanDailyRows,properCase,parseDailyWorkbook,previewDaily,commitDaily,rollbackDaily} from '../lib/daily-history.mjs';
import {closedYear,forecastExisting,cmgrForecast} from '../lib/engine/forecast.mjs';
import {aggregate} from '../lib/engine/calc.mjs';
import {effectiveCutoff} from '../lib/cycle/cycle.mjs';
import {planWorld} from './plan-world.mjs';

const s2=x=>fixed(x,2);
test('cleaning: zero/zero dropped, netted returns kept and flagged, value without volume → volume null', ()=>{
 const r=cleanDailyRows([
  {row:2,date:'2026-01-02',key:3,name:'A',value:100,volume:2,orders:1},
  {row:3,date:'2026-01-03',key:3,name:'A',value:0,volume:0,orders:0},
  {row:4,date:'2026-01-04',key:3,name:'A',value:50,volume:-1,orders:1},
  {row:5,date:'2026-01-05',key:3,name:'A',value:-2.6,volume:1,orders:1},
  {row:6,date:'2026-01-06',key:3,name:'A',value:1525,volume:0,orders:1},
  {row:7,date:'2026-01-07',key:3,name:'A',value:0,volume:3,orders:1},
  {row:8,date:'2026-01-07',key:3,name:'A',value:1,volume:1,orders:1}]);
 assert.equal(r.counts.read,7);assert.equal(r.counts.imported,5);assert.equal(r.counts.dropped.ZERO_VALUE_ZERO_VOLUME,1);
 assert.equal(r.errors.length,1,'duplicate person-day rejected');
 assert.deepEqual(r.counts.flagged,{NEGATIVE_VOLUME_POSITIVE_VALUE:1,NEGATIVE_VALUE:1,VALUE_WITHOUT_VOLUME:1,VOLUME_WITHOUT_VALUE:1});
 const v=r.kept.find(x=>x.date==='2026-01-06');assert.equal(v.volume,null);assert.equal(v.value,'1525.000000');
 assert.equal(r.kept.find(x=>x.date==='2026-01-04').value,'50.000000','net sales never set to zero');
});
test('display names: proper case only for all-lowercase words', ()=>{
 assert.equal(properCase('kaled Alwani'),'Kaled Alwani');assert.equal(properCase('abdulmuhaymin'),'Abdulmuhaymin');
 assert.equal(properCase('Mohammad Al-Araibi'),'Mohammad Al-Araibi');assert.equal(properCase(' Balqeis  khaled '),'Balqeis Khaled');
});

// ---------------------------------------------------------------- engine with daily data
const profile={indices:Array(12).fill(D('1')),decIndex:D('1.2'),level:'COMPANY_CHANNEL',years:[2025]};
const cfg={lookbackDays:90,growth:{floor:null,cap:null,reviewAnnual:'0.5',reviewMonthly:'0.1'},referenceYears:[2024,2025],minValidMonthsCmgr:3};
function person({perDay='100',unknownOn=null}={}){
 const days=new Map(),months=new Map();
 for(let t=Date.UTC(2026,0,1);t<=Date.UTC(2026,10,1);t+=864e5){const d=new Date(t).toISOString().slice(0,10);const unk=d===unknownOn;days.set(d,{value:D(perDay),volume:unk?null:D('1')});
  const k=d.slice(0,7),m=months.get(k)||{value:D('0'),volume:D('0'),unknown:D('0')};m.value+=D(perDay);if(unk)m.unknown+=D(perDay);else m.volume+=D('1');months.set(k,m);}
 return {months,daily:{from:'2024-01-01',through:'2026-11-01',days}};
}
const ctx={year:2027,effectiveCutoff:'2026-11-01',provisional:true,loaded:{2026:11},config:cfg,profile};
test('Closed 2026 with daily data: the 90-day window sums real days (no proration) and 60 remaining days', ()=>{
 const p=person(),c=closedYear({employmentStart:'2024-01-01',...p},ctx);
 assert.equal(c.window.start,'2026-08-04');assert.equal(c.window.end,'2026-11-01');assert.equal(c.window.grain,'DAILY');
 assert.ok(!c.warnings.includes('MONTHLY_GRAIN_PRORATED'));
 assert.equal(s2(D(c.window.sales)),'9000.00');assert.equal(s2(c.daily.value),'100.00');
 assert.equal(c.remainingDays,60);
 assert.equal(s2(c.remaining.value),'7200.00','100/day × Dec index 1.2 × 60 days');
 assert.equal(s2(c.ytd.value),String(305*100)+'.00');
 assert.equal(s2(c.remainingByMonth[11]),'3480.00','29 days of November');assert.equal(s2(c.remainingByMonth[12]),'3720.00','31 days of December');
});
test('a value without volume counts in Value but not in the ASP (D-51)', ()=>{
 const p=person({unknownOn:'2026-09-10'}),c=closedYear({employmentStart:'2024-01-01',...p},ctx);
 const r=forecastExisting({kind:'EXISTING',employmentStart:'2024-01-01',...p},ctx);
 // every day with a volume sells at ASP 100; the unknown-volume day must not raise it
 assert.equal(fixed(D(r.explanation.closed.asp),2),'100.00');
 assert.equal(s2(c.closed.value),s2(D('30500')+D('7200')));
 const a=aggregate([{value:'1000',aspValue:'900',volume:'9'},{value:'100',volume:'1'}]);
 assert.equal(fixed(a.asp,2),'100.00');assert.equal(fixed(a.value,2),'1100.00');
});
test('CMGR with an early cutoff: November gets its own projected days, December only its own', ()=>{
 const p=person(),closed=closedYear({employmentStart:'2026-03-01',...p},ctx);
 const r=cmgrForecast({employmentStart:'2026-03-01',...p},ctx,closed);
 const nov=r.series.find(x=>x.month==='2026-11'),dec=r.series.find(x=>x.month==='2026-12');
 assert.equal(fixed(D(nov.raw),2),'3580.00','1 actual day + 29 projected days');assert.match(nov.note,/actual 1 days \+ projected 29 days/);
 assert.equal(fixed(D(dec.raw),2),'3720.00','31 projected days, not all 60');
});

// ---------------------------------------------------------------- import on the database
async function workbook(rows,summary=[]){
 const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('Data (pivot-ready)');
 ws.addRow(['Date','Year','Month','Salesperson','SalespersonKey','Value','Volume','Orders']);
 for(const r of rows)ws.addRow([new Date(r[0]+'T00:00:00Z'),Number(r[0].slice(0,4)),r[0].slice(0,7),r[1],r[2],r[3],r[4],1]);
 const s=wb.addWorksheet('Summary');s.addRow(['Salesperson','SalespersonKey','Total Value','Total Volume','Orders','Selling Days','First Sale','Last Sale','Value 2024','Value 2025','Value 2026 (to 1 Nov)','Volume 2024','Volume 2025','Volume 2026 (to 1 Nov)']);
 for(const x of summary)s.addRow(x);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
let S;
test.before(async()=>{S=await planWorld();});
test('import: match by key then by name, compare, archive replaced months, cutoff = last date, roll back', async()=>{
 const name3=(await query('SELECT name FROM employee WHERE key=3')).rows[0].name,name63=(await query('SELECT name FROM employee WHERE key=63')).rows[0].name;
 await query("INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) VALUES(2026,10,3,'MJ-WST-BB',500,5),(2026,11,3,'MJ-WST-BB',9999,99),(2026,11,47,'MJ-BEN-BC-01',777,7),(2026,10,47,'MJ-BEN-BC-01',300,3)");
 const rows=[['2026-10-05',name3,3,200,2],['2026-10-06',name3,3,300,3],['2026-11-01',name3,3,40,0],['2026-10-07',name63.toLowerCase(),9063,80,1],['2026-10-08',name3,3,0,0]];
 // unmatched person blocks the commit
 let parsed=await parseDailyWorkbook(await workbook([...rows,['2026-10-09','Nobody Known',9999,5,1]]));
 let p=await previewDaily({query},parsed);assert.equal(p.canCommit,false);assert.equal(p.match.unmatched[0].fileName,'Nobody Known');
 await assert.rejects(transaction(db=>commitDaily(db,null,parsed,{fileName:'t.xlsx',fileSha256:'x'})),/unmatched salespeople: Nobody Known/);
 parsed=await parseDailyWorkbook(await workbook(rows));p=await previewDaily({query},parsed);
 assert.equal(p.canCommit,true);assert.equal(p.match.matched.find(m=>m.fileKey===9063).employeeKey,63,'matched by name');
 const st=Object.fromEntries(p.comparison.map(c=>[`${c.employeeKey}|${c.month}`,c.status]));
 assert.equal(st['3|2026-10'],'SAME');assert.equal(st['3|2026-11'],'DIFFERENT');assert.equal(st['47|2026-11'],'OTHER_PERSON_PARTIAL_MONTH_ARCHIVED');assert.equal(st['47|2026-10'],undefined,'other people keep earlier months');
 const r=await transaction(db=>commitDaily(db,null,parsed,{fileName:'t.xlsx',fileSha256:'x'}));
 assert.equal(r.days,4);
 const m=(await query("SELECT year,month,employee_key k,revenue::text v,volume::text q,volume_unknown_value::text u,source,covered_through::text t FROM actual_salesperson_month ORDER BY k,year,month")).rows;
 const nov3=m.find(x=>x.k===3&&x.month===11);assert.equal(nov3.v,'40.000');assert.equal(nov3.q,null);assert.equal(nov3.u,'40.000');assert.equal(nov3.t,'2026-11-01');assert.equal(nov3.source,'DAILY');
 assert.ok(!m.some(x=>x.k===47&&x.month===11),'partial month of another person archived');assert.ok(m.some(x=>x.k===47&&x.month===10&&x.source==='MONTHLY'));
 assert.equal((await query('SELECT count(*)::int n FROM actual_month_archive WHERE import_batch_id=$1',[r.batch])).rows[0].n,3);
 const c={historical_cutoff_date:'2026-12-11',config:{}};
 assert.deepEqual(await effectiveCutoff({query},c),{date:'2026-11-01',provisional:true});
 await assert.rejects(transaction(db=>commitDaily(db,null,parsed,{fileName:'t.xlsx',fileSha256:'x'})),/already committed/);
 // rollback restores the archived months exactly
 const back=await transaction(db=>rollbackDaily(db,null,r.batch));
 assert.equal(back.restoredMonthRows,3);assert.equal(back.removedDays,4);
 const after=(await query("SELECT year,month,employee_key k,revenue::text v FROM actual_salesperson_month ORDER BY k,year,month")).rows;
 assert.deepEqual(after.map(x=>`${x.k}|${x.month}|${x.v}`),['3|10|500.000','3|11|9999.000','47|10|300.000','47|11|777.000']);
 assert.equal((await query('SELECT state FROM import_batch WHERE id=$1',[r.batch])).rows[0].state,'rolled_back');
 const audit=(await query("SELECT action FROM audit_event WHERE entity_id=$1 ORDER BY created_at",[r.batch])).rows.map(x=>x.action);
 assert.deepEqual(audit,['SALES_HISTORY_DAILY_IMPORTED','SALES_HISTORY_DAILY_ROLLED_BACK']);
});
test('begin setup seeds the daily file\'s salespeople as the default workforce, start = first sale (D-56, D-18)', async()=>{
 const name3=(await query('SELECT name FROM employee WHERE key=3')).rows[0].name,name63=(await query('SELECT name FROM employee WHERE key=63')).rows[0].name;
 await query("UPDATE employee SET hire_date=NULL WHERE key IN (3,63)");
 const parsed=await parseDailyWorkbook(await workbook([['2025-02-03',name3,3,100,1],['2026-10-01',name3,3,200,2],['2025-03-04',name63,63,50,1]]));
 await transaction(db=>commitDaily(db,null,parsed,{fileName:'seed.xlsx',fileSha256:'y'}));
 const {call,ok}=await import('./plan-world.mjs');
 const id=(await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11'},s:S.Admin}),'create')).id;
 const v=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle.version;
 const seed=await ok(call(`cycles/${id}/begin-setup`,{method:'POST',data:{version:v},s:S.Admin}),'seed');
 const leaders=new Set((await query("SELECT responsible_employee_key k FROM org_node WHERE cycle_id=$1 AND node_type='TEAM' AND responsible_employee_key IS NOT NULL",[id])).rows.map(r=>r.k));
 const members=(await query("SELECT employee_key k,employment_start::text s,employment_start_inferred i,employment_start_source src FROM workforce_member WHERE cycle_id=$1",[id])).rows;
 assert.ok(members.some(m=>m.k===3)&&members.some(m=>m.k===63));
 for(const m of members)assert.ok([3,63].includes(m.k)||leaders.has(m.k),`only file people (or a team's leader) are seeded: ${m.k}`);
 const m3=members.find(m=>m.k===3);assert.deepEqual([m3.s,m3.i,m3.src],['2025-02-03',true,'FIRST_SALE']);
 assert.ok(seed.exceptions.some(e=>e.kind==='NOT_IN_SALES_HISTORY'),'seated people outside the file are reported');
});
