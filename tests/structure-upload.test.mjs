// ADMIN_ONLY_STRUCTURE Part 3 (D-157): the structure upload in the STAP_Template_Structure.xlsx format — the template
// downloads as it is; its example rows are ignored and listed; preview (added / changed / unchanged / skipped, problems
// with sheet + row, the tree after, the open plans), nothing saved before Load; problems block; a re-upload creates no
// duplicate and a row missing from the file is not deleted; versions and Restore (refused while a newer one is in
// force); the older Sales_Target_Structure.xlsx format is still accepted. Admin only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {query,pool} from '../lib/db.mjs';
import {handle} from '../lib/api.mjs';
import {planWorld,call,ok} from './plan-world.mjs';

const TEMPLATE=path.resolve(import.meta.dirname,'..','docs','implementation','templates','STAP_Template_Structure.xlsx');
const OLD=path.resolve(import.meta.dirname,'..','docs','specs','fixtures','Sales_Target_Structure.xlsx');
const PORT=process.env.PORT||'4310',BASE=`http://127.0.0.1:${PORT}`;
async function upload(buf,s,name='STAP_Structure.xlsx'){
 const f=new FormData();f.append('file',new Blob([buf]),name);
 const res=await handle(new Request(`${BASE}/api/data/structure-upload/preview`,{method:'POST',headers:{host:`127.0.0.1:${PORT}`,origin:BASE,cookie:s.cookie,'x-stap-role':s.role,'x-csrf-token':s.csrf},body:f}),['data','structure-upload','preview']);
 return {status:res.status,body:await res.json().catch(()=>null)};
}
// the template with its example rows kept, plus our rows
async function book({teams=[],people=[]}={}){
 const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(TEMPLATE);
 for(const r of teams)wb.getWorksheet('Teams').addRow(r);
 for(const r of people)wb.getWorksheet('People').addRow(r);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
const TEAM=['MJ-TST-BB','Test team','Majaal','B2B','Misrata',301,'Active','2027-01'];
const DIRECTOR=[54,'Mustapha Shaddad','','Group','B2B','','','Director','No','Active','2021-01-30'];
const P=(k,name,rep,extra={})=>[k,name,'','Majaal','B2B','MJ-TST-BB',rep,extra.title||'Salesperson',extra.seller||'Yes',extra.status||'Active','2025-01-01',extra.left||''];
let S;
test.before(async()=>{S=await planWorld();});
test.after(()=>pool.end());

test('the template downloads as it is (Admin only)',async()=>{
 const res=await handle(new Request(`${BASE}/api/data/templates/structure`,{headers:{host:`127.0.0.1:${PORT}`,cookie:S.Admin.cookie,'x-stap-role':'Admin'}}),['data','templates','structure']);
 assert.equal(res.status,200);assert.deepEqual(Buffer.from(await res.arrayBuffer()),fs.readFileSync(TEMPLATE));
 assert.equal((await call('data/templates/structure',{s:S.Mustapha})).status,403);
 assert.equal((await upload(await book(),S.Mustapha)).status,403,'upload: Admin only');
});
test('the template as it is: only example rows → ignored, listed, nothing to load',async()=>{
 const p=await ok(upload(await book(),S.Admin),'preview');
 assert.equal(p.format,'template');assert.equal(p.counts.teams.skipped,1);assert.equal(p.counts.people.skipped,4);
 assert.deepEqual(p.examples.map(x=>x.key).sort((a,b)=>String(a).localeCompare(String(b))),[201,202,203,54,'MJ-EXP-BB'].sort((a,b)=>String(a).localeCompare(String(b))));
 assert.equal(p.canLoad,false,'nothing but examples');
});
let v1;
test('preview → load: teams and people saved by key; problems block with sheet and row; the tree and plans shown',async()=>{
 const bad=await ok(upload(await book({teams:[TEAM],people:[DIRECTOR,P(301,'Lead One',54,{title:'Team Leader'}),P(302,'Seller Two',303),P(303,'Seller Three',302),P(304,'Self',304)]}),S.Admin),'bad');
 assert.equal(bad.canLoad,false);
 const codes=bad.problems.filter(x=>x.level==='error').map(x=>x.code);
 assert.ok(codes.includes('LOOP')&&codes.includes('SELF'),codes.join());
 const self=bad.problems.find(x=>x.code==='SELF');assert.equal(self.sheet,'People');assert.ok(self.row>5,'the row number of the file');
 assert.equal((await query("SELECT count(*)::int n FROM sales_team WHERE key='MJ-TST-BB'")).rows[0].n,0,'a preview saves nothing');
 const good=await book({teams:[TEAM],people:[DIRECTOR,P(301,'Lead One',54,{title:'Team Leader'}),P(302,'Seller Two',301),P(303,'Seller Three',301)]});
 const p=await ok(upload(good,S.Admin),'preview');
 assert.equal(p.canLoad,true,JSON.stringify(p.problems));assert.equal(p.counts.teams.added,1);assert.equal(p.counts.people.added,3);assert.equal(p.counts.people.changed,1,'54 exists: joins the structure');
 assert.ok(p.problems.some(x=>x.code==='SELLER_NO_HISTORY'&&x.level==='warning'),'a seller with no history is a warning only');
 assert.deepEqual(p.tree.filter(x=>x.reportsTo===301).map(x=>x.key).sort(),[302,303],'the tree after the upload');
 v1=await ok(call(`data/structure-upload/${p.batch}/load`,{method:'POST',data:{confirm:true},s:S.Admin}),'load');assert.equal(v1.version,1);
 const rt=async k=>(await query('SELECT reports_to_key r,team_label t FROM employee WHERE key=$1',[k])).rows[0];
 assert.deepEqual(await rt(302),{r:301,t:'MJ-TST-BB'});
 assert.equal((await query("SELECT employee_key k FROM team_leader WHERE team_key='MJ-TST-BB'")).rows[0].k,301,'leader set after the people');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE action='STRUCTURE_UPLOADED' AND entity_id=$1",[v1.batch])).rows[0].n,1);
 // the same file again: unchanged, no duplicate
 const again=await ok(upload(good,S.Admin),'again');assert.equal(again.counts.people.added,0);assert.equal(again.counts.people.changed,0);assert.equal(again.counts.teams.unchanged,1);
});
test('a row missing from the file is not deleted; versions; restore the newest, not an older one',async()=>{
 const n=(await query('SELECT count(*)::int n FROM employee')).rows[0].n;
 const p=await ok(upload(await book({teams:[TEAM],people:[P(302,'Seller Two',301),P(305,'Seller Five',301)]}),S.Admin),'without 303');
 const v2=await ok(call(`data/structure-upload/${p.batch}/load`,{method:'POST',data:{confirm:true},s:S.Admin}),'load v2');assert.equal(v2.version,2);
 assert.equal((await query("SELECT status FROM employee WHERE key=303")).rows[0].status,'Active','303 is not in the file: kept');
 assert.equal((await query('SELECT count(*)::int n FROM employee')).rows[0].n,n+1,'one new person, no duplicate');
 const vs=(await ok(call('data/structure-upload',{s:S.Admin}),'versions')).versions;
 assert.deepEqual(vs.map(x=>[x.version,x.canRestore,x.whyNot]),[[2,true,null],[1,false,'NEWER_UPLOAD']]);
 assert.equal((await call(`data/structure-upload/${v1.batch}/restore`,{method:'POST',data:{},s:S.Admin})).status,409,'not the older one first');
 await ok(call(`data/structure-upload/${v2.batch}/restore`,{method:'POST',data:{},s:S.Admin}),'restore v2');
 const r=(await query('SELECT status,structure_updated_at FROM employee WHERE key=305')).rows[0];assert.equal(r.status,'Inactive');assert.equal(r.structure_updated_at,null,'added by v2: out of the structure');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE action='STRUCTURE_RESTORED' AND entity_id=$1",[v2.batch])).rows[0].n,1);
 assert.deepEqual((await ok(call('data/structure-upload',{s:S.Admin}),'versions')).versions.map(x=>[x.version,x.state,x.canRestore]),[[2,'rolled_back',false],[1,'committed',true]]);
});
test('the older Sales_Target_Structure.xlsx format is still accepted',{skip:!fs.existsSync(OLD)&&'local fixture not present'},async()=>{
 const p=await ok(upload(fs.readFileSync(OLD),S.Admin,'Sales_Target_Structure.xlsx'),'old format');
 assert.equal(p.format,'old');assert.ok(p.counts.imported>0);
});
