// SPLIT_CLEANUP Part 3: Seasonality "Fill for me" on the Split screen. The server suggests the %s for one row in one
// segment (a preview: nothing stored); each option adds to exactly 100.00 with the rounding on the largest month (Equal:
// on the last month); "Same as 2026" follows the row's own monthly sales; a new person without history falls back to
// the segment's seasonality and says so; Apply = the existing save, after which the row's months (the chart) change.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {query,pool} from '../lib/db.mjs';
import {D,fixed} from '../lib/engine/decimal.mjs';
import {salesPcts,averagePcts} from '../lib/engine/seasonality.mjs';
import {cycleWorld,completeWorkforce,allocateAll,ok,call,OWNER} from './cycle-world.mjs';

const cents=p=>p.reduce((a,x)=>a+Math.round(Number(x)*100),0);
const M=[1,2,3,4,5,6,7,8,9,10,11,12];
test('engine: shares of the plan months, 2 decimals, Σ = 100.00 with the rounding on the largest month; a missing month = no share',()=>{
 const p=salesPcts([1,1,1,1,1,1,1,1,1,1,1,4].map(x=>D(String(x))),M);
 assert.equal(cents(p),10000);assert.equal(p[0],'6.67');assert.equal(p[11],'26.63','the rounding sits on the largest month');
 assert.equal(salesPcts([null,...Array(11).fill(D('1'))],M),null,'a month not loaded is never a 0 share');
 assert.equal(salesPcts(Array(12).fill(D('0')),M),null,'nothing sold: no share');
 assert.equal(salesPcts([D('-5'),...Array(11).fill(D('1'))],M)[0],'0.00','returns count as 0');
 const avg=averagePcts([p,null,salesPcts(Array(12).fill(D('1')),M)],M);assert.equal(cents(avg),10000);assert.equal(avg[0],'7.52','(6.67 + 8.37) ÷ 2: the flat year has its rounding on January');
});

let W,S,lead,view,rowA,rowB,cell;
test.before(async()=>{W=await cycleWorld();S=W.S;await completeWorkforce(W);await allocateAll(W);
 // a level whose rows are salespeople with history, in one segment with at least two rows
 const org=await W.org();
 for(const n of org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.responsible&&OWNER[n.responsible])){
  const v=await ok(W.get('split/'+n.id,S[OWNER[n.responsible]]),'split');
  for(const c of v.cells){const rs=v.rows.filter(r=>r.cells[c.id]&&r.memberId&&!r.planned&&r.cells[c.id].columns.closed.value!==null);
   if(rs.length>=2){lead=OWNER[n.responsible];view=v;cell=c.id;[rowA,rowB]=rs;break;}}
  if(view)break;}
 assert.ok(view,'a level with two salespeople with history');
});
test.after(()=>pool.end());
const fill=(method,from,row=rowA,s=S[lead],c=cell)=>W.post(`split/${view.view.id}/season-fill`,{cell:c,child:row.cells[c].node,method,from},s);

