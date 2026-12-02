// Split my target (split-redesign, D-100): one row per direct report across every company-channel the user owns,
// drill-down read-only below my level, 403 outside my subtree, several cells saved in one request.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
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

// ------------------------------------------------------------------ D-101: seasonality per row
const flat=(from,to,first)=>{const a=Array(12).fill('0.00');const n=to-from+1;for(let m=from;m<=to;m++)a[m-1]=(10000/n/100).toFixed(2);
 const s=a.reduce((x,y)=>x+Math.round(Number(y)*100),0);a[to-1]=((Number(a[to-1])*100+(10000-s))/100).toFixed(2);if(first)a[from-1]=first;return a;};
test('seasonality: one row only, total must be 100.00, reset gives the default back, audited', async()=>{
 const v=await view(null,S.Mustapha),ibr=v.rows.find(r=>r.name.startsWith('Ibrahim')),mar=v.rows.find(r=>r.name.startsWith('Marwan'));
 const cell=N.tkB2B,ic=ibr.cells[cell],before=mar.cells[cell].season;
 assert.equal(ic.season.custom,false);assert.equal(ic.season.source,'SYSTEM');
 assert.equal(ic.season.default.reduce((s,x)=>s+Math.round(Number(x)*100),0),10000,'the default adds up to 100.00');
 const even=flat(1,12);
 // wrong totals and values are refused with the reason
 const bad=[...even];bad[0]=(Number(bad[0])+1).toFixed(2);
 const r1=await W.post(`split/${N.b2b.id}/seasonality`,{cell,child:ic.node,pcts:bad},S.Mustapha);assert.equal(r1.status,422);assert.equal(r1.body.details.code,'SEASON_TOTAL');
 const r2=await W.post(`split/${N.b2b.id}/seasonality`,{cell,child:ic.node,pcts:[...even.slice(0,11),'8.333']},S.Mustapha);assert.equal(r2.status,422);
 const r3=await W.post(`split/${N.ibrahim.id}/seasonality`,{cell,child:ic.node,pcts:even},S.Ibrahim);assert.equal(r3.status,403,'Ibrahim cannot set his own row');
 await ok(W.post(`split/${N.b2b.id}/seasonality`,{cell,child:ic.node,pcts:even},S.Mustapha),'set');
 const after=await view(null,S.Mustapha),ic2=after.rows.find(r=>r.name.startsWith('Ibrahim')).cells[cell];
 assert.equal(ic2.season.custom,true);assert.deepEqual(ic2.season.pcts,even);
 assert.deepEqual(after.rows.find(r=>r.name.startsWith('Marwan')).cells[cell].season,before,'only that row changed');
 // the child inherits it as its default: Ibrahim's teams start with Mustapha's seasonality for him
 const iv=await view(N.ibrahim.id,S.Ibrahim);
 for(const r of iv.rows){assert.equal(r.cells[cell].season.source,'PARENT');assert.deepEqual(r.cells[cell].season.pcts,even);}
 // months of the trend still add up exactly to the annual
 for(const bar of after.bars)assert.equal(Number(after.trend[bar.cell].total.value),Number(bar.distributed));
 // audited, then reset → default again
 const {rows:[a]}=await query("SELECT before,after FROM audit_event WHERE cycle_id=$1 AND action='SEASONALITY_SET' ORDER BY created_at DESC LIMIT 1",[W.id]);
 assert.equal(a.before.pcts,null);assert.deepEqual(a.after.pcts,even);
 await ok(W.post(`split/${N.b2b.id}/seasonality`,{cell,child:ic.node,pcts:null},S.Mustapha),'reset');
 assert.equal((await view(null,S.Mustapha)).rows.find(r=>r.name.startsWith('Ibrahim')).cells[cell].season.custom,false);
});
test('seasonality: monthly targets follow the row and add up exactly (engine)', async()=>{
 const {monthsByPcts}=await import('../lib/cycle/finalize.mjs');const {D,fixed,sum}=await import('../lib/engine/decimal.mjs');
 const c={planning_year:2027,forecast_start_date:'2027-01-01',forecast_end_date:'2027-12-31',config:{moneyDecimals:2,volumeDecimals:2}};
 const pcts=flat(1,12,null).map(x=>D(x));pcts[11]=D('0');pcts[0]=D(fixed(pcts[0]+D(flat(1,12)[11]),2));
 const m=monthsByPcts(c,pcts,{value:D('1000000.01'),volume:null});
 assert.equal(fixed(sum(m.values),2),'1000000.01');assert.equal(fixed(m.values[11],2),'0.00','a 0 % month gets nothing');
 const hire=monthsByPcts(c,flat(1,12).map(x=>D(x)),{value:D('1200'),volume:null},'2027-07-01');
 assert.equal(fixed(sum(hire.values),2),'1200.00');assert.ok(hire.values.slice(0,6).every(x=>x===0n),'no month before the start');
});
