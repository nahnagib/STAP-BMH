// UX slice 9 (D-94): Monthly Targets and My Target. Locked before the CEO approves (with who still has to approve),
// finalized months add up to the approved annual, a salesperson sees only their own rows, a manager each of their
// people and nothing outside their scope; the Excel export is scope-checked on the server.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {query} from '../lib/db.mjs';
import {passwordHash} from '../lib/auth.mjs';
import {D,fixed,sum,div} from '../lib/engine/decimal.mjs';
import {currentMonth} from '../lib/cycle/targets.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok,call,FULL_CHAIN} from './cycle-world.mjs';

let W,S;
// The Excel export through the API handler (binary body), as in cycle-split.test.mjs.
async function download(path,s){
 const {handle}=await import('../lib/api.mjs');
 const PORT=process.env.PORT||'4310',route=`cycles/${W.id}/${path}`;
 const res=await handle(new Request(`http://127.0.0.1:${PORT}/api/${route}`,{headers:{host:`127.0.0.1:${PORT}`,cookie:s.cookie,'x-stap-role':s.role}}),route.split('?')[0].split('/'));
 return {status:res.status,buf:Buffer.from(await res.arrayBuffer())};
}
const money=x=>fixed(typeof x==='bigint'?x:D(x),2);
test.before(async()=>{
 W=await cycleWorld({chain:FULL_CHAIN});/* D-141: the three-step chain is the configured switch back */S=W.S;await completeWorkforce(W);await allocateAll(W);
 const sub=(id,s)=>ok(W.submit(id,s),'submit'),app=(id,s)=>ok(W.post(`scopes/${id}/approve`,{},s),'approve');
 const team=await W.team('MJ-BEN-BC-01');await sub(team.id,S.Samar);await app(team.id,S.Mohamed);
 await submitLeaderless(W);
 for(const [k,s] of [[53,S.Muhaned],[37,S.Marwan],[34,S.Ibrahim]]){const m=await W.node(n=>n.type==='MANAGER'&&n.responsible===k);await sub(m.id,s);await app(m.id,S.Mustapha);}
 await sub((await W.director(54)).id,S.Mustapha);await sub((await W.director(42)).id,S.Mohamed);
 await ok(W.post('gate',{},S.Admin),'gate');
 const u=(await query("INSERT INTO app_user(external_code,display_name,email) VALUES('T-SP7M','Abdurrahman Laayrij','abdurrahman.m@test.local') RETURNING id")).rows[0];
 await query("INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,'Salesperson',7)",[u.id]);
 await query('INSERT INTO local_credential(user_id,password_hash) VALUES($1,$2)',[u.id,await passwordHash('salesperson-password-1')]);
 const l=await call('login',{method:'POST',data:{email:'abdurrahman.m@test.local',password:'salesperson-password-1'}}),se=await call('session',{s:{cookie:l.cookie,role:'Salesperson'}});
 S.Seller={cookie:l.cookie,csrf:se.body.csrf,role:'Salesperson'};
});

test('"this month": the current month in the plan period, the first month before it, none after', ()=>{
 const p={from:1,to:12};
 assert.deepEqual(currentMonth('2026-12-02',2027,p),{month:1,kind:'first'});
 assert.deepEqual(currentMonth('2027-05-20',2027,p),{month:5,kind:'this'});
 assert.equal(currentMonth('2028-01-03',2027,p),null);
 assert.deepEqual(currentMonth('2027-03-01',2027,{from:7,to:12}),{month:7,kind:'first'});
});

test('locked before the CEO approves: the overview names who still has to approve; detail and export refuse', async()=>{
 const o=await ok(W.get('targets',S.Marwan),'locked');
 assert.equal(o.finalized,false);assert.equal(o.locked.status,'PENDING_CCO');
 assert.deepEqual(o.locked.executive.map(e=>e.stage),['CCO','CFO','CEO']);
 assert.equal(o.locked.executive[0].status,'PENDING');assert.equal(o.people,undefined,'no figures before finalization');
 await ok(W.post('executive/approve',{},S.CCO),'CCO');
 const o2=await ok(W.get('targets',S.Seller),'seller locked');
 assert.equal(o2.finalized,false);assert.equal(o2.locked.executive[0].status,'APPROVED');assert.equal(o2.locked.status,'PENDING_CFO');
 const leaf=await W.leaf('Abdurrahman Laayrij');
 assert.equal((await W.get('targets/'+leaf.id,S.Seller)).status,409);
 assert.equal((await download('targets/export',S.Seller)).status,409);
 await ok(W.post('executive/approve',{},S.CFO),'CFO');await ok(W.post('executive/approve',{},S.CEO),'CEO');
});

test('finalized: every person\'s months add up to the approved annual; % to 100.00; the scope to its people', async()=>{
 const o=await ok(W.get('targets',S.Mustapha),'director');
 assert.equal(o.finalized,true);assert.ok(o.scopes.length>=1);assert.ok(o.people.length>=3);
 for(const p of o.people){
  const v=await ok(W.get(`targets/${p.id}`,S.Mustapha),p.name);
  assert.equal(v.months.length,12);
  assert.equal(money(sum(v.months.map(m=>D(m.value)))),money(v.approved.value),p.name+' months = approved annual');
  assert.equal(money(v.total.value),money(v.approved.value));
  if(Number(v.total.value)>0)assert.equal(fixed(sum(v.months.map(m=>D(m.pct))),2),'100.00');
  assert.equal(v.info.level,'EMPLOYEE_ASSIGNMENT');assert.equal(v.info.status,'FINALIZED');
 }
 for(const s of o.scopes){
  const v=await ok(W.get(`targets/${s.id}?cell=${s.cell}`,S.Mustapha),'scope');
  const mine=o.people.filter(p=>p.cell===s.cell);
  assert.equal(money(v.total.value),money(sum(mine.map(p=>D(p.annual.value)))),'scope total = Σ its people');
  assert.equal(money(sum(v.months.map(m=>D(m.value)))),money(v.total.value));
  assert.equal(v.total.mixedUnits,false);
  if(v.total.volume!==null)assert.equal(fixed(D(v.total.asp),4),fixed(div(D(v.total.value),D(v.total.volume)),4),'weighted ASP = Σ value ÷ Σ volume');
 }
});

