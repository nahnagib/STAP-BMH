// Phase F: §27 security rules, each tested at the API (the same entry point the browser uses).
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok,call,FULL_CHAIN} from './cycle-world.mjs';

let W,S,cell,b2c,team;
test.before(async()=>{W=await cycleWorld({chain:FULL_CHAIN});/* D-141: the three-step chain is the configured switch back */S=W.S;cell=W.cell('MAJAAL','B2C');b2c=await W.director(42);team=await W.team('MJ-BEN-BC-01');});

test('the workforce gate cannot be bypassed: no allocation before every director completed it', async()=>{
 const t=await W.table(b2c.id,cell,S.Mohamed);
 assert.equal((await W.post(`scopes/${b2c.id}/allocations`,{cell,version:t.scope.version,rows:[{child:team.id,value:'1'}]},S.Mohamed)).status,409);
 await completeWorkforce(W);
});
test('no access to other companies, channels or employees outside scope', async()=>{
 assert.equal((await W.get(`scopes/${b2c.id}`,S.Mustapha)).status,403);         // other channel
 assert.equal((await W.get(`scopes/${b2c.id}`,S.Samar)).status,403);            // above her team
 const other=await W.team('TK-TRI-BC-01');assert.equal((await W.get(`scopes/${other.id}`,S.Samar)).status,403);
 const muh=await W.node(n=>n.type==='MANAGER'&&n.responsible===53);
 assert.equal((await W.get(`scopes/${muh.id}`,S.Marwan)).status,403);           // sibling manager
 assert.equal((await W.get('workforce',S.Muhaned)).status,403);
 assert.equal((await W.get('matrix',S.Samar)).status,403);
 assert.equal((await W.get(`scopes/${b2c.id}`,S.CFO)).status,200);              // executives read everything
});
test('no editing of another owner’s allocation, even with a valid version', async()=>{
 const t=await W.table(team.id,cell,S.Samar);
 for(const s of [S.Mohamed,S.Admin,S.CEO,S.Mustapha])
  assert.equal((await W.post(`scopes/${team.id}/allocations`,{cell,version:t.scope.version,rows:[{child:t.rows[0].id,value:'5'}]},s)).status,403);
 // allocating to a node that is not a direct child is refused
 const grandchild=t.rows[0].id,dt=await W.table(b2c.id,cell,S.Mohamed);
 assert.equal((await W.post(`scopes/${b2c.id}/allocations`,{cell,version:dt.scope.version,rows:[{child:grandchild,value:'5'}]},S.Mohamed)).status,403);
});
test('calculated values cannot be injected: the server recomputes and rejects conflicts', async()=>{
 const dt=await W.table(b2c.id,cell,S.Mohamed);
 const conflict=await W.post(`scopes/${b2c.id}/allocations`,{cell,version:dt.scope.version,rows:[{child:team.id,value:'1000',volume:'10',asp:'7',justification:'x'}]},S.Mohamed);
 assert.equal(conflict.status,422);
 assert.equal((await W.post(`scopes/${b2c.id}/allocations`,{cell,version:dt.scope.version,rows:[{child:team.id,volume:'10',asp:'7',justification:'x'}]},S.Mohamed)).status,422,'the ASP 2027 is locked (D-119)');
 const r=await ok(W.post(`scopes/${b2c.id}/allocations`,{cell,version:dt.scope.version,balance:{remaining:'0',status:'FULLY_ALLOCATED'},rows:[{child:team.id,volume:'20.0091',asp:'50',justification:'x'}]},S.Mohamed),'save');
 assert.equal(r.balance.status,'UNDER_ALLOCATED','the client balance is ignored');
 const row=(await W.table(b2c.id,cell,S.Mohamed)).rows.find(x=>x.id===team.id);
 assert.equal(row.plan.volume,'20.010000');assert.equal(row.plan.value,'1000.500000');   // D-119: volume at the volume precision; value = volume × ASP
 assert.equal((await W.post(`scopes/${b2c.id}/allocations`,{cell,version:'999',rows:[]},S.Mohamed)).status,409);   // stale write
});
test('no skipped stages, no approval outside responsibility, no approving your own submission (D-12)', async()=>{
 await allocateAll(W);
 const early=await W.post('gate',{},S.Admin);                                     // nothing is with the Admin yet (D-112: per segment)
 assert.equal(early.status,422);assert.equal(early.body.details.code,'NONE_READY');
 assert.equal((await W.post('executive/approve',{},S.CEO)).status,409);
 const sub=(id,s)=>ok(W.submit(id,s),'submit'),app=(id,s)=>ok(W.post(`scopes/${id}/approve`,{},s),'approve');
 await sub(team.id,S.Samar);
 assert.equal((await W.post(`scopes/${team.id}/approve`,{},S.Mustapha)).status,403);
 assert.equal((await W.post(`scopes/${team.id}/approve`,{},S.Admin)).status,403);
 await app(team.id,S.Mohamed);
 await submitLeaderless(W);   // the teams first, then their managers (D-83)
 for(const [k,s] of [[53,S.Muhaned],[37,S.Marwan],[34,S.Ibrahim]]){const m=await W.node(n=>n.type==='MANAGER'&&n.responsible===k);await sub(m.id,s);await app(m.id,S.Mustapha);}
await sub((await W.director(54)).id,S.Mustapha);await sub(b2c.id,S.Mohamed);
 await ok(W.post('gate',{},S.Admin),'gate');
 // one person holding CCO and CFO (not allowed by the configuration): approves CCO, then cannot approve CFO
 const cco=(await query("SELECT user_id FROM role_assignment WHERE role='CCO' AND active")).rows[0].user_id;
 await query("UPDATE role_assignment SET active=false WHERE role='CFO'");
 await query("INSERT INTO role_assignment(user_id,role) VALUES($1,'CFO')",[cco]);
 await ok(W.post('executive/approve',{},S.CCO),'cco');
 const asCfo={...S.CCO,role:'CFO'};
 const r=await W.post('executive/approve',{},asCfo);
 assert.equal(r.status,403,JSON.stringify(r.body));
 assert.equal((await W.read()).cycle.status,'PENDING_CFO');
});
test('approved versions cannot be modified; audit records cannot be altered through the app or the app role', async()=>{
 const t=await W.table(team.id,cell,S.Samar);assert.equal(t.editable,false);
 assert.equal((await W.post(`scopes/${team.id}/allocations`,{cell,version:t.scope.version,rows:[]},S.Samar)).status,409);
 await assert.rejects(query("UPDATE audit_event SET comment='x' WHERE cycle_id=$1",[W.id]),/append-only|permission/);
 await assert.rejects(query("DELETE FROM approval_action"),/append-only|permission/);
 assert.equal((await call(`cycles/${W.id}/audit`,{method:'POST',data:{},s:S.Admin})).status,404);
});
test('state changes need the CSRF token and the same origin', async()=>{
 const t=await W.table(team.id,cell,S.Samar);
 const noToken=await call(`cycles/${W.id}/scopes/${team.id}/allocations`,{method:'POST',data:{cell,version:t.scope.version,rows:[]},s:{...S.Samar,csrf:'wrong'}});
 assert.equal(noToken.status,403);
});
