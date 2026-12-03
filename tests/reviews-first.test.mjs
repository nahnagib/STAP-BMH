// SPLIT_FIXES Parts 5–7 (D-138): "Justification" instead of "Reason"; Submit sends my split DOWN to my team, Request
// approval sends my plan UP; people with plans coming to them go to Reviews after Submit — one row per person and
// segment (given, their total, status in plain words, waiting since), rows waiting for me first, and the Request
// approval box with one line per segment ("1 of 1 approved · ready" / "waiting for Marwan"); the old Submit page leads
// to Reviews for them. No "Send it to the team" / "Submit my plan" text is left anywhere, in English or Arabic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pool} from '../lib/db.mjs';
import {en,ar,translate} from '../lib/i18n/messages.mjs';
import {homeFor,stepperFor,tabFor} from '../lib/ux/flow.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok} from './cycle-world.mjs';

const root=path.resolve(import.meta.dirname,'..');
const OLD=['Send it to the team','Submit my plan','أرسله إلى الفريق','أرسل خطتي'];
function files(dir,ext){const out=[];for(const e of fs.readdirSync(dir,{withFileTypes:true})){if(['node_modules','.git'].includes(e.name)||e.name.startsWith('.next'))continue;
 const p=path.join(dir,e.name);if(e.isDirectory())out.push(...files(p,ext));else if(ext.some(x=>e.name.endsWith(x)))out.push(p);}return out;}

test('no "Send it to the team" / "Submit my plan" anywhere: messages (EN + AR), screens, server, demo steps, team guides',()=>{
 for(const [loc,m] of [['en',en],['ar',ar]])for(const [k,v] of Object.entries(m))for(const o of OLD)assert.ok(!String(v).includes(o),`${loc} ${k}: "${o}"`);
 const list=[...files(path.join(root,'app'),['.js']),...files(path.join(root,'lib'),['.mjs']),...['docs/DEMO_GUIDE.md','docs/DEMO_GUIDE.ar.md'].map(f=>path.join(root,f))];
 for(const f of list){const s=fs.readFileSync(f,'utf8');for(const o of OLD)assert.ok(!s.includes(o),`${path.relative(root,f)}: "${o}"`);}
});

test('the new names, EN + AR: Submit (down), Request approval (up), Justification, the stepper step',()=>{
 assert.equal(translate('en','sv.send'),'Submit');assert.equal(translate('ar','sv.send'),'إرسال');
 assert.equal(translate('en','submit.button'),'Request approval');assert.equal(translate('ar','submit.button'),'طلب الاعتماد');
 for(const k of ['sv.col.reason','split.reason.optional'])assert.equal(translate('en',k),'Justification (optional)',k),assert.equal(translate('ar',k),'التبرير (اختياري)',k);
 assert.equal(translate('en','split.col.reason'),'Justification','the Excel / PDF column');
 assert.equal(translate('en','sv.rest'),'Split the rest equally');assert.equal(translate('ar','sv.rest'),'وزّع الباقي بالتساوي');
 const steps=stepperFor('Director',{status:'TARGET_ALLOCATION',workforceDone:true,splitDone:true});
 assert.equal(translate('en',steps.find(s=>s.key==='submit').label),'Review & request approval');
 for(const l of ['en','ar'])for(const k of ['rv.state.NOT_RECEIVED','rv.state.WORKING','rv.state.SENT_FOR_APPROVAL','rv.state.APPROVED','rv.state.RETURNED','seg.req.waiting','home.act.reviews'])assert.notEqual(translate(l,k),k,`${l} ${k}`);
});

test('after Submit, people with plans coming to them go to Reviews; others keep Request approval; the old Submit page leads to Reviews',()=>{
 const steps=stepperFor('Director',{status:'TARGET_ALLOCATION',workforceDone:true,splitDone:true});
 const home={published:true,mine:[{channel:'B2B'}],targets:[{value:'1'}]};
 assert.deepEqual(homeFor('Director',{status:'TARGET_ALLOCATION',steps,home,hasReviews:true}).primary,{to:'reviews',label:'home.act.reviews'});
 assert.deepEqual(homeFor('Team Leader',{status:'TARGET_ALLOCATION',steps,home,hasReviews:false}).primary,{to:'submit',label:'home.act.submit'});
 assert.equal(tabFor('submit',{field:true,hasReviews:true}),'reviews');
 assert.equal(tabFor('submit',{field:true,hasReviews:false}),'submit');
 assert.equal(tabFor('allocation',{field:true,hasReviews:true}),'allocation');
});

