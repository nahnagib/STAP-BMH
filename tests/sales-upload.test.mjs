// SPLIT_CLEANUP Part 6 (D-146): Data → "Upload sales history (Excel)". The golden workbook through the API: a preview
// that loads nothing (months, rows, totals per year × segment, people not in STAP, teams skipped, Assumptions, the
// expected results); Load replaces only the months in the file and keeps the version before (restorable); Recalculate
// is the engine and the comparison with Expected_Results / Cells / Persons is ✓ everywhere (group 221,185,043);
// the Assumptions go to the plan settings through the plan's own config save; the Split warning names the upload;
// everything is Admin only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {query,pool} from '../lib/db.mjs';
import {handle} from '../lib/api.mjs';
import {D,fixed} from '../lib/engine/decimal.mjs';
import {parseSourceWorkbook} from '../lib/prognosis-source.mjs';
import {prognosisFreshness} from '../lib/cycle/forecasts.mjs';
import {getCycle} from '../lib/cycle/store.mjs';
import {call,ok,planWorld} from './plan-world.mjs';

const FIXTURE=path.resolve(import.meta.dirname,'..','docs','specs','fixtures','STAP_Sales_Data_and_2027_Prognosis.xlsx');
const PORT=process.env.PORT||'4310',BASE=`http://127.0.0.1:${PORT}`;
async function upload(buf,name,s){
 const f=new FormData();f.append('file',new Blob([buf]),name);
 const res=await handle(new Request(`${BASE}/api/data/sales-upload/preview`,{method:'POST',headers:{host:`127.0.0.1:${PORT}`,origin:BASE,cookie:s.cookie,'x-stap-role':s.role,'x-csrf-token':s.csrf},body:f}),['data','sales-upload','preview']);
 return {status:res.status,body:await res.json().catch(()=>null)};
}
const inForce=async()=>(await query("SELECT id FROM import_batch WHERE kind='sales_monthly_source' AND state='committed'")).rows.map(r=>r.id);
const monthTotal=async(batch,y,m)=>(await query('SELECT coalesce(sum(value),0)::text v FROM sales_month_source WHERE import_batch_id=$1 AND year=$2 AND month=$3',[batch,y,m])).rows[0].v;

