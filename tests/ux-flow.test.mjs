// UX redesign slice 1 (D-84): role menus, the work-flow stepper in every key state, number formatting, and the
// cycle summary fields the menu needs. Pure functions (no browser); one API check of the summary.
import test from 'node:test';
import assert from 'node:assert/strict';
import {menuFor,activeItem,stepperFor,currentStep} from '../lib/ux/flow.mjs';
import {lydPlain,lydShort} from '../lib/format.mjs';
import {translate,MESSAGES} from '../lib/i18n/messages.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

const ids=m=>m.map(x=>x.id);
const states=s=>s.map(x=>x.key+':'+x.state);

test('menus follow the spec table, at most 5 items, Reviews only for people with submitters below', ()=>{
 const open={status:'TARGET_ALLOCATION',published:true};
 assert.deepEqual(ids(menuFor('Director',open)),['home','team','split','reviews','monthly']);
 assert.deepEqual(ids(menuFor('Sales Manager',open)),['home','split','reviews','monthly']);
 assert.deepEqual(ids(menuFor('Sales Manager',{...open,hasReviews:false})),['home','split','monthly']);
 assert.deepEqual(ids(menuFor('Team Leader',{...open,hasReviews:false})),['home','split','monthly']);
 assert.deepEqual(ids(menuFor('Salesperson',open)),['mytarget']);
 for(const r of ['CCO','CFO','CEO'])assert.deepEqual(ids(menuFor(r,open)),['approve','explore']);
 assert.deepEqual(ids(menuFor('Admin',open)),['setup','tower','data','users','audit']);
 for(const r of ['Director','Sales Manager','Team Leader','Salesperson','CCO','Admin'])assert.ok(menuFor(r,open).length<=5);
});
test('steps not open yet are greyed with a reason, never hidden', ()=>{
 const pre=menuFor('Director',{status:'ADMIN_SETUP',published:false});
 assert.equal(pre.length,5);
 assert.deepEqual(pre.filter(x=>x.locked).map(x=>[x.id,x.reason]),[['team','lock.notPublished'],['split','lock.notPublished'],['reviews','lock.notPublished'],['monthly','lock.notPublished']]);
 const wf=menuFor('Director',{status:'WORKFORCE_PLANNING',published:true});
 assert.deepEqual(wf.filter(x=>x.locked).map(x=>[x.id,x.reason]),[['split','lock.splitOpens'],['reviews','lock.splitOpens'],['monthly','lock.monthlyAfterCeo']]);
 assert.deepEqual(menuFor('Sales Manager',{status:'FINALIZED',published:true}).filter(x=>x.locked),[]);
 assert.ok(menuFor('Admin',{status:'DRAFT',published:false}).every(x=>!x.locked),'the Admin is never locked out');
 for(const k of ['lock.notPublished','lock.splitOpens','lock.monthlyAfterCeo'])for(const l of ['en','ar'])assert.ok(MESSAGES[l][k],l+' '+k);
});
test('the active menu item follows the page', ()=>{
 const m=menuFor('Director',{status:'TARGET_ALLOCATION'});
 assert.equal(activeItem(m,{view:'cycle',tab:'allocation'}),'split');
 assert.equal(activeItem(m,{view:'cycle',tab:'dashboard'}),'home');
 const a=menuFor('Admin',{});
 assert.equal(activeItem(a,{view:'setup',setupTab:'accounts'}),'users');
 assert.equal(activeItem(a,{view:'activity'}),'audit');
});

