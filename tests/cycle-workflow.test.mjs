// Phase D: approval along the real hierarchy (top-down, D-76: each level submits its own split), the Admin gate, CCO → CFO → CEO, a return with D-14
// invalidation and a new plan version, separation of duties, stale versions, idempotent finalization with rollback.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {D,fixed,sum} from '../lib/engine/decimal.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok,FULL_CHAIN} from './cycle-world.mjs';

let W,S,N={};
const node=async pred=>W.node(pred);
const scope=async id=>(await W.table(id,null,S.Admin)).scope;
const submit=(id,s,extra={})=>W.submit(id,s,extra);
const approve=(id,s,extra={})=>W.post(`scopes/${id}/approve`,extra,s);
const status=async()=>(await W.read()).cycle.status;
test.before(async()=>{
 W=await cycleWorld({chain:FULL_CHAIN});/* D-141: the three-step chain is the configured switch back */S=W.S;await completeWorkforce(W);
 N.b2b=await W.director(54);N.b2c=await W.director(42);
 N.muhaned=await node(n=>n.type==='MANAGER'&&n.responsible===53);N.marwan=await node(n=>n.type==='MANAGER'&&n.responsible===37);N.ibrahim=await node(n=>n.type==='MANAGER'&&n.responsible===34);
 N.samarTeam=await W.team('MJ-BEN-BC-01');N.tlless=await W.team('TK-TRI-BC-01');N.own=await W.team('MJ-BEN-BC-05');
});

