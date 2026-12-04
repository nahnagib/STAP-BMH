// SPLIT_CLEANUP Part 4 (D-147): the people structure by "Reports to". Import of Sales_Target_Structure.xlsx with a
// preview (skipped list, Reports to filled from the team's DirectorKey), no duplicates on re-import, no loops, the
// Admin's manager change; a plan built from the tree: Shaddad splits to Muhaned, Ibrahim and Marwan, Muhaned to his
// people plus "Me (my own sales)", "to split" = the parent's row, approval goes up the same tree; no level without its
// owner (no acting); nothing in the UI says "acting" (EN + AR).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {query,pool} from '../lib/db.mjs';
import {handle} from '../lib/api.mjs';
import {D,fixed} from '../lib/engine/decimal.mjs';
import {en,ar} from '../lib/i18n/messages.mjs';
import {cycleWorld,ok,call} from './cycle-world.mjs';
import {validateConfig} from '../lib/cycle/config.mjs';

const FIXTURE=path.resolve(import.meta.dirname,'..','docs','specs','fixtures','Sales_Target_Structure.xlsx');
const PORT=process.env.PORT||'4310',BASE=`http://127.0.0.1:${PORT}`;
async function upload(buf,s){
 const f=new FormData();f.append('file',new Blob([buf]),'Sales_Target_Structure.xlsx');
 const res=await handle(new Request(`${BASE}/api/data/people-structure/preview`,{method:'POST',headers:{host:`127.0.0.1:${PORT}`,origin:BASE,cookie:s.cookie,'x-stap-role':s.role,'x-csrf-token':s.csrf},body:f}),['data','people-structure','preview']);
 return {status:res.status,body:await res.json().catch(()=>null)};
}
const buf=fs.readFileSync(FIXTURE);
let W,S,first;
test.before(async()=>{W=await cycleWorld({beforeSetup:async s=>{S=s;
 assert.equal((await upload(buf,s.Mustapha)).status,403,'Admin only');
 first=await ok(upload(buf,s.Admin),'preview');
 assert.equal((await query('SELECT count(*)::int n FROM employee WHERE structure_updated_at IS NOT NULL')).rows[0].n,0,'a preview saves nothing');
 await ok(call(`data/people-structure/${first.batch}/load`,{method:'POST',data:{},s:s.Admin}),'load');}});});
test.after(()=>pool.end());

