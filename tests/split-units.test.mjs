// SPLIT_FIXES Part 1: the Split screen plans in VOLUME at every level. Each figure of the API is checked by what it IS
// (the stored allocation it comes from), not by its label: the bar's "to split" is the parent's row VOLUME in the
// cell's unit and its value worth is that row's VALUE; a row's value = its volume × its ASP; vs prognosis compares
// value with value; Home shows the same assigned volume (and its worth) as the Split screen; a page from before the
// volume plan (it sends a value and no volume) is refused with CLIENT_OUTDATED instead of being read as a value.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query,pool} from '../lib/db.mjs';
import {D,fixed,mul,round} from '../lib/engine/decimal.mjs';
import {variance} from '../lib/engine/calc.mjs';
import {cycleWorld,completeWorkforce,allocateAll,ok,OWNER} from './cycle-world.mjs';

let W,S;
const stored=async(node,cell)=>(await query('SELECT value::text v,volume::text q,planned_asp::text a FROM allocation WHERE cycle_id=$1 AND org_node_id=$2 AND company_channel_id=$3',[W.id,node,cell])).rows[0]||null;
const near=(a,b,eps,label)=>assert.ok(Math.abs(Number(a)-Number(b))<=eps,`${label}: ${a} vs ${b}`);
test.before(async()=>{W=await cycleWorld();S=W.S;await completeWorkforce(W);await allocateAll(W);});
test.after(()=>pool.end());

test('every level: "to split" is the parent row\'s VOLUME in the cell unit, its worth that row\'s VALUE; rows are volume × ASP; vs prognosis is value vs value',async()=>{
 const org=await W.org(),levels=org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.responsible&&OWNER[n.responsible]&&org.some(x=>x.parent===n.id));
 assert.ok(levels.length>=5,'directors, senior managers and a team leader');
 for(const n of levels){
  const s=S[OWNER[n.responsible]],v=await ok(W.get('split/'+n.id,s),'split '+n.name);
  for(const b of v.bars){
   const a=await stored(b.node,b.cell);assert.ok(a,`${n.name}: a target`);
   assert.equal(b.unit,v.cells.find(c=>c.id===b.cell).unit);assert.notEqual(b.unit,v.cycle.currency,'a volume is never labelled with the currency');
   assert.equal(fixed(D(b.assigned),6),fixed(D(a.q),6),`${n.name}: to split = the parent row's volume`);
   assert.equal(fixed(D(b.assignedValue),6),fixed(D(a.v),6),`${n.name}: worth = the parent row's value`);
   assert.equal(b.basis,'VOLUME');
  }
  for(const r of v.rows)for(const [cell,x] of Object.entries(r.cells)){if(!x.plan)continue;
   const a=await stored(x.node,cell);
   assert.equal(fixed(D(x.plan.volume),6),fixed(D(a.q),6),`${r.name}: the row's volume is the stored volume`);
   assert.equal(fixed(D(x.plan.value),2),fixed(round(mul(D(x.plan.volume),D(x.plan.asp)),2),2),`${r.name}: value = volume × ASP`);
  }
  for(const r of v.rows.filter(r=>r.plan!==null&&r.totals.forecast.value!==null)){
   const want=variance(D(r.plan),D(r.totals.forecast.value)).pct;
   near(r.vsForecastPct,fixed(want,6),1e-6,`${r.name}: vs prognosis = Σ value worth vs prognosis value`);
  }
 }
});

test('Home shows the same assigned target as the Split screen: volume in UNIT and its worth in LYD, from one server field',async()=>{
 const muhaned=await W.node(n=>n.type==='MANAGER'&&n.responsible===53);
 const h=await ok(W.get('home',S.Muhaned),'home'),v=await ok(W.get('split/'+muhaned.id,S.Muhaned),'split');
 for(const b of v.bars){const x=h.targets.find(t=>t.node===b.node&&t.cell===b.cell);assert.ok(x,'the segment is on Home');
  assert.equal(x.volume,b.assigned);assert.equal(x.value,b.assignedValue);assert.equal(x.unit,b.unit);}
 const cells=h.targets.map(t=>t.cell);assert.equal(new Set(cells).size,cells.length,'each segment once: a level he acts for is not counted again');
});

test('a page from before the volume plan (value, no volume) is refused with CLIENT_OUTDATED, never read as LYD',async()=>{
 const muhaned=await W.node(n=>n.type==='MANAGER'&&n.responsible===53),v=await ok(W.get('split/'+muhaned.id,S.Muhaned),'split');
 const b=v.bars[0],row=v.rows.find(r=>r.cells[b.cell]),before=await stored(row.cells[b.cell].node,b.cell);
 for(const path of ['save','send']){
  const r=await W.post(`split/${muhaned.id}/${path}`,{cells:[{cell:b.cell,version:b.version,rows:[{child:row.cells[b.cell].node,value:b.assigned}]}]},S.Muhaned);
  assert.equal(r.status,409,path);assert.equal(r.body.details.code,'CLIENT_OUTDATED');
 }
 assert.deepEqual(await stored(row.cells[b.cell].node,b.cell),before,'nothing saved');
});