let S,id,buf,first;
test.before(async()=>{
 S=await planWorld();buf=fs.readFileSync(FIXTURE);
 // a plan whose workforce is the People sheet (as prognosis-run), still in Admin setup
 id=(await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-10-30'},s:S.Admin}),'create')).id;
 const c=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle;
 await ok(call(`cycles/${id}/begin-setup`,{method:'POST',data:{version:c.version},s:S.Admin}),'seed');
 const parsed=await parseSourceWorkbook(buf),ids=Object.fromEntries((await query('SELECT code,id FROM company UNION ALL SELECT code,id FROM segment')).rows.map(r=>[r.code,r.id]));
 await query("UPDATE workforce_member SET status='EXCLUDED' WHERE cycle_id=$1 AND kind='EXISTING' AND NOT (employee_key=ANY($2))",[id,parsed.people.map(p=>p.key)]);
 for(const p of parsed.people){const co=ids[{Majaal:'MAJAAL',Tika:'TIKA'}[p.company]],sg=ids[p.segment];
  await query("INSERT INTO employee(key,name,primary_role,status) VALUES($1,$2,'Salesperson','Active') ON CONFLICT (key) DO NOTHING",[p.key,p.name]);
  const u=await query("UPDATE workforce_member SET company_id=$3,segment_id=$4,status='ACTIVE',employment_start_inferred=true WHERE cycle_id=$1 AND employee_key=$2",[id,p.key,co,sg]);
  if(!u.rowCount)await query("INSERT INTO workforce_member(cycle_id,kind,employee_key,title,company_id,segment_id,employment_start_inferred,status) VALUES($1,'EXISTING',$2,$3,$4,$5,true,'ACTIVE')",[id,p.key,p.name,co,sg]);}
});
test.after(()=>pool.end());

test('Admin only: every sales-upload call is refused for other roles',async()=>{
 assert.equal((await upload(buf,'golden.xlsx',S.Mustapha)).status,403);
 for(const [r,m] of [['data/sales-upload','GET'],['data/sales-upload/compare?cycle='+id,'GET'],['data/sales-upload/apply-settings','POST'],['data/sales-upload/00000000-0000-0000-0000-000000000000/load','POST'],['data/sales-upload/00000000-0000-0000-0000-000000000000/restore','POST']])
  assert.equal((await call(r,{method:m,s:S.Mustapha})).status,403,r);
});
test('preview: months, rows, totals per year and segment, skipped teams, Assumptions, expected results — nothing loaded',async()=>{
 const p=await ok(upload(buf,'golden.xlsx',S.Admin),'preview');first=p;
 assert.deepEqual([p.months.first,p.months.last,p.months.count],['2024-01','2026-11',35]);
 assert.equal(p.rows,1212);assert.equal(p.canLoad,true);assert.equal(p.errorCount,0);assert.equal(p.people,31);
 const tot=(y,co,sg)=>p.totals.find(x=>x.year===y&&x.company===co&&x.segment===sg)?.value;
 assert.equal(Math.round(p.totals.filter(x=>x.year===2026).reduce((a,x)=>a+Number(x.value),0)),146526355,'2026 in scope');
 assert.ok(Number(tot(2026,'MAJAAL','B2B'))>0&&Number(tot(2024,'TIKA','B2C'))>0);
 assert.ok(p.skipped.rows>0&&p.skipped.teams.some(t=>t.segment==='Inter Company')&&p.skipped.teams.some(t=>t.segment==='Backoffice'),'rows outside B2B/B2C listed as skipped');
 assert.deepEqual(p.assumptions,{cutoffYear:2026,cutoffMonth:11,aspUplift:'0.100000'});assert.deepEqual(p.suggestedSettings,{historicalCutoffDate:'2026-11-30',aspUplift:'0.1000'});
 assert.deepEqual(p.expected,{cells:4,persons:31});assert.equal(p.replaces,null);
 assert.deepEqual(await inForce(),[],'a preview loads nothing');
});
test('load: the history is in force, audited; Recalculate (engine) = the file in every segment and person, group 221,185,043',async()=>{
 const r=await ok(call(`data/sales-upload/${first.batch}/load`,{method:'POST',data:{cycleId:id},s:S.Admin}),'load');
 assert.deepEqual(await inForce(),[r.batch]);assert.equal(r.rows,1212);assert.equal(r.replaced,null);
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE action='SALES_UPLOAD_LOADED' AND entity_id=$1",[r.batch])).rows[0].n,1);
 assert.equal((await call(`data/sales-upload/${first.batch}/load`,{method:'POST',data:{},s:S.Admin})).status,409,'a preview loads once');
 await ok(call(`cycles/${id}/forecasts/run`,{method:'POST',data:{reason:'after upload'},s:S.Admin}),'run');
 const c=await ok(call(`data/sales-upload/compare?cycle=${id}`,{s:S.Admin}),'compare');
 assert.equal(c.available,true);assert.equal(c.allOk,true,JSON.stringify(c.cells));assert.equal(c.mismatches,0);
 assert.equal(c.group.want,'221185043.00');assert.equal(c.group.ok,true);assert.equal(c.cells.length,4);assert.equal(c.persons.length,31);
 assert.ok(c.persons.every(x=>x.prognosis.ok),'every person ✓');
 // the Split warning names the upload and its months
 const f=await prognosisFreshness({query},await getCycle({query},id));
 assert.equal(f.stale,false);assert.equal(f.source.kind,'UPLOAD');assert.deepEqual([f.source.from,f.source.to],[{year:2024,month:1},{year:2026,month:11}]);
});
test('a second file replaces only its months; the version before is kept and can be restored',async()=>{
 const before=(await inForce())[0],nov=await monthTotal(before,2026,11),oct=await monthTotal(before,2026,10);
 // a file with November 2026 only, every value doubled
 const src=new ExcelJS.Workbook();await src.xlsx.load(buf);const out=new ExcelJS.Workbook();
 for(const name of ['Sales_Monthly','People']){const a=src.getWorksheet(name),b=out.addWorksheet(name);
  a.eachRow((row,i)=>{const v=row.values.slice(1);if(name==='Sales_Monthly'&&i>1){if(!(Number(v[0])===2026&&Number(v[1])===11))return;v[10]=Number(v[10])*2;}b.addRow(v);});}
 const p=await ok(upload(Buffer.from(await out.xlsx.writeBuffer()),'nov-only.xlsx',S.Admin),'preview 2');
 assert.deepEqual([p.months.first,p.months.last,p.months.count],['2026-11','2026-11',1]);assert.equal(p.replaces.batch,before);assert.equal(p.replaces.months,1);
 const r=await ok(call(`data/sales-upload/${p.batch}/load`,{method:'POST',data:{},s:S.Admin}),'load 2');
 assert.deepEqual(await inForce(),[r.batch],'one version in force');assert.equal(r.replaced,before);
 assert.equal(fixed(D(await monthTotal(r.batch,2026,11)),2),fixed(D(nov)*2n,2),'November replaced (not added on top)');
 assert.equal(fixed(D(await monthTotal(r.batch,2026,10)),2),fixed(D(oct),2),'October carried over');
 assert.equal((await query("SELECT count(DISTINCT (year,month))::int n FROM sales_month_source WHERE import_batch_id=$1",[r.batch])).rows[0].n,35,'all 35 months in the new version');
 const v=await ok(call('data/sales-upload',{s:S.Admin}),'versions');
 assert.deepEqual(v.versions.map(x=>x.state).sort(),['committed','rolled_back'],'the version before is kept');
 await ok(call(`data/sales-upload/${before}/restore`,{method:'POST',data:{},s:S.Admin}),'restore');
 assert.deepEqual(await inForce(),[before],'the earlier version is back in force');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE action='SALES_UPLOAD_RESTORED' AND entity_id=$1",[before])).rows[0].n,1);
});
test('the Assumptions go to the plan settings through the plan\'s config save (versioned, audited)',async()=>{
 const v0=(await query('SELECT config_version FROM planning_cycle WHERE id=$1',[id])).rows[0].config_version;
 await ok(call('data/sales-upload/apply-settings',{method:'POST',data:{cycle:id},s:S.Admin}),'apply');
 const c=(await query("SELECT historical_cutoff_date::text cut,config->>'aspUplift' u,config_version v FROM planning_cycle WHERE id=$1",[id])).rows[0];
 assert.equal(c.cut,'2026-11-30');assert.equal(Number(c.u),0.1);assert.equal(c.v,v0+1,'a new config version');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE action='CONFIG_CHANGED' AND entity_id=$1",[id])).rows[0].n>=1,true);
});
test('the Data tab and the Split notice (source)',()=>{
 const app=fs.readFileSync(new URL('../app/stap-app.js',import.meta.url),'utf8'),sv=fs.readFileSync(new URL('../app/cycle/split-screen.js',import.meta.url),'utf8');
 assert.match(app,/\['upload','su\.tab'\]/);assert.match(app,/<SalesUploadPanel api=\{api\}\/>/);
 assert.match(sv,/t\('sv\.prog\.fromUpload'/);
});
// ADMIN_ONLY_STRUCTURE Part 4 (D-157): STAP_Template_Sales_History.xlsx — a Unit column (one unit per company, the same as
// the company's unit in STAP: mixed or different units block the upload), the template's example rows ignored, the
// golden file (no Unit column) takes the company's unit from the settings; the template downloads as it is.
test('Unit column: mixed or other units block; example rows ignored; no Unit column = the company setting',async()=>{
 const units=Object.fromEntries((await query('SELECT c.code,min(cc.unit_code) u FROM company_channel cc JOIN company c ON c.id=cc.company_id GROUP BY c.code')).rows.map(r=>[r.code,r.u]));
 const golden=await ok(upload(buf,'STAP_Sales_Data_and_2027_Prognosis.xlsx',S.Admin),'golden');
 assert.equal(golden.units.MAJAAL.source,'SETTING');assert.equal(golden.units.MAJAAL.unit,units.MAJAAL);assert.equal(golden.canLoad,true,'the golden file still uploads');
 await ok(call(`data/sales-upload/${golden.batch}/cancel`,{method:'POST',data:{},s:S.Admin}),'cancel');
 const withUnit=async(unitOf,extraRows=[])=>{const wb=new ExcelJS.Workbook();await wb.xlsx.load(buf);const ws=wb.getWorksheet('Sales_Monthly'),col=ws.getRow(1).cellCount+1;
  ws.getRow(1).getCell(col).value='Unit';const h=[];ws.getRow(1).eachCell((c,i)=>{h[i]=String(c.value);});const co=h.indexOf('Company');
  ws.eachRow((r,i)=>{if(i>1)r.getCell(col).value=unitOf(String(r.getCell(co).value),i);});
  for(const x of extraRows)ws.addRow(h.slice(1).map(k=>x[k]??null));
  return Buffer.from(await wb.xlsx.writeBuffer());};
 const good=await ok(upload(await withUnit(c=>units[c==='Majaal'?'MAJAAL':'TIKA'],[{Year:2026,Month:11,Company:'Majaal',Segment:'B2B','Odoo Team ID':10,Team:'Export','Odoo User ID':140,'Odoo User':'name.x','Salesperson Key':201,Salesperson:'Name X','Value (LYD)':250000,Volume:1400,Unit:units.MAJAAL}]),'units.xlsx',S.Admin),'with Unit');
 assert.equal(good.units.MAJAAL.source,'FILE');assert.equal(good.canLoad,true,JSON.stringify(good.errors));
 assert.deepEqual(good.examples.map(x=>x.key),[201],'the template example row is ignored and listed');
 await ok(call(`data/sales-upload/${good.batch}/cancel`,{method:'POST',data:{},s:S.Admin}),'cancel');
 const mixed=await ok(upload(await withUnit((c,i)=>c==='Majaal'&&i%2?'OTHER':units[c==='Majaal'?'MAJAAL':'TIKA']),'mixed.xlsx',S.Admin),'mixed');
 assert.equal(mixed.canLoad,false);assert.ok(mixed.errors.some(e=>e.code==='MIXED_UNITS'),JSON.stringify(mixed.errors.slice(0,3)));
 assert.equal((await call(`data/sales-upload/${mixed.batch}/load`,{method:'POST',data:{},s:S.Admin})).status,422,'a blocked preview never loads');
 const other=await ok(upload(await withUnit(c=>c==='Tika'?'ZZZ':units.MAJAAL),'other.xlsx',S.Admin),'other unit');
 assert.equal(other.canLoad,false);assert.ok(other.errors.some(e=>e.code==='UNIT_DIFFERS'));
 const tpl=path.resolve(import.meta.dirname,'..','docs','implementation','templates','STAP_Template_Sales_History.xlsx');
 const res=await handle(new Request(`${BASE}/api/data/templates/sales`,{headers:{host:`127.0.0.1:${PORT}`,cookie:S.Admin.cookie,'x-stap-role':'Admin'}}),['data','templates','sales']);
 assert.equal(res.status,200);assert.deepEqual(Buffer.from(await res.arrayBuffer()),fs.readFileSync(tpl));
});
