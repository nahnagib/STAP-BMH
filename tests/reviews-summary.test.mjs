// REVIEWS_CCO Parts 1–2 (2026-12-04): Reviews has one warning bar ABOVE the table (not ready / partly ready / ready /
// sent) and no Request approval box under it; the table is the summary of each person's plan per segment (volume
// given, their volume — "—" until they send it, never 0 —, difference, value given, worth, vs last year, vs forecast,
// biggest change, status, problems) with a Total per segment, and the Excel export is that table. A check is green
// only when its count is complete (no green "0 of 1 approved").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pool} from '../lib/db.mjs';
import {translate} from '../lib/i18n/messages.mjs';
import {requestBar,teamMark} from '../lib/ux/flow.mjs';
import {isFar,segmentTotals} from '../lib/cycle/review.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok,call} from './cycle-world.mjs';

const root=path.resolve(import.meta.dirname,'..');

test('Reviews page: no Request approval box under the table; the warning bar sits above it',()=>{
 const src=fs.readFileSync(path.join(root,'app/cycle/review-page.js'),'utf8');
 assert.ok(!/SubmitTab|rv-request/.test(src),'the old Request approval box is gone');
 assert.ok(src.indexOf('<RequestBar')<src.indexOf('<table className="rv-list rv-sum">'),'the bar comes before the table');
 for(const l of ['en','ar'])for(const k of ['rb.fix.n','rb.segReady','rb.allReady','rb.sent','rv.x.theirVol','rv.x.biggest','rv.total'])assert.notEqual(translate(l,k),k,`${l} ${k}`);
 assert.equal(translate('ar','submit.button'),'طلب الاعتماد','Arabic button = D-138 wording');
});

test('the warning bar: not ready / partly ready / ready / sent, Request approval only for the ready segments',()=>{
 const seg=(cell,problems,status='BEING_SPLIT',waiting=[])=>({cell,company:cell.split(' ')[0],channel:cell.split(' ')[1],status,problems,team:{waiting:waiting.map(w=>w.name),waitingNodes:waiting}});
 const wait=(node,name)=>({code:'CHILD_NOT_APPROVED',node,name});
 const base={scope:{status:'IN_PROGRESS',submittedAt:null},blockers:[]};
 let b=requestBar({...base,segments:[seg('MAJAAL B2B',[wait('m','Muhaned')],'BEING_SPLIT',[{node:'m',name:'Muhaned'}]),seg('TIKA B2B',[wait('i','Ibrahim'),wait('w','Marwan')],'BEING_SPLIT',[{node:'i',name:'Ibrahim'},{node:'w',name:'Marwan'}])]});
 assert.equal(b.state,'notReady');assert.equal(b.n,3,'3 things to fix');assert.deepEqual(b.waiting[1].names.map(x=>x.node),['i','w'],'each name links to its row');
 b=requestBar({...base,segments:[seg('MAJAAL B2B',[]),seg('TIKA B2B',[wait('w','Marwan')],'BEING_SPLIT',[{node:'w',name:'Marwan'}])]});
 assert.equal(b.state,'partly');assert.deepEqual(b.ready.map(x=>x.cell),['MAJAAL B2B'],'only the ready segment is requested');
 b=requestBar({...base,segments:[seg('MAJAAL B2B',[]),seg('TIKA B2B',[])]});
 assert.equal(b.state,'ready');assert.equal(b.ready.length,2);
 b=requestBar({...base,scope:{status:'SUBMITTED',submittedAt:'2026-12-04T09:00:00Z'},segments:[seg('MAJAAL B2B',[],'AT_ADMIN'),seg('TIKA B2B',[],'PENDING_CCO')]});
 assert.equal(b.state,'sent');assert.equal(b.waitingFor,'Admin');
 // a partly sent plan names the segment already up
 b=requestBar({...base,segments:[seg('MAJAAL B2B',[],'PENDING_CCO'),seg('TIKA B2B',[wait('w','Marwan')],'BEING_SPLIT',[{node:'w',name:'Marwan'}])]});
 assert.equal(b.state,'notReady');assert.equal(b.sent[0].waitingFor,'CCO');
 // a plan without segments (Senior Manager): the plan itself
 b=requestBar({scope:{status:'IN_PROGRESS'},team:[{node:'t',holder:'Muhaned'}],blockers:[wait('t','team')]});
 assert.equal(b.state,'notReady');assert.equal(b.waiting[0].names[0].name,'Muhaned');
 assert.equal(requestBar({scope:{status:'IN_PROGRESS'},blockers:[]}).state,'ready');
 assert.equal(requestBar({scope:{status:'SUBMITTED',submittedAt:'x'},reviewer:{name:'Mustapha'},blockers:[]}).waitingFor,'Mustapha');
});

