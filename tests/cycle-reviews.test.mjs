// UX slice 6 (D-91): Reviews, problems first — the list of plans sent to me with a problem count (from the shared
// submit check + far-from-forecast rows), the review page (problems naming the row and the path to it, the
// comparison per company-channel), and Approve / Send back through the workflow engine with the scope version.
// Happy path: the Manager (Team Leader role) submits → the Director sees it with its problem count → sends it back
// with the pre-filled comment → the Manager resubmits → the Director approves.
import test from 'node:test';
import assert from 'node:assert/strict';
import {translate} from '../lib/i18n/messages.mjs';
import {sendBackDraft,reviewState,reviewMarks} from '../lib/ux/flow.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok} from './cycle-world.mjs';

let W,S,N={};
const list=s=>ok(W.get('reviews',s),'review list');
const page=(node,s)=>ok(W.get(`reviews/${node}`,s),'review page');
const say=(k,v)=>translate('en',k,v);

test.before(async()=>{
 W=await cycleWorld();S=W.S;await completeWorkforce(W);
 N.b2c=await W.director(42);N.samar=await W.team('MJ-BEN-BC-01');
 await allocateAll(W);await submitLeaderless(W);
});

test('list: the plans that come to me, not sent yet → no problem count; scope is enforced', async()=>{
 const l=await list(S.Mohamed),p=l.plans.find(x=>x.node===N.samar.id);
 assert.ok(p,'Samar\'s team plan comes to the B2C director');
 assert.equal(p.problems,null);assert.equal(p.waiting,false);assert.ok(['NOT_STARTED','IN_PROGRESS','READY_FOR_SUBMISSION'].includes(p.status),p.status);
 assert.ok(p.holder,'the leader is named');
 assert.ok(!(await list(S.Mustapha)).plans.some(x=>x.node===N.samar.id),'not another channel\'s director');
 assert.deepEqual((await list(S.Samar)).plans,[],'nobody submits to a Team Leader here');
 assert.equal((await W.get(`reviews/${N.samar.id}`,S.Mustapha)).status,403);
 assert.equal(reviewState(await page(N.samar.id,S.Mohamed)).state,'notSent');
});

test('happy path: submit → problems counted → send back with the pre-filled comment → resubmit → approve', async()=>{
 // Samar's split equally across people is far from some forecasts → amber rows, nothing red
 await ok(W.submit(N.samar.id,S.Samar),'Samar submits');
 let p=(await list(S.Mohamed)).plans.find(x=>x.node===N.samar.id);
 assert.equal(p.status,'SUBMITTED');assert.equal(p.waiting,true);assert.equal(typeof p.problems,'number');assert.equal(p.red,0);
 let r=await page(N.samar.id,S.Mohamed);
 assert.ok(r.problems.length>0,'the equal split is far from some forecasts');
 assert.equal(r.canAct,true);assert.equal(r.problems.length,p.problems,'the list count is the page\'s problems');
 for(const x of r.problems){assert.equal(x.code,'FAR_FROM_FORECAST');assert.equal(x.severity,'amber');assert.ok(x.name);assert.ok(Array.isArray(x.path));}
 assert.equal(reviewState(r).state,r.problems.length?'attention':'good');
 // marks: each problem row is marked, the path to it too
 const m=reviewMarks(r.problems);for(const x of r.problems)assert.ok(m[x.node]);
 // comparison: what I gave them = their total (the plan was split exactly), growth and forecast from the engine
 assert.ok(r.comparison.length>0);
 for(const c of r.comparison){assert.equal(c.total,c.given);assert.equal(Number(c.difference),0);assert.ok(c.biggest.length<=3);}
 // Samar cannot decide on her own plan; another director cannot see it
 assert.equal((await page(N.samar.id,S.Samar)).canAct,false);
 assert.equal((await W.post(`scopes/${N.samar.id}/approve`,{},S.Samar)).status,403);
 // a stale page (older scope version) is refused; an empty comment is refused
 assert.equal((await W.post('return',{node:N.samar.id,comment:'x',version:r.scope.version-1},S.Mohamed)).status,409);
 assert.ok([400,422].includes((await W.post('return',{node:N.samar.id,comment:'  ',version:r.scope.version},S.Mohamed)).status));
 // send back with the pre-filled draft (the plan and each problem, one per line)
 const draft=sendBackDraft(r,{say,locale:'en',short:v=>v,pct:v=>v});
 assert.ok(draft.includes(N.samar.name));
 for(const x of r.problems)assert.ok(draft.includes(x.name),'the draft names '+x.name);
 await ok(W.post('return',{node:N.samar.id,comment:draft,version:r.scope.version},S.Mohamed),'sent back');
 r=await page(N.samar.id,S.Mohamed);
 assert.equal(r.scope.status,'RETURNED_FOR_REVISION');assert.equal(reviewState(r).state,'sentBack');assert.equal(r.canAct,false);
 assert.equal(r.sentBack.comment,draft);
 const pf=await ok(W.get(`scopes/${N.samar.id}/preflight`,S.Samar),'preflight');
 assert.equal(pf.sentBack.comment,draft,'Samar sees the comment on her Submit page');
 // resubmit → waiting again → approve with the version shown
 await ok(W.submit(N.samar.id,S.Samar),'Samar resubmits');
 r=await page(N.samar.id,S.Mohamed);assert.equal(r.scope.status,'SUBMITTED');assert.equal(r.canAct,true);
 assert.equal((await W.post(`scopes/${N.samar.id}/approve`,{version:r.scope.version+5},S.Mohamed)).status,409,'stale version refused');
 await ok(W.post(`scopes/${N.samar.id}/approve`,{version:r.scope.version},S.Mohamed),'approved');
 r=await page(N.samar.id,S.Mohamed);
 assert.equal(r.scope.status,'APPROVED');assert.equal(reviewState(r).state,'approved');assert.equal(r.canAct,false);assert.ok(r.approval.decidedBy);
 p=(await list(S.Mohamed)).plans.find(x=>x.node===N.samar.id);assert.equal(p.status,'APPROVED');assert.equal(p.waiting,false);
 // the Submit page's "Review it" link for this team is gone: the team is approved
 assert.ok(!(await ok(W.get(`scopes/${N.b2c.id}/preflight`,S.Mohamed),'pf')).blockers.some(b=>b.node===N.samar.id));
});
