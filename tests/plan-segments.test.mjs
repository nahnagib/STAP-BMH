// Send one segment or both to the CCO: B2C alone while B2B is still being built, the check runs on the sent
// segment's subtree only, a sent segment is locked, the CCO sends one segment back, it is sent again on its own,
// and the golden rule applies only once every segment has been sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query,pool} from '../lib/db.mjs';
import {call,ok,planWorld,planTools} from './plan-world.mjs';

let S,T,since;
const check=(segments,s=S.Admin)=>call('plan/check',{method:'POST',data:{segments},s});
const overview=(s=S.Admin)=>ok(call('plan',{s}),'overview');
const seg=async code=>(await overview()).segments.find(x=>x.code===code);
async function seatSplit(team,s,amounts){await T.split(team,s,amounts);const r=await ok(T.act(team,'submit',s),'submit '+team);assert.equal(r.status,'approved');}

test.before(async()=>{
 S=await planWorld();T=planTools(S);since=(await query('SELECT clock_timestamp() t')).rows[0].t;
 await ok(call('plan/start',{method:'POST',s:S.Admin}),'start');await T.refresh();
 await ok(call('plan/group-target',{method:'POST',data:{months:T.m(1000000),version:T.node('Group 2027').version},s:S.Admin}),'group');
 await T.split('Group 2027',S.Admin,{B2B:700000,B2C:300000});await T.refresh();
 // B2C is built and approved by the Admin; B2B only gets its managers' split
 await T.split('B2C',S.Mohamed,{'فريق المعرض الرئيسي':150000,'مبيعات 11 يونيو':100000,'مبيعات الإدارة':50000});
 await T.split('B2B',S.Mustapha,{'Muhaned Eljahawi · B2B':300000,'Marwan Alabbar · B2B':250000,'Ibrahim Garguom · B2B':150000});await T.refresh();
 await T.split('فريق المعرض الرئيسي',S.Samar,{'MJ-BEN-BC-01-S63':90000,'MJ-BEN-BC-01-S47':60000});await ok(T.act('فريق المعرض الرئيسي','submit',S.Samar),'samar');
 for(const t of T.nodes().filter(n=>n.level==='team'&&n.parent===T.node('B2C').id&&n.name!=='فريق المعرض الرئيسي'))await seatSplit(t.name,S.Mohamed,{'TK-TRI-BC-01-S7':100000,'MJ-BEN-BC-05-S42':50000});
 await ok(T.act('فريق المعرض الرئيسي','approve',S.Mohamed),'approve samar');
 await ok(T.act('B2C','submit',S.Mohamed),'B2C submit');await ok(T.act('B2C','approve',S.Admin),'B2C approve');
});
test.after(()=>pool.end());

test('the check runs on the ticked segment only; failing parts come back one by one, linked',async()=>{
 const b2b=await check(['B2B']);assert.equal(b2b.status,422);
 const failed=b2b.body.details.checks.filter(c=>!c.ok);
 const notApproved=failed.find(c=>/is approved/.test(c.label));
 assert.ok(notApproved.items.length>3,'every open part is its own item');
 for(const it of notApproved.items){assert.ok(it.id&&it.name&&it.level&&it.detail);assert.ok(!it.name.includes(','),'one name per item, not a joined string');}
 assert.ok(notApproved.items.some(it=>it.name==='مبيعات طرابلس B2B'),'Arabic names as their own items');
 assert.ok(!b2b.body.details.checks.some(c=>/B2C/.test(c.label)&&!/^The Group split/.test(c.label)),'nothing about B2C beyond the Group split');
 assert.equal((await seg('B2B')).status,'draft','a failed check sends nothing');
});

