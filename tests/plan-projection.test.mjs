// Forecast and Prognosis in the split tables, through the API: every level adds up exactly from its seats, each seat
// shows its working, and a vacant seat's planned hire month and rank drive its numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query,pool} from '../lib/db.mjs';
import {toMilli} from '../lib/format.mjs';
import {call,ok,planWorld,planTools} from './plan-world.mjs';

let S,T;
const sum=a=>a.reduce((x,v)=>x+toMilli(v),0n);
test.before(async()=>{
 S=await planWorld();T=planTools(S);
 // made-up actuals for the two seats of فريق المعرض الرئيسي: 2025 in full, 2026 up to October
 for(const [e,v25,v26] of [[63,30000,33000],[47,20000,21000]])for(const [y,v,n] of [[2025,v25,12],[2026,v26,10]])
  for(let m=1;m<=n;m++)await query("INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue) VALUES($1,$2,$3,'MJ-BEN-BC-01',$4)",[y,m,e,v]);
 await ok(call('plan/start',{method:'POST',s:S.Admin}),'start');await T.refresh();
});
test.after(()=>pool.end());

test('every level shows Forecast and Prognosis that add up exactly from its seats, with the working per seat',async()=>{
 const team=await T.detail('فريق المعرض الرئيسي',S.Samar);
 const seat=team.children.find(c=>c.key==='MJ-BEN-BC-01-S63');
 assert.ok(toMilli(seat.forecast.annual)>0n);assert.equal(sum(seat.forecast.months),toMilli(seat.forecast.annual),'months add up to the year');
 assert.ok(seat.forecast.working.some(t=>t.startsWith('Forecast ')),'the working is shown');assert.ok(seat.prognosis.working[0].startsWith('P = '));
 assert.equal(sum(team.children.map(c=>c.forecast.annual)),toMilli(team.reference.forecast.annual),'team = Σ seats');
 assert.equal(sum(team.children.map(c=>c.prognosis.annual)),toMilli(team.reference.prognosis.annual));
 const b2c=await T.detail('B2C',S.Mohamed),row=b2c.children.find(c=>c.name==='فريق المعرض الرئيسي');
 assert.equal(row.forecast.annual,team.reference.forecast.annual,'the team row in its parent = the team');assert.equal(typeof row.mix,'number','Seniority mix on team rows');
 assert.equal(sum(b2c.children.map(c=>c.forecast.annual)),toMilli(b2c.reference.forecast.annual),'segment = Σ teams');
 const g=await T.detail('Group 2027',S.Admin);assert.equal(sum(g.children.map(c=>c.forecast.annual)),toMilli(g.reference.forecast.annual),'Group = Σ segments');
 for(let i=0;i<12;i++)assert.equal(sum(g.children.map(c=>c.forecast.months[i])),toMilli(g.reference.forecast.months[i]),'every month too');
});

test('a vacant seat: planned hire month and rank, set by the splitter, drive its Forecast with ramp-up',async()=>{
 await T.refresh();
 const g=T.node('Group 2027');await ok(call('plan/group-target',{method:'POST',data:{months:T.m(1000000),version:g.version},s:S.Admin}),'group');
 await T.split('Group 2027',S.Admin,{B2B:700000,B2C:300000});await T.refresh();
 await T.split('B2C',S.Mohamed,{'فريق المعرض الرئيسي':150000,'مبيعات 11 يونيو':100000,'مبيعات الإدارة':50000});await T.refresh();
 await ok(T.act('فريق المعرض الرئيسي','seats',S.Samar),'add seat');
 let d=await T.detail('فريق المعرض الرئيسي',S.Samar);const v=d.children.find(c=>c.vacant);
 assert.deepEqual(v.forecast.flags.map(f=>f.code),['vacant']);assert.match(v.forecast.flags[0].text,/not set: January/);
 assert.equal((await T.act('فريق المعرض الرئيسي','seat-plan',S.Mohamed,{seat:v.key,hireMonth:4})).status,403,'only the splitter');
 assert.equal((await T.act('فريق المعرض الرئيسي','seat-plan',S.Samar,{seat:'MJ-BEN-BC-01-S63',hireMonth:4})).status,422,'only a vacant seat');
 assert.equal((await T.act('فريق المعرض الرئيسي','seat-plan',S.Samar,{seat:v.key,hireMonth:13})).status,422);
 await ok(T.act('فريق المعرض الرئيسي','seat-plan',S.Samar,{seat:v.key,hireMonth:4,rank:'Senior'}),'plan seat');
 d=await T.detail('فريق المعرض الرئيسي',S.Samar);const p=d.children.find(c=>c.key===v.key);
 assert.equal(p.hireMonth,4);assert.equal(p.plannedRank,'Senior');assert.deepEqual(p.forecast.months.slice(0,3),['0.000','0.000','0.000']);
 assert.deepEqual(p.prognosis.flags.map(f=>f.code),['ramp']);assert.equal(p.active,9);
});

