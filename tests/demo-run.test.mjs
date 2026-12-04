// The demo inside (DEMO_PROMPT Part 3, D-133): one visitor plays the whole chain on the demo seed with the role
// switcher — Admin setup → workforce → splits → a short split refused on Submit → submit up → a Director sends a plan
// back → Admin gate → CCO → the CFO returns a plan → redo → CEO → monthly targets. The guided steps tick from the
// sandbox's real workflow state (never from clicks), the switcher gives exactly the chosen user's scope, exports
// carry the DEMO watermark and file name, and the live database is unchanged by the whole run.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import ExcelJS from 'exceljs';
import {pool} from '../lib/db.mjs';
import {controlPool,cleanupSandboxes,demoUrls} from '../lib/demo/store.mjs';
import {WATERMARK} from '../lib/demo/api.mjs';
import {demoReady,demoCall,okd,visitor,fingerprint} from './demo-helpers.mjs';

let V,id,org,users,current='',liveBefore;
const liveUrl=()=>process.env.MIGRATION_DATABASE_URL||process.env.DATABASE_URL;
const ROLE_OF={DIRECTOR:'Director',MANAGER:'Sales Manager',TEAM:'Team Leader'};
// The demo user with this role (and employee key); the switcher makes it the session's user.
async function as(role,key=null){
 const u=users.find(x=>x.role===role&&(key===null||x.employee_key===key));assert.ok(u,`a demo ${role} ${key??''}`);
 if(current===u.id+'|'+role)return V;
 const se=await okd(demoCall('switch',{method:'POST',s:V,data:{userId:u.id,role}}),`switch to ${role} ${key??''}`);
 assert.equal(se.user.id,u.id);assert.equal(se.role,role);
 V.role=role;V.csrf=se.csrf;current=u.id+'|'+role;return V;
}
const get=async(path,s=V)=>okd(demoCall(`cycles/${id}${path?'/'+path:''}`,{s}),'GET '+path);
const post=(path,data={})=>demoCall(`cycles/${id}/${path}`,{method:'POST',s:V,data});
const must=async(p,label)=>okd(p,label);
const version=async()=>(await get('')).cycle.version;
const steps=async()=>(await okd(demoCall('steps',{s:V}),'steps')).steps.map(s=>s.done);
const byId=()=>new Map(org.map(n=>[n.id,n]));
// The person who works on a level: its own responsible, else the nearest level above with one (acting, D-73).
function owner(n){const m=byId();let x=n;while(x&&!x.responsible)x=m.get(x.parent);return x?[ROLE_OF[x.type],x.responsible]:null;}
const depth=n=>{const m=byId();let d=0,x=n;while(x.parent){d++;x=m.get(x.parent);}return d;};
const levels=()=>org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&org.some(x=>x.parent===n.id));
const table=async(node,cell)=>get(`scopes/${node}${cell?'?cell='+cell:''}`);
async function submit(node){const t=await table(node);return post(`scopes/${node}/submit`,{version:t.scope?.version,planVersion:t.cycle.planVersion,referenceVersion:t.cycle.referenceVersion});}
// Split a level's assigned volume equally (to 0.01 unit) over its children with workforce; `short` leaves 10% out.
async function split(n,{short=false}={}){
 const t0=await table(n.id);
 for(const cell of t0.cells){
  let t=await table(n.id,cell.id);
  if(!t.editable&&t.node.slot?.canAct&&!t.node.slot.acting){await must(post(`scopes/${n.id}/acting`,{action:'start'}),'act');t=await table(n.id,cell.id);}
  if(!t.balance?.assigned||!t.editable)continue;
  const kids=t.rows.filter(r=>r.type==='EMPLOYEE_ASSIGNMENT'||r.hasChildren);if(!kids.length)continue;
  const cents=BigInt(Math.round(Number(t.balance.assigned)*100))*(short?9n:10n)/10n,base=cents/BigInt(kids.length);
  const rows=kids.map((k,i)=>{const c=i===kids.length-1?cents-base*BigInt(kids.length-1):base;return {child:k.id,volume:`${c/100n}.${String(c%100n).padStart(2,'0')}`,justification:'Demo split'};});
  await must(post(`scopes/${n.id}/allocations`,{cell:cell.id,version:t.scope?.version??1,rows}),'split '+n.name);
 }
}
async function submitUp(n){
 const t=await table(n.id);if(['SUBMITTED','APPROVED'].includes(t.scope?.status))return;
 await must(submit(n.id),'submit '+n.name);
 if(!n.responsible||n.type==='DIRECTOR')return;   // a level without its own manager is approved with that submission (D-76)
 const above=owner(byId().get(n.parent));await as(...above);await must(post(`scopes/${n.id}/approve`),'approve '+n.name);
}