test('B2C alone: sent and locked, B2B stays editable, the CCO sees a partial package; every send is logged',async()=>{
 const r=await ok(check(['B2C']),'send B2C');
 assert.equal(r.package.label,'B2C only — B2B pending');
 assert.deepEqual(r.checks.filter(c=>/golden rule/.test(c.label)).map(c=>[c.ok,c.detail]),[[true,'B2B not sent yet']],'golden rule waits for B2B');
 assert.ok(r.checks.some(c=>/Group split/.test(c.label)&&c.ok),'the Group split still has to pass');
 const o=await overview();assert.equal(o.plan.stage,'building');assert.deepEqual(o.segments.map(x=>[x.code,x.status,x.stage]),[['B2B','draft',null],['B2C','sent','CCO']]);
 // locked: the Director and Team Leader cannot change anything in B2C; the Group cannot move B2C's number
 const team=await T.detail('فريق المعرض الرئيسي',S.Samar);assert.equal(team.node.rights.edit,false);assert.equal(team.node.rights.locked,true);
 assert.equal((await T.act('B2C','reopen',S.Mohamed)).status,403);
 const g=await T.detail('Group 2027',S.Admin);
 await ok(call(`plan/nodes/${g.node.id}/split`,{method:'POST',data:{children:g.children.map(c=>({key:c.key,months:T.m(c.name==='B2C'?310000:690000)})),version:g.node.version},s:S.Admin}),'draft');
 const moved=await T.act('Group 2027','release',S.Admin);assert.equal(moved.status,409);assert.match(moved.body.error,/B2C has been sent to the CCO and is locked/);
 const g2=await T.detail('Group 2027',S.Admin);
 await ok(call(`plan/nodes/${g2.node.id}/split`,{method:'POST',data:{children:g2.children.map(c=>({key:c.key,months:T.m(c.name==='B2C'?300000:700000)})),version:g2.node.version},s:S.Admin}),'restore');
 await ok(T.act('Group 2027','release',S.Admin),'release unchanged');
 assert.equal((await T.detail('B2B',S.Mustapha)).node.rights.edit,true,'B2B stays editable');
 assert.equal((await check(['B2C'])).status,409,'already sent');
 const cco=await overview(S.CCO);assert.deepEqual(cco.packages.map(p=>[p.label,p.stage]),[['B2C only — B2B pending','CCO']]);assert.equal(cco.stageActions.approve,true);
 const log=(await query("SELECT actor_name,details->'segments' segs,created_at FROM activity_log WHERE action='plan_admin_check' AND created_at>=$1",[since])).rows;
 assert.deepEqual(log.map(l=>[l.actor_name,l.segs]),[['Test Admin',['B2C']]],'who sent it, when, which segments');
});

test('the CCO sends B2C back: it unlocks to its Director and is sent again on its own',async()=>{
 await ok(call('plan/approve',{method:'POST',data:{},s:S.CCO}),'CCO');
 await ok(call('plan/reject',{method:'POST',data:{comment:'Phasing first.'},s:S.CFO}),'CFO back to CCO');
 assert.equal((await call('plan/reject',{method:'POST',data:{},s:S.CCO})).status,422,'a reason is required');
 const back=await ok(call('plan/reject',{method:'POST',data:{comment:'Lift Benghazi in Q4.',segments:['B2C']},s:S.CCO}),'CCO rejects B2C');
 assert.deepEqual(back.sentBack,['B2C']);
 assert.equal((await seg('B2C')).status,'rejected');assert.equal((await T.detail('B2C',S.Mohamed)).node.rights.edit,true,'unlocked');
 assert.deepEqual((await overview()).packages.map(p=>p.stage),['rejected']);
 await ok(T.act('B2C','submit',S.Mohamed),'resubmit');await ok(T.act('B2C','approve',S.Admin),'re-approve');
 const again=await ok(check(['B2C']),'send B2C again');assert.equal(again.package.label,'B2C only — B2B pending');
 for(const r of ['CCO','CFO','CEO'])await ok(call('plan/approve',{method:'POST',data:{},s:S[r]}),r);
 assert.equal((await seg('B2C')).status,'final');
 const t=(await query("SELECT sum(revenue)::text v FROM target_line WHERE year=2027")).rows[0].v;
 assert.equal(t,'3600000.000','only B2C is written as 2027 targets');assert.equal((await overview()).plan.stage,'building','B2B is still open');
});

