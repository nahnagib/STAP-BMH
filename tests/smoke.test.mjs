// Smoke test over HTTP: the built app is started on 127.0.0.1:4312 against the test database, then every role signs
// in, opens every page and calls every endpoint it uses (scripts/smoke.mjs). Any failure, server error or answer
// slower than 1 second fails the suite. The world includes the awkward cases: a seat with no actuals, a vacant
// seat, a team with no seats, a segment with no 2025 data and missing Planning rules rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {query,pool} from '../lib/db.mjs';
import {passwordHash} from '../lib/auth.mjs';
import {call,ok,planWorld,planTools} from './plan-world.mjs';
import {smoke,failures,table} from '../scripts/smoke.mjs';
import {newestSlot,status} from '../scripts/build.mjs';
import {controlPool} from '../lib/demo/store.mjs';
import {demoReady} from './demo-helpers.mjs';

const root=path.resolve(import.meta.dirname,'..'),PORT=4312,BASE=`http://127.0.0.1:${PORT}`;
let server,logins=[];
test.before(async()=>{
 const slot=newestSlot();
 assert.ok(slot,'Build first (npm run build): the smoke test runs the built app.');
 assert.notEqual(status(),'build','The code changed since the last build. Run npm run build first: the smoke test runs the built app.');
 const S=await planWorld(),T=planTools(S);
 // B2C has actuals for one team only; B2B has none at all (no 2025 data for the segment)
 for(const [e,v] of [[63,30000],[47,20000]])for(const [y,n] of [[2025,12],[2026,10]])for(let m=1;m<=n;m++)
  await query("INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue) VALUES($1,$2,$3,'MJ-BEN-BC-01',$4)",[y,m,e,v]);
 await query("DELETE FROM planning_rule WHERE key IN ('projection_rules','monthly_patterns','require_group_split')");   // missing rule rows: defaults
 await ok(call('plan/start',{method:'POST',s:S.Admin}),'start');await T.refresh();
 await ok(call('plan/group-target',{method:'POST',data:{months:T.m(1000000),version:T.node('Group 2027').version},s:S.Admin}),'group');
 await T.split('Group 2027',S.Admin,{B2B:700000,B2C:300000});await T.refresh();
 await T.split('B2C',S.Mohamed,{'فريق المعرض الرئيسي':150000,'مبيعات 11 يونيو':100000,'مبيعات الإدارة':50000});await T.refresh();
 await ok(T.act('فريق المعرض الرئيسي','seats',S.Samar),'vacant seat');
 // a launched 2027 planning cycle with completed workforce planning and a partly allocated B2C scope
 const id=(await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11'},s:S.Admin}),'cycle')).id;
 const ver=async()=>(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle.version;
 await ok(call(`cycles/${id}/begin-setup`,{method:'POST',data:{version:await ver()},s:S.Admin}),'setup');
 const cells=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cells;
 await ok(call(`cycles/${id}/references`,{method:'POST',data:{version:await ver(),cells:cells.map(x=>({cell:x.id,value:'100000',asp:'50'}))},s:S.Admin}),'refs');
 await ok(call(`cycles/${id}/accept-provisional`,{method:'POST',data:{version:await ver(),comment:'smoke'},s:S.Admin}),'accept');
 await ok(call(`cycles/${id}/launch`,{method:'POST',data:{version:await ver()},s:S.Admin}),'launch');
 for(const who of ['Mohamed','Mustapha'])await ok(call(`cycles/${id}/workforce/complete`,{method:'POST',data:{},s:S[who]}),'workforce');
 const org=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).org,d=org.find(n=>n.type==='DIRECTOR'&&n.responsible===42),team=org.find(n=>n.team==='MJ-BEN-BC-01');
 const cell=cells.find(x=>x.company==='MAJAAL'&&x.channel==='B2C').id,tb=(await ok(call(`cycles/${id}/scopes/${d.id}?cell=${cell}`,{s:S.Mohamed}),'table'));
 await ok(call(`cycles/${id}/scopes/${d.id}/allocations`,{method:'POST',data:{cell,version:tb.scope.version,rows:[{child:team.id,value:'60000',justification:'smoke'}]},s:S.Mohamed}),'allocate');
 // passwords for every login (the C-level accounts of the world have none yet)
 for(const u of (await query(`SELECT u.id,u.display_name,min(r.role) role FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.active GROUP BY u.id`)).rows){
  const email=u.role==='Admin'?'admin@test.local':u.display_name.toLowerCase().replace(/[^a-z]+/g,'.')+'@test.local',password=u.role==='Admin'?'admin-password-123':'smoke-password-'+u.id.slice(0,8);
  if(u.role!=='Admin'){await query('UPDATE app_user SET email=$2,must_change_password=false WHERE id=$1',[u.id,email]);await query('INSERT INTO local_credential(user_id,password_hash) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash',[u.id,await passwordHash(password)]);}
  logins.push({label:`${u.role}: ${u.display_name}`,email,password});
 }
 await query('DELETE FROM login_throttle');
 server=spawn(process.execPath,[path.join(root,'node_modules','next','dist','bin','next'),'start','--hostname','127.0.0.1','--port',String(PORT)],{cwd:root,env:{...process.env,STAP_DIST_DIR:slot,PORT:String(PORT)},stdio:['ignore','ignore','inherit'],windowsHide:true});
 for(let i=0;i<60;i++){try{if((await fetch(BASE+'/api/health')).ok)return;}catch{}await new Promise(r=>setTimeout(r,500));}
 throw Error('The built app did not start on '+BASE);
});
test.after(async()=>{server?.kill();await controlPool().end().catch(()=>{});await pool.end();});

test('every role opens every page: no failure, no server error, every answer under 1 second',async()=>{
 await smoke(BASE,logins.slice(0,1));   // first requests compile and warm the routes; they are not timed
 const rows=await smoke(BASE,logins),bad=failures(rows);
 assert.ok(rows.length>100,`${rows.length} calls`);
 assert.deepEqual(new Set(rows.map(r=>r.role)),new Set(['Admin','CCO','CFO','CEO','Director','Sales Manager','Team Leader']),'every role signed in');
 assert.equal(bad.length,0,'\n'+table(bad));
});

// D-97: the plan delete crashed inside the built app only (scripts/backup.mjs read import.meta.filename, which the
// server bundle leaves undefined → HTTP 500 "paths[0] … undefined" before anything was deleted). The in-process route
// tests never saw it, so this runs the delete through the built server.
async function signIn(base,{email,password}){
 let cookie='',csrf='',role='';
 const req=async(method,p,data)=>{const h={cookie};if(role)h['x-stap-role']=role;if(method!=='GET'){h.origin=base;h['x-csrf-token']=csrf;h['content-type']='application/json';}
  const r=await fetch(base+'/api/'+p,{method,headers:h,body:data===undefined?undefined:JSON.stringify(data)});if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  return {status:r.status,body:await r.json().catch(()=>null)};};
 await req('POST','login',{email,password});const s=(await req('GET','session')).body;role=s.role;csrf=s.csrf;return req;
}
test('the Admin deletes a plan through the built app: backup named, plan gone, the year free again',async()=>{
 const admin=await signIn(BASE,logins.find(l=>l.label.startsWith('Admin')));
 const made=await admin('POST','cycles',{planningYear:2029,historicalCutoffDate:'2028-11-01'});assert.equal(made.status,200,JSON.stringify(made.body));
 const id=made.body.id;
 const pv=await admin('GET',`plans/${id}/preview?action=delete`);assert.equal(pv.status,200);assert.equal(pv.body.refused,null);
 const del=await admin('POST',`plans/${id}/delete`,{name:'2029'});
 assert.equal(del.status,200,JSON.stringify(del.body));assert.match(del.body.backup,/^STAP-test-.+\.dump$/);
 assert.equal((await query('SELECT count(*)::int n FROM planning_cycle WHERE id=$1',[id])).rows[0].n,0,'plan row gone');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1 AND action='PLAN_DELETED'",[id])).rows[0].n,1,'delete audited');
 const gone=await admin('GET','cycles/'+id);assert.equal(gone.status,410);assert.equal(gone.body.details?.code,'PLAN_DELETED');
 const again=await admin('POST','cycles',{planningYear:2029,historicalCutoffDate:'2028-11-01'});assert.equal(again.status,200,'the year is free again: '+JSON.stringify(again.body));
});

// D-134 on the built app (Proxy in front of `/`): the same running server switches with the setting, no restart.
test('the domain root: 302 + no-store to /demo while the demo is active, to /login once it ends; /demo then sends to /login',async()=>{
 await demoReady();
 const get=(p,method='GET')=>fetch(BASE+p,{method,redirect:'manual'});
 const target=r=>new URL(r.headers.get('location'),BASE);
 const root=async(expect)=>{for(const m of ['GET','HEAD']){const r=await get('/',m);assert.equal(r.status,302,m);assert.equal(target(r).pathname,expect,m);assert.match(r.headers.get('cache-control')||'',/no-store/,m);}};
 await root('/demo');
 assert.equal((await get('/demo')).status,200);assert.equal((await get('/login')).status,200,'the real app works during the demo period');
 await controlPool().query("UPDATE demo_setting SET ends_at=now()-interval '1 minute' WHERE id=1");
 await root('/login');
 const d=await get('/demo');assert.ok([302,303,307].includes(d.status),String(d.status));assert.equal(target(d).pathname+target(d).search,'/login?demo=ended');
 await controlPool().query("UPDATE demo_setting SET ends_at=now()+interval '1 day',enabled=false WHERE id=1");
 await root('/login');
 await controlPool().query("UPDATE demo_setting SET enabled=true WHERE id=1");
 await root('/demo');
 assert.equal((await get('/login')).status,200);
});
