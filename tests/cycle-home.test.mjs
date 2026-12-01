// UX redesign slice 2 (D-85): Home — waiting screen before the target is published (and the "published" email at
// launch), the people we wait on with "Send reminder" (scope, cooldown, audit, outbox), plans to review, and what was
// sent back with the comment in full.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,completeWorkforce,allocateAll,ok} from './cycle-world.mjs';

let W,S,N={};
const home=s=>ok(W.get('home',s),'home');
const outbox=async(template,emp)=>(await query(`SELECT count(*)::int n FROM notification_outbox o JOIN role_assignment r ON r.user_id=o.recipient_user_id AND r.employee_key=$2 AND r.active
 JOIN audit_event e ON e.id=o.event_id WHERE o.template=$1 AND e.cycle_id=$3`,[template,emp,W.id])).rows[0].n;

test.before(async()=>{W=await cycleWorld({launch:false});S=W.S;});

test('before launch: Home is the waiting screen; at launch everyone who waited is notified', async()=>{
 const h=await home(S.Mohamed);
 assert.equal(h.field,true);assert.equal(h.published,false);assert.equal(h.mine,undefined,'nothing else is sent');
 assert.equal((await home(S.Admin)).field,false);
 await W.setReferences();
 await ok(W.post('accept-provisional',{version:await W.version(),comment:'December data arrives after the cutoff'},S.Admin),'accept');
 const r=await ok(W.post('launch',{version:await W.version()},S.Admin),'launch');
 assert.ok(r.notified>=3,'directors, managers and team leaders with a login');
 for(const emp of [42,54,63])assert.equal(await outbox('target-published',emp),1,'notified once: '+emp);
 N.b2c=await W.director(42);N.samar=await W.team('MJ-BEN-BC-01');
});

test('during team planning: my own plan is listed, nobody is waited on yet, reminders are refused', async()=>{
 const h=await home(S.Mohamed);
 assert.equal(h.published,true);assert.deepEqual(h.mine.map(m=>[m.node,m.status]),[[N.b2c.id,'NOT_STARTED']]);
 assert.equal(h.mine[0].reviewer.role,'Admin');
 assert.deepEqual(h.waiting,[]);assert.deepEqual(h.returned,[]);
 assert.equal((await W.post('remind',{node:N.samar.id},S.Mohamed)).status,409);
 // D-87: the director's target figures per company-channel (the published references) and their total
 assert.deepEqual(h.targets.map(x=>[x.company,x.channel,x.value]).sort(),[['MAJAAL','B2C','300000.000000'],['TIKA','B2C','100000.000000']]);
 assert.equal(h.targetTotal,'400000.000000');
 // a team leader has no figure yet and waits for the named director
 const s=await home(S.Samar);
 assert.ok(s.targets.length&&s.targets.every(x=>x.value===null));assert.equal(s.targetTotal,null);
 assert.equal(s.upstream.role,'Director');assert.ok(s.upstream.name);
});

test('while splitting: the director waits on the team leader and can remind her once per cooldown', async()=>{
 await completeWorkforce(W);
 let h=await home(S.Mohamed);
 const w=h.waiting.find(x=>x.node===N.samar.id);
 assert.ok(w,'Samar\'s team is waited on');assert.equal(w.canRemind,true);assert.equal(w.lastReminder,null);assert.ok(w.owner);assert.ok(w.since);
 assert.equal(h.reminderCooldownHours,24);
 assert.ok((await home(S.Mustapha)).waiting.length>=2,'the B2B director waits on his managers');
 // scope: not someone else's people, not a team leader with nobody below
 assert.equal((await W.post('remind',{node:N.samar.id},S.Mustapha)).status,403);
 assert.equal((await W.post('remind',{node:N.samar.id},S.Samar)).status,403);
 await ok(W.post('remind',{node:N.samar.id},S.Mohamed),'remind');
 assert.equal(await outbox('cycle-reminder',63),1,'queued for Samar');
 const again=await W.post('remind',{node:N.samar.id},S.Mohamed);
 assert.equal(again.status,409);assert.equal(again.body.details.code,'REMINDER_COOLDOWN');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1 AND action='REMINDER_SENT' AND entity_id=$2",[W.id,N.samar.id])).rows[0].n,1,'audited once');
 h=await home(S.Mohamed);assert.ok(h.waiting.find(x=>x.node===N.samar.id).lastReminder);
});

test('a submitted plan moves from "waiting on" to "to review"; a send-back shows the comment in full', async()=>{
 await allocateAll(W,{only:[N.b2c.id,N.samar.id]});
 await ok(W.submit(N.samar.id,S.Samar),'Samar submits');
 let h=await home(S.Mohamed);
 assert.ok(!h.waiting.some(x=>x.node===N.samar.id));assert.deepEqual(h.toReview.map(x=>x.node),[N.samar.id]);
 assert.equal((await W.post('remind',{node:N.samar.id},S.Mohamed)).status,409,'already sent');
 const s=await home(S.Samar);assert.equal(s.mine[0].status,'SUBMITTED');assert.ok(s.mine[0].reviewer.name,'the reviewer is named');
 const comment='Mohammad\'s target is too low for March.\nPlease move 5,000 from Samar.';
 await ok(W.post('return',{node:N.samar.id,comment},S.Mohamed),'returned');
 h=await home(S.Samar);
 assert.equal(h.returned.length,1);assert.equal(h.returned[0].comment,comment,'the full comment');assert.equal(h.returned[0].byRole,'Director');assert.ok(h.returned[0].by);
 assert.equal(h.mine[0].status,'RETURNED_FOR_REVISION');
 assert.equal((await home(S.Mohamed)).waiting.find(x=>x.node===N.samar.id).status,'RETURNED_FOR_REVISION','waited on again');
});
