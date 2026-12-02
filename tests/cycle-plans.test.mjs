// D-82: plans with a period. Engine (period history, closed months, forecast months, effective months, monthly
// weights) and plan management (no overlap among active plans, archive / unarchive, reset, delete with the typed
// name, cutoff editable until something is submitted, archived plans read-only and hidden from users).
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {D,fixed} from '../lib/engine/decimal.mjs';
import {periodActual,annualActual,effectiveMonths,monthsInPeriod,isFullYear,closedYear} from '../lib/engine/forecast.mjs';
import {eligibleDays} from '../lib/engine/monthly-distribution.mjs';
import {cycleWorld,completeWorkforce,ok,call} from './cycle-world.mjs';

const H1={from:1,to:6},H2={from:7,to:12};
const months=(y,v)=>new Map(Array.from({length:12},(_,i)=>[`${y}-${String(i+1).padStart(2,'0')}`,{value:D(String(v*(i+1))),volume:D(String(i+1))}]));
test('engine: history of a part-year plan is the same months of past years; the full year is unchanged', ()=>{
 const m=months(2025,100),loaded={2025:12};
 assert.equal(fixed(periodActual(m,2025,loaded,H1).value,0),'2100');   // 100×(1+…+6)
 assert.equal(fixed(periodActual(m,2025,loaded,H2).value,0),'5700');
 assert.deepEqual(periodActual(m,2025,loaded,null),annualActual(m,2025,loaded));
 assert.equal(periodActual(m,2025,{2025:5},H1).value,null,'the period is not fully loaded: N/A, never 0');
 assert.ok(isFullYear({from:1,to:12})&&isFullYear(null)&&!isFullYear(H1));
});
test('engine: Closed of a part-year plan = the same months of the closed year (actual + projection)', ()=>{
 const m=months(2026,100),member={employmentStart:'2020-01-01',months:m,daily:null};
 const ctx={year:2027,effectiveCutoff:'2026-10-31',loaded:{2025:12,2026:10},config:{lookbackDays:90},profile:{decIndex:D('1'),indices:Array(12).fill(D('1'))}};
 const full=closedYear(member,ctx),h1=closedYear(member,{...ctx,period:H1}),h2=closedYear(member,{...ctx,period:H2});
 assert.equal(fixed(h1.closed.value,0),'2100','H1 is fully actual');
 assert.equal(fixed(h1.closedAnnual.value,6),fixed(full.closed.value,6),'the annual Closed stays available for the growth rate');
 assert.equal(fixed(D(fixed(h1.closed.value,6))+D(fixed(h2.closed.value,6)),2),fixed(full.closed.value,2),'H1 + H2 = the full Closed year');
});
test('engine: effective months and monthly weights follow the period', ()=>{
 // joins 15 Mar 2027, probation 3 → target start 1 Jul 2027: 0 months in H1, 6 in H2
 assert.equal(effectiveMonths('2027-03-15',3,'DATE_BASED_FULL_MONTHS',2027,H1).months,0);
 assert.equal(effectiveMonths('2027-03-15',3,'DATE_BASED_FULL_MONTHS',2027,H2).months,6);
 assert.equal(effectiveMonths('2027-03-15',3,'DATE_BASED_FULL_MONTHS',2027).months,6);
 assert.equal(effectiveMonths('2020-01-01',3,'DATE_BASED_FULL_MONTHS',2027,H1).months,6,'existing staff: every month of the period');
 assert.equal(monthsInPeriod('2027-04-01',2027,H1),3);
 const d=eligibleDays(2027,null,H1);assert.deepEqual(d.slice(6),[0,0,0,0,0,0]);assert.equal(d[0],31);
});

