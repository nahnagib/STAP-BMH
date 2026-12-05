// The demo inside (DEMO_PROMPT Part 3, D-133; v2 D-149): one visitor plays today's process on the demo seed with the
// switcher — the Admin uploads the demo sales history (✓ check) and launches; the B2B Director splits (a short split is
// refused) and submits; the levels below split (a manager with "Me") and request approval up the Reports-to tree; the
// Director sends one plan back, approves it after the fix and requests approval; Admin gate; the CCO's final approval;
// monthly targets. The guided steps tick from the sandbox's real workflow state (never from clicks), the switcher shows
// people by name and place in the tree, exports carry the DEMO watermark, and the live database is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import ExcelJS from 'exceljs';
import {pool} from '../lib/db.mjs';
import {handle} from '../lib/api.mjs';
import {controlPool,cleanupSandboxes,demoUrls} from '../lib/demo/store.mjs';
import {WATERMARK} from '../lib/demo/api.mjs';
import {demoReady,demoCall,okd,visitor,fingerprint} from './demo-helpers.mjs';

let V,id,org,users,current='',liveBefore;
const liveUrl=()=>process.env.MIGRATION_DATABASE_URL||process.env.DATABASE_URL;
const ROLE_OF={DIRECTOR:'Director',MANAGER:'Sales Manager',TEAM:'Team Leader'};
const PORT=process.env.PORT||'4310',BASE=`http://127.0.0.1:${PORT}`;
async function as(role,key=null){
 const u=users.find(x=>x.role===role&&(key===null||x.employee_key===key));assert.ok(u,`a demo ${role} ${key??''}`);
 if(current===u.id+'|'+role)return V;
 const se=await okd(demoCall('switch',{method:'POST',s:V,data:{userId:u.id,role}}),`switch to ${role} ${key??''}`);
 V.role=role;V.csrf=se.csrf;current=u.id+'|'+role;return V;
}
const get=async path=>okd(demoCall(`cycles/${id}${path?'/'+path:''}`,{s:V}),'GET '+path);
const post=(path,data={})=>demoCall(`cycles/${id}/${path}`,{method:'POST',s:V,data});
const must=async(p,label)=>okd(p,label);
const version=async()=>(await get('')).cycle.version;
const steps=async()=>(await okd(demoCall('steps',{s:V}),'steps')).steps.map(s=>s.done);
const byId=()=>new Map(org.map(n=>[n.id,n]));
const depth=n=>{const m=byId();let d=0,x=n;while(x.parent){d++;x=m.get(x.parent);}return d;};
const ownerOf=n=>[ROLE_OF[n.type],n.responsible];
async function upload(file){
 const f=new FormData();f.append('file',new Blob([fs.readFileSync(path.resolve(import.meta.dirname,'..','docs','specs','fixtures','demo',file))]),file);
 const res=await handle(new Request(`${BASE}/api/demo/data/sales-upload/preview`,{method:'POST',headers:{host:`127.0.0.1:${PORT}`,origin:BASE,cookie:V.cookie,'x-stap-role':V.role,'x-csrf-token':V.csrf},body:f}),['demo','data','sales-upload','preview']);
 return {status:res.status,body:await res.json()};
}
// a level's split through the Split screen: each row an equal share of what it was given (2 decimals); short = 10 % left
async function split(node,{short=false}={}){
 const v=await get('split/'+node);
 const cells=v.bars.filter(b=>b.assigned!==null).map(b=>{const rows=v.rows.filter(r=>r.cells[b.cell]),cents=BigInt(Math.round(Number(b.assigned)*100))*(short?9n:10n)/10n,base=cents/BigInt(rows.length);
  return {cell:b.cell,version:b.version,rows:rows.map((r,i)=>{const c=i===rows.length-1?cents-base*BigInt(rows.length-1):base;return {child:r.cells[b.cell].node,volume:`${c/100n}.${String(c%100n).padStart(2,'0')}`,justification:'Demo split'};})};});
 await must(post(`split/${node}/save`,{cells}),'save '+node);
 return post(`split/${node}/send`,{confirm:true});
}
async function request(node){const t=await get('scopes/'+node);return post(`scopes/${node}/submit`,{version:t.scope?.version,planVersion:t.cycle.planVersion,referenceVersion:t.cycle.referenceVersion});}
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