test('B2B last: the golden rule now applies, and the plan is approved once every segment is',async()=>{
 await T.refresh();
 await T.split('Muhaned Eljahawi · B2B',S.Muhaned,{'مبيعات الشركات':200000,'مبيعات الشركات - غرب':100000});
 await T.split('Marwan Alabbar · B2B',S.Marwan,{'مبيعات المنطقة الشرقية B2B':250000});
 await T.split('Ibrahim Garguom · B2B',S.Ibrahim,{'مبيعات طرابلس B2B':90000,'مبيعات مصراتة B2B':60000});await T.refresh();
 await seatSplit('مبيعات الشركات',S.Muhaned,{'MJ-EST-BB-S53':200000});await seatSplit('مبيعات الشركات - غرب',S.Muhaned,{'MJ-WST-BB-S3':100000});await seatSplit('التوزيع',S.Muhaned,{});
 await seatSplit('مبيعات المنطقة الشرقية B2B',S.Marwan,{'TK-EST-BB-S37':250000});
 await seatSplit('مبيعات طرابلس B2B',S.Ibrahim,{'TK-WST-BB-S2':90000});await seatSplit('مبيعات مصراتة B2B',S.Ibrahim,{'TK-CNT-BB-S71':60000});
 for(const [mg,s] of [['Muhaned Eljahawi · B2B',S.Muhaned],['Marwan Alabbar · B2B',S.Marwan],['Ibrahim Garguom · B2B',S.Ibrahim]]){await ok(T.act(mg,'submit',s),'submit');await ok(T.act(mg,'approve',S.Mustapha),'approve');}
 await ok(T.act('B2B','submit',S.Mustapha),'B2B submit');await ok(T.act('B2B','approve',S.Admin),'B2B approve');
 const r=await ok(check(['B2B']),'send B2B');assert.equal(r.package.label,'B2B');
 assert.ok(r.checks.some(c=>/golden rule\), within/.test(c.label)&&c.ok),'golden rule checked now that every segment is covered');
 for(const x of ['CCO','CFO','CEO'])await ok(call('plan/approve',{method:'POST',data:{},s:S[x]}),x);
 const o=await overview();assert.equal(o.plan.stage,'approved');assert.equal(T.node('Group 2027')&&o.nodes.find(n=>n.level==='group').status,'approved');
 assert.equal((await query("SELECT sum(revenue)::text v FROM target_line WHERE year=2027")).rows[0].v,'12000000.000');
});

test('an unreleased Group draft blocks a send, and the Group split can be relaxed in Planning rules',async()=>{
 assert.equal((await check(['B2B'])).status,409,'already approved by the CEO');
 const {consistency}=await import('../lib/plan.mjs');
 const st={kids:()=>[],root:{id:'g',name:'Group 2027',level:'group',draft:{x:1},assigned:null,status:'draft'},tol:1000000n,requireGroupSplit:false,seats:new Map()};
 const c=consistency(st,[]);
 assert.ok(c.some(x=>/No unreleased draft/.test(x.label)&&!x.ok&&x.items[0].name==='Group 2027'));
 assert.ok(!c.some(x=>/^The Group split/.test(x.label)),'relaxed: no Group split check');
});

test('Planning rules: the Group split requirement is a setting',async()=>{
 const r=await ok(call('rules',{s:S.Admin}),'rules');assert.equal(r.requireGroupSplit,true);
 await ok(call('rules',{method:'POST',data:{...r,requireGroupSplit:false},s:S.Admin}),'relax');
 assert.equal((await ok(call('rules',{s:S.Admin}),'rules')).requireGroupSplit,false);
 await ok(call('rules',{method:'POST',data:{...r,requireGroupSplit:true},s:S.Admin}),'restore');
});