test.before(async()=>{
 await demoReady();liveBefore=await fingerprint(liveUrl());
 V=await visitor('10.1.0.1');
 const sb=(await controlPool().query("SELECT database FROM demo_sandbox WHERE token_hash=encode(sha256($1::bytea),'hex')",[V.cookie.split('=')[1]])).rows[0].database;
 const c=new pg.Client({connectionString:demoUrls().owner(sb)});await c.connect();
 try{users=(await c.query('SELECT u.id,r.role,r.employee_key FROM stap.app_user u JOIN stap.role_assignment r ON r.user_id=u.id AND r.active WHERE u.active')).rows;}finally{await c.end();}
 current=V.user.id+'|Admin';
 id=(await okd(demoCall('cycles',{s:V}),'plans'))[0].id;
});
test.after(async()=>{await cleanupSandboxes({all:true});await controlPool().end();await pool.end();});

test('the role switcher lists every demo user by role group and refuses a user or role that is not in the demo',async()=>{
 const groups=await okd(demoCall('users',{s:V}),'users');
 assert.deepEqual(groups.map(g=>g.key),['admin','directors','seniorManagers','managers','salespeople','cco','cfo','ceo']);
 assert.equal(groups.find(g=>g.key==='salespeople').users.length,19);
 assert.equal((await demoCall('switch',{method:'POST',s:V,data:{userId:users.find(u=>u.role==='CEO').id,role:'Admin'}})).status,422,'a role the user does not have');
 assert.equal((await demoCall('switch',{method:'POST',s:V,data:{userId:'00000000-0000-0000-0000-000000000000',role:'Admin'}})).status,422);
});

test('the whole chain in one demo: each guided step ticks only when the real workflow state reaches it; live is unchanged',async()=>{
 assert.deepEqual(await steps(),[false,false,false,false,false,false,false,false,false],'a new demo: nothing done');
 // 1 Admin setup: "Use prognosis" for the 8 numbers, launch
 const sug=await get('suggestions');
 await must(post('references',{version:await version(),cells:sug.cells.map(x=>({cell:x.cell,value:x.value,asp:x.asp}))}),'8 numbers');
 const prov=await post('accept-provisional',{version:await version(),comment:'December arrives after the cutoff'});assert.ok([200,409,422].includes(prov.status),JSON.stringify(prov.body));
 await must(post('launch',{version:await version()}),'launch');
 assert.deepEqual((await steps()).slice(0,3),[true,false,false],'step 1 ticks when the plan is launched, not before');
 org=(await get('')).org;
 // 2 Workforce: both directors complete their team
 for(const d of org.filter(n=>n.type==='DIRECTOR')){await as('Director',d.responsible);await must(post('workforce/complete'),'workforce '+d.name);}
 assert.equal((await steps())[1],true);
 // 3 Director splits, 4 the levels below split (top-down)
 const order=[];const walk=x=>{order.push(x);for(const k of org.filter(y=>y.parent===x.id))walk(k);};
 for(const d of org.filter(n=>n.type==='DIRECTOR'))walk(d);
 const splitting=order.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&org.some(x=>x.parent===n.id));
 for(const n of splitting.filter(n=>n.type==='DIRECTOR')){await as(...owner(n));await split(n);}
 assert.deepEqual((await steps()).slice(2,4),[true,false],'step 3 ticks from the directors\' saved split');
 for(const n of splitting.filter(n=>n.type!=='DIRECTOR')){await as(...owner(n));await split(n);}
 assert.equal((await steps())[3],true);
 await as('Admin');org=(await get('')).org;   // the whole organisation (each role reads only its own scope)
 // 5 try this: a team leader leaves the split 1 unit short — Submit is refused; then fixed
 const tl=levels().find(n=>n.type==='TEAM'&&n.responsible);assert.ok(tl,'a team with a leader');
 await as(...owner(tl));await split(tl,{short:true});
 const refused=await submit(tl.id);assert.notEqual(refused.status,200,'a short split cannot be submitted');
 await split(tl);
 assert.equal((await steps())[4],false,'a refused submission does not tick step 5');
 // submit up, deepest first; 6 a Director sends one plan back with a comment, it is redone
 const ordered=levels().filter(n=>n.type!=='DIRECTOR').sort((a,b)=>depth(b)-depth(a));
 for(const n of ordered){await as(...owner(n));await submitUp(n);}
 assert.equal((await steps())[4],true);
 const sm=levels().find(n=>n.type==='MANAGER'&&n.responsible&&byId().get(n.parent).type==='DIRECTOR');
 await as(...owner(byId().get(sm.parent)));
 await must(post('return',{node:sm.id,version:(await table(sm.id)).scope.version,comment:'Demo: please check the West team'}),'director sends back');
 assert.equal((await steps())[5],true,'step 6 ticks from the real send back');
 await as(...owner(sm));await must(submit(sm.id),'resubmit');
 await as(...owner(byId().get(sm.parent)));await must(post(`scopes/${sm.id}/approve`),'re-approve');
 for(const d of org.filter(n=>n.type==='DIRECTOR')){await as('Director',d.responsible);await must(submit(d.id),'director submits '+d.name);}
 assert.equal((await get('')).cycle.status,'ADMIN_REVIEW');
 assert.equal((await steps())[6],false,'step 7 waits for the Admin gate');
 // 7 Admin gate, 8 CCO → the CFO returns Omar's plan → Admin sends it back → redo → CCO → CFO → CEO
 await as('Admin');await must(post('gate',{idempotencyKey:'demo-gate-1'}),'gate');
 assert.equal((await steps())[6],true);
 await as('CCO');await must(post('executive/approve',{idempotencyKey:'demo-cco-1'}),'cco');
 await as('CFO');const o=await get('approve');const sc=o.scopes.find(x=>x.id===sm.id);assert.ok(sc,'the CFO sees the plan');
 await must(post('return',{node:sc.id,version:sc.version,comment:'Demo: lower Majaal B2B'}),'cfo returns');
 await as('Admin');const tw=await get('tower');const tsc=tw.scopes.find(x=>x.id===sm.id);
 await must(post('return',{node:tsc.id,version:tsc.version,comment:'Demo: lower Majaal B2B'}),'admin sends back to the owner');
 await as(...owner(sm));await must(submit(sm.id),'resubmit after the CFO');
 await as(...owner(byId().get(sm.parent)));await must(post(`scopes/${sm.id}/approve`),'approve again');
 await must(submit(sm.parent),'director submits again');
 await as('Admin');await must(post('gate',{idempotencyKey:'demo-gate-2'}),'gate again');
 await as('CCO');await must(post('executive/approve',{idempotencyKey:'demo-cco-2'}),'cco again');
 await as('CFO');await must(post('executive/approve',{idempotencyKey:'demo-cfo-2'}),'cfo');
 assert.equal((await steps())[7],false,'step 8 waits for the CEO');
 await as('CEO');const f=await must(post('executive/approve',{idempotencyKey:'demo-ceo-2'}),'ceo');assert.equal(f.status,'FINALIZED');
 // 9 monthly targets published
 assert.deepEqual(await steps(),[true,true,true,true,true,true,true,true,true]);
 assert.deepEqual(await fingerprint(liveUrl()),liveBefore,'the live database, plan versions and audit trail are unchanged by the whole demo run');
});

