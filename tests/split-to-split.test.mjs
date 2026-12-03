// SPLIT_FIXES Part 2: what a person has to split is exactly the target the level above gave them — the Admin's matrix
// for a Director (volume = Admin value ÷ Admin ASP), then each parent's row on the parent's own Split screen, level by
// level (Director → Senior Manager → acting Manager → team), in volume and in value worth, never the prognosis. When
// the parent changes the number and submits again, the child's "to split" is the new number. Home's "Waiting on
// others" counts the levels without an owner (split by the acting superior) and says so; "Nobody is late" only when
// every level has really submitted. A prognosis made from the daily actuals while no Odoo Sales_Monthly source is
// loaded is flagged to the Admin (Control Tower) and on the Split screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query,pool} from '../lib/db.mjs';
import {D,fixed,div} from '../lib/engine/decimal.mjs';
import {cycleWorld,completeWorkforce,allocateAll,ok,OWNER} from './cycle-world.mjs';

let W,S;
const sessionFor=(org,n)=>{const by=new Map(org.map(x=>[x.id,x]));let x=n;while(x&&!(x.responsible&&OWNER[x.responsible]))x=by.get(x.parent);return x?S[OWNER[x.responsible]]:null;};
test.before(async()=>{W=await cycleWorld();S=W.S;await completeWorkforce(W);await allocateAll(W);});
test.after(()=>pool.end());

test('Admin → Director: the director\'s "to split" is the Admin\'s value ÷ ASP for the segment, exactly',async()=>{
 for(const d of (await W.org()).filter(n=>n.type==='DIRECTOR')){
  const v=await ok(W.get('split/'+d.id,S[OWNER[d.responsible]]),'director split');
  for(const b of v.bars){
   const r=(await query('SELECT value::text v,asp::text a,volume::text q FROM reference_target WHERE cycle_id=$1 AND company_channel_id=$2 ORDER BY version DESC LIMIT 1',[W.id,b.cell])).rows[0];
   assert.equal(fixed(D(b.assigned),6),fixed(D(r.q),6),'the matrix volume');
   assert.equal(fixed(D(b.assigned),2),fixed(div(D(r.v),D(r.a)),2),'= Admin value ÷ Admin ASP');
   assert.equal(fixed(D(b.assignedValue),2),fixed(D(r.v),2),'worth = the Admin value');
  }
 }
});

test('each level below: "to split" = the parent\'s row for it on the parent\'s Split screen, in volume and in value worth',async()=>{
 const org=await W.org();let checked=0,acting=0;
 for(const parent of org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&org.some(x=>x.parent===n.id))){
  const ps=sessionFor(org,parent);if(!ps)continue;
  const pv=await ok(W.get('split/'+parent.id,ps),'parent '+parent.name);
  for(const r of pv.rows.filter(r=>r.drill))for(const [cell,x] of Object.entries(r.cells)){
   if(!x.plan)continue;
   const child=org.find(n=>n.id===x.node),cs=sessionFor(org,child);if(!child.responsible)acting++;
   const cv=await ok(W.get('split/'+x.node,cs),'child '+child.name),b=cv.bars.find(b=>b.cell===cell&&b.node===x.node);
   assert.ok(b,`${child.name}: a bar for the segment`);
   assert.equal(b.assigned,x.plan.volume,`${parent.name} → ${child.name}: volume`);
   assert.equal(b.assignedValue,x.plan.value,`${parent.name} → ${child.name}: value worth`);
   checked++;
  }
 }
 assert.ok(checked>=6,'director → senior managers → teams, checked '+checked);assert.ok(acting>=1,'a level without an owner (acting) is checked too');
});