test('submission needs a reconciled scope and its owner; a parent waits for the levels below (D-83)', async()=>{
 const r=await submit(N.samarTeam.id,S.Samar);assert.equal(r.status,422);assert.ok(r.body.details.problems.some(p=>p.code==='NO_ASSIGNED_TARGET'||p.code==='MISSING_ALLOCATION'));
 await allocateAll(W);
 assert.equal((await submit(N.samarTeam.id,S.Mohamed)).status,403);                 // not the owner
 const own=await ok(submit(N.tlless.id,S.Mohamed),'TL-less team submitted by the acting director');assert.equal(own.status,'APPROVED');   // approved with it
 const early=await W.table(N.b2c.id,null,S.Mohamed);
 assert.ok(early.submit.blockers.length&&early.submit.blockers.every(b=>b.code==='CHILD_NOT_APPROVED'),'only the levels below stop the director');
 assert.ok(early.submit.blockers.some(b=>b.child.id===N.samarTeam.id),'the director waits for the team of Samar');
});
test('TL → Director: the submitted scope locks; only the next authority approves; not your own submission', async()=>{
 const sc=await scope(N.samarTeam.id);
 await ok(submit(N.samarTeam.id,S.Samar,{version:sc.version}),'samar submits');
 assert.equal((await scope(N.samarTeam.id)).status,'SUBMITTED');
 const cell=W.cell('MAJAAL','B2C'),t=await W.table(N.samarTeam.id,cell,S.Samar);
 assert.equal(t.editable,false);
 assert.equal((await W.post(`scopes/${N.samarTeam.id}/allocations`,{cell,version:t.scope.version,rows:[]},S.Samar)).status,409);
 assert.equal((await approve(N.samarTeam.id,S.Samar)).status,403);
 assert.equal((await approve(N.samarTeam.id,S.Mustapha)).status,403);                // other channel
 assert.equal((await status()),'ORGANIZATIONAL_REVIEW');
 await ok(approve(N.samarTeam.id,S.Mohamed,{comment:'ok'}),'mohamed approves');
 assert.equal((await approve(N.samarTeam.id,S.Mohamed)).status,409);                // no duplicate approval
});
test('Manager → Director with TL-less teams approved automatically (no fictional step); level skipping for B2C', async()=>{
 await submitLeaderless(W);   // each TL-less team by the manager / director acting for it (D-76), before its manager (D-83)
 for(const [m,s] of [[N.muhaned,S.Muhaned],[N.marwan,S.Marwan],[N.ibrahim,S.Ibrahim]])await ok(submit(m.id,s),'manager submits');
 const auto=(await query("SELECT count(*)::int n FROM approval_action x JOIN approval a ON a.id=x.approval_id WHERE a.cycle_id=$1 AND x.action='AUTO_APPROVE'",[W.id])).rows[0].n;
 assert.ok(auto>=5,'every B2B team is TL-less and approved with its own submission');
 assert.equal((await approve(N.muhaned.id,S.Mohamed)).status,403);
 for(const m of [N.muhaned,N.marwan,N.ibrahim])await ok(approve(m.id,S.Mustapha),'mustapha approves');
 // CCO cannot act before the Admin gate
 assert.equal((await W.post('executive/approve',{},S.CCO)).status,409);
 await ok(submit(N.b2b.id,S.Mustapha),'b2b to admin');
 assert.equal(await status(),'ORGANIZATIONAL_REVIEW');
 await ok(submit(N.b2c.id,S.Mohamed),'b2c to admin');   // includes TK-TRI-BC-01 and مبيعات الإدارة (TL-less)
 assert.equal(await status(),'ADMIN_REVIEW');
 assert.equal((await scope(N.tlless.id)).status,'APPROVED');
});
test('Admin gate: reconciliation and completeness, then CCO → CFO → CEO in order only', async()=>{
 const g=await ok(W.get('gate',S.Admin),'gate');assert.equal(g.ok,true,JSON.stringify(g.checks.filter(c=>!c.ok)));
 assert.equal((await W.post('gate',{},S.Mohamed)).status,403);
 await ok(W.post('gate',{comment:'Technical checks passed'},S.Admin),'gate');
 assert.equal(await status(),'PENDING_CCO');
 assert.equal((await W.post('executive/approve',{},S.CFO)).status,409);
 assert.equal((await W.post('executive/approve',{},S.CEO)).status,409);
 await ok(W.post('executive/approve',{comment:'Commercially sound'},S.CCO),'cco');
 assert.equal(await status(),'PENDING_CFO');
 assert.equal((await W.post('executive/approve',{},S.CCO)).status,409);
});
// D-114 (per-segment approval): an executive returns the segment to the Admin, never straight to a scope owner, and no
// new plan version is made (D-117); the Admin then sends it back to the owner who fixes it.
test('CFO returns a segment to the Admin; the Admin sends it back to the owner: affected approvals redone, siblings kept (D-14)', async()=>{
 const mjB2B=W.cell('MAJAAL','B2B');
 assert.equal((await W.post('return',{node:N.muhaned.id},S.CFO)).status,422);        // comment required
 const r=await ok(W.post('return',{node:N.muhaned.id,comment:'Majaal B2B East too aggressive'},S.CFO),'cfo returns');
 assert.equal(r.returnedTo,'Admin');assert.deepEqual(r.segments,[mjB2B]);
 let c=(await W.read()).cycle;assert.equal(c.currentVersion,1,'no new plan version (D-117)');assert.equal(c.status,'ADMIN_REVIEW');
 const segs=(await ok(W.get('segments',S.Admin),'segments')).segments;
 assert.equal(segs.find(s=>s.cell===mjB2B).status,'AT_ADMIN');assert.equal(segs.find(s=>s.cell===mjB2B).returned.comment,'Majaal B2B East too aggressive');
 assert.ok(segs.filter(s=>s.cell!==mjB2B).every(s=>s.status==='PENDING_CFO'),'the other segments keep their approvals');
 const live=(await query("SELECT stage,status FROM approval WHERE cycle_id=$1 AND company_channel_id=$2 AND status IN ('PENDING','APPROVED')",[W.id,mjB2B])).rows;
 assert.deepEqual(live,[{stage:'ADMIN',status:'PENDING'}],'executive approvals never survive a return; it restarts with the Admin');
 assert.equal((await W.post('return',{node:N.muhaned.id,comment:'again'},S.CFO)).status,403,'no longer with the CFO');
 await ok(W.post('return',{node:N.muhaned.id,comment:'Majaal B2B East too aggressive'},S.Admin),'admin sends it back to Muhaned');
 c=(await W.read()).cycle;assert.equal(c.status,'ORGANIZATIONAL_REVIEW');
 assert.equal((await scope(N.muhaned.id)).status,'RETURNED_FOR_REVISION');
 assert.equal((await scope(N.b2b.id)).status,'IN_PROGRESS');                           // D-83 (D-14): the approval above is redone
 assert.equal((await scope(N.marwan.id)).status,'APPROVED');                           // sibling keeps its approval
 assert.equal((await scope(N.b2c.id)).status,'SUBMITTED');                             // other channel untouched (D-113: submitted per segment)
 const inbox=await ok(W.get('approvals',S.Muhaned),'inbox');
 assert.ok(inbox.revisions.some(x=>x.comment==='Majaal B2B East too aggressive'&&x.status==='OPEN'));
});
test('revision, re-approval in order, Admin resubmits, CCO approves the revision, CFO approves', async()=>{
 const cell=W.cell('MAJAAL','B2B'),t=await W.table(N.muhaned.id,cell,S.Muhaned);
 assert.equal(t.editable,true);
 const [a,b]=t.rows.filter(r=>r.hasChildren);
 await W.allocate(N.muhaned.id,cell,[{child:a.id,volume:(Number(a.plan.volume)-10).toFixed(2),justification:'Revised'},{child:b.id,volume:(Number(b.plan.volume)+10).toFixed(2),justification:'Revised'}],S.Muhaned);   // D-119: 10 units (1,000 LYD @ 100)
 // the delegated team whose target changed is re-split by Muhaned before he resubmits
 for(const team of [a,b]){await ok(W.post(`scopes/${team.id}/acting`,{action:'start'},S.Muhaned),'act');const tt=await W.table(team.id,cell,S.Muhaned);await W.allocate(team.id,cell,[{child:tt.rows[0].id,volume:tt.balance.assigned,justification:'Revised'}],S.Muhaned);}
 await submitLeaderless(W);   // the re-split teams are submitted again on their own (D-76)
 await ok(submit(N.muhaned.id,S.Muhaned),'resubmit');
 assert.equal((await scope(N.b2b.id)).status,'IN_PROGRESS','the director plan above waits for the manager again (D-83)');
 await ok(approve(N.muhaned.id,S.Mustapha),'mustapha re-approves');
 assert.equal(await status(),'ORGANIZATIONAL_REVIEW');
 await ok(submit(N.b2b.id,S.Mustapha),'mustapha resubmits the channel plan');
 assert.equal(await status(),'ADMIN_REVIEW','every level approved again: back to the Admin');
 await ok(W.post('gate',{},S.Admin),'admin gate again');
 await ok(W.post('executive/approve',{},S.CCO),'cco approves the revision');
 await ok(W.post('executive/approve',{},S.CFO),'cfo approves');
 assert.equal(await status(),'PENDING_CEO');
});
test('finalization rolls back completely when monthly generation fails', async()=>{
 const hire=(await query("SELECT id,expected_joining_date::text d FROM workforce_member WHERE cycle_id=$1 AND kind='PLANNED'",[W.id])).rows[0];
 await query("UPDATE workforce_member SET expected_joining_date='2027-11-20' WHERE id=$1",[hire.id]);   // no eligible month any more
 const r=await W.post('executive/approve',{},S.CEO);assert.equal(r.status,422);assert.ok(r.body.details.problems.length);
 assert.equal(await status(),'PENDING_CEO');
 assert.equal((await query('SELECT count(*)::int n FROM monthly_target WHERE cycle_id=$1',[W.id])).rows[0].n,0);
 assert.equal((await query("SELECT status FROM approval WHERE cycle_id=$1 AND plan_version=1 AND stage='CEO' AND status IN ('PENDING','APPROVED')",[W.id])).rows[0].status,'PENDING');
 await query('UPDATE workforce_member SET expected_joining_date=$2 WHERE id=$1',[hire.id,hire.d]);
});
test('CEO approval finalizes once: snapshot, lock, monthly targets = approved annual; repeats create nothing', async()=>{
 const f=await ok(W.post('executive/approve',{comment:'Approved',idempotencyKey:'ceo-final-1'},S.CEO),'ceo');
 assert.equal(f.status,'FINALIZED');const monthlyRows=f.finalized.reduce((n,x)=>n+x.monthlyRows,0);assert.ok(monthlyRows>0);assert.equal(f.finalized.length,4,'every segment finalised (D-116)');
 const again=await ok(W.post('executive/approve',{comment:'Approved',idempotencyKey:'ceo-final-1'},S.CEO),'replay');
 assert.equal(again.replayed,true);
 assert.equal((await W.post('executive/approve',{},S.CEO)).status,409);
 const rows=(await query('SELECT workforce_member_id m,month,value::text v FROM monthly_target WHERE cycle_id=$1',[W.id])).rows;
 assert.equal(rows.length,monthlyRows);
 assert.equal(fixed(sum(rows.map(r=>D(r.v))),2),'1300000.00','Σ months = group reference target');
 const alloc=(await query(`SELECT a.value::text v,m.id FROM allocation a JOIN org_node n ON n.id=a.org_node_id JOIN workforce_member m ON m.id=n.workforce_member_id WHERE a.cycle_id=$1 AND a.plan_version=1`,[W.id])).rows;
 for(const a of alloc)assert.equal(fixed(sum(rows.filter(r=>r.m===a.id).map(r=>D(r.v))),2),fixed(D(a.v),2));
 const hire=(await query("SELECT id FROM workforce_member WHERE cycle_id=$1 AND kind='PLANNED'",[W.id])).rows[0].id;
 const hm=rows.filter(r=>r.m===hire).sort((a,b)=>a.month-b.month);
 assert.ok(hm.slice(0,6).every(r=>D(r.v)===0n)&&hm.slice(6).every(r=>D(r.v)>0n),'planned hire: target from 1 Jul (D-01)');
 assert.equal((await query("SELECT count(*)::int n FROM scope_state WHERE cycle_id=$1 AND plan_version=1 AND status<>'LOCKED'",[W.id])).rows[0].n,0);
 assert.equal((await query('SELECT status FROM plan_version WHERE cycle_id=$1 AND version=1',[W.id])).rows[0].status,'FINAL');
});
test('a finalized plan is immutable', async()=>{
 const cell=W.cell('MAJAAL','B2C'),t=await W.table(N.b2c.id,cell,S.Mohamed);
 assert.equal(t.editable,false);
 assert.notEqual((await W.post(`scopes/${N.b2c.id}/allocations`,{cell,version:t.scope.version,rows:[]},S.Mohamed)).status,200);
 assert.equal((await W.post('return',{node:N.muhaned.id,comment:'late'},S.CEO)).status,403);
 await assert.rejects(query("UPDATE allocation SET value=0 WHERE cycle_id=$1",[W.id]),/finalized|permission/);
 await assert.rejects(query("DELETE FROM monthly_target WHERE cycle_id=$1",[W.id]),/append-only|permission/);
});
test('the whole flow is in the audit trail', async()=>{
 const a=new Set((await query('SELECT DISTINCT action FROM audit_event WHERE cycle_id=$1',[W.id])).rows.map(r=>r.action));
 for(const x of ['CYCLE_CREATED','REFERENCE_TARGETS_CHANGED','CYCLE_LAUNCHED','PLANNED_HIRE_ADDED','WORKFORCE_COMPLETED','FORECAST_RECALCULATED','ALLOCATION_SAVED','APPROVAL_SUBMIT','APPROVAL_APPROVE','APPROVAL_AUTO_APPROVE','APPROVAL_INVALIDATE','APPROVAL_RETURN','RETURNED_FOR_REVISION','SEGMENT_STATUS','MONTHLY_TARGETS_GENERATED','CYCLE_FINALIZED'])
  assert.ok(a.has(x),x);
});
