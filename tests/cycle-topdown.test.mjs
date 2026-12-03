// D-75 (one hard rule: Value; rounding leftover put on the largest row; everything else a flag), D-76 (top-down: a
// scope submits its own split without waiting for the levels below; a level worked while acting is submitted on its
// own) and D-77 (the Admin adds, replaces, moves and removes any role; open cycles follow; audited).
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {D,fixed} from '../lib/engine/decimal.mjs';
import {absorbLeftover,balance} from '../lib/engine/reconcile.mjs';
import {cycleWorld,completeWorkforce,allocateAll,ok,call} from './cycle-world.mjs';

test('engine: a leftover up to the limit goes to the largest row; above the limit nothing moves', ()=>{
 const h=absorbLeftover(D('0.14'),[D('10'),D('30'),null,D('20')],'1');assert.equal(h.index,1);assert.equal(fixed(h.amount,2),'0.14');
 assert.equal(absorbLeftover(D('-0.5'),[D('10'),D('30')],'1').index,1,'an over-allocation by rounding is taken from the largest row');
 assert.equal(absorbLeftover(D('1.01'),[D('10')],'1'),null);assert.equal(absorbLeftover(D('0'),[D('10')],'1'),null);
 assert.equal(absorbLeftover(D('0.1'),[null,null],'1'),null,'no row to put it on');
});
test('engine (D-119): with basis VOLUME the volume is the only rule; the value gap from the price mix is information', ()=>{
 const b=balance({assigned:{value:D('49784765.5'),volume:D('254380.44')},basis:'VOLUME',volumeTolerance:'0',
  children:[{value:D('20000000'),volume:D('100000'),unit:'UNIT'},{value:D('29600000'),volume:D('154380.44'),unit:'UNIT'}]});
 assert.equal(b.ok,true);assert.equal(b.status,'FULLY_ALLOCATED');assert.equal(fixed(b.remaining,2),'0.00');
 assert.equal(fixed(b.worth.distributed,2),'49600000.00');assert.equal(fixed(b.worth.gap,2),'-184765.50');assert.equal(fixed(b.worth.gapPct,2),'-0.37');
 const short=balance({assigned:{value:D('100'),volume:D('10')},basis:'VOLUME',volumeTolerance:'0.01',children:[{value:D('100'),volume:D('9.5'),unit:'UNIT'}]});
 assert.equal(short.ok,false,'the same value with less volume is short');assert.equal(fixed(short.remaining,2),'0.50');
 const near=balance({assigned:{value:D('100'),volume:D('10')},basis:'VOLUME',volumeTolerance:'0.01',children:[{value:D('99'),volume:D('9.99'),unit:'UNIT'}]});
 assert.equal(near.ok,true,'within the volume tolerance (units)');
});
test('engine: with basis VALUE (reference matrix, older callers) value is the only rule; a volume that does not reconcile is a flag', ()=>{
 const b=balance({assigned:{value:D('100'),volume:D('2')},children:[{value:D('100'),volume:D('3'),unit:'UNIT'}],tolerance:'0.01',volumeTolerance:'0'});
 assert.equal(b.ok,true);assert.equal(b.status,'FULLY_ALLOCATED');assert.equal(b.volumeFlag,true);
});

let W,S;
test.before(async()=>{W=await cycleWorld();S=W.S;await completeWorkforce(W);});

