// D-103 (split-redesign Part 5): "Send it to the team" reaching levels without an owner asks the sender to act for
// them; the sender then works those levels on the same screen (role switcher), sends down to the salespeople, and
// one Submit of their own covers the levels they act for (approved automatically). Acting is shown to reviewers;
// assigning a real Manager later ends the acting period and keeps the work.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,completeWorkforce,ok,call} from './cycle-world.mjs';

let W,S,N={};
const view=(node,s)=>ok(W.get(node?`split/${node}`:'split',s),'split view');
const evenRows=(v,bar)=>{const rs=v.rows.filter(r=>r.cells[bar.cell]),n=rs.length,a=Math.round(Number(bar.assigned)*100);
 return rs.map((r,i)=>({child:r.cells[bar.cell].node,volume:((i===n-1?a-Math.floor(a/n)*(n-1):Math.floor(a/n))/100).toFixed(2)}));};   // D-119: volume
const splitEvenly=async(node,s)=>{const v=await view(node,s);
 await ok(W.post(`split/${node}/save`,{cells:v.bars.map(b=>({cell:b.cell,version:b.version,rows:evenRows(v,b)}))},s),'split evenly');return view(node,s);};

test.before(async()=>{
 W=await cycleWorld();S=W.S;await completeWorkforce(W);
 N.b2b=await W.director(54);N.tk=W.cell('TIKA','B2B');
 N.ibrahim=(await W.org()).find(n=>n.type==='MANAGER'&&n.responsible===34);
 await splitEvenly(N.b2b.id,S.Mustapha);
 await ok(W.post(`split/${N.b2b.id}/send`,{},S.Mustapha),'Mustapha sends');
});

test('Ibrahim sends to two teams without a Manager → asked → acting Manager of both, audited, on his own employee record', async()=>{
 const v=await splitEvenly(N.ibrahim.id,S.Ibrahim);
 assert.equal(v.rows.length,2);assert.ok(v.rows.every(r=>r.type==='TEAM'&&r.ownerless),'two teams without a Manager');
 const r=await W.post(`split/${N.ibrahim.id}/send`,{},S.Ibrahim);
 assert.equal(r.status,409);assert.equal(r.body.details.code,'ACT_FOR_MISSING');assert.equal(r.body.details.nodes.length,2);
 assert.equal((await query('SELECT count(*)::int n FROM acting_assignment WHERE cycle_id=$1',[W.id])).rows[0].n,0,'nothing kept before he agrees');
 const s=await ok(W.post(`split/${N.ibrahim.id}/send`,{act:true},S.Ibrahim),'act and send');
 assert.equal(s.acting.length,2);
 const a=(await query('SELECT employee_key,acting_as FROM acting_assignment WHERE cycle_id=$1 AND ended_at IS NULL',[W.id])).rows;
 assert.deepEqual(a.map(x=>[x.employee_key,x.acting_as]),[[34,'TEAM_LEADER'],[34,'TEAM_LEADER']],'an assignment on his existing employee record');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1 AND action='ACTING_STARTED'",[W.id])).rows[0].n,2);
 assert.equal((await query('SELECT count(*)::int n FROM employee WHERE key=34')).rows[0].n,1,'no new employee');
});

test('the teams appear normally for him: role switcher, editable, breadcrumb shows the acting role; down to the salespeople', async()=>{
 const v=await view(null,S.Ibrahim);
 assert.equal(v.roles.length,3,'his own level and the two teams');
 assert.deepEqual(v.roles.map(r=>r.kind).sort(),['ACTING','ACTING','OWN']);
 for(const role of v.roles.filter(r=>r.kind==='ACTING')){
  const t=await splitEvenly(role.id,S.Ibrahim);
  assert.equal(t.view.editable,true);assert.equal(t.view.mine,true);assert.equal(t.path.at(-1).acting,true,'breadcrumb: acting');
  assert.ok(t.rows.every(r=>r.type==='EMPLOYEE_ASSIGNMENT'),'the team\'s people');
  const s=await ok(W.post(`split/${role.id}/send`,{},S.Ibrahim),'send to the salespeople');assert.equal(s.kind,'FIRST');assert.equal(s.acting.length,0,'no further level is missing');
 }
 // the Director sees him as the acting Manager in Reviews / the Control Tower
 const {loadState}=await import('../lib/cycle/allocation.mjs'),{ownerOf}=await import('../lib/cycle/approvals.mjs');
 const c=(await query('SELECT * FROM planning_cycle WHERE id=$1',[W.id])).rows[0],st=await loadState({query},c);
 const o=ownerOf(st,v.roles.find(r=>r.kind==='ACTING').id);assert.equal(o.employeeKey,34);assert.equal(o.acting,'TEAM');
});

test('one Submit of his own covers the teams he acts for (approved automatically, not step by step)', async()=>{
 const teams=(await view(null,S.Ibrahim)).roles.filter(r=>r.kind==='ACTING');
 const r=await ok(W.submit(N.ibrahim.id,S.Ibrahim),'Ibrahim submits');
 assert.equal(r.status,'SUBMITTED');
 for(const t of teams){
  assert.equal((await W.table(t.id,null,S.Admin)).scope.status,'APPROVED');
  const acts=(await query("SELECT x.action FROM approval_action x JOIN approval a ON a.id=x.approval_id WHERE a.org_node_id=$1 ORDER BY x.created_at",[t.id])).rows.map(x=>x.action);
  assert.deepEqual(acts,['SUBMIT','AUTO_APPROVE']);
 }
});

test('assigning a real Manager later hands the team over: acting ends, the split stays', async()=>{
 const team=await W.team('TK-WST-BB'),before=(await query('SELECT count(*)::int n FROM allocation WHERE cycle_id=$1 AND org_node_id IN (SELECT id FROM org_node WHERE parent_id=$2)',[W.id,team.id])).rows[0].n;
 await ok(call('accounts/roles',{method:'POST',data:{role:'Team Leader',employeeKey:2,scope:{team:'TK-WST-BB'}},s:S.Admin}),'assign a Manager');
 assert.ok((await query("SELECT 1 FROM acting_assignment WHERE org_node_id=$1 AND ended_reason='SLOT_FILLED'",[team.id])).rowCount,'acting ended, audited');
 assert.equal((await query('SELECT count(*)::int n FROM allocation WHERE cycle_id=$1 AND org_node_id IN (SELECT id FROM org_node WHERE parent_id=$2)',[W.id,team.id])).rows[0].n,before,'the work so far is kept');
 const v=await view(null,S.Ibrahim);assert.equal(v.roles.length,2,'one acting role left');
 const row=v.rows.find(r=>Object.values(r.cells).some(x=>x.node===team.id));assert.equal(row.ownerless,false);
});
