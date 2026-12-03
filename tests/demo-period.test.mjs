// The demo period (DEMO_PROMPT Part 4, D-134): the live Admin's settings (Admin only, audited in the LIVE audit trail
// with before/after), the root decision read on every call (no restart), Africa/Tripoli time just before and just
// after the end, and what ending the demo does: new demos refused, open demo sessions ended on their next request,
// sandboxes deleted, the seed kept. The HTTP answer of the built app (302, no-store, /demo → /login) is in smoke.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {query,pool} from '../lib/db.mjs';
import {controlPool,cleanupSandboxes,demoUrls,demoStatus,tripoliToUtc} from '../lib/demo/store.mjs';
import {rootTarget,rootResponse,DEMO_PERIOD_ID} from '../lib/demo/period.mjs';
import {proxy,config} from '../proxy.js';
import {call,ok,planWorld} from './plan-world.mjs';
import {demoReady,demoCall,visitor,openDemo} from './demo-helpers.mjs';

let S;
const dbExists=async name=>{const c=new pg.Client({connectionString:demoUrls().owner('postgres')});await c.connect();try{return (await c.query('SELECT 1 FROM pg_database WHERE datname=$1',[name])).rowCount>0;}finally{await c.end();}};
const set=data=>call('demo-period',{method:'POST',data,s:S.Admin});
test.before(async()=>{S=await planWorld();await demoReady();});
test.after(async()=>{await openDemo();await cleanupSandboxes({all:true});await controlPool().end();await pool.end();});

test('only the live Admin reads and changes the demo period; the demo itself cannot',async()=>{
 const p=await ok(call('demo-period',{s:S.Admin}),'read');
 assert.equal(p.available,true);assert.equal(p.active,true);assert.match(p.ends.date,/^\d{2}\/\d{2}\/\d{4}$/);assert.equal(typeof p.activeSandboxes,'number');
 for(const who of ['CEO','Mustapha'])assert.equal((await call('demo-period',{s:S[who]})).status,403,who);
 assert.equal((await call('demo-period',{method:'POST',data:{enabled:false},s:S.CEO})).status,403);
 assert.equal((await call('demo-period/reset-sandboxes',{method:'POST',data:{},s:S.Mustapha})).status,403);
 const v=await visitor('10.2.0.1');
 assert.equal((await demoCall('demo-period',{s:v})).status,404,'not inside the demo');
 assert.equal((await demoCall('demo-period',{method:'POST',s:v,data:{enabled:false}})).status,404);
 assert.equal((await set({enabled:'maybe'})).status,422);assert.equal((await set({endsAt:'20/12/2026'})).status,422,'yyyy-mm-ddThh:mm only');
});

test('the switch needs no restart: change the setting, the next call of / goes elsewhere; 302 + no-store, never 301',async()=>{
 await ok(set({enabled:true,endsAt:'2099-01-01T12:00'}),'open');
 assert.equal(await rootTarget(),'/demo');
 const r=await rootResponse();assert.equal(r.status,302);assert.equal(r.headers.get('location'),'/demo');assert.equal(r.headers.get('cache-control'),'no-store');
 const viaProxy=await proxy(new Request('http://127.0.0.1:4310/'));assert.equal(viaProxy.status,302);assert.equal(new URL(viaProxy.headers.get('location')).pathname,'/demo');assert.equal(viaProxy.headers.get('cache-control'),'no-store');assert.equal(config.matcher,'/','the proxy runs for the root only');
 await ok(set({enabled:false}),'disable');
 assert.equal(await rootTarget(),'/login');assert.equal((await rootResponse()).headers.get('location'),'/login');
 await ok(set({enabled:true,endsAt:'2020-01-01T00:00'}),'past end date');
 assert.equal(await rootTarget(),'/login','an end date in the past ends the demo');
 await ok(set({endsAt:'2099-01-01T12:00'}),'extend');
 assert.equal(await rootTarget(),'/demo','extending the date reopens it');
});

