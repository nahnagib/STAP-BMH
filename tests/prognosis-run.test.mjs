// Top-down forecast on the database (D-105…D-111): the golden workbook's Sales_Monthly + People are imported through
// lib/prognosis-source.mjs, the cycle's workforce is the 31 people of the People sheet, and a forecast run through the
// API must store every person's Closed 2026, Prognosis 2027, ASP 2027 and Volume 2027 as in Expected_Results (0.01),
// with the cell panel and totals. Also: rollback, the old method behind forecastMethod, and explanation access.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {query,transaction} from '../lib/db.mjs';
import {D,sub,absD,cmp,fixed,sum} from '../lib/engine/decimal.mjs';
import {parseSourceWorkbook,commitSource,rollbackSource,previewSource} from '../lib/prognosis-source.mjs';
import {readWorkbook,cellValue} from '../lib/xlsx-read.mjs';
import {call,ok,planWorld} from './plan-world.mjs';
import path from 'node:path';
const FIXTURE=path.resolve(import.meta.dirname,'..','docs','specs','fixtures','STAP_Sales_Data_and_2027_Prognosis.xlsx');

const near=(a,e,what)=>{const x=D(a),y=D(e);assert.ok(x!==null&&cmp(absD(sub(x,y)),D('0.01'))<=0,`${what}: got ${a}, expected ${e}`);};
let S,id,admin,parsed,golden,batch;
const run=()=>ok(call(`cycles/${id}/forecasts/run`,{method:'POST',data:{reason:'golden'},s:S.Admin}),'run');
test.before(async()=>{
 S=await planWorld();
 const buf=fs.readFileSync(FIXTURE);parsed=await parseSourceWorkbook(buf);
 const wb=await readWorkbook(buf),er=wb.getWorksheet('Expected_Results'),v=(r,c)=>cellValue(er.getRow(r).getCell(c).value);
 golden=Array.from({length:31},(_,i)=>i+12).map(r=>({name:v(r,1),closed:v(r,4),prognosis:v(r,5),asp26:v(r,6),asp27:v(r,7),volume27:v(r,8)}));
 id=(await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11'},s:S.Admin}),'create')).id;
 const c=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle;
 await ok(call(`cycles/${id}/begin-setup`,{method:'POST',data:{version:c.version},s:S.Admin}),'seed');
 admin={id:(await query("SELECT id FROM app_user WHERE display_name='Test Admin'")).rows[0].id,display_name:'Test Admin',role:'Admin'};
 // the workforce = the People sheet: same cells, joining dates from the import (start inferred), nobody else
 const ids=Object.fromEntries((await query('SELECT code,id FROM company UNION ALL SELECT code,id FROM segment')).rows.map(r=>[r.code,r.id]));
 const keys=parsed.people.map(p=>p.key);
 await query("UPDATE workforce_member SET status='EXCLUDED' WHERE cycle_id=$1 AND kind='EXISTING' AND NOT (employee_key=ANY($2))",[id,keys]);
 for(const p of parsed.people){
  const co=ids[{Majaal:'MAJAAL',Tika:'TIKA'}[p.company]],sg=ids[p.segment];
  await query("INSERT INTO employee(key,name,primary_role,status) VALUES($1,$2,'Salesperson','Active') ON CONFLICT (key) DO NOTHING",[p.key,p.name]);
  const u=await query("UPDATE workforce_member SET company_id=$3,segment_id=$4,status='ACTIVE',employment_start_inferred=true WHERE cycle_id=$1 AND employee_key=$2",[id,p.key,co,sg]);
  if(!u.rowCount)await query("INSERT INTO workforce_member(cycle_id,kind,employee_key,title,company_id,segment_id,employment_start_inferred,status) VALUES($1,'EXISTING',$2,$3,$4,$5,true,'ACTIVE')",[id,p.key,p.name,co,sg]);
 }
});

test('the preview reports teams outside B2B/B2C and the People ↔ workforce check; the import commits as one batch', async()=>{
 const p=await previewSource({query},parsed,{cycleId:id});
 assert.equal(p.canCommit,true);assert.deepEqual(p.errors,[]);
 assert.ok(p.unmapped.some(t=>t.segment==='Inter Company')&&p.unmapped.some(t=>t.segment==='Backoffice'));
 assert.equal(p.people.count,31);assert.deepEqual(p.people.notInWorkforce,[]);assert.deepEqual(p.people.otherCell,[]);assert.deepEqual(p.people.workforceNotInPeople,[]);
 const r=await transaction(db=>commitSource(db,admin,parsed,{fileName:'golden.xlsx',fileSha256:'x'}));batch=r.batch;
 assert.equal(r.rows,1212);assert.equal(r.people,31);
 await assert.rejects(transaction(db=>commitSource(db,admin,parsed,{fileName:'again.xlsx',fileSha256:'y'})),/already committed/);
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE action='SALES_MONTHLY_SOURCE_IMPORTED' AND entity_id=$1",[batch])).rows[0].n,1);
});
test('golden: the stored run matches Expected_Results for all 31 people (Closed, Prognosis, ASP 2027, Volume 2027)', async()=>{
 const r=await run();assert.equal(r.method,'TOP_DOWN_TREND_2027');assert.equal(r.lines,31);assert.equal(r.effectiveCutoff,'2026-11-30');assert.equal(r.provisional,true);
 const f=await ok(call(`cycles/${id}/forecasts`,{s:S.Admin}),'read');
 const byMember=new Map(f.lines.map(l=>[l.member,l]));
 const members=(await query('SELECT id,employee_key FROM workforce_member WHERE cycle_id=$1 AND status=$2',[id,'ACTIVE'])).rows;
 for(const g of golden){
  const key=parsed.people.find(p=>p.name===g.name).key,m=members.find(x=>x.employee_key===key),l=byMember.get(m.id);
  assert.equal(l.category,'T');assert.equal(l.method,'TOP_DOWN_TREND_2027');
  near(l.closed.value,g.closed,g.name+' Closed');near(l.forecast.value,g.prognosis,g.name+' Prognosis');
  near(l.forecast.asp,g.asp27,g.name+' ASP 2027');near(l.forecast.volume,g.volume27,g.name+' Volume 2027');
 }
 assert.equal(fixed(sum(f.lines.map(l=>D(l.closed.value))),2),'156892959.00');
 assert.equal(fixed(sum(f.lines.map(l=>D(l.forecast.value))),2),'221185043.00');
});
test('golden: the cell panel and the totals are stored on the run', async()=>{
 const f=await ok(call(`cycles/${id}/forecasts`,{s:S.Admin}),'read');
 const cell=(co,sg)=>f.cells.find(x=>x.company===co&&x.channel===sg);
 const mb=cell('MAJAAL','B2B');
 assert.equal(mb.formula,'NOT_HEALTHY');assert.equal(fixed(D(mb.prognosis),1),'49784765.5');assert.equal(fixed(D(mb.d25),0),'-10409252');
 assert.equal(fixed(D(mb.asp27),2),'195.71');assert.equal(fixed(D(mb.asp27Uplift),2),'196.36');assert.equal(fixed(D(mb.volume27),2),'254380.44');
 assert.equal(cell('MAJAAL','B2C').formula,'HEALTHY');assert.equal(fixed(D(cell('MAJAAL','B2C').closed),0),'50637275');
 const roll=f.cells.find(x=>x.rollups).rollups;
 assert.equal(fixed(D(roll.group.prognosis),2),'221185043.00');assert.equal(roll.group.volume27,null);
 assert.equal(fixed(D(roll.company.find(x=>x.key==='TIKA').volume27),2),'1926130.31');
 assert.equal(f.cells.find(x=>x.rollups).source.batch,batch);
});
test('golden: the stored run per cell = the golden Cells, and the group = 221,185,043 (each within 0.01 LYD)', async()=>{
 const r=(await query(`SELECT co.code company,sg.code segment,sum(l.forecast_value)::text p FROM cycle_forecast_line l JOIN company_channel cc ON cc.id=l.company_channel_id
  JOIN company co ON co.id=cc.company_id JOIN segment sg ON sg.id=cc.segment_id WHERE l.run_id=(SELECT id FROM cycle_forecast_run WHERE cycle_id=$1 ORDER BY created_at DESC LIMIT 1) GROUP BY 1,2`,[id])).rows;
 const want={'MAJAAL|B2B':'49784765.5','MAJAAL|B2C':'64224436','TIKA|B2B':'92972312.5','TIKA|B2C':'14203529'};
 for(const [k,v] of Object.entries(want))near(r.find(x=>`${x.company}|${x.segment}`===k)?.p??null,v,k+' Prognosis 2027');
 near(fixed(sum(r.map(x=>D(x.p))),6),'221185043','group Prognosis 2027');
});
test('golden: "Use prognosis" fills the reference matrix with each cell\'s Prognosis 2027 and ASP 2027 (VOLUME_PLAN Part 2b)', async()=>{
 const s=await ok(call(`cycles/${id}/suggestions`,{s:S.Admin}),'suggestions');
 const cell=(co,sg)=>s.cells.find(x=>x.company===co&&x.channel===sg),mb=cell('MAJAAL','B2B');
 assert.equal(s.available,true);assert.ok(s.prognosisFrom.run,'read from the stored run');
 assert.equal(fixed(D(mb.value),1),'49784765.5');assert.equal(fixed(D(mb.volume),2),'254380.44');assert.equal(fixed(D(mb.asp),2),'195.71');
 assert.equal(fixed(D(mb.closed.value),1),'35898220.5','Closed 2026 Majaal B2B');
 assert.equal(fixed(D(cell('TIKA','B2B').value),1),'92972312.5');
 const pv=await ok(call(`cycles/${id}/references/preview`,{method:'POST',data:{cells:s.cells.map(x=>({cell:x.cell,value:x.value,asp:x.asp}))},s:S.Admin}),'preview');
 assert.equal(pv.cells.find(x=>x.id===mb.cell).volume,'254380.440000','Value ÷ ASP = 254,380.44 UNIT assigned');
 assert.equal(pv.group.volume,null,'no volume across Majaal and Tika');
});
test('the explanation (View calculation) carries the Dec rule, the share, the trend and ASP 2026 → 2027', async()=>{
 const m=(await query('SELECT id FROM workforce_member WHERE cycle_id=$1 AND employee_key=3',[id])).rows[0].id;
 const e=(await ok(call(`cycles/${id}/forecasts/${m}`,{s:S.Admin}),'explain')).line.explanation;
 assert.equal(e.method,'TOP_DOWN_TREND_2027');assert.equal(e.decRule,'AVG_TWO_DECEMBERS');assert.equal(e.joiningSource,'PEOPLE_IMPORT');
 assert.equal(fixed(D(e.ownYtd),0),'16167351');assert.equal(fixed(D(e.dec),1),'603667.5');assert.equal(fixed(D(e.cell.share),1),'-1579.5');
 assert.equal(e.cell.formula,'NOT_HEALTHY');assert.equal(fixed(D(e.asp26),2),'169.79');assert.equal(fixed(D(e.asp27),2),'186.77');assert.equal(fixed(D(e.uplift),2),'0.10');
 const late=(await query('SELECT id FROM workforce_member WHERE cycle_id=$1 AND employee_key=10',[id])).rows[0].id;   // Ahmed Belgasim, joined July 2026
 const e2=(await ok(call(`cycles/${id}/forecasts/${late}`,{s:S.Admin}),'explain')).line.explanation;
 assert.equal(e2.joiningGroup,'JOINED_NEW');assert.equal(e2.decRule,'CELL_AVERAGE');assert.equal(e2.peerCount,12);   // 15 in Majaal B2C, 3 joined in 2026
});
test('a person not in scope cannot read the explanation; salespeople do not see forecasts unless allowed', async()=>{
 const m=(await query('SELECT id FROM workforce_member WHERE cycle_id=$1 AND employee_key=37',[id])).rows[0].id;   // Marwan (Tika B2B)
 assert.notEqual((await call(`cycles/${id}/forecasts/${m}`,{s:S.Samar})).status,200);
});
test('a non-inferred employment start overrides the People joining date (per-person override)', async()=>{
 await query("UPDATE workforce_member SET employment_start='2026-03-01',employment_start_inferred=false WHERE cycle_id=$1 AND employee_key=3",[id]);   // Abdelraheam → Joined 2026
 await run();
 const m=(await query('SELECT id FROM workforce_member WHERE cycle_id=$1 AND employee_key=3',[id])).rows[0].id;
 const e=(await ok(call(`cycles/${id}/forecasts/${m}`,{s:S.Admin}),'explain')).line.explanation;
 assert.equal(e.joiningSource,'WORKFORCE');assert.equal(e.decRule,'CELL_AVERAGE');
 await query("UPDATE workforce_member SET employment_start_inferred=true WHERE cycle_id=$1 AND employee_key=3",[id]);
});
test('the uplift setting moves ASP and Volume only; the old method stays available behind forecastMethod', async()=>{
 await run();   // back to the People joining dates (the previous test overrode one)
 const before=await ok(call(`cycles/${id}/forecasts`,{s:S.Admin}),'read');
 const c=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle;
 await ok(call(`cycles/${id}/config`,{method:'POST',data:{version:c.version,config:{aspUplift:'0.15'}},s:S.Admin}),'uplift 15%');
 await run();
 const after=await ok(call(`cycles/${id}/forecasts`,{s:S.Admin}),'read');
 for(const l of after.lines){const b=before.lines.find(x=>x.member===l.member);assert.equal(l.forecast.value,b.forecast.value);assert.equal(l.closed.value,b.closed.value);assert.ok(D(l.forecast.asp)>D(b.forecast.asp));}
 const c2=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle;
 await ok(call(`cycles/${id}/config`,{method:'POST',data:{version:c2.version,config:{forecastMethod:'CATEGORY_ABC',aspUplift:'0.10'}},s:S.Admin}),'old method');
 // the old path (lookback × Dec index, CAGR / CMGR) needs the monthly actuals, which this world does not have
 const r=await call(`cycles/${id}/forecasts/run`,{method:'POST',data:{reason:'old'},s:S.Admin});
 const c3=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle;
 await ok(call(`cycles/${id}/config`,{method:'POST',data:{version:c3.version,config:{forecastMethod:'TOP_DOWN_TREND_2027'}},s:S.Admin}),'back');
 assert.equal(r.status,422);assert.match(r.body.error,/No sales history is loaded/);
 assert.equal((await query('SELECT count(*)::int n FROM cycle_forecast_line l JOIN cycle_forecast_run r ON r.id=l.run_id WHERE r.cycle_id=$1 AND l.category=$2',[id,'T'])).rows[0].n>=62,true);   // stored runs stay
});
test('rollback: the batch is no longer in force and the run falls back to the monthly actuals', async()=>{
 await transaction(db=>rollbackSource(db,admin,batch));
 assert.equal((await query('SELECT state FROM import_batch WHERE id=$1',[batch])).rows[0].state,'rolled_back');
 const r=await run();const f=await ok(call(`cycles/${id}/forecasts`,{s:S.Admin}),'read');
 assert.equal(f.cells.find(x=>x.rollups).source.actuals,true);assert.equal(r.lines,31);
 assert.equal((await query('SELECT count(*)::int n FROM sales_month_source WHERE import_batch_id=$1',[batch])).rows[0].n,1212);   // rows kept for the stored runs
});