test('each option previews 12 %s adding to exactly 100.00, without storing anything',async()=>{
 const before=(await query('SELECT count(*)::int n FROM row_seasonality')).rows[0].n;
 for(const m of ['SYSTEM','SAME_2026','AVG_3Y','EQUAL']){const r=await ok(fill(m),m);
  assert.equal(r.pcts.length,12);assert.ok(r.pcts.every(x=>/^\d{1,3}\.\d{2}$/.test(x)),m+': 2 decimals');assert.equal(cents(r.pcts),10000,m+': Σ = 100.00');
  assert.deepEqual(r.old,rowA.cells[cell].season.pcts,m+': the old %s for the preview');}
 assert.equal((await query('SELECT count(*)::int n FROM row_seasonality')).rows[0].n,before,'a preview stores nothing');
 const eq=(await ok(fill('EQUAL'))).pcts;assert.deepEqual(eq.slice(0,11),Array(11).fill('8.33'));assert.equal(eq[11],'8.37','Equal: the last month takes the rounding');
 const sys=(await ok(fill('SYSTEM'))).pcts;assert.notDeepEqual(sys,eq,'the system seasonality is not flat');
});
test('"Same as 2026" follows the row\'s own monthly sales of the closed year (Jan–Nov actual)',async()=>{
 const r=await ok(fill('SAME_2026'));assert.equal(r.fallback,false);
 const keys=(await query('SELECT e.key FROM workforce_member w JOIN employee e ON e.key=w.employee_key WHERE w.id=$1',[rowA.memberId])).rows.map(x=>x.key);
 const y=view.cycle.year-1,s=(await query('SELECT month,sum(revenue)::numeric v FROM actual_salesperson_month WHERE year=$1 AND employee_key=ANY($2) AND month<=11 GROUP BY month ORDER BY month',[y,keys])).rows;
 assert.ok(s.length>=2,'the row has monthly sales');
 const [a1,a2]=s,v1=Number(a1.v),v2=Number(a2.v),p1=Number(r.pcts[a1.month-1]),p2=Number(r.pcts[a2.month-1]);
 assert.ok(Math.abs(p1/p2-v1/v2)<0.02*v1/v2+0.01,`month ${a1.month}:${a2.month} share ${p1}:${p2} follows sales ${v1}:${v2}`);
 for(let m=1;m<a1.month;m++)assert.equal(r.pcts[m-1],'0.00',`month ${m}: loaded with no sale (before joining) = 0.00, not missing`);
 const a=await ok(fill('AVG_3Y'));assert.equal(a.fallback,false);assert.notDeepEqual(a.pcts,(await ok(fill('EQUAL'))).pcts);
});
test('Copy from another row or the segment',async()=>{
 assert.deepEqual((await ok(fill('COPY',rowB.cells[cell].node))).pcts,rowB.cells[cell].season.pcts,'another person');
 assert.deepEqual((await ok(fill('COPY','SEGMENT'))).pcts,rowA.cells[cell].season.default,'the segment = what the row uses by default');
 assert.equal((await fill('COPY','00000000-0000-0000-0000-000000000000')).status,400,'only a row of this split');
});
test('a new person without history falls back to the segment seasonality and says so',async()=>{
 const org=await W.org();let done=false;
 for(const n of org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.responsible&&OWNER[n.responsible])){
  const v=await ok(W.get('split/'+n.id,S[OWNER[n.responsible]]),'split');const hire=v.rows.find(r=>r.planned);if(!hire)continue;
  const c=Object.keys(hire.cells)[0];
  const r=await ok(W.post(`split/${v.view.id}/season-fill`,{cell:c,child:hire.cells[c].node,method:'SAME_2026'},S[OWNER[n.responsible]]),'hire');
  assert.equal(r.fallback,true);assert.equal(r.source,'SEGMENT');assert.deepEqual(r.pcts,hire.cells[c].season.default);assert.equal(cents(r.pcts),10000);
  done=true;break;}
 assert.ok(done,'the planned hire was checked');
});
test('Apply saves through the existing seasonality save; the row\'s months (chart) change; others are refused',async()=>{
 const r=await ok(fill('EQUAL'));
 await ok(W.post(`split/${view.view.id}/seasonality`,{cell,child:rowA.cells[cell].node,pcts:r.pcts},S[lead]),'apply');
 const v=await ok(W.get('split/'+view.view.id,S[lead]),'after');const x=v.rows.find(y=>y.key===rowA.key).cells[cell];
 assert.equal(x.season.custom,true);assert.deepEqual(x.season.pcts,r.pcts);
 assert.notDeepEqual(v.trend[cell].months.map(m=>m.value),view.trend[cell].months.map(m=>m.value),'the monthly trend follows');
 // the same check as opening the level: whoever cannot open this split cannot fill it either
 let refused=0;for(const [name,s] of Object.entries(S)){if((await W.get('split/'+view.view.id,s)).status===200)continue;
  assert.notEqual((await fill('SYSTEM',null,rowA,s)).status,200,name+' cannot open this level, so cannot fill it');refused++;}
 assert.ok(refused>=1,'someone outside this level was checked');
 assert.equal((await fill('NOPE')).status,400);
});
test('the panel: a "Fill for me" menu with the five options, a preview (old → new) with Apply / Cancel, Reset kept (source)',()=>{
 const sv=fs.readFileSync(new URL('../app/cycle/split-screen.js',import.meta.url),'utf8');
 assert.match(sv,/SEASON_FILL=\['SYSTEM','SAME_2026','AVG_3Y','EQUAL'\]/);assert.match(sv,/'sv\.sfill\.COPY'/);
 assert.match(sv,/sv-fill-preview/);assert.match(sv,/'sv\.sfill\.old'[\s\S]*'sv\.sfill\.new'/);assert.match(sv,/onClick=\{applyFill\}/);
 assert.match(sv,/'sv\.season\.reset'/,'Reset to system stays');assert.match(sv,/'sv\.sfill\.fallback'/);
});