test('a rounding leftover of 0.14 unit is put on the largest row on save, said in the response and audited (D-75, D-119)', async()=>{
 const dir=await W.director(42),cell=W.cell('MAJAAL','B2C'),t=await W.table(dir.id,cell,S.Mohamed);
 const teams=t.rows.filter(r=>r.isScope);assert.equal(teams.length,2);
 const r=await W.allocate(dir.id,cell,[{child:teams[0].id,volume:'4000'},{child:teams[1].id,volume:'1999.86'}],S.Mohamed);
 assert.equal(r.absorbed.child,teams[0].id);assert.equal(r.absorbed.amount,'0.140000');assert.equal(r.balance.remaining,'0.000000');
 const after=await W.table(dir.id,cell,S.Mohamed),p=after.rows.find(x=>x.id===teams[0].id).plan;
 assert.equal(p.volume,'4000.140000');assert.equal(p.value,'200007.000000','its value follows: volume × ASP 50');
 assert.ok(!after.submit.blockers.some(b=>b.code==='NOT_RECONCILED'&&b.cell===cell),'nothing left to split, nothing blocks');
 const audit=(await query("SELECT after FROM audit_event WHERE cycle_id=$1 AND action='ALLOCATION_SAVED' ORDER BY created_at DESC LIMIT 1",[W.id])).rows[0].after;
 assert.ok(audit.some(x=>x.child===teams[0].id&&x.absorbed==='0.140000'));
});
test('a difference above 1 unit blocks; a child without a plan is a flag only (D-75, D-119)', async()=>{
 const dir=await W.director(42),cell=W.cell('TIKA','B2C'),t=await W.table(dir.id,cell,S.Mohamed),team=t.rows.find(r=>r.isScope);
 await W.allocate(dir.id,cell,[{child:team.id,volume:'2498'}],S.Mohamed);
 let b=(await W.table(dir.id,cell,S.Mohamed)).submit;
 assert.deepEqual(b.blockers.filter(x=>x.cell===cell).map(x=>[x.code,x.direction,x.amount]),[['NOT_RECONCILED','UNDER','2.000000']]);
 await W.allocate(dir.id,cell,[{child:team.id,volume:'2500'}],S.Mohamed);
 b=(await W.table(dir.id,cell,S.Mohamed)).submit;
 assert.ok(b.blockers.every(x=>x.code==='CHILD_NOT_APPROVED'),'volume matches in every cell: only the levels below (D-83) stop Submit');
 assert.ok(b.flags.some(f=>f.code==='NO_LEADER'),'a team without a leader is a flag');
 assert.ok(b.blockers.every(x=>!['MISSING_ALLOCATION','SUBMITTED_WITH_PARENT','NOT_RECONCILED'].includes(x.code)));
});
test('top-down then bottom-up (D-76, D-83): the Director splits first, the teams split and are approved, then the Director submits', async()=>{
 const dir=await W.director(42),cell=W.cell('TIKA','B2C');
 let t=await W.table(dir.id,cell,S.Mohamed);
 assert.equal(t.steps.own.done,false);assert.ok(t.steps.below.total>=3);assert.equal(t.steps.below.done,0);
 const early=await W.submit(dir.id,S.Mohamed);assert.equal(early.status,422,'the Director cannot submit before the teams');
 assert.ok(early.body.details.problems.every(p=>p.code==='CHILD_NOT_APPROVED'));
 // a team without a Team Leader: the Director acts for it, splits it and submits it on its own (approved with it)
 const tri=await W.team('TK-TRI-BC-01');
 let tt=await W.table(tri.id,cell,S.Mohamed);assert.deepEqual(tt.submit.blockers.map(x=>x.code),['ACT_AS_FIRST']);
 await ok(W.post(`scopes/${tri.id}/acting`,{action:'start'},S.Mohamed),'act');
 tt=await W.table(tri.id,cell,S.Mohamed);assert.equal(tt.editable,true);
 await W.allocate(tri.id,cell,tt.rows.map((r,i)=>({child:r.id,volume:i===0?'2500':null})),S.Mohamed);
 const sub=await ok(W.submit(tri.id,S.Mohamed),'team submitted by the acting Director');
 assert.equal(sub.status,'APPROVED');
 const auto=(await query("SELECT x.action FROM approval_action x JOIN approval a ON a.id=x.approval_id WHERE a.cycle_id=$1 AND a.org_node_id=$2 ORDER BY x.created_at",[W.id,tri.id])).rows.map(r=>r.action);
 assert.deepEqual(auto,['SUBMIT','AUTO_APPROVE']);
 // a team with its own Team Leader submits to the Director, who approves it
 const ben=await W.team('MJ-BEN-BC-01'),mc=W.cell('MAJAAL','B2C');
 let bt=await W.table(ben.id,mc,S.Samar);assert.equal(bt.editable,true);
 const share=bt.balance.assigned;
 await W.allocate(ben.id,mc,bt.rows.map((r,i)=>({child:r.id,volume:i===0?share:'0'})),S.Samar);
 await ok(W.submit(ben.id,S.Samar),'Samar submits');
 await ok(W.post(`scopes/${ben.id}/approve`,{},S.Mohamed),'the Director approves');
 // the last team (the Director's own quota, no Team Leader)
 const own=await W.team('MJ-BEN-BC-05');
 await allocateAll(W,{only:[own.id]});await ok(W.submit(own.id,S.Mohamed),'own team');
 t=await W.table(dir.id,cell,S.Mohamed);assert.deepEqual(t.submit.blockers,[],'every team approved: nothing blocks');
 await ok(W.submit(dir.id,S.Mohamed),'the Director submits');
 t=await W.table(dir.id,cell,S.Mohamed);assert.equal(t.scope.status,'SUBMITTED');assert.equal(t.steps.below.done,t.steps.below.total);
 // returning a team sends the approval above back too (D-83, D-14)
 await ok(W.post('return',{node:ben.id,comment:'check the split'},S.Mohamed),'return');
 t=await W.table(dir.id,cell,S.Mohamed);assert.equal(t.scope.status,'IN_PROGRESS');
 assert.equal((await W.read()).cycle.status,'ORGANIZATIONAL_REVIEW','not everything is approved yet: no Admin review');
});

