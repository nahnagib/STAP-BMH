// REVIEWS_CCO Part 7 (D-141, 2026-12-04): the CCO is the only final approver. With the default chain (['CCO']) the
// stepper ends Pending CCO → Finalised, the CCO's Approve finalises the segment (locked, monthly targets published),
// the CCO's Return goes to the Admin, the CFO and the CEO are no longer approvers (read-only Home / Explore / Monthly),
// past CFO/CEO audit stays visible, and no "CFO" / "CEO" / "Pending CFO" / "Pending CEO" is left in the approval UI
// (EN + AR). Bringing them back is configuration (approvalChain), covered by the three-step tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {query,pool} from '../lib/db.mjs';
import {en,ar} from '../lib/i18n/messages.mjs';
import {menuFor,CYCLE_TABS,stepsOf} from '../lib/ux/flow.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok} from './cycle-world.mjs';

const root=path.resolve(import.meta.dirname,'..');

test('no CFO / CEO left in the approval UI texts (EN + AR); only role and past-status names remain',()=>{
 // names kept on purpose: the role itself (accounts), and the labels that show PAST approvals / statuses in the audit trail
 const KEEP=/^(acc\.role\.|stage\.|status\.PENDING_C|seg\.stage\.PENDING_C|demo\.group\.|acc\.footnote)/;
 for(const [loc,m] of [['en',en],['ar',ar]])for(const [k,v] of Object.entries(m)){if(KEEP.test(k))continue;
  for(const w of loc==='en'?['CFO','CEO']:['المدير المالي','الرئيس التنفيذي','CFO','CEO'])assert.ok(!String(v).includes(w),`${loc} ${k}: "${w}"`);}
 const page=fs.readFileSync(path.join(root,'app/cycle/cycle-page.js'),'utf8');
 assert.ok(!/'PENDING_CFO'|'PENDING_CEO'/.test(page),'the stepper is built from the chain');
});

test('the stepper ends Pending CCO → Finalised; the CFO and CEO are read-only (Home, Explore, Monthly)',()=>{
 assert.deepEqual(stepsOf(['CCO']).slice(-2),['PENDING_CCO','FINALIZED']);
 assert.ok(!stepsOf(['CCO']).some(s=>/CFO|CEO/.test(s)));
 for(const r of ['CFO','CEO']){assert.deepEqual(menuFor(r).map(x=>x.id),['home','explore','monthly']);assert.ok(!CYCLE_TABS[r].includes('approve'));}
 assert.deepEqual(menuFor('CCO').map(x=>x.id),['home','approve','explore','monthly']);
});

test('CCO Approve = Finalised: locked, monthly targets published; the CFO / CEO cannot approve; past audit stays',async()=>{
 const W=await cycleWorld(),S=W.S;await completeWorkforce(W);
 try{
  const mj=W.cell('MAJAAL','B2B'),b2b=await W.director(54),muhaned=await W.node(n=>n.type==='MANAGER'&&n.responsible===53);
  await allocateAll(W);await submitLeaderless(W);
  await ok(W.submit(muhaned.id,S.Muhaned),'muhaned');await ok(W.post(`scopes/${muhaned.id}/approve`,{},S.Mustapha),'approve');
  await ok(W.submit(b2b.id,S.Mustapha,{cells:[mj]}),'Majaal B2B up');
  await ok(W.post('segments/send',{cells:[mj]},S.Admin),'Admin → CCO');
  const line=(await ok(W.get('approve',S.CCO),'approve')).executive;
  assert.deepEqual(line.map(x=>x.stage),['CCO'],'the approval line is the CCO only');
  // past CFO / CEO decisions keep their labels in the audit trail and timelines
  for(const m of [en,ar])for(const k of ['stage.CFO','stage.CEO','status.PENDING_CFO','status.PENDING_CEO'])assert.ok(m[k],k);
  const no=await W.post('segments/approve',{cells:[mj]},S.CFO);assert.equal(no.status,403);assert.equal(no.body.details.code,'NOT_IN_CHAIN');
  assert.equal((await W.post('segments/return',{cell:mj,comment:'x'},S.CEO)).status,403,'the CEO cannot return either');
  const r=await ok(W.post('segments/approve',{cells:[mj],idempotencyKey:'cco-final-1'},S.CCO),'CCO approves');
  assert.equal(r.finalized.length,1,'the CCO approval finalises the segment');
  const s=(await ok(W.get('segments',S.Admin),'segments')).segments.find(x=>x.cell===mj);assert.equal(s.status,'FINALIZED');
  assert.ok((await query('SELECT count(*)::int n FROM monthly_target WHERE cycle_id=$1 AND company_channel_id=$2',[W.id,mj])).rows[0].n>0,'monthly targets published');
  const a=(await query("SELECT stage,status FROM approval WHERE cycle_id=$1 AND company_channel_id=$2 AND status='APPROVED' ORDER BY submitted_at",[W.id,mj])).rows;
  assert.deepEqual(a.map(x=>x.stage),['ADMIN','CCO'],'Admin → CCO, nothing else');
  assert.equal((await W.post('segments/approve',{cells:[mj]},S.CCO)).status,409,'finalised: nothing more to approve');
  const g=await ok(W.get('group',S.CFO),'the CFO still sees the group (read-only)');assert.equal(g.rows.length,3);
 }finally{await pool.end();}
});
