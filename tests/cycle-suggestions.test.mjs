// Test readiness, task 3: Admin setup suggested defaults — configuration suggestion, suggested reference targets
// (Closed × (1 + growth %), Closed ASP, Volume derived), a reconciled matrix, audit of accepted vs changed values,
// and nothing official until the Admin saves.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {D,fixed,mul,div,round} from '../lib/engine/decimal.mjs';
import {suggestReference} from '../lib/engine/calc.mjs';
import {cycleWorld,ok} from './cycle-world.mjs';

let W,S;
test.before(async()=>{W=await cycleWorld({launch:false});S=W.S;});

test('engine: suggested Value = Closed × (1 + g), ASP = Closed ASP basis ÷ volume, Volume = Value ÷ ASP', ()=>{
 const s=suggestReference({value:'1000000',volume:'20000',aspValue:'990000'},'10');
 assert.equal(fixed(s.value,2),'1100000.00');assert.equal(fixed(s.asp,6),'49.500000');assert.equal(fixed(s.volume,6),fixed(div(D('1100000'),D('49.5')),6));
 assert.equal(suggestReference({value:null,volume:null},'10').reason,'NO_CLOSED');
 assert.equal(suggestReference({value:'5',volume:null},'10').volume,null,'no ASP → no volume, never 0');
});
test('suggestions are for the Admin only and save nothing', async()=>{
 assert.equal((await W.get('suggestions',S.Mohamed)).status,403);
 const s=await ok(W.get('suggestions?growth=10',S.Admin),'suggestions');
 assert.equal(s.available,true);assert.equal(s.growthPct,'10');
 assert.equal((await query('SELECT count(*)::int n FROM reference_target WHERE cycle_id=$1 AND value IS NOT NULL',[W.id])).rows[0].n,0,'nothing saved');
 for(const c of s.cells.filter(c=>c.closed.value!==null)){
  assert.equal(c.value,fixed(round(mul(D(c.closed.value),D('1.1')),2),6),`${c.company} ${c.channel} value`);
  assert.equal(c.asp,c.closed.asp);
  assert.equal(c.volume,fixed(div(D(c.value),D(c.asp)),6));
 }
 assert.ok(s.cells.filter(c=>c.value!==null).length>=3,'cells with a Closed 2026');
 assert.equal(s.matrix.ok,true,'the suggested matrix reconciles');
 assert.equal(s.matrix.group,fixed(s.cells.reduce((a,c)=>a+D(c.value??'0'),0n),6));
 const s20=await ok(W.get('suggestions?growth=20',S.Admin),'g20');
 const c10=s.cells.find(c=>c.value),c20=s20.cells.find(c=>c.cell===c10.cell);
 assert.equal(c20.value,fixed(round(mul(D(c10.closed.value),D('1.2')),2),6));
 assert.equal((await W.get('suggestions?growth=abc',S.Admin)).status,422);
 assert.deepEqual(s.config.changed,[],'the default configuration equals the suggestion');
});
test('saving accepted and changed suggestions is audited per cell; configuration changes name the changed fields', async()=>{
 const s=await ok(W.get('suggestions?growth=10',S.Admin),'suggestions');
 const cells=s.cells.filter(c=>c.value&&c.asp).map((c,i)=>({cell:c.cell,value:i===0?String(Number(c.value)+100):c.value,asp:c.asp}));
 await ok(W.post('references',{version:await W.version(),cells,suggestion:{growthPct:'10'}},S.Admin),'save');
 const a=(await query("SELECT after FROM audit_event WHERE action='REFERENCE_TARGETS_CHANGED' AND cycle_id=$1 ORDER BY created_at DESC LIMIT 1",[W.id])).rows[0].after;
 const flags=Object.fromEntries(a.suggestion.cells.map(x=>[x.cell,x.accepted]));
 assert.equal(flags[cells[0].cell],false);for(const c of cells.slice(1))assert.equal(flags[c.cell],true);
 const c=(await W.read()).cycle;
 const r=await ok(W.post('config',{version:c.version,config:{...c.config,lookbackDays:60},historicalCutoffDate:'2026-12-10'},S.Admin),'config');
 assert.ok(r.suggestion.changed.includes('lookbackDays'));assert.ok(r.suggestion.changed.includes('historicalCutoffDate'));assert.ok(r.suggestion.accepted.includes('currency'));
 assert.equal((await W.read()).cycle.historicalCutoff,'2026-12-10');
 const back=(await W.read()).cycle;
 const r2=await ok(W.post('config',{version:back.version,config:{...back.config,lookbackDays:90},historicalCutoffDate:'2026-12-11'},S.Admin),'reset');
 assert.deepEqual(r2.suggestion.changed,[]);
 assert.equal((await W.post('config',{version:(await W.read()).cycle.version,config:{},historicalCutoffDate:'2025-12-11'},S.Admin)).status,422);
});
