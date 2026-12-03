// SPLIT_FIXES Parts 3 and 4 (D-137): a rounding leftover never blocks — within the cycle's volume tolerance (default
// 1 UNIT) the segment is balanced and the server puts the leftover on the largest row, so the saved rows add up to
// the assigned target exactly; beyond it Submit is blocked with the gap. "Split the rest equally" spreads what is left
// or over equally over every row of the segment (rows at 0 included), never below 0, exactly balanced afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query,pool} from '../lib/db.mjs';
import {D,fixed,sum} from '../lib/engine/decimal.mjs';
import {spreadRest} from '../lib/engine/reconcile.mjs';
import {DEFAULT_CONFIG} from '../lib/cycle/config.mjs';
import {cycleWorld,completeWorkforce,allocateAll,ok} from './cycle-world.mjs';

let W,S,N,cell;
const total=xs=>fixed(sum(xs.map(x=>x===null?D('0'):x)),2);
const stored=async node=>(await query('SELECT o.id,a.volume::text q FROM org_node o LEFT JOIN allocation a ON a.org_node_id=o.id AND a.company_channel_id=$2 AND a.cycle_id=$1 WHERE o.parent_id=$3 ORDER BY o.id',[W.id,cell,node])).rows;
test.before(async()=>{W=await cycleWorld();S=W.S;await completeWorkforce(W);await allocateAll(W);N=await W.director(54);cell=W.cell('TIKA','B2B');});
test.after(()=>pool.end());

test('engine: the rest is spread equally over every row, rows at 0 included, exactly balanced; over never goes below 0',()=>{
 const left=spreadRest(D('7.01'),[D('10'),null,D('5')],2);
 assert.deepEqual(left.values.map(x=>fixed(x,2)),['12.35','2.33','7.33'],'2.33 each, the leftover 0.02 on the largest row');
 assert.equal(total(left.values),fixed(D('22.01'),2));assert.deepEqual(left.capped,[]);
 const over=spreadRest(D('-30'),[D('1'),D('50'),D('50')],2);
 assert.deepEqual(over.values.map(x=>fixed(x,2)),['0.00','35.50','35.50'],'the row of 1 goes to 0, the rest from the others');
 assert.deepEqual(over.capped,[0]);assert.equal(total(over.values),'71.00');
 const odd=spreadRest(D('-0.05'),[D('0.01'),D('0.01'),D('0.01'),D('0.01'),D('0.01'),D('0.01')],2);
 assert.ok(odd.values.every(x=>x>=0n));assert.equal(total(odd.values),'0.01');
 assert.equal(spreadRest(D('0'),[D('1')],2),null,'balanced: nothing to spread');
 assert.equal(spreadRest(D('-5'),[D('1'),D('2')],2),null,'more over than there is');
});

test('the volume tolerance is 1 UNIT by default (Cycle settings)',()=>{assert.equal(DEFAULT_CONFIG.tolerance.volume,'1');});

test('0.83 over: balanced, saved Σ = assigned exactly (leftover on the largest row) and Submit works; 1.5 over: blocked with the gap',async()=>{
 const v=await ok(W.get('split/'+N.id,S.Mustapha),'split'),b=v.bars.find(x=>x.cell===cell),rows=v.rows.filter(r=>r.cells[cell]);
 assert.ok(rows.length>=2);
 const vol=r=>D(r.cells[cell].plan.volume),big=rows.reduce((a,r)=>vol(r)>vol(a)?r:a);
 const save=async(extra,ver)=>W.post(`split/${N.id}/save`,{cells:[{cell,version:ver,rows:rows.map(r=>({child:r.cells[cell].node,volume:fixed(vol(r)+(r===big?D(extra):0n),2)}))}]},S.Mustapha);
 await ok(save('0.83',b.version),'save 0.83 over');
 const after=await ok(W.get('split/'+N.id,S.Mustapha),'after'),ab=after.bars.find(x=>x.cell===cell);
 assert.equal(ab.ok,true,'green');assert.equal(fixed(D(ab.remaining),6),'0.000000','stored rows add up to the target exactly');
 assert.equal(total((await stored(N.id)).filter(r=>r.q!==null).map(r=>D(r.q))),fixed(D(b.assigned),2));
 // 1.5 over: blocked, with the gap
 await ok(save('1.50',ab.version),'save 1.5 over (a draft)');
 const r=await W.post(`split/${N.id}/send`,{act:true},S.Mustapha);
 assert.equal(r.status,422);assert.equal(r.body.details.code,'NOT_BALANCED');
 const p=r.body.details.problems.find(x=>x.cell===cell);assert.equal(fixed(D(p.remaining),2),'-1.50','the gap is named');
 // back to exact, then Submit (send down) works
 const now=await ok(W.get('split/'+N.id,S.Mustapha),'now'),nb=now.bars.find(x=>x.cell===cell);
 await ok(W.post(`split/${N.id}/save`,{cells:[{cell,version:nb.version,rows:rows.map(r=>({child:r.cells[cell].node,volume:fixed(vol(r),2)}))}]},S.Mustapha),'fix');
 await ok(W.post(`split/${N.id}/send`,{act:true},S.Mustapha),'submit to the team');
});

test('"Split the rest equally": left and over, from the figures on screen, exact balance, no negative row, preview only',async()=>{
 const v=await ok(W.get('split/'+N.id,S.Mustapha),'split'),b=v.bars.find(x=>x.cell===cell),rows=v.rows.filter(r=>r.cells[cell]);
 const before=await stored(N.id);
 const ask=draft=>W.post(`scopes/${N.id}/assist`,{cell,method:'REST_EQUAL',rows:draft},S.Mustapha);
 // left: the screen shows the first row at 0
 const left=await ok(ask(rows.map((r,i)=>({child:r.cells[cell].node,volume:i===0?'0':r.cells[cell].plan.volume}))),'left');
 assert.equal(total(left.rows.map(x=>D(x.volume))),fixed(D(b.assigned),2),'exactly the target');
 assert.ok(left.rows.every(x=>D(x.volume)>=0n));
 // over: the first row is far too big; a small row cannot give its share
 const over=await ok(ask(rows.map((r,i)=>({child:r.cells[cell].node,volume:i===0?fixed(D(r.cells[cell].plan.volume)+D(b.assigned),2):i===1?'0.50':r.cells[cell].plan.volume}))),'over');
 assert.equal(total(over.rows.map(x=>D(x.volume))),fixed(D(b.assigned),2));
 assert.ok(over.rows.every(x=>D(x.volume)>=0n),'never below 0');
 if(rows.length>2)assert.ok(over.capped.length>=1,'the small row is named');
 // balanced: refused with the reason; nothing was saved by any of it
 const bal=await ask(rows.map(r=>({child:r.cells[cell].node,volume:r.cells[cell].plan.volume})));
 assert.equal(bal.status,409);assert.equal(bal.body.details.code,'ALREADY_BALANCED');
 assert.deepEqual(await stored(N.id),before,'a preview saves nothing');
});