test('Shaddad: Reviews lists each person per segment with what he gave and where it stands; he approves Muhaned and Ibrahim and requests approval for Majaal B2B while Tika B2B waits for Marwan',async()=>{
 const W=await cycleWorld(),S=W.S;await completeWorkforce(W);await allocateAll(W);
 try{
  const b2b=await W.director(54),mj=W.cell('MAJAAL','B2B'),tk=W.cell('TIKA','B2B');
  const N={muhaned:await W.node(n=>n.type==='MANAGER'&&n.responsible===53),marwan:await W.node(n=>n.type==='MANAGER'&&n.responsible===37),ibrahim:await W.node(n=>n.type==='MANAGER'&&n.responsible===34)};
  let r=await ok(W.get('reviews',S.Mustapha),'reviews');
  assert.deepEqual(new Set(r.plans.map(p=>p.node)),new Set(Object.values(N).map(n=>n.id)),'one plan per direct report');
  for(const p of r.plans){assert.equal(p.state,'NOT_RECEIVED','nothing submitted to them yet');
   const sv=await ok(W.get('split/'+p.node,S.Admin),'their split');
   for(const sg of p.segments)assert.equal(sg.given,sv.bars.find(b=>b.cell===sg.cell).assigned,'given = their "to split"');}
  await ok(W.post(`split/${b2b.id}/send`,{act:true},S.Mustapha),'Shaddad submits his split to the team');
  r=await ok(W.get('reviews',S.Mustapha),'reviews');assert.ok(r.plans.every(p=>p.state==='WORKING'));
  await submitLeaderless(W);
  for(const [n,s] of [[N.muhaned,S.Muhaned],[N.ibrahim,S.Ibrahim]])await ok(W.submit(n.id,s),'request approval');
  r=await ok(W.get('reviews',S.Mustapha),'reviews');
  assert.deepEqual(r.plans.slice(0,2).map(p=>p.node).sort(),[N.muhaned.id,N.ibrahim.id].sort(),'the plans waiting for him come first');
  assert.ok(r.plans.slice(0,2).every(p=>p.state==='SENT_FOR_APPROVAL'&&p.waiting&&p.since));
  for(const n of [N.muhaned,N.ibrahim])await ok(W.post(`scopes/${n.id}/approve`,{},S.Mustapha),'approve');
  r=await ok(W.get('reviews',S.Mustapha),'reviews');
  assert.equal(r.plans.find(p=>p.node===N.muhaned.id).state,'APPROVED');assert.equal(r.plans.find(p=>p.node===N.marwan.id).state,'WORKING');
  // the Request approval box: one line per segment, in plain words
  const pf=await ok(W.get(`scopes/${b2b.id}/preflight`,S.Mustapha),'request approval box');
  const seg=id=>pf.segments.find(x=>x.cell===id);
  assert.deepEqual([seg(mj).team.approved,seg(mj).team.total,seg(mj).problems.length],[1,1,0],'Majaal B2B: 1 of 1 approved · ready');
  assert.equal(seg(tk).team.waiting.length,1,'Tika B2B: waiting for one person');assert.match(seg(tk).team.waiting[0],/Marwan/);
  const done=await ok(W.post(`scopes/${b2b.id}/submit`,{version:pf.scope.version,planVersion:pf.cycle.planVersion,referenceVersion:pf.cycle.referenceVersion,cells:[mj]},S.Mustapha),'request approval for Majaal B2B');
  assert.equal(done.status,'PARTLY_SUBMITTED');
  const after=await ok(W.get(`scopes/${b2b.id}/preflight`,S.Mustapha),'after');
  assert.notEqual(after.segments.find(x=>x.cell===mj).status,'BEING_SPLIT','Majaal B2B went up');
  assert.equal(after.segments.find(x=>x.cell===tk).status,'BEING_SPLIT','Tika B2B waits for Marwan');
  assert.equal((await W.read(S.Mustapha)).cycle.hasReviews,true,'plans come to him: Reviews is his next step');
 }finally{await pool.end();}
});
