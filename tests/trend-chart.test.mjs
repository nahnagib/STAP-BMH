// SPLIT_FIXES Part 8 (D-139): the trend under the Split table has what it draws — bars = the closed year's actual sales
// by month (December projected), the line = the plan by month (rows' targets × seasonality), never 0 once there is a
// plan, adding up to the rows' plan; per segment in volume and value, "Consolidated" in value only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {pool} from '../lib/db.mjs';
import {D,fixed,sum} from '../lib/engine/decimal.mjs';
import {cycleWorld,completeWorkforce,allocateAll,ok} from './cycle-world.mjs';

let W,S;
test.before(async()=>{W=await cycleWorld();S=W.S;await completeWorkforce(W);await allocateAll(W);});
test.after(()=>pool.end());

test('bars: actual sales of the closed year by month; line: the plan by month, not 0, adding up to the rows\' plan',async()=>{
 const d=await W.director(54),v=await ok(W.get('split/'+d.id,S.Mustapha),'split');
 assert.equal(v.months.length,12);
 for(const c of v.cells){
  const h=v.history[c.id],tr=v.trend[c.id];
  assert.equal(h.year,2026);
  const actual=h.months.filter(x=>x.month<=11).map(x=>x.value);
  assert.ok(actual.every(x=>x!==null),'Jan–Nov loaded');assert.ok(actual.some(x=>D(x)>0n),'bars have heights');
  assert.ok(tr.months.every(x=>x.value!==null)&&tr.months.some(x=>D(x.value)>0n),'the plan line is not flat at 0');
  const rows=sum(v.rows.filter(r=>r.cells[c.id]?.plan).map(r=>D(r.cells[c.id].plan.value)));
  assert.equal(fixed(D(tr.total.value),0),fixed(rows,0),'the line adds up to the rows\' plan (value)');
  assert.equal(fixed(sum(tr.months.map(x=>D(x.pct))),2),'100.00');
  assert.ok(tr.months.every(x=>x.volume!==null),'volume too (one segment, one unit)');
 }
 if(v.cells.length>1){assert.ok(v.trend.ALL.months.every(x=>x.volume===null),'Consolidated: value only');assert.ok(v.trend.ALL.months.some(x=>D(x.value)>0n));}
});
