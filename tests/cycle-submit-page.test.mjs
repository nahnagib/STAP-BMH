// UX slice 5 (D-90): the Submit page's pre-flight answer (GET scopes/:node/preflight) — the shared submit check with
// where each problem is fixed, the team below, the named reviewer — and the submit response naming who reviews it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok} from './cycle-world.mjs';

let W,S,N={};
const pre=(node,s)=>ok(W.get(`scopes/${node}/preflight`,s),'preflight');
const nameOf=async key=>(await query('SELECT name FROM employee WHERE key=$1',[key])).rows[0].name;

test.before(async()=>{
 W=await cycleWorld();S=W.S;await completeWorkforce(W);
 N.b2c=await W.director(42);N.b2b=await W.director(54);N.samar=await W.team('MJ-BEN-BC-01');
});

test('blocked: the checklist is the shared check, each problem says where to fix it; scope is enforced', async()=>{
 const p=await pre(N.b2c.id,S.Mohamed);
 assert.equal(p.editable,true);assert.equal(p.scope.status,'NOT_STARTED');
 const split=p.blockers.filter(b=>b.code==='NOT_RECONCILED');
 assert.ok(split.length>0,'nothing split yet');
 for(const b of split){assert.equal(b.fix.page,'split');assert.equal(b.fix.scope,N.b2c.id);assert.equal(b.fix.cell,b.cell);assert.ok(b.messages.ar);}
 // the same list Submit refuses with
 const r=await W.submit(N.b2c.id,S.Mohamed);assert.equal(r.status,422);
 assert.deepEqual(r.body.details.problems.map(x=>x.code).sort(),p.blockers.map(x=>x.code).sort());
 assert.ok(p.team.some(x=>x.node===N.samar.id&&x.holder),'Samar\'s team is listed with its leader');
 assert.deepEqual({role:p.reviewer.role,auto:p.reviewer.auto},{role:'Admin',auto:false});
 // another channel's director cannot read it (server-side scope check)
 assert.equal((await W.get(`scopes/${N.b2c.id}/preflight`,S.Mustapha)).status,403);
});

test('happy path: team leader submits → named reviewer; director waits for the team, then submits to the Admin', async()=>{
 await allocateAll(W);await submitLeaderless(W);
 // Director: everything split, but Samar's team has not sent its plan → CHILD_NOT_APPROVED, fixed on their split
 let p=await pre(N.b2c.id,S.Mohamed);
 const wait=p.blockers.find(b=>b.code==='CHILD_NOT_APPROVED'&&b.node===N.samar.id);
 assert.ok(wait,'waits for Samar');assert.deepEqual([wait.fix.page,wait.fix.scope],['split',N.samar.id]);
 assert.ok(!p.blockers.some(b=>b.code==='NOT_RECONCILED'));
 // Samar (Manager rank, Team Leader role): all green, reviewer = the director, by name
 const sp=await pre(N.samar.id,S.Samar);
 assert.deepEqual(sp.blockers,[]);assert.deepEqual(sp.team,[]);
 const mohamed=await nameOf(42);
 assert.deepEqual({role:sp.reviewer.role,name:sp.reviewer.name},{role:'Director',name:mohamed});
 const r=await ok(W.submit(N.samar.id,S.Samar),'Samar submits');
 assert.equal(r.status,'SUBMITTED');assert.equal(r.reviewer.name,mohamed);assert.equal(r.reviewer.role,'Director');
 assert.equal((await pre(N.samar.id,S.Samar)).scope.status,'SUBMITTED');
 // the Director now sees it waiting for their approval → "Review it" opens Reviews
 p=await pre(N.b2c.id,S.Mohamed);
 assert.equal(p.blockers.find(b=>b.node===N.samar.id).fix.page,'reviews');
 await ok(W.post(`scopes/${N.samar.id}/approve`,{},S.Mohamed),'approved');
 p=await pre(N.b2c.id,S.Mohamed);
 assert.deepEqual(p.blockers.map(b=>b.code),[],'all green');
 assert.ok(p.team.every(x=>x.status==='APPROVED'));
 const d=await ok(W.submit(N.b2c.id,S.Mohamed),'Director submits');
 assert.equal(d.status,'SUBMITTED');assert.equal(d.reviewer.role,'Admin');
 p=await pre(N.b2c.id,S.Mohamed);
 assert.equal(p.scope.status,'SUBMITTED');assert.equal(p.editable,false);assert.ok(p.scope.submittedAt);
 assert.equal(p.blockers[0].code,'ALREADY_SUBMITTED');
});
