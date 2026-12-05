// UX redesign slice 1 (D-84): role menus, the work-flow stepper in every key state, number formatting, and the
// cycle summary fields the menu needs. Pure functions (no browser); one API check of the summary.
import test from 'node:test';
import assert from 'node:assert/strict';
import {NEW_PAGES,CYCLE_TABS,ADMIN_ADVANCED_TABS,menuFor,activeItem,stepperFor,currentStep,homeFor,daysSince,menuTarget,targetShownOf,barState,sendReadiness,splitState,preflightItems,submitReadiness,submitState,reviewState,reviewMarks,problemWords,sendBackDraft,targetsLock,thisMonthOf} from '../lib/ux/flow.mjs';
import {lydPlain,lydShort} from '../lib/format.mjs';
import {translate,MESSAGES} from '../lib/i18n/messages.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

const ids=m=>m.map(x=>x.id);
const states=s=>s.map(x=>x.key+':'+x.state);

test('menus follow the spec table, at most 5 items, Reviews only for people with submitters below', ()=>{
 const open={status:'TARGET_ALLOCATION',published:true};
 assert.deepEqual(ids(menuFor('Director',open)),['home','team','split','reviews','monthly']);
 assert.deepEqual(ids(menuFor('Sales Manager',open)),['home','split','reviews','monthly']);
 // D-87: a manager always sees Reviews — greyed, with the reason, when nobody sends them a plan
 const mr=menuFor('Sales Manager',{...open,hasReviews:false});
 assert.deepEqual(ids(mr),['home','split','reviews','monthly']);assert.deepEqual([mr[2].locked,mr[2].reason],[true,'lock.noReviews']);
 assert.deepEqual(ids(menuFor('Team Leader',{...open,hasReviews:false})),['home','split','monthly']);
 assert.deepEqual(ids(menuFor('Salesperson',open)),['mytarget']);
 // D-95: the executives also open Monthly Targets (whole group)
 assert.deepEqual(ids(menuFor('CCO',open)),['home','approve','explore','monthly']);   // REVIEWS_CCO Part 6: Home first
 for(const r of ['CFO','CEO'])assert.deepEqual(ids(menuFor(r,open)),['home','explore','monthly'],'D-141: read-only, no Approve');
 assert.deepEqual(ids(menuFor('Admin',open)),['home','setup','data','users','audit']);   // the Admin's Home = the Control Tower
 for(const r of ['Director','Sales Manager','Team Leader','Salesperson','CCO','Admin'])assert.ok(menuFor(r,open).length<=5);
});
// D-95 (slice 10): the old pages are gone from every menu and tab list; only the new pages remain.
test('the menu and cycle tabs of each role contain only the new pages', ()=>{
 const OLD_TABS=['setup','matrix','audit'],OLD_VIEWS=['planning','inbox','teams'];
 const roles=['Director','Sales Manager','Team Leader','Salesperson','CCO','CFO','CEO','Admin'];
 for(const role of roles)for(const status of ['ADMIN_SETUP','TARGET_ALLOCATION','FINALIZED'])for(const m of menuFor(role,{status,published:true})){
  if(m.view==='cycle'){assert.ok(NEW_PAGES.cycle.includes(m.tab),`${role}: ${m.id} → ${m.tab}`);assert.ok(CYCLE_TABS[role].includes(m.tab),`${role} may open ${m.tab}`);}
  else assert.ok(NEW_PAGES.views.includes(m.view),`${role}: ${m.id} → ${m.view}`);
  assert.ok(!OLD_TABS.includes(m.tab)&&!OLD_VIEWS.includes(m.view),`${role}: ${m.id} is an old page`);
 }
 for(const role of roles){
  assert.ok(CYCLE_TABS[role].every(k=>NEW_PAGES.cycle.includes(k)&&!OLD_TABS.includes(k)),role);
  // every cycle tab is reachable: from the menu, from the Admin's Control Tower (Monthly) or Data › Advanced, or as a flow step (Submit)
  const menuTabs=menuFor(role,{status:'FINALIZED',published:true,hasFinal:true}).map(m=>m.tab).filter(Boolean);   // D-151: Final plan once a segment is final
  for(const k of CYCLE_TABS[role])assert.ok(menuTabs.includes(k)||k==='submit'||role==='Admin'&&(k==='monthly'||k==='final'||ADMIN_ADVANCED_TABS.includes(k)),`${role}: ${k} unreachable`);
 }
 // the executives no longer get the older secondary views (Reviews, matrix, allocation, dashboard, audit)
 assert.deepEqual(CYCLE_TABS.CCO,['home','approve','monthly','final']);
 assert.ok(!menuFor('Director',{status:'TARGET_ALLOCATION',published:true}).some(m=>m.id==='final'),'no Final plan before anything is final');assert.ok(menuFor('Salesperson',{status:'TARGET_ALLOCATION',published:true,hasFinal:true}).some(m=>m.id==='final'));for(const r of ['CFO','CEO'])assert.deepEqual(CYCLE_TABS[r],['home','monthly']);
 assert.ok(!ADMIN_ADVANCED_TABS.some(k=>['setup','matrix','reviews','audit'].includes(k)));
 // the Admin's pages that are not menu items highlight their owner
 const a=menuFor('Admin',{status:'FINALIZED'});
 assert.equal(activeItem(a,{view:'cycle',tab:'monthly',role:'Admin'}),'home');
 for(const tab of ADMIN_ADVANCED_TABS)assert.equal(activeItem(a,{view:'cycle',tab,role:'Admin'}),'data');
 for(const view of ['planning','inbox','reports'])assert.equal(activeItem(a,{view,role:'Admin'}),'data');
 assert.equal(activeItem(a,{view:'setup',setupTab:'advanced',role:'Admin'}),'data');
});
test('steps not open yet are greyed with a reason, never hidden', ()=>{
 const pre=menuFor('Director',{status:'ADMIN_SETUP',published:false});
 assert.equal(pre.length,5);
 assert.deepEqual(pre.filter(x=>x.locked).map(x=>[x.id,x.reason]),[['team','lock.notPublished'],['split','lock.notPublished'],['reviews','lock.notPublished'],['monthly','lock.notPublished']]);
 const wf=menuFor('Director',{status:'WORKFORCE_PLANNING',published:true});
 assert.deepEqual(wf.filter(x=>x.locked).map(x=>[x.id,x.reason]),[['split','lock.splitOpens'],['reviews','lock.splitOpens']],'D-94: Monthly opens once published; the page shows the locked state');
 assert.deepEqual(menuFor('Sales Manager',{status:'FINALIZED',published:true}).filter(x=>x.locked),[]);
 assert.ok(menuFor('Admin',{status:'DRAFT',published:false}).every(x=>!x.locked),'the Admin is never locked out');
 for(const k of ['lock.notPublished','lock.splitOpens','lock.monthlyAfterCeo'])for(const l of ['en','ar'])assert.ok(MESSAGES[l][k],l+' '+k);
});
test('the active menu item follows the page', ()=>{
 const m=menuFor('Director',{status:'TARGET_ALLOCATION'});
 assert.equal(activeItem(m,{view:'cycle',tab:'allocation'}),'split');
 assert.equal(activeItem(m,{view:'cycle',tab:'dashboard'}),'home');
 const a=menuFor('Admin',{});
 assert.equal(activeItem(a,{view:'setup',setupTab:'people-teams'}),'users');   // D-156: People & Teams (Logins inside)
 assert.equal(activeItem(a,{view:'activity'}),'audit');
});