test('a check is green only when its count is complete',()=>{
 assert.equal(teamMark(true,0,1),null,'0 of 1 approved is never green');
 assert.equal(teamMark(true,1,1),true);
 assert.equal(teamMark(false,0,1),false);
 assert.equal(teamMark(true,2,2),true);
});

test('far-from-forecast limit and totals per segment (never across units)',()=>{
 const cfg={planWarning:{abovePct:'50',belowPct:'30'}};
 assert.equal(isFar('51',cfg),true);assert.equal(isFar('-31',cfg),true);assert.equal(isFar('-29.9',cfg),false);assert.equal(isFar(null,cfg),false);
 const t=segmentTotals([{cell:'a',company:'MAJAAL',channel:'B2B',unit:'M2',given:'10',givenValue:'100',total:null,totalValue:null},{cell:'a',company:'MAJAAL',channel:'B2B',unit:'M2',given:'5',givenValue:'50',total:'4',totalValue:'40'},
  {cell:'b',company:'TIKA',channel:'B2B',unit:'KG',given:'7',givenValue:'70',total:'7',totalValue:'70'}]);
 assert.deepEqual(t.map(x=>[x.cell,x.unit,x.given,x.total]),[['a','M2','15.000000','4.000000'],['b','KG','7.000000','7.000000']]);
});

test('Shaddad: the Reviews table is the summary of each plan, "—" before they send it, totals per segment, Excel export',async()=>{
 const W=await cycleWorld(),S=W.S;await completeWorkforce(W);await allocateAll(W);
 try{
  const b2b=await W.director(54),muhaned=await W.node(n=>n.type==='MANAGER'&&n.responsible===53);
  await ok(W.post(`split/${b2b.id}/send`,{act:true},S.Mustapha),'Shaddad submits his split to the team');
  let r=await ok(W.get('reviews',S.Mustapha),'reviews');
  for(const p of r.plans)for(const sg of p.segments){
   assert.notEqual(sg.given,null,'what he gave is shown');
   assert.equal(sg.total,null,'their volume is "—" before they send it (not 0)');assert.equal(sg.totalValue,null);assert.equal(sg.vsForecast,null);}
  assert.ok(r.totals.length>=2,'a Total per segment');
  for(const t of r.totals){const rows=r.plans.flatMap(p=>p.segments).filter(s=>s.cell===t.cell);
   assert.equal(Number(t.given).toFixed(2),rows.reduce((a,s)=>a+Number(s.given),0).toFixed(2),'Total = Σ given of the segment');}
  await submitLeaderless(W);
  await ok(W.submit(muhaned.id,S.Muhaned),'Muhaned requests approval');
  r=await ok(W.get('reviews',S.Mustapha),'reviews');
  const p=r.plans.find(x=>x.node===muhaned.id),sg=p.segments[0];
  assert.equal(r.plans[0].node,muhaned.id,'waiting for him first');
  assert.equal(sg.total,sg.given,'their volume = what he gave (balanced)');assert.equal(sg.off,false,'✓ within tolerance');
  assert.notEqual(sg.totalValue,null);assert.ok('vsLastYear' in sg&&'vsForecast' in sg&&'farForecast' in sg);
  assert.ok(sg.biggest===null||(sg.biggest.name&&sg.biggest.pct!==undefined),'biggest change vs forecast: a row with its %');
  const pf=await ok(W.get(`scopes/${b2b.id}/preflight`,S.Mustapha),'preflight');
  const mj=pf.segments.find(x=>x.cell===W.cell('MAJAAL','B2B'));
  assert.ok(Array.isArray(mj.team.waitingNodes),'waiting names carry their node for the link');
  assert.equal(requestBar(pf).state==='sent',false);
  const x=await call(`cycles/${W.id}/reviews/export?lang=en`,{s:S.Mustapha});
  assert.equal(x.status,200,'Excel export of the Reviews table');
 }finally{await pool.end();}
});
