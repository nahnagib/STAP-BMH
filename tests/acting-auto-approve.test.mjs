// REVIEWS_CCO Part 4 (D-140, 2026-12-04): a plan a person submits in an ACTING role is not approved again by them in
// their own role. Submit (down) of a team they act for, split to its people, records two workflow transitions at once
// — Sent for approval, then Approved by the Senior Manager = the same user — with the audit reason "Auto-approved:
// same person (acting Manager → Senior Manager)". Reviews shows the badge instead of Approve / Send back. Re-opening
// and changing it auto-approves it again with a new approval record. A plan made by ANOTHER person still needs a real
// approval. Reversible with autoApproveActingRoles = false.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query,pool} from '../lib/db.mjs';
import {validateConfig,autoApproveActingOf} from '../lib/cycle/config.mjs';
import {autoReason} from '../lib/cycle/approvals.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

let W,S,N={};
const view=(node,s)=>ok(W.get(node?`split/${node}`:'split',s),'split view');
const rowsFor=(v,bar,bump=0)=>{const rs=v.rows.filter(r=>r.cells[bar.cell]),n=rs.length,a=Math.round(Number(bar.assigned)*100);
 return rs.map((r,i)=>{let c=i===n-1?a-Math.floor(a/n)*(n-1):Math.floor(a/n);if(i===0)c+=bump;if(i===n-1)c-=bump;return {child:r.cells[bar.cell].node,volume:(c/100).toFixed(2)};});};
const save=async(node,s,bump=0)=>{const v=await view(node,s);
 await ok(W.post(`split/${node}/save`,{cells:v.bars.map(b=>({cell:b.cell,version:b.version,rows:rowsFor(v,b,bump)}))},s),'save');return view(node,s);};
const actions=async node=>(await query("SELECT x.action,x.from_status,x.to_status,x.comment,x.actor_user_id FROM approval_action x JOIN approval a ON a.id=x.approval_id WHERE a.cycle_id=$1 AND a.org_node_id=$2 ORDER BY x.created_at,x.id",[W.id,node])).rows;

test.before(async()=>{
 // D-147: the switch is off by default now; these plans (team structure) turn it on
 W=await cycleWorld({config:{autoApproveActingRoles:true}});S=W.S;await completeWorkforce(W);
 N.b2b=await W.director(54);
 N.ibrahim=(await W.org()).find(n=>n.type==='MANAGER'&&n.responsible===34);
 N.muhaned=(await W.org()).find(n=>n.type==='MANAGER'&&n.responsible===53);
 await save(N.b2b.id,S.Mustapha);
 await ok(W.post(`split/${N.b2b.id}/send`,{act:true},S.Mustapha),'Mustapha submits to his team');
 await save(N.ibrahim.id,S.Ibrahim);
 await ok(W.post(`split/${N.ibrahim.id}/send`,{act:true},S.Ibrahim),'Ibrahim acts for his two teams');
 N.teams=(await view(N.ibrahim.id,S.Ibrahim)).roles.filter(r=>r.kind==='ACTING');
});
test.after(()=>pool.end());

test('acting Manager submits the team → Sent for approval then Approved by himself as Senior Manager, two transitions, audited',async()=>{
 const team=N.teams[0];
 await save(team.id,S.Ibrahim);
 const r=await ok(W.post(`split/${team.id}/send`,{},S.Ibrahim),'Submit (down) as acting Manager');
 assert.deepEqual(r.autoApproved.map(x=>[x.id,x.approverType]),[[team.id,'MANAGER']],'auto-approved as Senior Manager');
 assert.equal((await W.table(team.id,null,S.Admin)).scope.status,'APPROVED');
 const a=await actions(team.id);
 assert.deepEqual(a.map(x=>[x.action,x.from_status,x.to_status]),[['SUBMIT',null,'PENDING'],['AUTO_APPROVE','PENDING','APPROVED']],'two explicit transitions');
 assert.equal(a[1].comment,'Auto-approved: same person (acting Manager → Senior Manager)');
 assert.equal(a[0].actor_user_id,a[1].actor_user_id,'the approver is the same user who submitted');
 const scope=(await query("SELECT before->>'status' b,after->>'status' a FROM audit_event WHERE cycle_id=$1 AND entity_id=$2 AND action='SCOPE_STATUS'",[W.id,team.id])).rows.map(x=>x.b+'→'+x.a);
 assert.ok(scope.some(x=>x.endsWith('→SUBMITTED'))&&scope.includes('SUBMITTED→APPROVED'),'scope: Sent for approval → Approved (audited) '+scope);
});