test('Africa/Tripoli time: active one second before the end, ended at the end',async()=>{
 await ok(set({enabled:true,endsAt:'2027-01-10T18:00'}),'end 10/01/2027 18:00');
 assert.deepEqual(tripoliToUtc('2027-01-10T18:00').toISOString(),'2027-01-10T16:00:00.000Z','Libya is UTC+2');
 assert.equal(await rootTarget(new Date('2027-01-10T15:59:59Z')),'/demo','17:59:59 in Tripoli');
 assert.equal(await rootTarget(new Date('2027-01-10T16:00:00Z')),'/login','18:00:00 in Tripoli');
 assert.equal(await rootTarget(new Date('2027-01-10T17:30:00Z')),'/login','not read as UTC');
 const st=await demoStatus(new Date('2027-01-10T15:59:59Z'));assert.deepEqual([st.ends.date,st.ends.time],['10/01/2027','18:00']);
 await ok(set({endsAt:'2099-01-01T12:00'}),'reopen');
});

test('every change is in the LIVE audit trail with before and after, and in the activity log',async()=>{
 const n=(await query("SELECT count(*)::int n FROM audit_event WHERE entity_type='demo_period'")).rows[0].n;
 await ok(set({endsAt:'2099-02-01T09:30'}),'change');
 const a=(await query("SELECT * FROM audit_event WHERE entity_type='demo_period' ORDER BY created_at DESC LIMIT 1")).rows[0];
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE entity_type='demo_period'")).rows[0].n,n+1);
 assert.equal(a.action,'DEMO_PERIOD_CHANGED');assert.equal(a.entity_id,DEMO_PERIOD_ID);assert.equal(a.acting_role,'Admin');
 assert.equal(a.changes.before.endsAt,'2099-01-01T10:00:00.000Z');assert.equal(a.changes.after.endsAt,'2099-02-01T07:30:00.000Z');
 const l=(await query("SELECT * FROM activity_log WHERE action='demo_period_changed' ORDER BY created_at DESC LIMIT 1")).rows[0];
 assert.match(l.comment,/01\/02\/2099 09:30/);
});

test('ending the demo: new demos refused, an open demo session ends on its next request, sandboxes deleted, the seed kept',async()=>{
 await ok(set({enabled:true,endsAt:'2099-01-01T12:00'}),'open');
 const v=await visitor('10.2.0.2');
 const sb=(await controlPool().query('SELECT database FROM demo_sandbox WHERE ended_at IS NULL ORDER BY created_at DESC LIMIT 1')).rows[0].database;
 assert.ok((await ok(call('demo-period',{s:S.Admin}),'read')).activeSandboxes>=1);
 await ok(set({enabled:false}),'end');
 assert.equal(await dbExists(sb),false,'the sandboxes are deleted when the demo ends');
 assert.equal(await dbExists(demoUrls().seedName),true,'the seed stays, so the demo can be reopened');
 const next=await demoCall('cycles',{s:v});assert.equal(next.status,410);assert.equal(next.body.details.code,'DEMO_ENDED');
 const start=await demoCall('start',{method:'POST',ip:'10.2.0.3'});assert.equal(start.status,410);
 assert.equal((await demoCall('status')).body.active,false);
 // reopened, and "Reset all demo sandboxes"
 await ok(set({enabled:true}),'reopen');
 await visitor('10.2.0.4');await visitor('10.2.0.5');
 const r=await ok(call('demo-period/reset-sandboxes',{method:'POST',data:{},s:S.Admin}),'reset all');
 assert.ok(r.deleted>=2);assert.equal(r.activeSandboxes,0);
 assert.equal((await query("SELECT action FROM audit_event WHERE entity_type='demo_period' ORDER BY created_at DESC LIMIT 1")).rows[0].action,'DEMO_SANDBOXES_RESET');
});
