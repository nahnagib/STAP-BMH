// UX redesign — end-to-end acceptance scenario (docs/specs/ux-redesign.md "End-to-end acceptance scenario"), the
// acceptance gate of the redesign. One plan, driven through the same API endpoints the new pages call, in the
// spec's 8 steps. Rank names on screen follow D-89: the Team Leader role shows as "Manager", the Sales Manager role
// as "Senior Manager". The fixture has no Senior Manager with a led team below, so in step 5 the review that sends a
// team back is done by the B2C Director on the Manager Samar's team (the same Reviews page and endpoints).
//   B2C director Mohamed (TEKA-B2C 30,000,000 · MAJAL-B2C 70,000,000) → Samar's team (Manager), his own team, a
//   leaderless team · B2B director Mustapha → Senior Managers Muhaned, Marwan, Ibrahim.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {passwordHash} from '../lib/auth.mjs';
import {translate,roleLabel} from '../lib/i18n/messages.mjs';
import {menuFor,stepperFor,homeFor,wizardFor,sendBackDraft,reviewState,execSteps,targetShownOf} from '../lib/ux/flow.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok,call} from './cycle-world.mjs';

let W,S,N={};
const REFS={MAJAAL:{B2B:['500000','100'],B2C:['70000000','50']},TIKA:{B2B:['400000','80'],B2C:['30000000','40']}};
const equal=(total,kids)=>{const cents=BigInt(Math.round(Number(total)*100)),base=cents/BigInt(kids.length);
 return kids.map((k,i)=>{const v=i===kids.length-1?cents-base*BigInt(kids.length-1):base;return {child:k.id,volume:`${v/100n}.${String(v%100n).padStart(2,'0')}`};});};   // D-119: the plan is split in volume (MAJAAL B2C 70M @ 50 = 1,400,000 units; TIKA B2C 30M @ 40 = 750,000)
const takers=t=>t.rows.filter(r=>r.type==='EMPLOYEE_ASSIGNMENT'||r.hasChildren);
const home=s=>ok(W.get('home',s),'home');
const pre=(node,s)=>ok(W.get(`scopes/${node}/preflight`,s),'preflight');
const scope=async id=>(await W.table(id,null,S.Admin)).scope;
const status=async()=>(await W.read()).cycle.status;
const say=(k,v)=>translate('en',k,v);
// D-89: no user-facing text the scenario sees may carry an old rank name
const OLD_RANKS=/\bTeam Leader\b|\bSales Manager\b|\bMid\b/;
const noOldRanks=(txt,what)=>assert.doesNotMatch(String(txt),OLD_RANKS,what);

test.before(async()=>{
 W=await cycleWorld({launch:false});S=W.S;
 N.b2c=await W.director(42);N.b2b=await W.director(54);N.samar=await W.team('MJ-BEN-BC-01');
 N.muhaned=await W.node(n=>n.type==='MANAGER'&&n.responsible===53);N.marwan=await W.node(n=>n.type==='MANAGER'&&n.responsible===37);N.ibrahim=await W.node(n=>n.type==='MANAGER'&&n.responsible===34);
 N.mj=W.cell('MAJAAL','B2C');N.tk=W.cell('TIKA','B2C');
});

test('step 1: before launch the Director sees "target not published yet" and cannot edit', async()=>{
 const sum=await ok(W.get('',S.Mohamed),'summary');assert.equal(sum.cycle.targetPublished,false);
 const h=await home(S.Mohamed);assert.equal(h.published,false);
 const view=homeFor('Director',{status:sum.cycle.status,home:h});assert.equal(view.waiting,true);assert.equal(view.primary,null);
 assert.match(say(view.sentence.key),/hasn't been published yet/);
 const steps=stepperFor('Director',{status:sum.cycle.status,published:false});
 assert.equal(steps[0].note,'step.note.waitingTarget');assert.ok(steps.slice(1).every(s=>s.state==='locked'));
 assert.ok(menuFor('Director',{status:sum.cycle.status,published:false}).filter(i=>i.id!=='home').every(i=>i.locked),'menu greyed with a reason');
 for(const r of [await W.get(`scopes/${N.b2c.id}`,S.Mohamed),await W.get('workforce',S.Mohamed),
  await W.post(`scopes/${N.b2c.id}/allocations`,{cell:N.mj,version:1,rows:[]},S.Mohamed),
  await W.post(`scopes/${N.b2c.id}/submit`,{planVersion:1,referenceVersion:1},S.Mohamed)]){
  assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.details.code,'TARGET_NOT_PUBLISHED');
 }
});

