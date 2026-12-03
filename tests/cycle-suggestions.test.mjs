// Admin setup suggestions (VOLUME_PLAN Part 2): the configuration suggestion has no grade weights, lookback window or
// reference growth % any more; the cutoff is 30 Nov of the closed year (D-20); ASP uplift % and the volume tolerance
// are part of it. The reference matrix suggestion is the PROGNOSIS of each cell ("Use prognosis"): Value = Prognosis
// 2027, ASP = Σ prognosis value ÷ Σ prognosis volume, Volume = Σ prognosis volume. Nothing is official until saved;
// the save is audited per cell (kept the suggestion or not). Totals are computed only (no typed totals).
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {D,fixed,div,round} from '../lib/engine/decimal.mjs';
import {suggestedConfig,validateConfig,DEFAULT_CONFIG} from '../lib/cycle/config.mjs';
import {cycleWorld,ok} from './cycle-world.mjs';

let W,S;
test.before(async()=>{W=await cycleWorld({launch:false});S=W.S;});

test('the suggested configuration: cutoff 30 Nov, no grade weights / lookback / growth %, uplift and volume tolerance', ()=>{
 const s=suggestedConfig(2027,DEFAULT_CONFIG);
 assert.equal(s.historicalCutoffDate,'2026-11-30');assert.equal(s.aspUpliftPct,'10');assert.equal(s.volumeTolerance,'1');   // SPLIT_FIXES Part 3 (D-137): 1 UNIT by default
 for(const k of ['gradeWeights','lookbackDays','referenceGrowthPct'])assert.equal(k in s,false,k);
 assert.equal('referenceGrowthPct' in validateConfig({referenceGrowthPct:'25'}),false,'a stored growth % is dropped');
});
test('suggestions are for the Admin only and save nothing; without a top-down prognosis there is no matrix suggestion', async()=>{
 assert.equal((await W.get('suggestions',S.Mohamed)).status,403);
 const s=await ok(W.get('suggestions',S.Admin),'suggestions');
 assert.equal(s.source,'PROGNOSIS');assert.equal(s.available,false);assert.equal(s.reason,'NO_PROGNOSIS','this world runs the older method (CATEGORY_ABC)');
 assert.deepEqual(s.config.changed,['historicalCutoffDate'],'the world was created with 11 Dec; everything else matches');
 assert.equal((await query('SELECT count(*)::int n FROM reference_target WHERE cycle_id=$1 AND value IS NOT NULL',[W.id])).rows[0].n,0,'nothing saved');
});
test('with the top-down rule the suggestion is the prognosis of each cell; saving is audited per cell', async()=>{
 await query('INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) SELECT 2024,month,employee_key,team_key,revenue,volume FROM actual_salesperson_month WHERE year=2025');
 await ok(W.post('config',{version:await W.version(),config:{forecastMethod:'TOP_DOWN_TREND_2027'}},S.Admin),'top-down');
 const s=await ok(W.get('suggestions',S.Admin),'suggestions');
 assert.equal(s.available,true);assert.deepEqual(s.prognosisFrom,{computed:true},'no run stored yet: computed read-only');
 assert.equal((await query('SELECT count(*)::int n FROM cycle_forecast_run WHERE cycle_id=$1',[W.id])).rows[0].n,0,'nothing stored');
 for(const c of s.cells.filter(c=>c.prognosis.value!==null)){
  assert.equal(c.value,c.prognosis.value,`${c.company} ${c.channel} value = prognosis`);
  assert.equal(c.asp,fixed(div(D(c.prognosis.value),D(c.prognosis.volume)),6),'ASP = Σ value ÷ Σ volume');
  assert.equal(c.volume,fixed(round(D(c.prognosis.volume),2),6),'volume = Σ prognosis volume');
  assert.ok(c.closed.value!==null&&c.closed.volume!==null,'Closed 2026 shown for reference');
 }
 const cells=s.cells.filter(c=>c.value&&c.asp).map((c,i)=>({cell:c.cell,value:i===0?String(Number(c.value)+100):c.value,asp:c.asp}));
 assert.ok(cells.length>=3);
 const m=await ok(W.post('references',{version:await W.version(),cells,suggestion:{source:'PROGNOSIS'}},S.Admin),'save');
 assert.deepEqual(m.independent,{COMPANY:{},CHANNEL:{}},'no typed totals');
 const a=(await query("SELECT after FROM audit_event WHERE action='REFERENCE_TARGETS_CHANGED' AND cycle_id=$1 ORDER BY created_at DESC LIMIT 1",[W.id])).rows[0].after;
 const flags=Object.fromEntries(a.suggestion.cells.map(x=>[x.cell,x.accepted]));
 assert.equal(flags[cells[0].cell],false);for(const c of cells.slice(1))assert.equal(flags[c.cell],true);
});
test('configuration changes name the changed fields (uplift %, cutoff); the cutoff must be in the closed year', async()=>{
 const c=(await W.read()).cycle;
 const r=await ok(W.post('config',{version:c.version,config:{aspUplift:'0.12'},historicalCutoffDate:'2026-11-30'},S.Admin),'config');
 assert.ok(r.suggestion.changed.includes('aspUpliftPct'));assert.ok(r.suggestion.accepted.includes('historicalCutoffDate'));assert.ok(r.suggestion.accepted.includes('currency'));
 assert.equal((await W.read()).cycle.historicalCutoff,'2026-11-30');
 const back=(await W.read()).cycle;
 const r2=await ok(W.post('config',{version:back.version,config:{aspUplift:'0.10'}},S.Admin),'reset');
 assert.deepEqual(r2.suggestion.changed,[]);
 assert.equal((await W.post('config',{version:(await W.read()).cycle.version,config:{},historicalCutoffDate:'2025-12-11'},S.Admin)).status,422);
});