test('stepper — locked/waiting: target not published', ()=>{
 const s=stepperFor('Director',{status:'ADMIN_SETUP',published:false});
 assert.deepEqual(states(s),['target:current','team:locked','split:locked','submit:locked','approved:locked']);
 assert.equal(s[0].note,'step.note.waitingTarget');assert.ok(s.slice(1).every(x=>x.reason==='lock.notPublished'));
});
test('stepper — Director plans the team, then splits', ()=>{
 let s=stepperFor('Director',{status:'WORKFORCE_PLANNING',published:true});
 assert.deepEqual(states(s),['target:done','team:current','split:locked','submit:locked','approved:locked']);
 assert.equal(s[2].reason,'lock.splitOpens');assert.equal(s[3].reason,'step.lock.afterPrev');assert.equal(s[3].prev,'step.split');
 s=stepperFor('Director',{status:'WORKFORCE_PLANNING',published:true,workforceDone:true});
 assert.equal(currentStep(s),null,'team done, waiting for the other directors');assert.equal(s[1].state,'done');
 s=stepperFor('Director',{status:'TARGET_ALLOCATION',published:true,scopeStatus:'IN_PROGRESS',workforceDone:true});
 assert.deepEqual(states(s),['target:done','team:done','split:current','submit:open','approved:locked']);
 // D-124: the other channel already splits (cycle in TARGET_ALLOCATION) while this director still plans the team
 s=stepperFor('Director',{status:'TARGET_ALLOCATION',published:true,workforceDone:false});
 assert.deepEqual(states(s),['target:done','team:current','split:locked','submit:locked','approved:locked']);assert.equal(s[2].reason,'lock.splitOpens');
});
test('stepper — a manager waits for his own channel only (D-124)', ()=>{
 assert.deepEqual(states(stepperFor('Sales Manager',{status:'TARGET_ALLOCATION',published:true,channelOpen:false})),['target:done','split:locked','submit:locked','approved:locked']);
 assert.deepEqual(states(stepperFor('Sales Manager',{status:'TARGET_ALLOCATION',published:true,channelOpen:true})),['target:done','split:current','submit:open','approved:locked']);
});
test('stepper — empty (not started), returned, submitted, approved, finalized; managers have no team step', ()=>{
 assert.deepEqual(states(stepperFor('Sales Manager',{status:'TARGET_ALLOCATION',published:true,scopeStatus:null})),['target:done','split:current','submit:open','approved:locked']);
 const ret=stepperFor('Team Leader',{status:'ORGANIZATIONAL_REVIEW',published:true,scopeStatus:'RETURNED_FOR_REVISION'});
 // D-150: the work after a send back is in step 2 (red, who and when); step 3 is not red, it waits for the new Submit
 assert.equal(ret[1].state,'returned');assert.equal(ret[1].note,'step.note.returnedFix');assert.equal(ret[2].state,'open');assert.equal(ret[2].note,'step.note.openAfterResubmit');
 const by=stepperFor('Team Leader',{status:'ORGANIZATIONAL_REVIEW',published:true,scopeStatus:'RETURNED_FOR_REVISION',splitDone:true,returned:{by:'Karim Haddad',at:'2026-12-05T10:00:00Z'}});
 assert.equal(by[1].state,'returned','split done or not: still the step to fix');assert.deepEqual(by[1].returned,{by:'Karim Haddad',at:'2026-12-05T10:00:00Z'});
 // submitted again → step 2 green "Done", the normal rules
 const again=stepperFor('Team Leader',{status:'ORGANIZATIONAL_REVIEW',published:true,scopeStatus:'SUBMITTED'});assert.equal(again[1].state,'done');assert.notEqual(again[2].state,'returned');
 const sub=stepperFor('Team Leader',{status:'ORGANIZATIONAL_REVIEW',published:true,scopeStatus:'SUBMITTED'});
 assert.deepEqual(states(sub),['target:done','split:done','submit:done','approved:current']);assert.equal(sub[3].note,'step.note.waitingApproval');
 const ap=stepperFor('Sales Manager',{status:'PENDING_CFO',published:true,scopeStatus:'APPROVED'});
 assert.deepEqual(states(ap),['target:done','split:done','submit:done','approved:done']);assert.equal(ap[3].note,'step.note.waitingExecutives');
 const fin=stepperFor('Director',{status:'FINALIZED',published:true,scopeStatus:'LOCKED'});
 assert.ok(fin.every(x=>x.state==='done'));
 for(const k of ['step.target','step.team','step.split','step.submit','step.approved','step.note.returnedFix','step.state.returned','step.note.openAfterResubmit','step.returnedBy','step.state.locked'])assert.notEqual(translate('ar',k),translate('en',k),k);
});

