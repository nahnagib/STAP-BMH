// Admin setup UX (D-69): the dashboard shows the sales history before any forecast run, explains every empty figure,
// the setup checklist agrees with the launch gate, and company labels follow the company records.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {D,fixed,sum} from '../lib/engine/decimal.mjs';
import {translate} from '../lib/i18n/messages.mjs';
import {cycleWorld,ok} from './cycle-world.mjs';

let W,S;
test.before(async()=>{W=await cycleWorld({launch:false});S=W.S;});
const memberYear=async y=>(await query(`SELECT sum(revenue)::text v FROM actual_salesperson_month WHERE year=$2 AND employee_key IN
 (SELECT employee_key FROM workforce_member WHERE cycle_id=$1 AND kind='EXISTING' AND status IN ('ACTIVE','FILLED'))`,[W.id,y])).rows[0].v;

test('before any forecast run the dashboard shows the history from the sales records and says why the rest is empty', async()=>{
 assert.equal((await query('SELECT count(*)::int n FROM cycle_forecast_run WHERE cycle_id=$1',[W.id])).rows[0].n,0);
 const d=await ok(W.get('dashboard',S.Admin),'dashboard'),k=d.kpis;
 assert.equal(d.source.history,'SALES_HISTORY');assert.equal(d.source.run,null);
 assert.equal(fixed(D(k.actual2025),2),fixed(D(await memberYear(2025)),2),'Actual 2025 = Σ the members’ 2025 sales');
 assert.notEqual(k.ytd,null);assert.notEqual(k.closed,null);
 if(k.actual2024===null)assert.equal(d.why.actual2024,'NOT_IN_HISTORY');
 assert.equal(k.forecast,null);assert.equal(d.why.forecast,'NO_FORECAST_RUN');
 assert.equal(k.plan,null);assert.equal(d.why.plan,'PLAN_AFTER_LAUNCH');
 assert.equal(k.reference,null);assert.equal(d.why.reference,'NO_REFERENCE');
 for(const chart of ['byCompany','byChannel'])
  assert.equal(fixed(sum(d.charts[chart].map(r=>D(r.actual2025))),2),fixed(D(k.actual2025),2),`${chart} adds up to the KPI`);
 assert.ok(d.charts.byCompany.every(r=>r.actual2025!==null));
});
test('the setup checklist is for the Admin and agrees with the launch gate', async()=>{
 assert.equal((await W.get('guide',S.Mohamed)).status,403);
 const g=await ok(W.get('guide',S.Admin),'guide'),r=await ok(W.get('readiness',S.Admin),'readiness');
 assert.deepEqual(g.steps.map(s=>s.code),['HISTORY','CONFIG','MATRIX','APPROVERS','FORECAST','PROVISIONAL','LAUNCH']);
 const step=c=>g.steps.find(s=>s.code===c);
 assert.equal(step('HISTORY').status,'DONE');
 const h=step('HISTORY').history,years=Object.values(h.years).filter(v=>v!==null);
 assert.equal(h.total,fixed(sum(years.map(D)),2),'the total is the sum of the years');
 assert.equal(fixed(D(h.years[2025]),2),fixed(D(await memberYear(2025)),2));
 assert.equal(step('MATRIX').status,'TODO');assert.ok(step('MATRIX').missingTargets>0);
 assert.equal(step('FORECAST').status,'OPTIONAL');
 assert.equal(step('PROVISIONAL').status,r.provisional?'TODO':'NOT_NEEDED');
 assert.equal(g.ready,r.ok);assert.equal(step('LAUNCH').status,r.ok?'TODO':'BLOCKED');
 assert.ok(step('LAUNCH').blockers.includes('MATRIX'));
 // fill the matrix with the suggestions → the step is done and no longer blocks
 const s=await ok(W.get('suggestions?growth=10',S.Admin),'suggestions');
 const cells=s.cells.map(c=>({cell:c.cell,value:c.value||'100000',asp:c.asp||'50'}));   // a cell without history gets typed values
 await ok(W.post('references',{version:await W.version(),cells,suggestion:{growthPct:'10'}},S.Admin),'save');
 const g2=await ok(W.get('guide',S.Admin),'guide 2');
 assert.equal(g2.steps.find(x=>x.code==='MATRIX').status,'DONE');assert.ok(!g2.steps.find(x=>x.code==='LAUNCH').blockers.includes('MATRIX'));
});
test('after a forecast run the dashboard reads the run, with the same history figures', async()=>{
 const before=(await ok(W.get('dashboard',S.Admin),'before')).kpis;
 await ok(W.post('forecasts/run',{reason:'test'},S.Admin),'run');
 const d=await ok(W.get('dashboard',S.Admin),'after');
 assert.equal(d.source.history,'FORECAST_RUN');assert.ok(d.source.run.id);
 for(const f of ['actual2024','actual2025','ytd','closed'])assert.equal(d.kpis[f],before[f],f);
 assert.notEqual(d.kpis.forecast,null);assert.equal(d.why.forecast,undefined);
 assert.equal((await ok(W.get('guide',S.Admin),'guide')).steps.find(x=>x.code==='FORECAST').status,'DONE');
});
test('company labels follow the company records (Tika, Majaal) in English; Arabic has its own names', async()=>{
 const rows=(await query('SELECT code,name FROM company')).rows;assert.ok(rows.length>=2);
 for(const c of rows){assert.equal(translate('en','company.'+c.code),c.name,c.code);assert.notEqual(translate('ar','company.'+c.code),'company.'+c.code);}
 assert.equal(translate('en','company.TIKA'),'Tika');assert.equal(translate('en','company.MAJAAL'),'Majaal');
});