test('step 2: the Admin completes the setup wizard and launches', async()=>{
 let g=await ok(W.get('guide',S.Admin),'guide');
 assert.equal(wizardFor({status:'ADMIN_SETUP',guide:g}).steps.find(s=>s.key==='references').state,'missing');
 const cells=Object.entries(REFS).flatMap(([co,chs])=>Object.entries(chs).map(([ch,[value,asp]])=>({cell:W.cell(co,ch),value,asp})));
 const p=await ok(W.post('references/preview',{cells},S.Admin),'live totals');assert.equal(p.group.value,'100900000.000000');
 await W.setReferences(REFS);
 if((await ok(W.get('readiness',S.Admin),'readiness')).provisional)await ok(W.post('accept-provisional',{version:await W.version(),comment:'December data arrives after the cutoff'},S.Admin),'accept');
 g=await ok(W.get('guide',S.Admin),'guide 2');
 const wz=wizardFor({status:'ADMIN_SETUP',guide:g});
 assert.equal(wz.steps.find(s=>s.key==='references').state,'done');assert.equal(wz.canLaunch,true,JSON.stringify(wz.steps));
 const r=await ok(W.post('launch',{version:await W.version()},S.Admin),'launch');assert.ok(r.notified>=3,'the field roles are told');
 assert.equal((await ok(W.get('',S.Mohamed),'summary')).cycle.targetPublished,true);
 assert.ok(wizardFor({status:await status(),guide:await ok(W.get('guide',S.Admin),'guide 3')}).launched);
});

test('step 3: the Director sees B2C split into TEKA-B2C and MAJAL-B2C, plans the team and marks it ready', async()=>{
 const h=await home(S.Mohamed);
 assert.deepEqual(h.targets.map(x=>[x.company,x.channel,x.value]).sort(),[['MAJAAL','B2C','70000000.000000'],['TIKA','B2C','30000000.000000']]);
 assert.equal(h.targetTotal,'100000000.000000');assert.ok(targetShownOf(h));
 const sum=await ok(W.get('',S.Mohamed),'summary');
 const steps=stepperFor('Director',{status:sum.cycle.status,published:true,targetShown:true});
 assert.equal(homeFor('Director',{status:sum.cycle.status,steps,home:h}).primary.to,'team','Home: one button, "Plan my team"');
 // My Team: add a planned hire, the four-item checklist is green, "My team is ready"
 await ok(W.post('workforce/hires',{city:'Benghazi',title:'Showroom seller',parent:N.samar.id,grade:'Senior',joiningDate:'2027-03-15'},S.Mohamed),'hire');
 const ch=(await ok(W.get('workforce',S.Mohamed),'workforce')).channels[0];
 assert.deepEqual(ch.checklist.map(x=>[x.key,x.ok]),[['placed',true],['hires',true],['leaders',true],['once',true]]);
 assert.equal(ch.members.find(m=>m.name==='Showroom seller').kind,'PLANNED');
 assert.equal((await W.get('workforce',S.Samar)).status,403,'My Team is the director\'s (server check)');
 await ok(W.post('workforce/complete',{},S.Mohamed),'B2C team ready');
 await ok(W.post('workforce/complete',{},S.Mustapha),'B2B team ready');
 assert.equal(await status(),'TARGET_ALLOCATION');
});