test('numbers people can read: separators, at most 2 decimals, short form for headlines', ()=>{
 assert.equal(lydPlain('25714285.714286'),'25,714,285.71');
 assert.equal(lydPlain('30000000.000000'),'30,000,000');
 assert.equal(lydPlain('0.004'),'0');assert.equal(lydPlain('-1250.5'),'-1,250.50');assert.equal(lydPlain(null),'—');
 assert.equal(lydShort('25000000'),'25.0M');
 assert.match(translate('en','chk.SPLIT_SHORT',{cell:'MAJAAL B2C',amount:lydPlain('600000'),split:lydPlain('800000'),target:lydPlain('1400000'),unit:'UNIT'}),/600,000 UNIT short \(800,000 of 1,400,000/);   // D-119: in volume units
});

test('the cycle summary tells the menu whether the target is published, Reviews apply and the team is planned', async()=>{
 const W=await cycleWorld(),S=W.S,read=async s=>(await ok(W.get('',s),'summary')).cycle;
 let d=await read(S.Mohamed);assert.equal(d.targetPublished,true);assert.equal(d.hasReviews,true,'Samar submits to the B2C director');assert.equal(d.workforceDone,false);
 assert.equal((await read(S.Samar)).hasReviews,false,'nobody submits to a Team Leader');
 assert.equal((await read(S.Muhaned)).hasReviews,false,'his teams have no Team Leader: he splits them himself');
 assert.equal((await read(S.Mustapha)).hasReviews,true,'the managers submit to the B2B director');
 await completeWorkforce(W);
 assert.equal((await read(S.Mohamed)).workforceDone,true);
});

// slice 2 (D-85): Home — the one sentence and the one next action in every key state
test('home — waiting, team, split, waiting on others, returned, review, submitted, executives, final', ()=>{
 const H=(role,status,scopeStatus,home,extra={})=>homeFor(role,{status,steps:stepperFor(role,{status,published:home?.published!==false,scopeStatus,...extra}),home});
 const base={published:true,mine:[{name:'B2C · Mohamed',channel:'B2C',reviewer:{role:'Admin',name:null}},{name:'B2C · other',channel:'B2C'}],returned:[],toReview:[],waiting:[]};
 let h=H('Director','WORKFORCE_PLANNING',null,{published:false});assert.equal(h.waiting,true);assert.equal(h.primary,null);assert.equal(h.sentence.key,'home.s.waiting');
 assert.equal(homeFor('Director',{status:'ADMIN_SETUP',home:null}).waiting,true,'no answer yet = waiting, never a guess');
 h=H('Director','WORKFORCE_PLANNING','NOT_STARTED',base);assert.deepEqual([h.sentence.key,h.primary.to],['home.s.team','team']);assert.equal(h.sentence.params.ch,'B2C');
 h=H('Director','WORKFORCE_PLANNING','NOT_STARTED',base,{workforceDone:true});assert.deepEqual([h.sentence.key,h.primary],['home.s.notOpen',null]);
 h=H('Sales Manager','WORKFORCE_PLANNING',null,base);assert.deepEqual([h.sentence.key,h.primary],['home.s.notOpen',null]);
 h=H('Sales Manager','TARGET_ALLOCATION','IN_PROGRESS',base);assert.deepEqual([h.sentence.key,h.primary.to],['home.s.split','split']);
 h=H('Director','TARGET_ALLOCATION','IN_PROGRESS',{...base,waiting:[{},{}]},{workforceDone:true});assert.deepEqual([h.sentence.key,h.sentence.params.n,h.primary.to],['home.s.splitWaiting',2,'split']);
 h=H('Director','ORGANIZATIONAL_REVIEW','IN_PROGRESS',{...base,toReview:[{}]},{workforceDone:true});assert.deepEqual([h.sentence.key,h.primary.to],['home.s.review','reviews']);
 h=H('Team Leader','ORGANIZATIONAL_REVIEW','RETURNED_FOR_REVISION',{...base,returned:[{comment:'x'}],toReview:[{}]});assert.deepEqual([h.sentence.key,h.primary.to],['home.s.returned','split'],'sent back comes first');
 h=H('Team Leader','ORGANIZATIONAL_REVIEW','SUBMITTED',{...base,mine:[{reviewer:{role:'Director',name:'Mohamed'}}]});assert.deepEqual([h.sentence.key,h.sentence.params.name,h.primary],['home.s.submittedTo','Mohamed',null]);
 h=H('Sales Manager','PENDING_CFO','APPROVED',base);assert.deepEqual([h.sentence.key,h.primary],['home.s.executives',null]);
 h=H('Director','FINALIZED','LOCKED',base);assert.deepEqual([h.sentence.key,h.primary.to],['home.s.final','monthly']);
 for(const k of ['team','split','reviews','monthly'])assert.ok(menuTarget(k).tab,k);
 assert.equal(daysSince(null),null);assert.equal(daysSince('2026-12-01T08:00:00Z',Date.parse('2026-12-04T09:00:00Z')),3);
 for(const k of ['home.s.waiting','home.s.team','home.s.split','home.s.returned','home.act.split','home.remind','home.waitingOn.title'])assert.notEqual(translate('ar',k),translate('en',k),k);
});

// D-87: step 1 is done only once the target figures are shown; until then Home names whom we wait for
test('home — a manager without a target yet waits for the named director; step 1 stays current', ()=>{
 const home={published:true,mine:[{name:'Majaal B2B',channel:'B2B'}],targets:[{value:null}],upstream:{role:'Director',name:'Mohamed Eljhawi'},returned:[],toReview:[],waiting:[]};
 assert.equal(targetShownOf(home),false);
 let steps=stepperFor('Sales Manager',{status:'WORKFORCE_PLANNING',published:true,scopeStatus:null,targetShown:false});
 assert.deepEqual(states(steps).slice(0,2),['target:current','split:locked']);
 let h=homeFor('Sales Manager',{status:'WORKFORCE_PLANNING',steps,home});
 assert.deepEqual([h.sentence.key,h.sentence.params.name,h.primary],['home.s.waitFor.team.name','Mohamed Eljhawi',null]);
 assert.match(translate('en',h.sentence.key,h.sentence.params),/Waiting for Mohamed Eljhawi to finish team planning/);
 steps=stepperFor('Team Leader',{status:'TARGET_ALLOCATION',published:true,scopeStatus:'NOT_STARTED',targetShown:false});
 h=homeFor('Team Leader',{status:'TARGET_ALLOCATION',steps,home});assert.equal(h.sentence.key,'home.s.waitFor.split.name');
 const given={...home,targets:[{value:'100.000000'}]};assert.equal(targetShownOf(given),true);
 steps=stepperFor('Team Leader',{status:'TARGET_ALLOCATION',published:true,scopeStatus:'NOT_STARTED',targetShown:true});
 assert.deepEqual(states(steps).slice(0,2),['target:done','split:current']);
});

// slice 4 (D-88): Split Target balance bars and the "Send to my team" readiness
test('split — bar states (none, under, over, balanced) and send readiness', ()=>{
 assert.equal(barState({assigned:null}),'none');
 assert.equal(barState({assigned:'70000000',remaining:'30000000',ok:false}),'under');
 assert.equal(barState({assigned:'70000000',remaining:'-5000',ok:false}),'over');
 assert.equal(barState({assigned:'70000000',remaining:-5000n,ok:false}),'over');
 assert.equal(barState({assigned:'70000000',remaining:'0',ok:true}),'ok');
 const ok={assigned:'1',remaining:'0',ok:true},under={assigned:'1',remaining:'1',ok:false};
 assert.deepEqual(sendReadiness([ok,ok]),{ok:true,reason:null,n:0});
 assert.deepEqual(sendReadiness([ok,under,under]),{ok:false,reason:'split.send.why',n:2},'TEKA balanced cannot hide MAJAL short');
 assert.equal(sendReadiness([ok],{dirty:true}).reason,'split.send.unsaved');
 for(const k of ['split.bar.under','split.bar.over','split.bar.ok','split.send','split.send.why','split.reason.label','alloc.autofill'])assert.notEqual(translate('ar',k),translate('en',k),k);
});

test('split — page states: locked, no target, under, over, balanced, sent', ()=>{
 const ok={assigned:'100',remaining:'0',ok:true},under={assigned:'100',remaining:'10',ok:false},over={assigned:'100',remaining:'-10',ok:false};
 assert.equal(splitState({editable:false,bar:ok}),'locked');
 assert.equal(splitState({noTarget:true}),'noTarget');assert.equal(splitState({bar:{assigned:null}}),'noTarget');
 assert.equal(splitState({bar:under}),'under');assert.equal(splitState({bar:over}),'over');
 assert.equal(splitState({bar:ok}),'balanced');assert.equal(splitState({bar:ok,sentAt:'2026-12-01T10:00:00Z'}),'sent');
 for(const k of ['split.col.tVol','split.col.tVal','split.col.reason','split.export','split.season.title','split.legend.edit','split.state.locked'])assert.notEqual(translate('ar',k),translate('en',k),k);
});

// UX slice 5 (D-90): the Submit page states from the server's pre-flight answer (grouping and counting only).
test('submit — blocked with problems: grouped items, count and the reason by the button', ()=>{
 const pf={editable:true,scope:{status:'IN_PROGRESS'},team:[{node:'t1',name:'Team A',status:'SUBMITTED'},{node:'t2',name:'Team B',status:'APPROVED'}],
  blockers:[{code:'CHILD_NOT_APPROVED',node:'t1',status:'SUBMITTED'},{code:'NOT_RECONCILED',kind:'SPLIT_SHORT',amount:'1200000'}]};
 const items=preflightItems(pf);
 assert.deepEqual(items.map(i=>[i.key,i.ok]),[['team',false],['split',false],['people',null]],'people not checked while the team is waiting; no reasons item (D-98)');
 assert.deepEqual(submitReadiness(pf),{ok:false,n:2,reason:'submit.why.n'});
 assert.deepEqual(submitState(pf),{state:'blocked',returned:false});
 assert.equal(submitReadiness({...pf,blockers:[pf.blockers[1]]}).reason,'submit.why.one');
 assert.equal(translate('en','submit.why.n',{n:2}),'2 things to fix before you can request approval');
 // no levels below → no team item; an unknown code is never hidden
 assert.deepEqual(preflightItems({blockers:[{code:'STALE_VERSION'}],team:[]}).map(i=>[i.key,i.ok]),[['split',true],['people',true],['other',false]]);
});
test('submit — all green, submitted, approved, returned, not mine', ()=>{
 const green={editable:true,scope:{status:'IN_PROGRESS'},team:[{node:'t',status:'APPROVED'}],blockers:[]};
 assert.ok(preflightItems(green).every(i=>i.ok===true));
 assert.deepEqual(submitReadiness(green),{ok:true,n:0,reason:null});
 assert.deepEqual(submitState(green),{state:'ready',returned:false});
 assert.deepEqual(submitState({...green,editable:false,scope:{status:'SUBMITTED'},blockers:[{code:'ALREADY_SUBMITTED'}]}),{state:'submitted',returned:false});
 assert.equal(submitState({editable:false,scope:{status:'APPROVED'},blockers:[]}).state,'approved');
 const back={...green,scope:{status:'RETURNED_FOR_REVISION'},blockers:[{code:'NOT_RECONCILED',kind:'SPLIT_SHORT',amount:'1'}]};
 assert.deepEqual(submitState(back),{state:'blocked',returned:true});
 assert.deepEqual(submitState({...back,blockers:[]}),{state:'ready',returned:true});
 const notMine={editable:false,scope:{status:'NOT_STARTED'},blockers:[{code:'NOT_OWNER'}]};
 assert.deepEqual(submitReadiness(notMine),{ok:false,n:0,reason:'submit.why.NOT_OWNER'});
 assert.equal(submitState(notMine).state,'readonly');
 for(const k of ['submit.title','submit.item.team','submit.button','submit.why.n','submit.next.admin','submit.fix'])assert.notEqual(translate('ar',k),translate('en',k),k);
});
test('submit — stepper and Home: once the split is done, Submit is the current step', ()=>{
 let s=stepperFor('Director',{status:'TARGET_ALLOCATION',scopeStatus:'IN_PROGRESS',workforceDone:true,splitDone:true});
 assert.equal(currentStep(s),'submit');assert.equal(s.find(x=>x.key==='split').state,'done');
 assert.equal(currentStep(stepperFor('Team Leader',{status:'TARGET_ALLOCATION',scopeStatus:'IN_PROGRESS'})),'split');
 s=stepperFor('Sales Manager',{status:'ORGANIZATIONAL_REVIEW',scopeStatus:'RETURNED_FOR_REVISION',splitDone:true});
 assert.equal(s.find(x=>x.key==='split').state,'returned');assert.equal(s.find(x=>x.key==='submit').state,'open');
 const h=homeFor('Sales Manager',{status:'TARGET_ALLOCATION',steps:stepperFor('Sales Manager',{status:'TARGET_ALLOCATION',scopeStatus:'IN_PROGRESS',splitDone:true}),home:{published:true,mine:[{channel:'B2C'}]}});
 assert.deepEqual(h.primary,{to:'submit',label:'home.act.submit'});assert.equal(menuTarget('submit').tab,'submit');
});

// UX slice 6 (D-91): Reviews, problems first — page states, row marks, plain words and the Send back draft.
test('reviews — looks good, problems (amber / red), approved, sent back, not sent', ()=>{
 const far={code:'FAR_FROM_FORECAST',severity:'amber',node:'p1',name:'Aisha',path:['t1'],company:'MAJAAL',channel:'B2C',pct:'42.5',basis:'FORECAST'};
 const red={code:'NOT_RECONCILED',severity:'red',node:'t1',name:'Team 1',path:[],kind:'SPLIT_SHORT',amount:'1200',company:'MAJAAL',channel:'B2C'};
 const R=(status,problems=[])=>({node:{name:'Team 1'},scope:{status},problems});
 assert.deepEqual(reviewState(R('SUBMITTED')),{state:'good',n:0,red:0,tone:'green'});
 assert.deepEqual(reviewState(R('SUBMITTED',[far])),{state:'attention',n:1,red:0,tone:'amber'});
 assert.deepEqual(reviewState(R('SUBMITTED',[far,red])),{state:'attention',n:2,red:1,tone:'red'});
 assert.equal(reviewState(R('APPROVED',[far])).state,'approved');
 assert.equal(reviewState(R('RETURNED_FOR_REVISION',[far])).state,'sentBack');
 assert.equal(reviewState(R('IN_PROGRESS')).state,'notSent');
 // the row with the problem gets its colour, the rows above it the path; red wins over amber and path
 assert.deepEqual(reviewMarks([far,red]),{p1:'amber',t1:'red'});
 assert.deepEqual(reviewMarks([far]),{p1:'amber',t1:'path'});
 const say=(k,v)=>translate('en',k,v),o={say,locale:'en',short:v=>v,pct:v=>`+${v}%`};
 assert.equal(problemWords(far,o),'Aisha (MAJAAL B2C) is +42.5% from the forecast');
 assert.equal(problemWords({...far,reason:'New showroom'},o),'Aisha (MAJAAL B2C) is +42.5% from the forecast — justification: “New showroom”');
 assert.equal(problemWords(red,o),'MAJAAL B2C: 1200 LYD still to split');
 assert.equal(problemWords({code:'X',messages:{en:'Server words',ar:'كلمات'}},{...o,locale:'ar'}),'كلمات');
 assert.equal(sendBackDraft(R('SUBMITTED',[far,red]),o),['Please revise Team 1:','- Aisha (MAJAAL B2C) is +42.5% from the forecast','- MAJAAL B2C: 1200 LYD still to split'].join('\n'));
 assert.equal(sendBackDraft(R('SUBMITTED'),o),'Please revise Team 1: ');
 for(const k of ['rv.good','rv.attention.n','rv.approved','rv.sentBack','rv.approve','rv.sendBack','rv.dlg.title','rev.p.FAR','rev.draft.head','split.filter.problems','step.state.open'])assert.notEqual(translate('ar',k),translate('en',k),k);
});

// D-94: Monthly Targets / My Target before finalization — the page says why and who still has to approve.
test('Monthly Targets locked states name who still has to approve; "this month" picks the server month', ()=>{
 const line=(a,b,c)=>[{stage:'CCO',status:a,holders:['Cara']},{stage:'CFO',status:b,holders:['Fadi']},{stage:'CEO',status:c,holders:['Emad']}];
 let l=targetsLock({status:'TARGET_ALLOCATION',executive:line(null,null,null)});
 assert.deepEqual([l.key,l.stage,l.left.map(x=>x.stage)],['mt.lock.planning',null,['CCO','CFO','CEO']]);
 l=targetsLock({status:'ADMIN_REVIEW',executive:line(null,null,null)});assert.equal(l.key,'mt.lock.admin');
 l=targetsLock({status:'PENDING_CFO',executive:line('APPROVED','PENDING',null)});
 assert.deepEqual([l.key,l.stage,l.holders,l.left.map(x=>x.stage)],['mt.lock.exec','CFO',['Fadi'],['CFO','CEO']]);
 assert.equal(targetsLock(null),null);
 const months=[{month:1,value:'10'},{month:2,value:'20'}];
 assert.equal(thisMonthOf({month:2,kind:'this'},months).value,'20');assert.equal(thisMonthOf(null,months),null);
 for(const k of ['mt.lock.planning','mt.lock.admin','mt.lock.exec','mt.lock.finalizing','mt.lock.title','mt.thisMonth','mt.firstMonth','mt.annual','mt.people','mt.chart','mt.export','my.title','my.history'])
  for(const L of ['en','ar'])assert.ok(MESSAGES[L][k],L+' '+k);
});