test('stepper — locked/waiting: target not published', ()=>{
 const s=stepperFor('Director',{status:'ADMIN_SETUP',published:false});
 assert.deepEqual(states(s),['target:current','team:locked','split:locked','submit:locked','approved:locked']);
 assert.equal(s[0].note,'step.note.waitingTarget');assert.ok(s.slice(1).every(x=>x.reason==='lock.notPublished'));
});
test('stepper — Director plans the team, then splits', ()=>{
 let s=stepperFor('Director',{status:'WORKFORCE_PLANNING',published:true});
 assert.deepEqual(states(s),['target:done','team:current','split:locked','submit:locked','approved:locked']);
 assert.equal(s[2].reason,'lock.splitOpens');assert.equal(s[3].reason,'step.lock.afterPrev');assert.equal(s[3].prev,'step.split');
 s=stepperFor('Director',{status:'WORKFORCE_PLANNING',published:true,workforceDone:true});
 assert.equal(currentStep(s),null,'team done, waiting for the other directors');assert.equal(s[1].state,'done');
 s=stepperFor('Director',{status:'TARGET_ALLOCATION',published:true,scopeStatus:'IN_PROGRESS'});
 assert.deepEqual(states(s),['target:done','team:done','split:current','submit:locked','approved:locked']);
});
test('stepper — empty (not started), returned, submitted, approved, finalized; managers have no team step', ()=>{
 assert.deepEqual(states(stepperFor('Sales Manager',{status:'TARGET_ALLOCATION',published:true,scopeStatus:null})),['target:done','split:current','submit:locked','approved:locked']);
 const ret=stepperFor('Team Leader',{status:'ORGANIZATIONAL_REVIEW',published:true,scopeStatus:'RETURNED_FOR_REVISION'});
 assert.equal(ret[1].state,'current');assert.equal(ret[1].note,'step.note.returned');
 const sub=stepperFor('Team Leader',{status:'ORGANIZATIONAL_REVIEW',published:true,scopeStatus:'SUBMITTED'});
 assert.deepEqual(states(sub),['target:done','split:done','submit:done','approved:current']);assert.equal(sub[3].note,'step.note.waitingApproval');
 const ap=stepperFor('Sales Manager',{status:'PENDING_CFO',published:true,scopeStatus:'APPROVED'});
 assert.deepEqual(states(ap),['target:done','split:done','submit:done','approved:done']);assert.equal(ap[3].note,'step.note.waitingExecutives');
 const fin=stepperFor('Director',{status:'FINALIZED',published:true,scopeStatus:'LOCKED'});
 assert.ok(fin.every(x=>x.state==='done'));
 for(const k of ['step.target','step.team','step.split','step.submit','step.approved','step.note.returned','step.state.locked'])assert.notEqual(translate('ar',k),translate('en',k),k);
});

test('numbers people can read: separators, at most 2 decimals, short form for headlines', ()=>{
 assert.equal(lydPlain('25714285.714286'),'25,714,285.71');
 assert.equal(lydPlain('30000000.000000'),'30,000,000');
 assert.equal(lydPlain('0.004'),'0');assert.equal(lydPlain('-1250.5'),'-1,250.50');assert.equal(lydPlain(null),'—');
 assert.equal(lydShort('25000000'),'25.0M');
 assert.match(translate('en','chk.SPLIT_SHORT',{cell:'MAJAAL B2C',amount:lydPlain('30000000'),split:lydPlain('40000000'),target:lydPlain('70000000')}),/30,000,000 LYD short \(40,000,000 of 70,000,000/);
});

test('the cycle summary tells the menu whether the target is published, Reviews apply and the team is planned', async()=>{
 const W=await cycleWorld(),S=W.S,read=async s=>(await ok(W.get('',s),'summary')).cycle;
 let d=await read(S.Mohamed);assert.equal(d.targetPublished,true);assert.equal(d.hasReviews,true,'Samar submits to the B2C director');assert.equal(d.workforceDone,false);
 assert.equal((await read(S.Samar)).hasReviews,false,'nobody submits to a Team Leader');
 assert.equal((await read(S.Muhaned)).hasReviews,false,'his teams have no Team Leader: he splits them himself');
 assert.equal((await read(S.Mustapha)).hasReviews,true,'the managers submit to the B2B director');
 await completeWorkforce(W);
 assert.equal((await read(S.Mohamed)).workforceDone,true);
});
