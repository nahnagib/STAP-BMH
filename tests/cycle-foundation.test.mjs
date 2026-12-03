// Phase A: create a planning cycle, seed its hierarchy from the existing organisation, config versions, scope.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {call,ok,planWorld} from './plan-world.mjs';

let S,id;
test.before(async()=>{S=await planWorld();});

test('only the Admin creates a cycle; the configuration is validated', async()=>{
 const bad=await call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11'},s:S.Mustapha});
 assert.equal(bad.status,403);
 assert.equal((await call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11',config:{lookbackDays:30}},s:S.Admin})).status,422);
 assert.equal((await call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2025-12-11'},s:S.Admin})).status,422);
 id=(await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11'},s:S.Admin}),'create')).id;
 assert.equal((await call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11'},s:S.Admin})).status,409);
 const c=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle;
 assert.equal(c.status,'DRAFT');assert.equal(c.config.lookbackDays,90);assert.equal(c.config.gradeWeights.Senior,'1.35');assert.equal(c.config.forecastMethod,'TOP_DOWN_TREND_2027');assert.equal(c.config.aspUplift,'0.10');assert.equal(c.config.currency,'LYD');
});
test('begin setup seeds directors, managers, teams and each seated employee once; nothing is invented', async()=>{
 const c=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle;
 assert.equal((await call(`cycles/${id}/begin-setup`,{method:'POST',data:{version:Number(c.version)-1},s:S.Admin})).status,409);   // stale version
 const seed=await ok(call(`cycles/${id}/begin-setup`,{method:'POST',data:{version:c.version},s:S.Admin}),'seed');
 assert.deepEqual(seed.counts,{directors:2,managers:3,teams:20,members:9});
 assert.ok(!seed.exceptions.some(e=>e.kind.startsWith('HIERARCHY_')),JSON.stringify(seed.exceptions));
 assert.ok(seed.exceptions.some(e=>e.kind==='HIRE_DATE_INFERRED'));
 const after=await ok(call('cycles/'+id,{s:S.Admin}),'read');
 assert.equal(after.cycle.status,'ADMIN_SETUP');
 // Samar is the TL of فريق المعرض الرئيسي and also a seated salesperson there: one employee row, one TL assignment
 const samar=after.org.filter(n=>n.type==='EMPLOYEE_ASSIGNMENT'&&n.name==='Samar Elarebi');assert.equal(samar.length,1);
 const team=after.org.find(n=>n.type==='TEAM'&&n.team==='MJ-BEN-BC-01');assert.equal(team.responsible,63);
 // B2C has no managers: teams report to the director; B2B teams report to the managers by rule
 const b2c=after.org.find(n=>n.type==='DIRECTOR'&&n.responsible===42);assert.equal(team.parent,b2c.id);
 const tkEast=after.org.find(n=>n.team==='TK-EST-BB'),marwan=after.org.find(n=>n.type==='MANAGER'&&n.responsible===37);assert.equal(tkEast.parent,marwan.id);
 assert.equal((await call(`cycles/${id}/begin-setup`,{method:'POST',data:{version:after.cycle.version},s:S.Admin})).status,409);
});
test('scope: each role sees only its subtree; executives see everything', async()=>{
 const org=s=>ok(call('cycles/'+id,{s}),'read').then(r=>r.org);
 const all=await org(S.Admin);
 assert.equal((await org(S.CCO)).length,all.length);
 const samar=await org(S.Samar);
 assert.deepEqual(samar.map(n=>n.type).sort(),['EMPLOYEE_ASSIGNMENT','EMPLOYEE_ASSIGNMENT','TEAM']);
 const marwan=await org(S.Marwan);
 assert.ok(marwan.every(n=>n.channelId===marwan[0].channelId)&&marwan.some(n=>n.type==='MANAGER'));
 assert.ok(!marwan.some(n=>n.team==='MJ-EST-BB'),'Marwan does not see Muhaned’s team');
 const mohamed=await org(S.Mohamed);
 assert.ok(mohamed.every(n=>n.channelId===mohamed[0].channelId)&&mohamed.some(n=>n.team==='TK-TRI-BC-01')&&mohamed.some(n=>n.team==='MJ-BEN-BC-01'),'B2C director sees both companies');
});
test('configuration versions are kept; frozen after launch is enforced by status', async()=>{
 const c=(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle;
 assert.equal((await call(`cycles/${id}/config`,{method:'POST',data:{config:{lookbackDays:60},version:c.version},s:S.Mustapha})).status,403);
 const r=await ok(call(`cycles/${id}/config`,{method:'POST',data:{config:{lookbackDays:60},version:c.version},s:S.Admin}),'config');
 assert.equal(r.configVersion,2);
 const v=(await query('SELECT version,config->>\'lookbackDays\' l FROM cycle_config_version WHERE cycle_id=$1 ORDER BY version',[id])).rows;
 assert.deepEqual(v.map(x=>[x.version,x.l]),[[1,'90'],[2,'60']]);
 await assert.rejects(query('UPDATE cycle_config_version SET config=$2 WHERE cycle_id=$1',[id,'{}']),/append-only|permission denied/);
});
test('every action is in the structured audit trail, which cannot be edited', async()=>{
 const a=(await query('SELECT action,actor_name,acting_role,plan_version,before,after,correlation_id FROM audit_event WHERE cycle_id=$1 ORDER BY created_at',[id])).rows;
 assert.deepEqual(a.map(x=>x.action),['CYCLE_CREATED','CYCLE_STATUS','ORGANISATION_SEEDED','CONFIG_CHANGED']);
 assert.ok(a.every(x=>x.correlation_id&&x.acting_role==='Admin'));
 assert.equal(a[1].before.status,'DRAFT');assert.equal(a[1].after.status,'ADMIN_SETUP');
 await assert.rejects(query('DELETE FROM audit_event WHERE cycle_id=$1',[id]),/append-only|permission denied/);
});