test('step 4: MAJAL-B2C left 600,000 units (30,000,000 LYD) short → the Submit page shows it with a "Fix it" link; the API refuses', async()=>{
 await W.allocate(N.b2c.id,N.tk,equal('750000',takers(await W.table(N.b2c.id,N.tk,S.Mohamed))),S.Mohamed);
 await W.allocate(N.b2c.id,N.mj,equal('800000',takers(await W.table(N.b2c.id,N.mj,S.Mohamed))),S.Mohamed);
 const p=await pre(N.b2c.id,S.Mohamed);
 const short=p.blockers.filter(b=>b.code==='NOT_RECONCILED');
 assert.equal(short.length,1,'TEKA-B2C is fine; only MAJAL-B2C');
 const b=short[0];
 assert.deepEqual([b.companyChannel.company,b.companyChannel.channel,b.expected,b.actual,b.difference],['MAJAAL','B2C','1400000.000000','800000.000000','-600000.000000']);
 assert.match(b.messages.en,/MAJAAL B2C is 600,000 UNIT short \(800,000 of 1,400,000 split\)/);assert.match(b.messages.ar,/600,000/);
 assert.deepEqual([b.fix.page,b.fix.scope,b.fix.cell],['split',N.b2c.id,N.mj],'"Fix it" opens the MAJAL-B2C split of this director');
 for(const x of p.blockers)noOldRanks(x.messages.en,x.code);
 // the API refuses the submit with the same problem (UI and API)
 const r=await W.submit(N.b2c.id,S.Mohamed);assert.equal(r.status,422);
 const nr=r.body.details.problems.filter(x=>x.code==='NOT_RECONCILED');
 assert.deepEqual(nr.map(x=>[x.companyChannel.company,x.companyChannel.channel,x.difference]),[['MAJAAL','B2C','-600000.000000']]);
 assert.deepEqual(r.body.details.problems.map(x=>x.code).sort(),p.blockers.map(x=>x.code).sort(),'Submit page = the server refusal');
 assert.equal((await scope(N.b2c.id)).status==='SUBMITTED',false);
 // "Send to my team" is refused too while a cell is short
 const s=await W.post(`scopes/${N.b2c.id}/send`,{},S.Mohamed);assert.equal(s.status,422);assert.equal(s.body.details.code,'NOT_BALANCED');
});

test('step 5: the Director fixes it and sends targets down; teams split and submit; one team is sent back with a pre-filled comment, fixed and resubmitted', async()=>{
 await W.allocate(N.b2c.id,N.mj,equal('1400000',takers(await W.table(N.b2c.id,N.mj,S.Mohamed))),S.Mohamed);
 assert.ok(!(await pre(N.b2c.id,S.Mohamed)).blockers.some(b=>b.code==='NOT_RECONCILED'),'fixed');
 const sent=await ok(W.post(`scopes/${N.b2c.id}/send`,{},S.Mohamed),'send to my team');assert.ok(sent.sentTo.includes(N.samar.name));
 assert.ok((await home(S.Samar)).targets.some(x=>x.value!==null),'the Manager now has her figure on Home');
 // everyone below splits (B2B director included), leaderless levels are submitted by their superior
 const org=await W.org();
 await allocateAll(W,{only:org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.id!==N.b2c.id).map(n=>n.id)});
 await submitLeaderless(W);
 // Senior Managers submit, the B2B Director approves
 for(const [m,s] of [[N.muhaned,S.Muhaned],[N.marwan,S.Marwan],[N.ibrahim,S.Ibrahim]]){
  const sp=await pre(m.id,s);assert.deepEqual(sp.blockers,[],JSON.stringify(sp.blockers));
  await ok(W.submit(m.id,s),'senior manager submits');await ok(W.post(`scopes/${m.id}/approve`,{version:(await scope(m.id)).version},S.Mustapha),'approved');
 }
 // the Manager (Team Leader role) submits to the named Director
 const sp=await pre(N.samar.id,S.Samar);assert.deepEqual(sp.blockers,[]);assert.equal(sp.reviewer.role,'Director');
 const sub=await ok(W.submit(N.samar.id,S.Samar),'Manager submits');assert.equal(sub.status,'SUBMITTED');
 assert.equal(roleLabel('en',S.Samar.role),'Manager');assert.equal(roleLabel('ar',S.Samar.role),'مدير');
 assert.equal(roleLabel('en',S.Muhaned.role),'Senior Manager');assert.equal(roleLabel('ar',S.Muhaned.role),'مدير أول');
 // Reviews: the plan is waiting with a problem count; send back with the pre-filled comment
 const item=(await ok(W.get('reviews',S.Mohamed),'reviews')).plans.find(x=>x.node===N.samar.id);
 assert.equal(item.waiting,true);assert.equal(typeof item.problems,'number');
 let rv=await ok(W.get(`reviews/${N.samar.id}`,S.Mohamed),'review page');assert.equal(rv.canAct,true);
 const draft=sendBackDraft(rv,{say,locale:'en',short:v=>v,pct:v=>v});
 assert.ok(draft.includes(N.samar.name),'the draft names the team');noOldRanks(draft,'send-back draft');
 await ok(W.post('return',{node:N.samar.id,comment:draft,version:rv.scope.version},S.Mohamed),'sent back');
 rv=await ok(W.get(`reviews/${N.samar.id}`,S.Mohamed),'review page');assert.equal(reviewState(rv).state,'sentBack');
 // the Manager sees it on Home and on Submit with the comment in full, fixes and resubmits
 const sh=await home(S.Samar);assert.ok(sh.returned.length>0&&sh.returned.some(x=>JSON.stringify(x).includes(JSON.stringify(draft).slice(1,-1))),'sent back on Home with the comment in full');
 assert.equal(homeFor('Team Leader',{status:await status(),steps:[],home:sh}).primary.to,'split','Home: "Fix it"');
 assert.equal((await pre(N.samar.id,S.Samar)).sentBack.comment,draft);
 const st=await W.table(N.samar.id,N.mj,S.Samar);
 await W.allocate(N.samar.id,N.mj,st.rows.filter(r=>r.type==='EMPLOYEE_ASSIGNMENT').map(r=>({child:r.id,volume:r.plan.volume,justification:'Rechecked with the showroom'})),S.Samar);
 await ok(W.submit(N.samar.id,S.Samar),'Manager resubmits');
 assert.equal((await scope(N.samar.id)).status,'SUBMITTED');
});

