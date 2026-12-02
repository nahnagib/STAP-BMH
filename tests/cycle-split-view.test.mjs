// Split my target (split-redesign, D-100): one row per direct report across every company-channel the user owns,
// drill-down read-only below my level, 403 outside my subtree, several cells saved in one request.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

let W,S,N={};
const view=(node,s)=>ok(W.get(node?`split/${node}`:'split',s),'split view');
const names=v=>v.rows.map(r=>r.name).sort();

test.before(async()=>{
 W=await cycleWorld();S=W.S;await completeWorkforce(W);
 N.b2b=await W.director(54);N.tkB2B=W.cell('TIKA','B2B');N.mjB2B=W.cell('MAJAAL','B2B');
 const org=await W.org();N.ibrahim=org.find(n=>n.type==='MANAGER'&&n.responsible===34);N.marwan=org.find(n=>n.type==='MANAGER'&&n.responsible===37);
});

test('Director: exactly one row per Senior Manager across both companies, one bar per company-channel', async()=>{
 const v=await view(null,S.Mustapha);
 assert.equal(v.view.id,N.b2b.id,'opens on the Director level');
 assert.deepEqual(names(v),['Ibrahim Garguom','Marwan Alabbar','Muhaned Eljahawi'].sort().map(x=>v.rows.find(r=>r.name===x)?.name??x));
 assert.equal(v.rows.length,3);
 assert.deepEqual(v.bars.map(b=>[b.company,b.channel]).sort(),[['MAJAAL','B2B'],['TIKA','B2B']]);
 const muh=v.rows.find(r=>r.name.startsWith('Muhaned')),ibr=v.rows.find(r=>r.name.startsWith('Ibrahim'));
 assert.deepEqual(Object.keys(muh.cells),[N.mjB2B],'Muhaned works in Majaal only');
 assert.deepEqual(Object.keys(ibr.cells),[N.tkB2B],'Ibrahim works in Tika only');
 assert.ok(ibr.totals.closed.value!==null&&ibr.totals.forecast.value!==null,'history and forecast are filled');
 assert.equal(v.view.editable,true);assert.equal(v.view.mine,true);
 assert.equal(v.path.length,1);
});

test('save both cells in one request; the trend adds up to the split', async()=>{
 const v=await view(null,S.Mustapha),b=Object.fromEntries(v.bars.map(x=>[x.cell,x]));
 const cells=v.bars.map(bar=>{const rs=v.rows.filter(r=>r.cells[bar.cell]),n=rs.length,a=Number(bar.assigned);
  return {cell:bar.cell,version:bar.version,rows:rs.map((r,i)=>({child:r.cells[bar.cell].node,value:String(i===n-1?a-Math.floor(a/n)*(n-1):Math.floor(a/n))}))};});
 await ok(W.post(`split/${N.b2b.id}/save`,{cells},S.Mustapha),'save');
 const after=await view(null,S.Mustapha);
 for(const bar of after.bars){assert.equal(bar.ok,true,'balanced '+bar.company);
  const t=after.trend[bar.cell];assert.equal(Number(t.total.value),Number(bar.assigned),'months add up to the annual');
  assert.equal(t.months.reduce((s,m)=>s+Number(m.pct),0).toFixed(2),'100.00');}
 // a second save with the old version is refused (optimistic concurrency)
 const r=await W.post(`split/${N.b2b.id}/save`,{cells:[{...cells[0],version:b[cells[0].cell].version}]},S.Mustapha);assert.equal(r.status,409);
 // the preview changes the trend without saving
 const pv=await ok(W.post(`split/${N.b2b.id}/preview`,{cells:[{cell:N.tkB2B,rows:[{child:after.rows.find(r=>r.cells[N.tkB2B]).cells[N.tkB2B].node,value:'0'}]}]},S.Mustapha),'preview');
 assert.ok(Number(pv.trend[N.tkB2B].total.value)<Number(after.trend[N.tkB2B].total.value));
});

test('drill-down: the Director sees Ibrahim\'s teams read-only; outside the subtree is 403', async()=>{
 const v=await view(N.ibrahim.id,S.Mustapha);
 assert.equal(v.view.editable,false);assert.equal(v.view.mine,false);
 assert.equal(v.view.owner,'Ibrahim Garguom');
 assert.deepEqual(v.path.map(p=>p.name),['Mustapha Shaddad','Ibrahim Garguom']);
 assert.ok(v.rows.length>=2&&v.rows.every(r=>r.type==='TEAM'),'his teams, one row each');
 const own=await view(null,S.Ibrahim);assert.equal(own.view.id,N.ibrahim.id);assert.equal(own.view.mine,true);
 assert.equal((await W.get(`split/${N.ibrahim.id}`,S.Marwan)).status,403,'Marwan cannot open Ibrahim');
 assert.equal((await W.get(`split/${N.b2b.id}`,S.Ibrahim)).status,403,'Ibrahim cannot open his Director');
 assert.equal((await W.post(`split/${N.ibrahim.id}/save`,{cells:[]},S.Mustapha)).status,200,'an empty save changes nothing');
 const team=v.rows[0];
 assert.equal((await W.post(`split/${N.ibrahim.id}/save`,{cells:[{cell:N.tkB2B,version:1,rows:[{child:team.cells[N.tkB2B].node,value:'1'}]}]},S.Mustapha)).status,403,'read-only below my level');
});
