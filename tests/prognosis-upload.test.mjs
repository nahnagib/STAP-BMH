// ADMIN_ONLY_STRUCTURE Part 5 (D-158): the prognosis upload (STAP_Template_Prognosis.xlsx). Σ persons ≠ Cells by more
// than 1 LYD, another year, an unknown person block; the template's example rows are ignored; an ASP off by > 0.5% is a
// warning only. Stored as an uploaded version, the calculated run untouched (rule 6). Compare: uploaded vs calculated
// per person and cell. The plan setting Calculated / Uploaded switches the prognosis every screen reads (the forecast
// lines, so "vs prognosis %" too) and the label; once a split has started the switch asks first. Admin only.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {query,pool} from '../lib/db.mjs';
import {handle} from '../lib/api.mjs';
import {runLines,currentRun} from '../lib/cycle/forecasts.mjs';
import {getCycle} from '../lib/cycle/store.mjs';
import {D,fixed} from '../lib/engine/decimal.mjs';
import {cycleWorld,ok,call,completeWorkforce,allocateAll} from './cycle-world.mjs';

const TEMPLATE=path.resolve(import.meta.dirname,'..','docs','implementation','templates','STAP_Template_Prognosis.xlsx');
const PORT=process.env.PORT||'4310',BASE=`http://127.0.0.1:${PORT}`;
let W,S,unit;
async function upload(buf,s){
 const f=new FormData();f.append('file',new Blob([buf]),'STAP_Prognosis.xlsx');
 const res=await handle(new Request(`${BASE}/api/data/prognosis-upload/preview?cycle=${W.id}`,{method:'POST',headers:{host:`127.0.0.1:${PORT}`,origin:BASE,cookie:s.cookie,'x-stap-role':s.role,'x-csrf-token':s.csrf},body:f}),['data','prognosis-upload','preview']);
 return {status:res.status,body:await res.json().catch(()=>null)};
}
// the template (its example rows kept) + persons and cells
async function book(persons,cells){
 const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(TEMPLATE);
 for(const p of persons)wb.getWorksheet('Persons').addRow(p);for(const c of cells)wb.getWorksheet('Cells').addRow(c);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
const person=(key,name,value,volume,asp=null,year=2027)=>[year,key,name,'Majaal','B2B',value,volume,unit,asp];
test.before(async()=>{W=await cycleWorld();S=W.S;await completeWorkforce(W);
 unit=(await query("SELECT cc.unit_code u FROM company_channel cc JOIN company c ON c.id=cc.company_id JOIN segment s ON s.id=cc.segment_id WHERE c.code='MAJAAL' AND s.code='B2B'")).rows[0].u;});
test.after(()=>pool.end());

test('blocking checks: Σ persons vs Cells, the year, unknown people; example rows ignored; ASP is a warning',async()=>{
 assert.equal((await upload(await book([],[]),S.Mustapha)).status,403,'Admin only');
 const off=await ok(upload(await book([person(53,'Muhaned',300000,1500),person(3,'Abdelraheam',200000,1000)],[[2027,'Majaal','B2B',500002,2500,unit]]),S.Admin),'off by 2 LYD');
 assert.equal(off.canLoad,false);assert.ok(off.problems.some(p=>p.code==='CELL_MISMATCH'&&p.sheet==='Cells'));
 assert.deepEqual(off.examples.map(x=>x.sheet).sort(),['Cells','Persons','Persons'],'the 3 example rows ignored');
 const year=await ok(upload(await book([person(53,'Muhaned',300000,1500,null,2028)],[[2027,'Majaal','B2B',300000,1500,unit]]),S.Admin),'year');
 assert.ok(year.problems.some(p=>p.code==='YEAR'));assert.equal(year.canLoad,false);
 const who=await ok(upload(await book([person(8888,'Nobody',300000,1500)],[[2027,'Majaal','B2B',300000,1500,unit]]),S.Admin),'unknown');
 assert.ok(who.problems.some(p=>p.code==='UNKNOWN_PERSON'));
 const asp=await ok(upload(await book([person(53,'Muhaned',300000,1500,210),person(3,'Abdelraheam',200000,1000,200)],[[2027,'Majaal','B2B',500000.5,2500,unit]]),S.Admin),'asp');
 assert.equal(asp.canLoad,true,JSON.stringify(asp.problems));assert.deepEqual(asp.problems.map(p=>[p.level,p.code,p.key]),[['warning','ASP_DIFFERS',53]],'5% off: warning; 0.5 LYD within 1 LYD');
});
let batch;
test('load: an uploaded version next to the calculated run (untouched); compare per person and cell',async()=>{
 const c=await getCycle({query},W.id),run=await currentRun({query},c),before=JSON.stringify([...(await runLines({query},run.id,{calculated:true})).values()]);
 const p=await ok(upload(await book([person(53,'Muhaned',300000,1500),person(3,'Abdelraheam',200000,1000)],[[2027,'Majaal','B2B',500000,2500,unit]]),S.Admin),'good');
 batch=(await ok(call(`data/prognosis-upload/${p.batch}/load`,{method:'POST',data:{},s:S.Admin}),'load')).batch;
 assert.equal((await query('SELECT count(*)::int n FROM prognosis_upload_line WHERE import_batch_id=$1',[batch])).rows[0].n,2);
 assert.equal(JSON.stringify([...(await runLines({query},run.id,{calculated:true})).values()]),before,'the calculated run is never changed');
 const cmp=await ok(call(`data/prognosis-upload/compare?cycle=${W.id}&batch=${batch}`,{s:S.Admin}),'compare');
 const m=cmp.persons.find(x=>x.key===53&&x.segment==='B2B');assert.equal(m.uploaded,'300000.00');assert.ok(m.calculated!==null,'calculated shown');
 assert.equal(m.lyd,fixed(D(m.uploaded)-D(m.calculated),2),'difference in LYD, exact decimals');
 assert.ok(cmp.cells.some(x=>x.company==='MAJAAL'&&x.segment==='B2B'&&x.uploaded==='500000.00'));
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE action='PROGNOSIS_UPLOADED' AND entity_id=$1",[batch])).rows[0].n,1);
});
test('the switch: Uploaded → the lines and the label follow; once a split started it asks first; back to Calculated',async()=>{
 const line=async()=>(await ok(W.get('forecasts',S.Admin),'forecasts')).lines;
 const calc=await line(),mid=async k=>(await query("SELECT id FROM workforce_member WHERE cycle_id=$1 AND employee_key=$2 AND status<>'CANCELLED' ORDER BY created_at LIMIT 1",[W.id,k])).rows[0].id;
 const m53=await mid(53);
 assert.equal((await call(`cycles/${W.id}/prognosis-source`,{method:'POST',data:{source:'UPLOADED',batch},s:S.Mustapha})).status,403);
 await ok(call(`cycles/${W.id}/prognosis-source`,{method:'POST',data:{source:'UPLOADED',batch},s:S.Admin}),'no split yet: no question');
 const up=await line();assert.equal(Number(up.find(l=>l.member===m53&&l.cell===W.cell('MAJAAL','B2B')).forecast.value),300000,'the uploaded figure');
 assert.notEqual(JSON.stringify(up),JSON.stringify(calc));
 const cy=(await W.read()).cycle;assert.equal(cy.prognosisSource.kind,'UPLOADED');assert.ok(cy.prognosisSource.at);
 // the splits start → switching back asks first
 await allocateAll(W);
 const r=await call(`cycles/${W.id}/prognosis-source`,{method:'POST',data:{source:'CALCULATED'},s:S.Admin});assert.equal(r.status,409);assert.equal(r.body.details.code,'CONFIRM_PROGNOSIS_SOURCE');
 await ok(call(`cycles/${W.id}/prognosis-source`,{method:'POST',data:{source:'CALCULATED',confirm:true},s:S.Admin}),'back');
 assert.equal(JSON.stringify(await line()),JSON.stringify(calc),'calculated again');assert.equal((await W.read()).cycle.prognosisSource.kind,'CALCULATED');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1 AND action='PROGNOSIS_SOURCE_CHANGED'",[W.id])).rows[0].n,2);
});
