// Demo mode is isolated (DEMO_PROMPT Part 1, D-131): its own databases, a demo session reaches only its own sandbox,
// live and demo tokens are refused on each other's endpoints, sandboxes are per visitor, reset / exit / expiry / the
// rate limit and the sandbox cap work, and the live database is unchanged by demo work.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {query,pool} from '../lib/db.mjs';
import {controlPool,cleanupSandboxes,demoUrls} from '../lib/demo/store.mjs';
import {demoCookieName} from '../lib/demo/api.mjs';
import {call,ok,planWorld} from './plan-world.mjs';
import {demoReady,demoCall,okd,visitor,fingerprint,openDemo} from './demo-helpers.mjs';

let S;
const liveUrl=()=>process.env.MIGRATION_DATABASE_URL||process.env.DATABASE_URL;
const dbExists=async name=>{const c=new pg.Client({connectionString:demoUrls().owner('postgres')});await c.connect();try{return (await c.query('SELECT 1 FROM pg_database WHERE datname=$1',[name])).rowCount>0;}finally{await c.end();}};
const sandboxOfCookie=async cookie=>(await controlPool().query('SELECT * FROM demo_sandbox WHERE token_hash=encode(sha256($1::bytea),\'hex\')',[cookie.split('=')[1]])).rows[0];
test.before(async()=>{S=await planWorld();await demoReady();});
test.after(async()=>{await cleanupSandboxes({all:true});await controlPool().end();await pool.end();});

test('the demo stores are separate databases named after the test database, never the live one',()=>{
 const u=demoUrls(),live=new URL(process.env.DATABASE_URL).pathname.slice(1);
 assert.equal(u.controlName,live+'_demo');assert.equal(u.seedName,live+'_demo_seed');assert.ok(u.sandboxPrefix.startsWith(live+'_demo_sbx_'));
 assert.notEqual(u.controlName,live);
});
test('a demo session works only on /api/demo; the live endpoints refuse a demo token and the demo endpoints a live token',async()=>{
 const v=await visitor();
 // demo token in its own cookie on a live endpoint: no live session (the cookie is not a live one)
 assert.equal((await call('cycles',{s:{cookie:v.cookie,role:'Admin'}})).status,401);
 // demo token put into the live cookie: refused by name
 const asLive=await call('cycles',{s:{cookie:`stap_test_session=${v.cookie.split('=')[1]}`,role:'Admin'}});
 assert.equal(asLive.status,403);assert.equal(asLive.body.details.code,'DEMO_ON_LIVE');
 // live token on the demo endpoints: no demo session; live token put into the demo cookie: unknown
 const live=await demoCall('cycles',{s:{cookie:S.Admin.cookie,role:'Admin'}});assert.equal(live.status,401);assert.equal(live.body.details.code,'DEMO_NO_SESSION');
 const swapped=await demoCall('cycles',{s:{cookie:`${demoCookieName}=${S.Admin.cookie.split('=')[1]}`,role:'Admin'}});assert.equal(swapped.status,401);
 // the demo session reads its sandbox: the demo Admin, not the live Admin
 const se=await okd(demoCall('session',{s:v}),'session');assert.notEqual(se.user.id,(await ok(call('session',{s:S.Admin}),'live')).user.id);
 assert.ok(se.demo?.sandbox);
 // sign-in, passwords and the first-run setup do not exist in the demo
 for(const r of ['login','setup','password'])assert.equal((await demoCall(r,{method:'POST',s:v,data:{}})).status,404,r);
 // CSRF still applies
 assert.equal((await demoCall('cycles',{method:'POST',s:{...v,csrf:'x'},data:{}})).status,403);
});
test('each visitor has their own sandbox: one visitor\'s changes never reach another; reset returns to the seed; exit ends it',async()=>{
 const A=await visitor('10.0.0.2'),B=await visitor('10.0.0.3');
 const before=await fingerprint(liveUrl());
 const created=await okd(demoCall('cycles',{method:'POST',s:A,data:{planningYear:2027,historicalCutoffDate:'2026-11-30',name:'A only'}}),'A creates a plan');
 const listA=await okd(demoCall('cycles',{s:A}),'A'),listB=await okd(demoCall('cycles',{s:B}),'B');
 assert.ok(listA.some(c=>c.id===created.id));assert.ok(!listB.some(c=>c.id===created.id),'B never sees A\'s plan');
 assert.deepEqual(await fingerprint(liveUrl()),before,'the live database is unchanged by demo work');
 const sa=await sandboxOfCookie(A.cookie),sb=await sandboxOfCookie(B.cookie);assert.notEqual(sa.database,sb.database);
 await okd(demoCall('reset',{method:'POST',s:A}),'reset');
 assert.ok(!(await okd(demoCall('cycles',{s:A}),'after reset')).some(c=>c.id===created.id),'reset: back to the seed');
 await okd(demoCall('exit',{method:'POST',s:B}),'exit');
 assert.equal((await demoCall('cycles',{s:B})).status,401);assert.equal(await dbExists(sb.database),false,'the sandbox database is deleted');
});
test('expired sandboxes are deleted by the cleanup job; the seed stays',async()=>{
 const v=await visitor('10.0.0.4'),s=await sandboxOfCookie(v.cookie);
 await controlPool().query("UPDATE demo_sandbox SET last_seen_at=now()-interval '25 hours' WHERE id=$1",[s.id]);
 const r=await cleanupSandboxes();assert.ok(r.deleted>=1);
 assert.equal(await dbExists(s.database),false);assert.equal(await dbExists(demoUrls().seedName),true);
 assert.equal((await demoCall('cycles',{s:v})).status,401);
});
test('rate limit per address and a cap on active sandboxes',async()=>{
 await controlPool().query('DELETE FROM demo_start');await controlPool().query('UPDATE demo_setting SET starts_per_hour=2 WHERE id=1');
 await visitor('10.9.9.9');await visitor('10.9.9.9');
 const third=await demoCall('start',{method:'POST',ip:'10.9.9.9'});assert.equal(third.status,429);assert.equal(third.body.details.code,'DEMO_RATE_LIMIT');
 await openDemo();
 const n=(await controlPool().query('SELECT count(*)::int n FROM demo_sandbox WHERE ended_at IS NULL')).rows[0].n;
 await controlPool().query('UPDATE demo_setting SET max_sandboxes=$1 WHERE id=1',[n]);
 const full=await demoCall('start',{method:'POST',ip:'10.8.8.8'});assert.equal(full.status,429);assert.equal(full.body.details.code,'DEMO_FULL');
 await openDemo();
});
test('demo users exist only in the demo store and cannot sign in through /login',async()=>{
 const v=await visitor('10.0.0.5'),s=await sandboxOfCookie(v.cookie);
 const c=new pg.Client({connectionString:demoUrls().owner(s.database)});await c.connect();
 let users;try{users=(await c.query('SELECT external_code,email,(SELECT count(*)::int FROM stap.local_credential l WHERE l.user_id=u.id) creds FROM stap.app_user u')).rows;}finally{await c.end();}
 assert.ok(users.length>0);
 for(const u of users){assert.equal(u.creds,0,'no password');assert.equal((await query('SELECT 1 FROM app_user WHERE external_code=$1',[u.external_code])).rowCount,0,'not in live');}
 assert.equal((await call('login',{method:'POST',data:{email:'demo.admin@demo.local',password:'whatever-password'}})).status,401);
});