test('a salesperson sees only their own target; another person or a scope is refused', async()=>{
 const o=await ok(W.get('targets',S.Seller),'seller');
 assert.deepEqual(o.scopes,[]);assert.equal(o.people.length,1);assert.equal(o.people[0].name,'Abdurrahman Laayrij');assert.equal(o.people[0].me,true);
 assert.ok(o.current&&o.current.month>=1);
 await ok(W.get('targets/'+o.people[0].id,S.Seller),'own');
 const other=(await W.org()).find(n=>n.type==='EMPLOYEE_ASSIGNMENT'&&n.name!=='Abdurrahman Laayrij');
 assert.equal((await W.get('targets/'+other.id,S.Seller)).status,403);
 assert.equal((await W.get('targets/'+(await W.director(54)).id,S.Seller)).status,403);
 assert.equal((await download('targets/export?node='+other.id,S.Seller)).status,403);
 const r=await download('targets/export?lang=ar',S.Seller);assert.equal(r.status,200);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(r.buf);assert.equal(wb.worksheets.length,1,'one sheet: my own');assert.equal(wb.worksheets[0].views[0].rightToLeft,true);
});

test('a manager sees each of their people and nothing outside their scope', async()=>{
 const org=await W.org(),byId=new Map(org.map(n=>[n.id,n]));
 const mgr=org.find(n=>n.type==='MANAGER'&&n.responsible===37);
 const under=n=>{let x=n;while(x){if(x.id===mgr.id)return true;x=byId.get(x.parent);}return false;};
 const o=await ok(W.get('targets',S.Marwan),'manager');
 const mine=org.filter(n=>n.type==='EMPLOYEE_ASSIGNMENT'&&under(n));
 assert.ok(o.people.length>0);assert.ok(o.people.every(p=>under(byId.get(p.id))),'only people in my scope');
 assert.deepEqual(o.scopes.map(s=>s.id).filter((x,i,a)=>a.indexOf(x)===i),[mgr.id]);
 for(const p of o.people)await ok(W.get('targets/'+p.id,S.Marwan),p.name);
 assert.ok(mine.length>=o.people.length);
 const outside=org.find(n=>n.type==='EMPLOYEE_ASSIGNMENT'&&!under(n));
 assert.equal((await W.get('targets/'+outside.id,S.Marwan)).status,403);
 assert.equal((await W.get('targets/'+(await W.director(54)).id,S.Marwan)).status,403);
 assert.equal((await download('targets/export?node='+outside.id,S.Marwan)).status,403);
 // the manager's workbook: one sheet per scope company-channel and one per person, none from outside
 const r=await download('targets/export',S.Marwan);assert.equal(r.status,200);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(r.buf);assert.equal(wb.worksheets.length,o.scopes.length+o.people.length);
});

// D-95 (slice 10): the Admin and the executives see Monthly Targets for the whole group (the old level table is gone).
test('Admin and executives: the whole group per company-channel = Σ every person; others are refused the group', async()=>{
 for(const who of ['Admin','CEO','CFO']){
  const o=await ok(W.get('targets',S[who]),who);
  const group=o.scopes.filter(s=>s.type==='GROUP');
  assert.ok(group.length>=1,who+' sees the whole group');
  assert.deepEqual(o.scopes.slice(0,group.length).map(s=>s.type),group.map(()=>'GROUP'),'the group comes first');
  assert.ok(o.scopes.some(s=>s.type==='DIRECTOR'),who+' sees the directors');
  for(const g of group){
   const v=await ok(W.get(`targets/group?cell=${g.cell}`,S[who]),'group');
   assert.equal(v.info.level,'GROUP');assert.equal(v.cell,g.cell);assert.equal(v.months.length,12);
   const mine=o.people.filter(p=>p.cell===g.cell);
   assert.equal(money(v.total.value),money(sum(mine.map(p=>D(p.annual.value)))),'group = Σ every person of the company-channel');
   assert.equal(money(sum(v.months.map(m=>D(m.value)))),money(v.total.value));
   const dirs=o.scopes.filter(s=>s.type==='DIRECTOR'&&s.cell===g.cell);
   const dv=[];for(const d of dirs)dv.push(D((await ok(W.get(`targets/${d.id}?cell=${d.cell}`,S[who]),'director')).total.value));
   assert.equal(money(sum(dv)),money(v.total.value),'group = Σ directors');
   if(v.total.volume!==null)assert.equal(fixed(D(v.total.asp),4),fixed(div(D(v.total.value),D(v.total.volume)),4),'weighted ASP');
  }
 }
 for(const who of ['Mustapha','Marwan','Seller']){
  assert.equal((await W.get('targets/group',S[who])).status,403,who);
  assert.equal((await download('targets/export?node=group',S[who])).status,403,who);
  assert.ok(!((await ok(W.get('targets',S[who]),who)).scopes.some(s=>s.type==='GROUP')),who+' has no group scope');
 }
 const r=await download('targets/export?node=group',S.Admin);assert.equal(r.status,200);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(r.buf);
 assert.equal(wb.worksheets.length,(await ok(W.get('targets',S.Admin),'admin')).scopes.filter(s=>s.type==='GROUP').length,'one sheet per company-channel');
});