// ------------------------------------------------------------------ D-77 accounts
const acc=(path,data,s=S.Admin)=>call('accounts/'+path,{method:'POST',data,s});
test('only the Admin manages accounts; a held scope is taken with Replace, not Add', async()=>{
 assert.equal((await acc('roles',{role:'Team Leader',employeeKey:7,scope:{team:'MJ-BEN-BC-01'}},S.Mohamed)).status,403);
 const r=await acc('roles',{role:'Director',employeeKey:7,scope:{segment:'B2C'}});assert.equal(r.status,409);assert.match(r.body.error,/Replace/);
 const o=await ok(call('accounts/options',{s:S.Admin}),'options');assert.ok(o.teams.length&&o.segments.length&&o.people.length&&o.holders.some(h=>h.role==='Team Leader'));
});
test('replace a Team Leader with a new person: the new owner takes over the team in the open cycle; the old account is deactivated, nothing deleted', async()=>{
 const before=(await query("SELECT count(*)::int n FROM team_leader WHERE team_key='MJ-BEN-BC-01'")).rows[0].n;
 const r=await ok(acc('replace',{role:'Team Leader',from:63,newPerson:{name:'Nadia Replacement'}}),'replace');
 assert.ok(r.cycles.length>=1);assert.equal(r.accountDeactivated,true);
 const key=r.employeeKey,ben=await W.team('MJ-BEN-BC-01');
 assert.equal((await query('SELECT responsible_employee_key k FROM org_node WHERE id=$1',[ben.id])).rows[0].k,key);
 assert.equal((await query("SELECT owner_employee_key k FROM scope_state WHERE org_node_id=$1",[ben.id])).rows[0].k,key,'the plan in progress moves with the scope');
 const rows=(await query("SELECT employee_key,valid_from::text f,valid_to::text t FROM team_leader WHERE team_key='MJ-BEN-BC-01' ORDER BY valid_from,id")).rows;
 assert.equal(rows.length,before+1,'history kept, one new row');assert.equal(rows.at(-1).employee_key,key);assert.ok(rows.filter(x=>x.employee_key===63).every(x=>x.t<'2099-12-31'));
 const samar=(await query("SELECT u.active,r.active ra FROM role_assignment r JOIN app_user u ON u.id=r.user_id WHERE r.employee_key=63 AND r.role='Team Leader'")).rows;
 assert.ok(samar.length&&samar.every(x=>!x.ra&&!x.active));
 const audit=(await query("SELECT action FROM audit_event WHERE action IN ('PERSON_REPLACED','RESPONSIBLE_CHANGED') AND created_at>now()-interval '1 minute'")).rows.map(x=>x.action);
 assert.ok(audit.includes('PERSON_REPLACED')&&audit.includes('RESPONSIBLE_CHANGED'));
 assert.ok((await query("SELECT 1 FROM activity_log WHERE action='account_replaced'")).rowCount);
});
test('add a Team Leader for a team without one ends the acting period; change scope and remove role leave the scope vacant', async()=>{
 const tri=await W.team('TK-TRI-BC-01');
 await ok(acc('roles',{role:'Team Leader',employeeKey:7,scope:{team:'TK-TRI-BC-01'}}),'add TL');
 assert.equal((await query('SELECT responsible_employee_key k FROM org_node WHERE id=$1',[tri.id])).rows[0].k,7);
 assert.ok((await query("SELECT 1 FROM acting_assignment WHERE org_node_id=$1 AND ended_reason='SLOT_FILLED'",[tri.id])).rowCount,'a filled slot ends acting');
 await ok(acc('scope',{role:'Team Leader',employeeKey:7,scope:{team:'MJ-BEN-BC-05'}}),'move to another team');
 const b5=await W.team('MJ-BEN-BC-05');
 assert.equal((await query('SELECT responsible_employee_key k FROM org_node WHERE id=$1',[tri.id])).rows[0].k,null);
 assert.equal((await query('SELECT responsible_employee_key k FROM org_node WHERE id=$1',[b5.id])).rows[0].k,7);
 await ok(acc('remove-role',{role:'Team Leader',employeeKey:7}),'remove role');
 assert.equal((await query('SELECT responsible_employee_key k FROM org_node WHERE id=$1',[b5.id])).rows[0].k,null);
 assert.equal((await query("SELECT count(*)::int n FROM role_assignment WHERE employee_key=7 AND role='Team Leader' AND active")).rows[0].n,0);
});