test('the switcher lists people by name and place in the tree (no CFO / CEO) and refuses a user or role that is not in the demo',async()=>{
 const groups=await okd(demoCall('users',{s:V}),'users');
 assert.deepEqual(groups.map(g=>g.key),['admin','directors','seniorManagers','managers','salespeople','cco']);
 const all=groups.flatMap(g=>g.users),omar=all.find(u=>u.name==='Omar Fadel'),karim=all.find(u=>u.name==='Karim Haddad');
 assert.deepEqual(karim.position,{kind:'DIRECTOR',segment:'B2B'});assert.equal(omar.position.kind,'REPORTS_TO');assert.equal(omar.position.manager,'Karim Haddad');
 const seller=users.find(u=>u.role==='Salesperson');
 assert.equal((await demoCall('switch',{method:'POST',s:V,data:{userId:seller.id,role:'Admin'}})).status,422,'a role the user does not have');
 assert.equal((await demoCall('switch',{method:'POST',s:V,data:{userId:'00000000-0000-0000-0000-000000000000',role:'Admin'}})).status,422);
});

test('the whole chain in one demo: each guided step ticks only when the real workflow state reaches it; live is unchanged',async()=>{
 assert.deepEqual(await steps(),Array(9).fill(false),'a new demo: nothing done');
 // 1 Admin: upload the demo sales history, Load, Recalculate, the check is ✓ everywhere
 const p=await upload('demo-sales-history.xlsx');assert.equal(p.status,200,JSON.stringify(p.body));assert.equal(p.body.canLoad,true);
 await must(demoCall(`data/sales-upload/${p.body.batch}/load`,{method:'POST',s:V,data:{cycleId:id}}),'load');
 assert.equal((await steps())[0],false,'loaded but not recalculated');
 await must(post('forecasts/run',{reason:'Demo: prognosis from the uploaded sales history'}),'recalculate');
 const cmp=await okd(demoCall('data/sales-upload/compare?cycle='+id,{s:V}),'compare');assert.equal(cmp.allOk,true,JSON.stringify(cmp.cells));
 assert.deepEqual((await steps()).slice(0,2),[true,false],'step 1 ticks from the upload and the run');
 // 2 Admin: the people tree, the Directors' targets ("Use prognosis"), launch
 const st=await okd(demoCall('people/structure',{s:V}),'people');assert.deepEqual(st.tops.sort(),[801,804]);
 const sug=await get('suggestions');
 await must(post('references',{version:await version(),cells:sug.cells.map(x=>({cell:x.cell,value:x.value,asp:x.asp}))}),'targets');
 const prov=await post('accept-provisional',{version:await version(),comment:'December arrives after the cutoff'});assert.ok([200,409,422].includes(prov.status),JSON.stringify(prov.body));
 await must(post('launch',{version:await version()}),'launch');
 assert.equal((await steps())[1],true);
 org=(await get('')).org;
 for(const d of org.filter(n=>n.type==='DIRECTOR')){await as('Director',d.responsible);await must(post('workforce/complete'),'workforce '+d.name);}
 // 3 the B2B Director: a short split is refused on Submit; balanced, it goes down
 const dir=org.find(n=>n.type==='DIRECTOR'&&n.responsible===801);await as('Director',801);
 const short=await split(dir.id,{short:true});assert.notEqual(short.status,200,'Submit is refused while a segment is not balanced');
 assert.equal((await steps())[2],false);
 await must(split(dir.id),'director submits down');
 assert.equal((await steps())[2],true);
 // 4 the levels below split (Omar with "Me (my own sales)") and request approval, deepest first; the parent approves
 await as('Admin');org=(await get('')).org;
 const under=n=>{const out=[];const walk=x=>{for(const k of org.filter(y=>y.parent===x.id&&y.type!=='EMPLOYEE_ASSIGNMENT')){out.push(k);walk(k);}};walk(n);return out;};
 const levels=under(dir).sort((a,b)=>depth(a)-depth(b));
 for(const n of levels){await as(...ownerOf(n));
  if(n.responsible===802)assert.ok((await get('split/'+n.id)).rows.some(r=>r.self),'Omar\'s "Me (my own sales)" row');
  await must(split(n.id),'split '+n.name);}
 for(const n of [...levels].sort((a,b)=>depth(b)-depth(a))){await as(...ownerOf(n));await must(request(n.id),'request approval '+n.name);
  const up=byId().get(n.parent);await as(...ownerOf(up));await must(post(`scopes/${n.id}/approve`),'approve '+n.name);}
 assert.equal((await steps())[3],true);
 // 5 the Director sends Omar's plan back with a comment, approves it after the fix
 const omar=levels.find(n=>n.responsible===802);await as('Director',801);
 await must(post('return',{node:omar.id,version:(await get('scopes/'+omar.id)).scope.version,comment:'Demo: please check the West team'}),'send back');
 assert.equal((await steps())[4],true);
 // D-150: Omar's Split screen shows who sent it back and why; it is gone once he requests approval again
 await as('Sales Manager',802);const back=await get('split/'+omar.id);assert.equal(back.returned?.by,'Karim Haddad');assert.equal(back.returned?.comment,'Demo: please check the West team');
 assert.equal((await get('scopes/'+omar.id)).scope.status,'RETURNED_FOR_REVISION');
 await must(request(omar.id),'request again');assert.equal((await get('split/'+omar.id)).returned,null,'no return box after the new request');await as('Director',801);await must(post(`scopes/${omar.id}/approve`),'approve again');
 // 6 the Director requests approval; 7 Admin gate; 8 the CCO's final approval; 9 monthly targets
 assert.equal((await steps())[5],false);
 await must(request(dir.id),'director requests approval');assert.equal((await steps())[5],true);
 await as('Admin');await must(post('gate',{idempotencyKey:'demo-gate-1'}),'gate');assert.deepEqual((await steps()).slice(6,8),[true,false]);
 await as('CCO');await must(post('executive/approve',{idempotencyKey:'demo-cco-1'}),'cco: final approval');
 assert.deepEqual(await steps(),Array(9).fill(true));
 assert.deepEqual(await fingerprint(liveUrl()),liveBefore,'the live database, plan versions and audit trail are unchanged by the whole demo run');
});