test('Suggest by Forecast, Prognosis and Blended 60/40 shares the target in proportion; whole LYD, gap 0',async()=>{
 const d=await T.detail('فريق المعرض الرئيسي',S.Samar),id=d.node.id;
 const run=method=>ok(call(`plan/nodes/${id}/suggest`,{method:'POST',data:{method},s:S.Samar}),method);
 const f=await run('forecast'),b=await run('blended'),p=await run('prognosis');
 assert.equal(b.label,'Blended 60% Forecast / 40% Prognosis');
 const share=(r,key)=>Number(sum(r.children.find(c=>c.key===key).months))/1.8e9;
 const F=k=>Number(toMilli(d.children.find(c=>c.key===k).forecast.annual)),tot=d.children.reduce((a,c)=>a+Number(toMilli(c.forecast.annual)),0);
 assert.ok(Math.abs(share(f,'MJ-BEN-BC-01-S63')-F('MJ-BEN-BC-01-S63')/tot)<1e-6,'by Forecast: proportional to the seat Forecast');
 for(const r of [f,b,p]){for(let i=0;i<12;i++)assert.equal(sum(r.children.map(c=>c.months[i])),150000000n,r.method+' gap 0');assert.ok(r.children.every(c=>c.months.every(v=>v.endsWith('.000'))));}
});

test('Planning rules: every Forecast and Prognosis coefficient is editable and checked',async()=>{
 const r=await ok(call('rules',{s:S.Admin}),'rules');assert.equal(r.projection.seniorityIndex.Senior,1.25);assert.equal(r.projection.productivityBasis.B2C,'team');
 const bad=await call('rules',{method:'POST',data:{...r,projection:{...r.projection,blendForecast:0.7}},s:S.Admin});
 assert.equal(bad.status,422);assert.match(bad.body.error,/Forecast and Prognosis: Blended/);
 const before=(await T.detail('فريق المعرض الرئيسي',S.Samar)).reference.forecast.annual;
 await ok(call('rules',{method:'POST',data:{...r,projection:{...r.projection,growthMax:0,growthMin:-0.5}},s:S.Admin}),'save');
 assert.equal((await ok(call('rules',{s:S.Admin}),'rules')).projection.growthMax,0);
 assert.ok(toMilli((await T.detail('فريق المعرض الرئيسي',S.Samar)).reference.forecast.annual)<toMilli(before),'no growth allowed: a lower Forecast');
 await ok(call('rules',{method:'POST',data:r,s:S.Admin}),'restore');
});

test('the cached Forecast is rebuilt when actuals change',async()=>{
 const before=(await T.detail('فريق المعرض الرئيسي',S.Samar)).reference.forecast.annual;
 assert.equal((await T.detail('فريق المعرض الرئيسي',S.Samar)).reference.forecast.annual,before,'same answer from the cache');
 await query("UPDATE actual_salesperson_month SET revenue=revenue*2,updated_at=now() WHERE employee_key=63 AND year=2026");
 assert.ok(toMilli((await T.detail('فريق المعرض الرئيسي',S.Samar)).reference.forecast.annual)>toMilli(before),'new actuals, new Forecast');
});