test('step 6: the Director reviews, sees no problems and submits to the Admin', async()=>{
 const rv=await ok(W.get(`reviews/${N.samar.id}`,S.Mohamed),'review page');
 assert.equal(rv.problems.filter(p=>p.severity==='red').length,0,'no red problems');
 await ok(W.post(`scopes/${N.samar.id}/approve`,{version:rv.scope.version},S.Mohamed),'approved');
 for(const [d,s] of [[N.b2c,S.Mohamed],[N.b2b,S.Mustapha]]){
  const p=await pre(d.id,s);assert.deepEqual(p.blockers,[],JSON.stringify(p.blockers));assert.equal(p.reviewer.role,'Admin');
  const r=await ok(W.submit(d.id,s),'director submits');assert.equal(r.reviewer.role,'Admin');
 }
 assert.equal(await status(),'ADMIN_REVIEW');
});

test('step 7: the Admin gate is all green → CCO → CFO sends one plan back → right owner, approvals above redone', async()=>{
 const tw=await ok(W.get('tower',S.Admin),'tower');
 assert.equal(tw.atGate,true);assert.equal(tw.gate.ok,true,JSON.stringify(tw.gate));assert.equal(tw.canPass,true);
 assert.ok(tw.gate.checks.every(c=>c.ok),'every gate check green');
 await ok(W.post('gate',{idempotencyKey:'acc-gate-1'},S.Admin),'gate passed');
 let o=await ok(W.get('approve',S.CCO),'approve CCO');
 assert.equal(o.tiles.length,4);assert.ok(o.tiles.every(x=>x.state==='green'),JSON.stringify(o.tiles));assert.equal(o.canApprove,true);
 await ok(W.post('executive/approve',{idempotencyKey:'acc-cco-1'},S.CCO),'CCO approves');
 o=await ok(W.get('approve',S.CFO),'approve CFO');
 assert.deepEqual(execSteps(o.executive,o.cycle.status).map(x=>x.state),['done','current','todo']);
 const sc=o.scopes.find(x=>x.id===N.muhaned.id);assert.equal(sc.owner.employeeKey,53,'the owner of the plan is named');
 // D-114: the CFO returns the segment to the Admin, who sends it back to the person who made it
 await ok(W.post('return',{node:sc.id,version:sc.version,comment:'Majaal B2B East: please lower the East team'},S.CFO),'CFO returns to the Admin');
 assert.equal(await status(),'ADMIN_REVIEW');
 const tsc=(await ok(W.get('tower',S.Admin),'tower')).scopes.find(x=>x.id===N.muhaned.id);
 await ok(W.post('return',{node:tsc.id,version:tsc.version,comment:'Majaal B2B East: please lower the East team'},S.Admin),'Admin sends back');
 assert.equal(await status(),'ORGANIZATIONAL_REVIEW');
 assert.equal((await scope(N.muhaned.id)).status,'RETURNED_FOR_REVISION','routed to the Senior Manager who made it');
 assert.equal((await scope(N.b2b.id)).status,'IN_PROGRESS','the director approval above is invalidated');
 assert.equal((await scope(N.b2c.id)).status,'SUBMITTED','the other channel keeps its approvals');
 o=await ok(W.get('approve',S.CEO),'approve CEO');assert.notEqual(o.executive[0].status,'APPROVED','the CCO approval is redone');
 assert.ok(JSON.stringify(await home(S.Muhaned)).includes('please lower the East team'),'the comment reaches Muhaned');
 assert.ok(!JSON.stringify(await home(S.Marwan)).includes('please lower the East team'),'and nobody else');
 // redo: resubmit → approve → director → gate → CCO → CFO
 await ok(W.submit(N.muhaned.id,S.Muhaned),'resubmit');await ok(W.post(`scopes/${N.muhaned.id}/approve`,{},S.Mustapha),'re-approve');
 await ok(W.submit(N.b2b.id,S.Mustapha),'B2B again');assert.equal(await status(),'ADMIN_REVIEW');
 assert.equal((await ok(W.get('tower',S.Admin),'tower')).gate.ok,true);
 await ok(W.post('gate',{idempotencyKey:'acc-gate-2'},S.Admin),'gate again');
 await ok(W.post('executive/approve',{idempotencyKey:'acc-cco-2'},S.CCO),'CCO again');
 await ok(W.post('executive/approve',{idempotencyKey:'acc-cfo-2'},S.CFO),'CFO');
});