test('the demo plans in volume and each level\'s "to split" is exactly its parent\'s row; "Take me there" opens the right page',async()=>{
 await as('Admin');let checked=0;
 for(const parent of org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&org.some(x=>x.parent===n.id))){const pv=await get('split/'+parent.id);
  for(const r of pv.rows.filter(r=>r.drill))for(const [cell,x] of Object.entries(r.cells)){if(!x.plan)continue;
   const cv=await get('split/'+x.node),b=cv.bars.find(b=>b.cell===cell);
   assert.equal(b.basis,'VOLUME');assert.equal(b.assigned,x.plan.volume,`${parent.name} → ${r.name}: volume`);checked++;}}
 assert.ok(checked>=4,'checked '+checked);
 const st=(await okd(demoCall('steps',{s:V}),'steps')).steps;
 assert.deepEqual(st.map(x=>x.go?.menu),['data','setup','split','split','reviews','reviews','home','approve','mytarget']);
});

test('the switcher gives exactly the chosen user\'s scope: a team leader opens their level and is refused another one',async()=>{
 const teams=org.filter(n=>n.type==='TEAM'&&n.responsible);assert.ok(teams.length>=2);
 const [mine,other]=teams;
 await as('Team Leader',mine.responsible);
 assert.equal((await demoCall(`cycles/${id}/scopes/${mine.id}`,{s:V})).status,200);
 assert.equal((await demoCall(`cycles/${id}/scopes/${other.id}`,{s:V})).status,403,'outside the leader\'s scope, even in the demo');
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
