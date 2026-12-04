// REVIEWS_CCO Part 8.2 (2026-12-04): Home of the CCO (and the Admin's Control Tower top) — 3 rows × 3 boxes, the total
// first (blue, --stap-total) and its two parts after it (--stap-part); the numbers are the Admin matrix (target value,
// volume per unit — never added across different units), vs last year / vs forecast Σ-weighted, status in words.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pool} from '../lib/db.mjs';
import {boxOf,groupRows} from '../lib/cycle/group.mjs';
import {ccoSteps,approveBar} from '../lib/ux/flow.mjs';
import {translate} from '../lib/i18n/messages.mjs';
import {cycleWorld,ok} from './cycle-world.mjs';

const root=path.resolve(import.meta.dirname,'..');

test('the box rule: Σ value, volume per unit (never across units), Σ-weighted %, status summary',()=>{
 const seg=(company,channel,unit,target,targetVolume,lastYear,forecast,status,problemCount=0)=>({cell:company+channel,company,channel,unit,target,targetVolume,lastYear,forecast,status,problemCount});
 const s=[seg('MAJAAL','B2B','M2','100','10','80','90','PENDING_CCO'),seg('MAJAAL','B2C','M2','50','5','50','50','BEING_SPLIT',3),seg('TIKA','B2B','KG','200','40','100','400','FINALIZED'),seg('TIKA','B2C','KG','50','10','50','50','BEING_SPLIT',4)];
 const rows=groupRows(s);
 assert.deepEqual(rows.map(r=>r.key),['GROUP','MAJAAL','TIKA'],'three rows, group first');
 assert.ok(rows.every(r=>r.parts.length===2),'two parts per row');
 const g=rows[0].total;
 assert.equal(g.value,'400.000000');
 assert.deepEqual(g.volumes,[{unit:'M2',volume:'15.000000'},{unit:'KG',volume:'50.000000'}],'one line per unit, never added together');
 assert.equal(Number(g.vsLastYear).toFixed(2),'42.86','(400 − 280) ÷ 280: weighted, not an average of %');
 assert.equal(g.status.key,'MIXED');assert.deepEqual(g.status.parts,{PENDING_CCO:1,BEING_SPLIT:2,FINALIZED:1});
 assert.deepEqual(rows[1].parts.map(p=>p.label),[{company:'MAJAAL',channel:'B2B'},{company:'MAJAAL',channel:'B2C'}]);
 assert.deepEqual(boxOf({company:'MAJAAL',channel:'B2C'},[s[1]]).status,{key:'BEING_SPLIT',n:3},'"Being split · 3 to fix"');
 assert.equal(boxOf({},[{...s[0],target:null}]).value,null,'missing ≠ 0');
});

