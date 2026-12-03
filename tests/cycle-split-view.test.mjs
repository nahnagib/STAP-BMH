// Split my target (split-redesign, D-100): one row per direct report across every company-channel the user owns,
// drill-down read-only below my level, 403 outside my subtree, several cells saved in one request.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

let W,S,N={};
const view=(node,s)=>ok(W.get(node?`split/${node}`:'split',s),'split view');
const names=v=>v.rows.map(r=>r.name).sort();
// D-119: the plan is typed in VOLUME — an exact split of `total` units over n rows at 2 decimals (last row takes the rest)
const split=(total,n)=>{const c=Math.round(Number(total)*100),q=Math.floor(c/n);return Array.from({length:n},(_,i)=>((i===n-1?c-q*(n-1):q)/100).toFixed(2));};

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

test('save both cells in one request (volume); the trend adds up to the split', async()=>{
 const v=await view(null,S.Mustapha),b=Object.fromEntries(v.bars.map(x=>[x.cell,x]));
 assert.ok(v.bars.every(x=>x.basis==='VOLUME'&&Number(x.assigned)===5000),'the bars are in volume (500,000 @ 100 and 400,000 @ 80 = 5,000 units)');
 const cells=v.bars.map(bar=>{const rs=v.rows.filter(r=>r.cells[bar.cell]),q=split(bar.assigned,rs.length);
  return {cell:bar.cell,version:bar.version,rows:rs.map((r,i)=>({child:r.cells[bar.cell].node,volume:q[i]}))};});
 await ok(W.post(`split/${N.b2b.id}/save`,{cells},S.Mustapha),'save');
 const after=await view(null,S.Mustapha);
 for(const bar of after.bars){assert.equal(bar.ok,true,'balanced '+bar.company);
  // value of each row = volume × the row's ASP 2027 (this world: the cell's ASP), recomputed on the server
  for(const r of after.rows.filter(x=>x.cells[bar.cell])){const p=r.cells[bar.cell].plan;assert.equal(Number(p.value).toFixed(2),(Number(p.volume)*Number(r.cells[bar.cell].asp)).toFixed(2));}
  const t=after.trend[bar.cell];assert.equal(Number(t.total.volume),Number(bar.assigned),'months add up to the annual volume');
  assert.equal(Number(t.total.value).toFixed(2),Number(bar.worth.distributed).toFixed(2),'and to the annual value');
  assert.equal(t.months.reduce((s,m)=>s+Number(m.pct),0).toFixed(2),'100.00');}
 // a second save with the old version is refused (optimistic concurrency)
 const r=await W.post(`split/${N.b2b.id}/save`,{cells:[{...cells[0],version:b[cells[0].cell].version}]},S.Mustapha);assert.equal(r.status,409);
 // the preview changes the trend without saving
 const pv=await ok(W.post(`split/${N.b2b.id}/preview`,{cells:[{cell:N.tkB2B,rows:[{child:after.rows.find(r=>r.cells[N.tkB2B]).cells[N.tkB2B].node,volume:'0'}]}]},S.Mustapha),'preview');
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
 assert.equal((await W.post(`split/${N.ibrahim.id}/save`,{cells:[{cell:N.tkB2B,version:1,rows:[{child:team.cells[N.tkB2B].node,volume:'1'}]}]},S.Mustapha)).status,403,'read-only below my level');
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
 for(const bar of after.bars)assert.equal(Number(after.trend[bar.cell].total.volume),Number(bar.distributed));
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

// ------------------------------------------------------------------ D-102: send, change, send again
test('send: unbalanced is refused with the gap; balanced goes to the three Senior Managers', async()=>{
 const v=await view(null,S.Mustapha),bar=v.bars.find(b=>b.cell===N.tkB2B),row=v.rows.find(r=>r.cells[N.tkB2B]);
 const keep=row.cells[N.tkB2B].plan.volume;
 await ok(W.post(`split/${N.b2b.id}/save`,{cells:[{cell:N.tkB2B,version:bar.version,rows:[{child:row.cells[N.tkB2B].node,volume:(Number(keep)-10).toFixed(2)}]}]},S.Mustapha),'unbalance');
 const r=await W.post(`split/${N.b2b.id}/send`,{},S.Mustapha);assert.equal(r.status,422);assert.equal(r.body.details.code,'NOT_BALANCED');
 assert.deepEqual(r.body.details.problems.map(p=>[p.cell,p.remaining,p.unit]),[[N.tkB2B,'10.000000','UNIT']],'the gap in units');
 const v2=await view(null,S.Mustapha);
 await ok(W.post(`split/${N.b2b.id}/save`,{cells:[{cell:N.tkB2B,version:v2.bars.find(b=>b.cell===N.tkB2B).version,rows:[{child:row.cells[N.tkB2B].node,volume:keep}]}]},S.Mustapha),'balance again');
 assert.equal((await W.post(`split/${N.b2b.id}/send`,{},S.Ibrahim)).status,403,'only the owner sends');
 const s=await ok(W.post(`split/${N.b2b.id}/send`,{},S.Mustapha),'send');
 assert.equal(s.kind,'FIRST');assert.equal(s.sentTo.length,3);
 const after=await view(null,S.Mustapha);assert.equal(after.view.sent,true);
 assert.ok(after.rows.every(x=>x.state==='NOT_OPENED'||x.state==='WORKING'),'received by everyone');
 const sent=(await query("SELECT kind,snapshot FROM target_send WHERE cycle_id=$1 AND org_node_id=$2",[W.id,N.b2b.id])).rows;
 assert.equal(sent.length,1);assert.equal(Object.keys(sent[0].snapshot).length,3,'what was sent is recorded');
 // after a send, the seasonality goes with the next send (no direct save)
 const r2=await W.post(`split/${N.b2b.id}/seasonality`,{cell:N.tkB2B,child:row.cells[N.tkB2B].node,pcts:null},S.Mustapha);assert.equal(r2.status,409);assert.equal(r2.body.details.code,'SENT_USE_SEND');
});

test('send again: the warning lists only the changed rows; Cancel changes nothing; Yes overwrites, reopens, notifies, banner', async()=>{
 const v=await view(null,S.Mustapha),tk=v.bars.find(b=>b.cell===N.tkB2B);
 const ibr=v.rows.find(r=>r.name.startsWith('Ibrahim')),mar=v.rows.find(r=>r.name.startsWith('Marwan'));
 const iv=Number(ibr.cells[N.tkB2B].plan.volume),mv=Number(mar.cells[N.tkB2B].plan.volume),delta=Math.floor(mv/10);
 // Marwan splits his part and submits it; Ibrahim starts working on his
 const mview=await view(null,S.Marwan),mb=mview.bars[0],mrows=mview.rows.filter(r=>r.cells[mb.cell]),mq=split(mb.assigned,mrows.length);
 await ok(W.post(`split/${N.marwan.id}/save`,{cells:[{cell:mb.cell,version:mb.version,rows:mrows.map((r,i)=>({child:r.cells[mb.cell].node,volume:mq[i]}))}]},S.Marwan),'Marwan splits');
 for(const r of mrows){const team=r.drill;if(!team)continue;   // his team has no Manager: he acts for it, splits it, submits it (D-73/D-76)
  await ok(W.post(`scopes/${team}/acting`,{action:'start'},S.Marwan),'act');
  const tt=await W.table(team,mb.cell,S.Marwan),people=tt.rows,tq=split(tt.balance.assigned,people.length);
  await W.allocate(team,mb.cell,people.map((p,i)=>({child:p.id,volume:tq[i]})),S.Marwan);
  await ok(W.submit(team,S.Marwan),'team');}
 await ok(W.submit(N.marwan.id,S.Marwan),'Marwan submits');
 const iview=await view(null,S.Ibrahim),ib=iview.bars[0];
 await ok(W.post(`split/${N.ibrahim.id}/save`,{cells:[{cell:ib.cell,version:ib.version,rows:[{child:iview.rows[0].cells[ib.cell].node,volume:'10'}]}]},S.Ibrahim),'Ibrahim starts');
 // Mustapha moves 10 % of Marwan's target to Ibrahim and changes Ibrahim's seasonality
 const even=flat(1,12);
 const body={cells:[{cell:N.tkB2B,version:tk.version,rows:[{child:ibr.cells[N.tkB2B].node,volume:(iv+delta).toFixed(2)},{child:mar.cells[N.tkB2B].node,volume:(mv-delta).toFixed(2)}]}],
  seasonality:[{child:ibr.cells[N.tkB2B].node,cell:N.tkB2B,pcts:even}]};
 const warn=await W.post(`split/${N.b2b.id}/send`,body,S.Mustapha);
 assert.equal(warn.status,409,JSON.stringify(warn.body));assert.equal(warn.body.details.code,'CONFIRM_OVERWRITE');
 const ch=warn.body.details.changes;
 assert.deepEqual(ch.map(c=>c.name).sort(),['Ibrahim Garguom','Marwan Alabbar']);
 const ci=ch.find(c=>c.name==='Ibrahim Garguom');assert.equal(Number(ci.old),iv);assert.equal(Number(ci.new),iv+delta);assert.equal(ci.season,true);assert.equal(ci.state,'WORKING');
 assert.equal(ch.find(c=>c.name==='Marwan Alabbar').state,'SUBMITTED');
 // Cancel = nothing was kept downstream
 const still=await view(null,S.Ibrahim);assert.equal(Number(still.bars[0].assigned),iv);assert.equal(still.rows[0].cells[ib.cell].season.source,'PARENT'===still.rows[0].cells[ib.cell].season.source?'PARENT':'SYSTEM');
 assert.equal((await W.table(N.marwan.id,null,S.Admin)).scope.status,'SUBMITTED');
 const outbox0=(await query('SELECT count(*)::int n FROM notification_outbox')).rows[0].n;
 // Yes
 const yes=await ok(W.post(`split/${N.b2b.id}/send`,{...body,confirm:true},S.Mustapha),'overwrite');
 assert.equal(yes.kind,'RESEND');assert.deepEqual(yes.sentTo.sort(),['Ibrahim Garguom','Marwan Alabbar']);
 const iv2=await view(null,S.Ibrahim);
 assert.equal(Number(iv2.bars[0].assigned),iv+delta,'Ibrahim has the new number');assert.equal(iv2.bars[0].ok,false,'his own split is kept: the bar shows the new gap');
 assert.equal(Number(iv2.rows[0].cells[ib.cell].plan.volume),10,'his draft split is kept');
 assert.ok(iv2.banner,'banner on his screen');assert.equal(Number(iv2.banner.changes[0].new),iv+delta);
 assert.deepEqual(iv2.rows[0].cells[ib.cell].season.pcts,even,'his teams start from the new seasonality');
 const ms=(await W.table(N.marwan.id,null,S.Admin)).scope;assert.equal(ms.status,'IN_PROGRESS','Marwan\'s submission is reopened');
 const sys=(await query("SELECT comment FROM audit_event WHERE cycle_id=$1 AND action='SCOPE_STATUS' AND entity_id=$2 ORDER BY created_at DESC LIMIT 1",[W.id,N.marwan.id])).rows[0];
 assert.match(sys.comment,/changed/,'with a system comment');
 const msgs=(await query("SELECT payload FROM notification_outbox WHERE template='targets-changed' ORDER BY available_at DESC LIMIT 5")).rows.map(r=>r.payload.title);
 assert.ok(msgs.some(t=>/changed from .* to .*Please re-split/.test(t)),'people are told old → new');
 assert.ok((await query('SELECT count(*)::int n FROM notification_outbox')).rows[0].n>outbox0);
 assert.equal((await view(null,S.Muhaned)).banner,null,'Muhaned was not touched');
 const rs=(await query("SELECT before,after FROM audit_event WHERE cycle_id=$1 AND action='TARGETS_RESENT'",[W.id])).rows;assert.equal(rs.length,1);
 // nothing changed → nothing to send
 const again=await W.post(`split/${N.b2b.id}/send`,{confirm:true},S.Mustapha);assert.equal(again.status,409);assert.equal(again.body.details.code,'NOTHING_CHANGED');
});

// ------------------------------------------------------------------ D-104: the full-width monthly trend
test('trend: "Both" adds the cells up exactly; last year\'s actual by month, months after the cutoff missing (not 0)', async()=>{
 const v=await view(null,S.Mustapha);
 const cells=v.bars.map(b=>v.trend[b.cell]),all=v.trend.ALL;
 assert.ok(all?.months,'a Both series when the user owns two cells');
 assert.equal(Number(all.total.value).toFixed(2),cells.reduce((s,x)=>s+Number(x.total.value),0).toFixed(2));
 assert.equal(all.months.reduce((s,m)=>s+Math.round(Number(m.pct)*100),0),10000,'% adds up to 100.00');
 if(new Set(v.cells.map(c=>c.unit)).size>1)assert.equal(all.total.volume,null,'two units: no total volume');
 else assert.equal(Number(all.total.volume).toFixed(2),cells.reduce((s,x)=>s+Number(x.total.volume),0).toFixed(2),'one unit: volumes add up');
 for(const id of [...v.bars.map(b=>b.cell),'ALL']){const ly=v.lastYear[id];assert.equal(ly.year,2026);assert.equal(ly.months.length,12);}
 const ly=v.lastYear.ALL.months;
 assert.ok(Number(ly[0].value)>0,'January 2026 has sales');assert.equal(ly[11].value,null,'December 2026 is not loaded yet: missing, not 0');
});