test('Reviews shows "Auto-approved (you, as acting Manager)" instead of Approve / Send back',async()=>{
 const team=N.teams[0],r=await ok(W.get('reviews',S.Ibrahim),'reviews');
 const p=r.plans.find(x=>x.node===team.id);assert.ok(p,'his acted team is on his Reviews');
 assert.deepEqual(p.auto,{role:'TEAM'});assert.equal(p.waiting,false);
 const page=await ok(W.get('reviews/'+team.id,S.Ibrahim),'review page');
 assert.deepEqual(page.auto,{role:'TEAM'});assert.equal(page.canAct,false,'no Approve / Send back');
});

test('re-opened and changed → auto-approved again on Submit, with a new approval record and audit',async()=>{
 const team=N.teams[0];
 await ok(W.post(`scopes/${team.id}/reopen-acting`,{},S.Ibrahim),'re-open');
 assert.equal((await W.table(team.id,null,S.Admin)).scope.status,'IN_PROGRESS');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1 AND action='ACTING_REOPENED'",[W.id])).rows[0].n,1);
 const v=await view(team.id,S.Ibrahim);
 const pcts=['10','10','10','10','10','10','5','5','5','5','10','10'].map(x=>x+'.00'),row=v.rows[0],cell=v.bars[0].cell;   // a seasonality change
 const r=await ok(W.post(`split/${team.id}/send`,{confirm:true,cells:v.bars.map(b=>({cell:b.cell,version:b.version,rows:rowsFor(v,b)})),seasonality:[{cell,child:row.cells[cell].node,pcts}]},S.Ibrahim),'change and Submit again');
 assert.equal(r.autoApproved.length,1);
 const a=await actions(team.id);
 assert.equal(a.filter(x=>x.action==='AUTO_APPROVE').length,2,'a new auto-approval');
 assert.ok(a.some(x=>x.action==='INVALIDATE'),'the first approval was invalidated, not changed');
 assert.equal((await W.table(team.id,null,S.Admin)).scope.status,'APPROVED');
 // another person cannot re-open it
 const no=await W.post(`scopes/${team.id}/reopen-acting`,{},S.Mustapha);assert.equal(no.status,403);
});

test('a plan made by another person still needs a real approval',async()=>{
 await save(N.muhaned.id,S.Muhaned);
 const r=await W.post(`split/${N.muhaned.id}/send`,{act:true},S.Muhaned);
 assert.equal(r.status,200);
 const st=(await W.table(N.muhaned.id,null,S.Admin)).scope.status;
 assert.notEqual(st,'APPROVED','Muhaned\'s own plan is not approved by sending');
 const own=await actions(N.muhaned.id);assert.ok(!own.some(x=>x.action==='AUTO_APPROVE'),'no auto-approval of a plan Mustapha must approve');
});

test('switch: autoApproveActingRoles (default off since D-147, false = approved with the own request, D-103) and the reason text',()=>{
 assert.equal(autoApproveActingOf({}),false);assert.equal(validateConfig({}).autoApproveActingRoles,false);assert.equal(validateConfig({autoApproveActingRoles:true}).autoApproveActingRoles,true);
 assert.equal(validateConfig({autoApproveActingRoles:false}).autoApproveActingRoles,false);
 assert.throws(()=>validateConfig({autoApproveActingRoles:'yes'}));
 assert.equal(autoReason('TEAM','MANAGER'),'Auto-approved: same person (acting Manager → Senior Manager)');
 assert.equal(autoReason('MANAGER','DIRECTOR'),'Auto-approved: same person (acting Senior Manager → Director)');
});
