// VOLUME_PLAN Part 7 (D-128): "Fill for me" — exactly four options on volume (Accept prognosis · Manual · History ·
// Equally) with the rounding residual on the largest row, and the "Equally" seasonality (8.33 % with the rounding in
// the last month = 100.00 exactly).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {D,fixed,sum} from '../lib/engine/decimal.mjs';
import {scaleToTotal} from '../lib/engine/reconcile.mjs';
import {equalPcts} from '../lib/ux/flow.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

test('engine: scaled to the total exactly, the rounding residual on the largest row', ()=>{
 const r=scaleToTotal(D('100'),[D('1'),D('1'),D('1')],2);assert.deepEqual(r.values.map(x=>fixed(x,2)),['33.34','33.33','33.33'],'equal weights: the first is the largest');
 const p=scaleToTotal(D('254380.44'),[D('100000.004'),D('154380.436')],2);assert.equal(fixed(sum(p.values),2),'254380.44');
 const z=scaleToTotal(D('10'),[D('0'),null],2);assert.equal(z.equal,true);assert.equal(fixed(sum(z.values),2),'10.00');
});
test('seasonality "Equally": 8.33 % a month, the rounding in the last month, exactly 100.00', ()=>{
 const p=equalPcts([1,2,3,4,5,6,7,8,9,10,11,12]);
 assert.deepEqual(p.slice(0,11),Array(11).fill('8.33'));assert.equal(p[11],'8.37');
 assert.equal(p.reduce((a,x)=>a+Math.round(Number(x)*100),0),10000);
 const q=equalPcts([4,5,6,7,8,9]);assert.deepEqual(q.filter(x=>x!=='0.00').length,6);assert.equal(q.reduce((a,x)=>a+Math.round(Number(x)*100),0),10000);assert.equal(q[0],'0.00');
});
test('the menu has exactly the four options in order; the old ones are gone', ()=>{
 const s=fs.readFileSync(new URL('../app/cycle/split-screen.js',import.meta.url),'utf8');
 assert.ok(s.includes("const AUTOFILL=['ACCEPT_PROGNOSIS','MANUAL','HISTORY','EQUAL'];"));
 for(const k of ['USE_FORECAST','PROPORTIONAL_FORECAST','PROPORTIONAL_HISTORY'])assert.ok(!s.includes(k),k);
});
test('the four options produce the assigned volume exactly (server)', async()=>{
 const W=await cycleWorld(),S=W.S;await completeWorkforce(W);
 const team=await W.team('MJ-BEN-BC-01'),cell=W.cell('MAJAAL','B2C'),dir=await W.director(42);
 const t=await W.table(dir.id,cell,S.Mohamed),teams=t.rows.filter(r=>r.isScope);
 await W.allocate(dir.id,cell,teams.map((r,i)=>({child:r.id,volume:i===0?'5000':'1000'})),S.Mohamed);
 for(const method of ['ACCEPT_PROGNOSIS','HISTORY','EQUAL']){
  const p=await ok(W.post(`scopes/${team.id}/assist`,{cell,method},S.Samar),method);
  assert.equal(fixed(sum(p.rows.map(r=>D(r.volume))),2),'5000.00',method);assert.equal(p.basis,'VOLUME');
 }
});