test('the colours are design-system tokens (light and dark), used by the boxes, not set in components',()=>{
 const tokens=fs.readFileSync(path.join(root,'app/tokens.css'),'utf8'),css=fs.readFileSync(path.join(root,'app/flow.css'),'utf8'),js=fs.readFileSync(path.join(root,'app/cycle/group-home.js'),'utf8');
 assert.equal((tokens.match(/--stap-total:/g)||[]).length,2,'light + dark');assert.equal((tokens.match(/--stap-part:/g)||[]).length,2,'light + dark');
 assert.match(css,/\.gh-total\{background:var\(--stap-total\)/);assert.match(css,/\.gh-part\{background:var\(--stap-part\)/);
 assert.ok(!/#[0-9a-f]{3,6}/i.test(js),'no colour in the component');
 assert.ok(js.indexOf('<Box box={r.total}')<js.indexOf('r.parts.map'),'the total first, then its parts');
});

test('the CCO stepper: group target → segments → approve → finalised',()=>{
 const st=xs=>ccoSteps(xs.map(status=>({status}))).map(x=>x.state);
 assert.deepEqual(ccoSteps([]).map(x=>x.key),['ccoTarget','ccoSegments','ccoApprove','ccoFinal']);
 assert.deepEqual(st(['BEING_SPLIT','AT_ADMIN']),['done','current','locked','locked']);
 assert.deepEqual(st(['PENDING_CCO','BEING_SPLIT']),['done','done','current','locked']);
 assert.deepEqual(st(['FINALIZED','FINALIZED']),['done','done','done','done']);
 assert.equal(ccoSteps([{status:'BEING_SPLIT'}])[2].prev,'cco.step.ccoSegments','a locked step names the step before it');
 assert.equal(translate('en','cco.step.ccoApprove'),'Approve');assert.notEqual(translate('ar','cco.step.ccoFinal'),'cco.step.ccoFinal');
});

test('the CCO bar and table: ready first, the others greyed with the reason; Approve all ready; the final-approval question',()=>{
 const b=approveBar([{cell:'a',status:'PENDING_CCO',canApprove:true},{cell:'b',status:'BEING_SPLIT'},{cell:'c',status:'BEING_SPLIT'},{cell:'d',status:'FINALIZED'}]);
 assert.equal(b.state,'partly');assert.deepEqual(b.ready.map(x=>x.cell),['a']);assert.deepEqual(b.splitting.map(x=>x.cell),['b','c']);
 assert.equal(approveBar([{status:'FINALIZED'}]).state,'final');assert.equal(approveBar([{status:'BEING_SPLIT'}]).state,'none');
 assert.equal(translate('en','cco.approve.confirm',{cells:'Majaal B2B'}),'Approve Majaal B2B? This is the final approval. The targets will be locked and the monthly targets published.');
 assert.equal(translate('en','cco.finalised',{cells:'Majaal B2B'}),'Majaal B2B finalised.');
 const src=fs.readFileSync(path.join(root,'app/cycle/approve-page.js'),'utf8');
 assert.ok(!/ExecLine|Tiles|next-step/.test(src),'no CCO / CFO / CEO tiles, no "What to do next" box, no second list');
 assert.ok(src.indexOf('rb-bar')<src.indexOf('<table'),'the warning bar is above the one table');
 assert.match(src,/cco-later/,'segments not ready are greyed, not hidden');
});

test('GET group: the numbers are the Admin matrix, for the CCO and the Admin only',async()=>{
 const W=await cycleWorld(),S=W.S;
 try{
  const g=await ok(W.get('group',S.CCO),'group');
  const ref=W.references,val=(co,ch)=>Number(ref[co][ch][0]);
  const part=(co,ch)=>g.rows.find(r=>r.key===co).parts.find(p=>p.label.channel===ch);
  for(const co of ['MAJAAL','TIKA'])for(const ch of ['B2B','B2C'])assert.equal(Number(part(co,ch).value),val(co,ch),`${co} ${ch} = the matrix`);
  assert.equal(Number(g.rows[0].total.value),val('MAJAAL','B2B')+val('MAJAAL','B2C')+val('TIKA','B2B')+val('TIKA','B2C'),'BMH Group = Σ');
  const units=new Set(g.rows[0].total.volumes.map(v=>v.unit));assert.equal(units.size,g.rows[0].total.volumes.length,'one line per unit');
  assert.equal(typeof g.waiting,'number','"n segments wait for your approval"');
  assert.equal((await ok(W.get('group',S.Admin),'group (Admin)')).rows.length,3);
  assert.equal((await W.get('group',S.Mustapha)).status,403,'not for the field roles');
  const ap=await ok(W.get('approve',S.CCO),'approve');assert.equal(ap.segments.length,4,'one row per segment');
  for(const x of ap.segments){assert.ok('biggest' in x&&'farForecast' in x&&'problemCount' in x,'the Reviews-table columns');assert.ok(x.unit);}
  assert.deepEqual(ap.executive.map(e=>e.stage),['CCO']);
 }finally{await pool.end();}
});