test('the demo plans in volume and each level\'s "to split" is exactly its parent\'s row (SPLIT_FIXES)',async()=>{
 await as('Admin');let checked=0;
 for(const parent of levels()){const pv=await get('split/'+parent.id);
  for(const r of pv.rows.filter(r=>r.drill))for(const [cell,x] of Object.entries(r.cells)){if(!x.plan)continue;
   const cv=await get('split/'+x.node),b=cv.bars.find(b=>b.cell===cell);
   assert.equal(b.basis,'VOLUME');assert.equal(b.assigned,x.plan.volume,`${parent.name} → ${r.name}: volume`);assert.equal(b.assignedValue,x.plan.value);checked++;}}
 assert.ok(checked>=5,'checked '+checked);
 const steps=(await okd(demoCall('steps',{s:V}),'steps')).steps;
 assert.equal(steps[4].go.menu,'submit','step 5 "Take me there" opens Request approval');assert.equal(steps[5].go.menu,'reviews');
});

test('the switcher gives exactly the chosen user\'s scope: a team leader opens their team and is refused another one',async()=>{
 const teams=levels().filter(n=>n.type==='TEAM'&&n.responsible);assert.ok(teams.length>=2);
 const [mine,other]=teams;
 await as('Team Leader',mine.responsible);
 assert.equal((await demoCall(`cycles/${id}/scopes/${mine.id}`,{s:V})).status,200);
 const refused=await demoCall(`cycles/${id}/scopes/${other.id}`,{s:V});assert.equal(refused.status,403,'outside the leader\'s scope, even in the demo');
 const write=await demoCall(`cycles/${id}/scopes/${other.id}/allocations`,{method:'POST',s:V,data:{cell:null,version:1,rows:[]}});assert.equal(write.status,403);
 await as('Admin');
});

test('exports from the demo carry "DEMO — not official" in the header and footer and are named STAP_DEMO_…',async()=>{
 await as('Admin');
 const r=await demoCall(`cycles/${id}/targets/export?lang=en`,{s:V});
 assert.equal(r.status,200,String(r.body).slice(0,200));
 assert.match(r.headers.get('content-disposition'),/filename="STAP_DEMO_[^"]+\.xlsx"/);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(r.body);
 assert.ok(wb.worksheets.length>0);
 for(const ws of wb.worksheets){assert.ok(ws.headerFooter.oddHeader.includes(WATERMARK),ws.name);assert.ok(ws.headerFooter.oddFooter.includes(WATERMARK));}
});