test('the parent changes the number and submits again: the child\'s "to split" is the new number',async()=>{
 // a director segment with two levels below it, to move volume from one to the other
 const org=await W.org();let pick=null;
 for(const d of org.filter(n=>n.type==='DIRECTOR')){const s=S[OWNER[d.responsible]],v=await ok(W.get('split/'+d.id,s),'director');
  for(const b of v.bars){const rows=v.rows.filter(r=>r.drill&&r.cells[b.cell]?.plan&&org.find(n=>n.id===r.cells[b.cell].node)?.responsible);if(rows.length>=2){pick={d,s,v,b,rows};break;}}if(pick)break;}
 assert.ok(pick,'a director segment with two owned levels below');
 const {d,s,b,rows:[a,o]}=pick,cell=b.cell,child=org.find(n=>n.id===a.cells[cell].node);
 await ok(W.post(`split/${d.id}/send`,{act:true},s),'first send');
 const pv=await ok(W.get('split/'+d.id,s),'again'),bar=pv.bars.find(x=>x.cell===cell);
 const up=fixed(D(a.cells[cell].plan.volume)+D('125.50'),2),down=fixed(D(o.cells[cell].plan.volume)-D('125.50'),2);
 const cells=[{cell,version:bar.version,rows:[{child:child.id,volume:up},{child:o.cells[cell].node,volume:down}]}];
 const ask=await W.post(`split/${d.id}/send`,{cells,act:true},s);assert.equal(ask.status,409);assert.equal(ask.body.details.code,'CONFIRM_OVERWRITE');
 await ok(W.post(`split/${d.id}/send`,{cells,act:true,confirm:true},s),'submit again');
 const cv=await ok(W.get('split/'+child.id,S[OWNER[child.responsible]]),child.name);
 assert.equal(fixed(D(cv.bars.find(x=>x.cell===cell).assigned),2),up,`${child.name} splits the new number`);
});

test('Waiting on others counts the levels without an owner and the ones not sent; "nobody is late" only when all submitted',async()=>{
 const org=await W.org(),mine=org.filter(n=>n.parent&&org.find(p=>p.id===n.parent)?.responsible===53&&n.type!=='EMPLOYEE_ASSIGNMENT');
 const h=await ok(W.get('home',S.Muhaned),'home');
 const ownerless=mine.filter(n=>!n.responsible&&org.some(x=>x.parent===n.id));   // levels that split (a team with people)
 assert.ok(ownerless.length>=1,'Muhaned has levels without a Manager');
 for(const n of ownerless){const w=h.waiting.find(x=>x.node===n.id);assert.ok(w,`${n.name} is counted`);assert.equal(w.acting,true);assert.equal(w.canRemind,false);}
 assert.equal(h.acting.length,ownerless.length,'Home says: you split them yourself (acting)');
 assert.ok(h.waiting.length>0,'not "nobody is late" while they have not submitted');
});

test('a prognosis from the daily actuals while no Odoo source is loaded is flagged (NO_SOURCE); a newer source too (NEW_SOURCE)',async()=>{
 const {prognosisFreshness}=await import('../lib/cycle/forecasts.mjs');
 const c={config:{forecastMethod:'TOP_DOWN_TREND_2027'}},db={query};
 assert.equal((await query("SELECT count(*)::int n FROM import_batch WHERE kind='sales_monthly_source' AND state='committed'")).rows[0].n,0,'no Odoo source in this world');
 const fromActuals=await prognosisFreshness(db,c,{id:'r1',created_at:new Date(),cells:[{cell:'x',source:{batch:null,actuals:true}}]});
 assert.equal(fromActuals.stale,true);assert.equal(fromActuals.reason,'NO_SOURCE');
 const plain=await prognosisFreshness(db,c,{id:'r2',created_at:new Date(),cells:[{cell:'x',source:{batch:null,actuals:false}}]});
 assert.equal(plain.stale,false);assert.equal(plain.reason,null);
 assert.equal(await prognosisFreshness(db,{config:{forecastMethod:'CATEGORY_ABC'}},{id:'r3',cells:[]}),null,'only for the top-down prognosis');
 // the Split screen and the Control Tower pass the reason on
 const sv=await ok(W.get('split/'+(await W.director(54)).id,S.Mustapha),'split'),tw=await ok(W.get('tower',S.Admin),'tower');
 assert.ok(!sv.prognosis||'reason' in sv.prognosis);assert.ok(!tw.prognosis||'reason' in tw.prognosis);
});