let W,S;
test.before(async()=>{W=await cycleWorld();S=W.S;await completeWorkforce(W);});
const plans=(s=S.Admin)=>ok(call('plans',{s}),'plans');
const post=(path,data,s=S.Admin)=>call(path,{method:'POST',data,s});
test('active plans never overlap; an archived plan is read-only and hidden from users', async()=>{
 const clash=await post('cycles',{name:'2027 H1',planningYear:2027,fromMonth:1,toMonth:6,historicalCutoffDate:'2026-12-11'});
 assert.equal(clash.status,409);assert.match(clash.body.error,/overlaps/);
 const pv=await ok(call(`plans/${W.id}/preview?action=archive`,{s:S.Admin}),'preview');assert.equal(pv.refused,null);assert.ok(pv.counts.kept.auditEvents>0);
 await ok(post(`plans/${W.id}/archive`,{}),'archive');
 assert.equal((await W.get('',S.Mohamed)).status,404,'hidden from users');
 assert.ok(!(await ok(call('cycles',{s:S.Mohamed}),'list')).some(c=>c.id===W.id));
 const t=await W.table((await W.director(42)).id,null,S.Admin);
 assert.equal((await W.post(`scopes/${(await W.director(42)).id}/allocations`,{cell:t.cell,version:t.scope?.version??1,rows:[]},S.Admin)).status!==200,true,'read-only');
 // the archived period no longer counts: H1 and H2 can be created
 const h1=await ok(post('cycles',{name:'2027 H1',planningYear:2027,fromMonth:1,toMonth:6,historicalCutoffDate:'2026-12-11'}),'H1');
 const h2=await ok(post('cycles',{name:'2027 H2',planningYear:2027,fromMonth:7,toMonth:12,historicalCutoffDate:'2026-12-11'}),'H2');
 assert.equal((await post('cycles',{name:'2027 Q2',planningYear:2027,fromMonth:4,toMonth:6,historicalCutoffDate:'2026-12-11'})).status,409);
 assert.equal((await post(`plans/${W.id}/unarchive`,{})).status,409,'unarchiving would overlap the active plans');
 const list=await plans();assert.deepEqual(list.filter(p=>p.planningYear===2027).map(p=>[p.name,p.period.from,p.period.to,p.state]).sort(),[['2027',1,12,'ARCHIVED'],['2027 H1',1,6,'ACTIVE'],['2027 H2',7,12,'ACTIVE']].sort());
 W.h1=h1.id;W.h2=h2.id;
});
test('a part-year plan shows history and forecasts for its own months', async()=>{
 await ok(post(`cycles/${W.h1}/begin-setup`,{version:(await ok(call('cycles/'+W.h1,{s:S.Admin}),'read')).cycle.version}),'setup H1');
 await ok(post(`cycles/${W.h1}/forecasts/run`,{reason:'test'}),'run H1');
 const f=await ok(call(`cycles/${W.h1}/forecasts`,{s:S.Admin}),'forecasts');
 const m=(await query("SELECT id FROM workforce_member WHERE cycle_id=$1 AND employee_key=53",[W.h1])).rows[0].id,l=f.lines.find(x=>x.member===m);
 const h1Sales=(await query('SELECT sum(revenue)::text v FROM actual_salesperson_month WHERE employee_key=53 AND year=2025 AND month<=6')).rows[0].v;
 assert.equal(D(l.actual2025.value),D(h1Sales),'Actual 2025 = Jan–Jun 2025');
 const s=await ok(call('cycles/'+W.h1,{s:S.Admin}),'summary');assert.deepEqual([s.cycle.name,s.cycle.period.from,s.cycle.period.to],['2027 H1',1,6]);
});
test('reset clears allocation work; cutoff editable until something is submitted; delete needs the typed name and keeps the audit', async()=>{
 const pv=await ok(call(`plans/${W.h2}/preview?action=reset`,{s:S.Admin}),'preview');assert.equal(pv.refused,'NOT_ALLOCATING');
 assert.equal((await post(`plans/${W.h2}/delete`,{name:'wrong'})).status,422);
 const audit=(await query('SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1',[W.h2])).rows[0].n;
 const d=await ok(post(`plans/${W.h2}/delete`,{name:'2027 H2'}),'delete');assert.match(d.backup,/\.dump$/);
 assert.equal((await query('SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1',[W.h2])).rows[0].n,audit+1,'audit kept, the delete logged');
 assert.equal((await call('cycles/'+W.h2,{s:S.Admin})).status,410,'a deleted plan is gone (D-97: "deleted by the Admin")');
 assert.equal((await plans()).find(p=>p.id===W.h2),undefined,'gone from the plans list (D-97: removed, not hidden)');
 assert.equal((await query('SELECT count(*)::int n FROM planning_cycle WHERE id=$1',[W.h2])).rows[0].n,0,'plan row removed');
 for(const t of ['plan_version','workforce_member','org_node','cycle_forecast_run','cycle_config_version','seasonality_profile','reference_target','allocation'])
  assert.equal((await query(`SELECT count(*)::int n FROM ${t} WHERE cycle_id=$1`,[W.h2])).rows[0].n,0,t+' of the deleted plan removed');
 // the archived full-year plan: unarchive is possible again after H1 is archived too? No — H1 still overlaps.
 assert.equal((await post(`plans/${W.id}/unarchive`,{})).status,409);
 // reset of a plan in target allocation (the world's full-year plan, unarchived after archiving H1)
 await ok(post(`plans/${W.h1}/archive`,{}),'archive H1');await ok(post(`plans/${W.id}/unarchive`,{}),'unarchive 2027');
 const dir=await W.director(42),t=await W.table(dir.id,null,S.Mohamed),team=t.rows.find(r=>r.isScope);
 await W.allocate(dir.id,t.cell,[{child:team.id,value:'1000'}],S.Mohamed);
 const cut=await ok(post(`cycles/${W.id}/cutoff`,{historicalCutoffDate:'2026-12-01',version:(await W.read()).cycle.version}),'cutoff');assert.ok(cut.run);
 const rp=await ok(call(`plans/${W.id}/preview?action=reset`,{s:S.Admin}),'preview reset');assert.equal(rp.refused,null);assert.ok(rp.counts.allocations>=1);
 await ok(post(`plans/${W.id}/reset`,{}),'reset');
 assert.equal((await query("SELECT count(*)::int n FROM allocation WHERE cycle_id=$1 AND source<>'REFERENCE'",[W.id])).rows[0].n,0);
 assert.equal((await W.table(dir.id,t.cell,S.Mohamed)).balance.assigned!==null,true,'the director keeps the assigned target');
 assert.equal((await W.read()).cycle.status,'TARGET_ALLOCATION');
 assert.ok((await query("SELECT 1 FROM audit_event WHERE cycle_id=$1 AND action='PLAN_RESET'",[W.id])).rowCount);
 // once something is submitted the cutoff is fixed
 const tri=await W.team('TK-TRI-BC-01'),cell=W.cell('TIKA','B2C'),dt=await W.table(dir.id,cell,S.Mohamed);
 await W.allocate(dir.id,cell,[{child:tri.id,value:'100000'}],S.Mohamed);
 await ok(W.post(`scopes/${tri.id}/acting`,{action:'start'},S.Mohamed),'act');
 const tt=await W.table(tri.id,cell,S.Mohamed);await W.allocate(tri.id,cell,[{child:tt.rows[0].id,value:'100000'}],S.Mohamed);
 await ok(W.submit(tri.id,S.Mohamed),'submit team');
 assert.equal((await post(`cycles/${W.id}/cutoff`,{historicalCutoffDate:'2026-12-05',version:(await W.read()).cycle.version})).status,409);
 assert.equal((await post(`plans/${W.id}/archive`,{},S.Mohamed)).status,403,'Admin only');
});