test('import preview: Active B2B/B2C people of Majaal and Tika; skipped listed; Reports to filled from the team\'s DirectorKey',()=>{
 assert.equal(first.counts.imported,33);assert.equal(first.counts.skipped,60);
 const why=w=>first.skipped.filter(x=>x.why===w).length;
 assert.deepEqual([why('LEFT'),why('INACTIVE'),why('OTHER_COMPANY'),why('VACANT_SEAT')],[22,26,9,3]);
 const filled=Object.fromEntries(first.filled.map(f=>[f.key,f.reportsTo]));
 assert.deepEqual([filled[53],filled[34],filled[37],filled[63]],[54,54,54,42],'Muhaned, Ibrahim, Marwan → Shaddad; Samar → Eljhawi');
 assert.deepEqual(first.tops.map(t=>t.key).sort(),[42,54],'the two Directors report to nobody');
 assert.ok(!first.problems.some(p=>p.code==='LOOP'));assert.equal(first.canLoad,true);
});
test('saved on the employees, audited; a re-import changes nothing and creates no duplicate',async()=>{
 const rt=async k=>(await query('SELECT reports_to_key r FROM employee WHERE key=$1',[k])).rows[0].r;
 assert.deepEqual([await rt(3),await rt(53),await rt(71),await rt(54)],[53,54,34,null],'Abdelraheam → Muhaned, abdulmuhaymin → Ibrahim');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE action='PEOPLE_STRUCTURE_IMPORTED' AND entity_id=$1",[first.batch])).rows[0].n,1,'audited once for this load');
 const n=(await query('SELECT count(*)::int n FROM employee')).rows[0].n,again=await ok(upload(buf,S.Admin),'again');
 assert.equal(again.counts.added,0);assert.equal(again.counts.changed,0);
 await ok(call(`data/people-structure/${again.batch}/load`,{method:'POST',data:{},s:S.Admin}),'load again');
 assert.equal((await query('SELECT count(*)::int n FROM employee')).rows[0].n,n,'matched on the salesperson key: no duplicate');
});
test('the Admin changes a manager: not to themself, not into a loop, not to someone inactive; open plans ask first',async()=>{
 const set=(k,to,confirm=false,s=S.Admin)=>call(`people/${k}/reports-to`,{method:'POST',data:{reportsTo:to,confirm},s});
 assert.equal((await set(53,54,false,S.Mustapha)).status,403);
 assert.equal((await set(53,53)).status,422);
 const loop=await set(54,3,true);assert.equal(loop.status,422);assert.equal(loop.body.details.code,'REPORTING_LOOP');
 const left=(await query("SELECT key FROM employee WHERE status<>'Active' LIMIT 1")).rows[0]?.key;if(left)assert.equal((await set(3,left)).status,422);
 const ask=await set(3,34);assert.equal(ask.status,409);assert.equal(ask.body.details.code,'CONFIRM_MOVE');assert.deepEqual(ask.body.details.managers.map(m=>m.key),[53,34],"Muhaned's and Ibrahim's plans");
 await ok(set(3,34,true),'move');await ok(set(3,53,true),'move back');
 assert.equal((await query('SELECT reports_to_key r FROM employee WHERE key=3')).rows[0].r,53);
});
test('the plan is built from the tree: every level is a person with their own people, nobody acts for anybody',async()=>{
 const c=(await query('SELECT config FROM planning_cycle WHERE id=$1',[W.id])).rows[0].config;assert.equal(c.structure,'REPORTS_TO');
 const org=await W.org(),lead=k=>org.find(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.responsible===k);
 assert.equal(lead(54).type,'DIRECTOR');assert.equal(lead(53).type,'MANAGER');assert.equal(lead(34).type,'MANAGER');assert.equal(lead(42).type,'DIRECTOR');
 assert.ok(org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT').every(n=>n.responsible),'every level has its own owner');
 assert.equal((await query('SELECT count(*)::int n FROM acting_assignment WHERE cycle_id=$1',[W.id])).rows[0].n,0);
 assert.equal(validateConfig({}).autoApproveActingRoles,false,"D-140 switch kept, off by default");
});
test('Shaddad splits to Muhaned, Ibrahim and Marwan; Muhaned to his people and "Me (my own sales)"; to-split = the parent\'s row; approval goes up the tree',async()=>{
 await ok(W.post('workforce/complete',{},S.Mohamed),'complete B2C');await ok(W.post('workforce/complete',{},S.Mustapha),'complete B2B');
 const v=await ok(W.get('split',S.Mustapha),'Shaddad');
 const names=[...new Set(v.rows.map(r=>r.name))];
 for(const n of ['Muhaned Eljahawi','Ibrahim Garguom','Marwan Alabbar'])assert.ok(names.some(x=>x.startsWith(n)),`${n} in ${names.join(', ')}`);
 assert.ok(!v.rows.some(r=>r.self),'Shaddad does not sell: no own row');
 // Shaddad gives each row its volume and submits it down
 const cells=v.bars.map(b=>{const rows=v.rows.filter(r=>r.cells[b.cell]);const each=fixed(D(b.assigned)/BigInt(rows.length),2);
  return {cell:b.cell,version:b.version,rows:rows.map((r,i)=>({child:r.cells[b.cell].node,volume:i===rows.length-1?fixed(D(b.assigned)-D(each)*BigInt(rows.length-1),6):each,justification:'test'}))};});
 await ok(W.post(`split/${v.view.id}/save`,{cells},S.Mustapha),'save');await ok(W.post(`split/${v.view.id}/send`,{},S.Mustapha),'submit down');
 const muhanedRow=v.rows.find(r=>r.name.startsWith('Muhaned')),mc=Object.keys(muhanedRow.cells)[0];
 const mv=await ok(W.get('split',S.Muhaned),'Muhaned');
 assert.equal(fixed(D(mv.bars[0].assigned),2),fixed(D(cells.find(x=>x.cell===mc).rows.find(x=>x.child===muhanedRow.cells[mc].node).volume),2),'to split = Shaddad\'s row for Muhaned');
 assert.ok(mv.rows.some(r=>r.self),'"Me (my own sales)" row');assert.ok(mv.rows.some(r=>r.name.startsWith('Abdelraheam')),'his people');
 // Muhaned splits and requests approval: it waits for Shaddad (the person his plan reports to)
 const mcells=mv.bars.map(b=>{const rows=mv.rows.filter(r=>r.cells[b.cell]),each=fixed(D(b.assigned)/BigInt(rows.length),2);
  return {cell:b.cell,version:b.version,rows:rows.map((r,i)=>({child:r.cells[b.cell].node,volume:i===rows.length-1?fixed(D(b.assigned)-D(each)*BigInt(rows.length-1),6):each,justification:'test'}))};});
 await ok(W.post(`split/${mv.view.id}/save`,{cells:mcells},S.Muhaned),'Muhaned save');await ok(W.post(`split/${mv.view.id}/send`,{},S.Muhaned),'Muhaned submit');
 await ok(W.submit(mv.view.id,S.Muhaned,{justification:'test'}),'request approval');
 const a=(await query("SELECT approver_employee_key k,status FROM approval WHERE cycle_id=$1 AND org_node_id=$2 AND stage='SCOPE' ORDER BY submitted_at DESC LIMIT 1",[W.id,mv.view.id])).rows[0];
 assert.deepEqual([a.k,a.status],[54,'PENDING'],'approval goes to Shaddad, not auto-approved');
});
test('no "acting" in the UI (EN + AR) and no acting dropdown or role bar on the Split screen',()=>{
 const bad=Object.entries(en).filter(([,x])=>/\bacting\b|\bact(s)? as\b|\bact for\b/i.test(x)).map(x=>x[0]);assert.deepEqual(bad,[],'EN');
 const badA=Object.entries(ar).filter(([,x])=>/بالإنابة|بالنيابة|تعمل بصفة/.test(x)).map(x=>x[0]);assert.deepEqual(badA,[],'AR');
 const sv=fs.readFileSync(new URL('../app/cycle/split-screen.js',import.meta.url),'utf8');
 for(const gone of ['sv-rolebar','sv-roles',"'sv.role.label'"])assert.ok(!sv.includes(gone),gone);
 for(const f of fs.readdirSync(new URL('../app/',import.meta.url),{recursive:true}).filter(f=>f.endsWith('.js'))){
  const src=fs.readFileSync(new URL('../app/'+f.replace(/\\/g,'/'),import.meta.url),'utf8').replace(/\/\/.*$/gm,'').replace(/\/\*[\s\S]*?\*\//g,'');
  assert.ok(!/["'>]\s*Acting\b|\bAct as\b/.test(src),f);}
});