test('step 8: the CEO approves; monthly targets appear for everyone; the salesperson sees annual and monthly target', async()=>{
 const f=await ok(W.post('executive/approve',{idempotencyKey:'acc-ceo-1'},S.CEO),'CEO approves');assert.equal(f.status,'FINALIZED');
 // a salesperson login (Abdurrahman, TEKA-B2C team without a leader)
 const u=(await query("INSERT INTO app_user(external_code,display_name,email) VALUES('T-ACC7','Abdurrahman Laayrij','abdurrahman.acc@test.local') RETURNING id")).rows[0];
 await query("INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,'Salesperson',7)",[u.id]);
 await query('INSERT INTO local_credential(user_id,password_hash) VALUES($1,$2)',[u.id,await passwordHash('salesperson-password-acc')]);
 const l=await call('login',{method:'POST',data:{email:'abdurrahman.acc@test.local',password:'salesperson-password-acc'}}),se=await call('session',{s:{cookie:l.cookie,role:'Salesperson'}});
 const Seller={cookie:l.cookie,csrf:se.body.csrf,role:'Salesperson'};
 assert.deepEqual(menuFor('Salesperson').map(i=>i.id),['mytarget'],'one menu item: My Target');
 // every field role and executive gets figures
 for(const [who,s] of [['B2C director',S.Mohamed],['B2B director',S.Mustapha],['Senior Manager',S.Muhaned],['Manager',S.Samar],['CEO',S.CEO],['Admin',S.Admin]]){
  const o=await ok(W.get('targets',s),who);assert.equal(o.finalized,true,who);assert.ok(o.people.length>0,who+' sees people');
  assert.ok(o.people.every(p=>p.annual&&p.annual.value!==null),who+' annual figures');
 }
 assert.equal(homeFor('Director',{status:'FINALIZED',steps:[],home:await home(S.Mohamed)}).primary.to,'monthly');
 const o=await ok(W.get('targets',Seller),'seller');
 assert.deepEqual(o.scopes,[]);assert.equal(o.people.length,1);assert.equal(o.people[0].me,true);assert.ok(Number(o.people[0].annual.value)>0,'annual target');
 assert.ok(o.current&&o.current.month>=1,'this month');
 const mine=await ok(W.get('targets/'+o.people[0].id,Seller),'my months');
 assert.equal(mine.months.length,12);const m=mine.months.find(x=>x.month===o.current.month);assert.ok(m&&m.value!==null,'this month\'s target');
 const sumMonths=mine.months.reduce((a,x)=>a+BigInt(Math.round(Number(x.value)*100)),0n);
 assert.equal(sumMonths,BigInt(Math.round(Number(o.people[0].annual.value)*100)),'months add up to the annual');
 const other=(await W.org()).find(n=>n.type==='EMPLOYEE_ASSIGNMENT'&&n.name!=='Abdurrahman Laayrij');
 assert.equal((await W.get('targets/'+other.id,Seller)).status,403,'nobody else\'s');
});
