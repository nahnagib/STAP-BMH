// UX redesign slice 1 (D-84): what each person sees in the menu and on the stepper, as pure functions so the
// states (locked, current, returned, submitted, approved, waiting) are unit-tested without a browser.
// Browser-safe: no Node imports. Labels are i18n keys (lib/i18n/messages.mjs); the server still enforces every rule.

export const CYCLE_ORDER=['DRAFT','ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW','PENDING_CCO','PENDING_CFO','PENDING_CEO','FINALIZING','FINALIZED'];
const at=s=>CYCLE_ORDER.indexOf(s);
export const FIELD_ROLES=['Director','Sales Manager','Team Leader'];
export const EXEC_ROLES=['CCO','CFO','CEO'];

// Where a menu item leads: a planning-cycle tab, or another view (with an Admin setup tab).
const TO={
 home:{view:'cycle',tab:'dashboard'},team:{view:'cycle',tab:'workforce'},split:{view:'cycle',tab:'allocation'},submit:{view:'cycle',tab:'submit'},
 reviews:{view:'cycle',tab:'reviews'},monthly:{view:'cycle',tab:'monthly'},mytarget:{view:'cycle',tab:'mine'},
 approve:{view:'cycle',tab:'approve'},explore:{view:'reports'},   // D-92: the executives' Approve page
 final:{view:'cycle',tab:'final'},setup:{view:'cycle',tab:'wizard'},tower:{view:'cycle',tab:'tower'},data:{view:'setup',setupTab:'upload'},users:{view:'setup',setupTab:'people-teams'},audit:{view:'activity'},
};
export const menuTarget=id=>TO[id]||null;
// REVIEWS_CCO Part 6: every role starts on Home. The Admin's Home is the Control Tower (with the group boxes on top);
// the executives' Home is the group target (app/cycle/group-home.js).
const HOME_OF={Admin:{view:'cycle',tab:'tower'},CCO:{view:'cycle',tab:'home'},CFO:{view:'cycle',tab:'home'},CEO:{view:'cycle',tab:'home'},Salesperson:{view:'cycle',tab:'mine'}};
export const homeTarget=role=>HOME_OF[role]||TO.home;
const FINAL_MENU=['Director','Sales Manager','Team Leader','Salesperson','CCO'];
const MENUS={
 Director:['home','team','split','reviews','monthly'],
 'Sales Manager':['home','split','reviews','monthly'],
 'Team Leader':['home','split','reviews','monthly'],
 Salesperson:['mytarget'],
 // D-95: the executives also open Monthly Targets (whole group) once the CEO approves
 CCO:['home','approve','explore','monthly'],
 // D-141: the CFO and the CEO are no longer approvers — read-only: Home, Explore, Monthly Targets
 CFO:['home','explore','monthly'],CEO:['home','explore','monthly'],
 Admin:['home','setup','data','users','audit'],   // REVIEWS_CCO Part 6: Home (= the Control Tower) first
};
// D-95: the new pages (slices 1–9) each menu item may lead to; nothing else is in a menu.
export const NEW_PAGES={cycle:['dashboard','home','workforce','allocation','submit','reviews','monthly','mine','approve','wizard','tower','final'],views:['reports','setup','activity']};
// The Admin's pages that are not menu items themselves highlight the menu item they belong to (D-95): Monthly Targets
// sits beside the Control Tower; the "Advanced" details (Data › Advanced) and Reports belong to Data.
export const ADMIN_ADVANCED_TABS=['workforce','allocation','dashboard'];
// The planning-cycle tabs each role may open (app/cycle/cycle-page.js).
export const CYCLE_TABS={
 // D-95: only the new pages. The Admin's workforce details, splits by level and plan figures stay reachable from
 // Data › Advanced (no other home yet); Monthly Targets sits beside the Control Tower.
 Admin:['tower','wizard','monthly','final',...ADMIN_ADVANCED_TABS],   // REVIEWS_CCO Part 6: Home (the Control Tower) first
 Director:['dashboard','workforce','allocation','submit','reviews','monthly','final'],
 'Sales Manager':['dashboard','allocation','submit','reviews','monthly','final'],
 'Team Leader':['dashboard','allocation','submit','reviews','monthly','final'],
 CCO:['home','approve','monthly','final'],CFO:['home','monthly'],CEO:['home','monthly'],
 Salesperson:['mine','final'],
};
const adminOwner=({view,tab})=>view==='cycle'&&(tab==='monthly'||tab==='tower')?'home':view==='cycle'&&ADMIN_ADVANCED_TABS.includes(tab)?'data'
 :['planning','inbox','teams','reports'].includes(view)?'data':null;
// Why a field user's menu item is not open yet (null = open). Items are shown greyed with this reason, not hidden.
function lockOf(id,{status,published}){
 if(id==='home')return null;
 if(!published)return 'lock.notPublished';
 if((id==='split'||id==='reviews')&&at(status)<at('TARGET_ALLOCATION'))return 'lock.splitOpens';
 // D-94: Monthly Targets opens once the target is published; until the CEO approves, the page itself says who
 // still has to approve (targetsLock) instead of a greyed menu item.
 return null;
}
// The menu of a role: at most 5 items. `hasReviews` = someone below this person submits to them (else no Reviews).
export function menuFor(role,{status=null,published=true,hasReviews=true,hasFinal=false}={}){
 let ids=MENUS[role]||[];
 if(hasFinal&&FINAL_MENU.includes(role))ids=[...ids,'final'];   // D-151: shown once at least one segment is final
 // D-87: a manager always sees Reviews (greyed with the reason when nobody sends them a plan); others only with submitters
 if(FIELD_ROLES.includes(role)&&!hasReviews&&role!=='Sales Manager')ids=ids.filter(i=>i!=='reviews');
 return ids.map(id=>{const lock=FIELD_ROLES.includes(role)?(lockOf(id,{status,published})||(id==='reviews'&&!hasReviews?'lock.noReviews':null)):null;
  return {id,label:'menu.'+id,...(id==='home'?homeTarget(role):TO[id]),locked:!!lock,reason:lock};});
}
// The menu item a view/tab belongs to (to highlight it).
export function activeItem(items,{view,tab,setupTab,role=null}){
 const own=role==='Admin'?adminOwner({view,tab}):null;if(own&&items.some(i=>i.id===own))return own;
 return (items.find(i=>i.view===view&&(i.tab?i.tab===tab:i.setupTab?i.setupTab===setupTab:true))||items.find(i=>i.view===view)||null)?.id??null;
}

// The work flow: See my target → (My team, Director) → Split → Submit → Approved.
// Each step: {key, label, state:'done'|'current'|'open'|'locked', reason?, note?} ('open' = not current but can be opened, D-91). A step after the current one is locked
// and says which step opens it.
const EDITABLE=['NOT_STARTED','IN_PROGRESS','READY_FOR_SUBMISSION','RETURNED_FOR_REVISION'];
// targetShown (D-87): step 1 is done only once the person's target figures are on screen (a manager waits for the director).
// splitDone (D-90): the shared check finds nothing left to split → Submit is the current step.
// channelOpen (D-124): this person's channel may split (its director's workforce gate passed) — the other channel
// never holds it back.
// RETURNED_STEP Part 1 (D-150): a plan sent back to me (RETURNED_FOR_REVISION) is work in step 2 — "Split my target" is
// red ("Returned: fix your split", with who returned it and when: `returned` = {by, at}) and step 3 waits ("Open after
// you submit again") until I submit again; then the normal rules apply.
export function stepperFor(role,{status,published=true,scopeStatus=null,workforceDone=false,targetShown=true,splitDone=false,channelOpen=true,returned=null}={}){
 const keys=role==='Director'?['target','team','split','submit','approved']:['target','split','submit','approved'];
 const st={};
 const s=scopeStatus||'NOT_STARTED',alloc=at(status)>=at('TARGET_ALLOCATION')&&(role==='Director'?workforceDone||at(status)>at('ORGANIZATIONAL_REVIEW'):channelOpen),beyond=at(status)>at('ORGANIZATIONAL_REVIEW');
 if(!published){st.target={state:'current',note:'step.note.waitingTarget'};}
 else if(!targetShown&&!['APPROVED','LOCKED','SUBMITTED','UNDER_REVIEW'].includes(scopeStatus)){st.target={state:'current',note:'step.note.targetComing'};}
 else{
  st.target={state:'done'};
  if(role==='Director')st.team=workforceDone||at(status)>at('ORGANIZATIONAL_REVIEW')?{state:'done'}:{state:'current'};
  if(!alloc)st.split={state:'locked',reason:'lock.splitOpens'};
  else if(s==='RETURNED_FOR_REVISION'&&!beyond){st.split={state:'returned',note:'step.note.returnedFix',returned};st.submit={state:'open',note:'step.note.openAfterResubmit'};}
  else if(EDITABLE.includes(s)&&!beyond){const note=null;
   if(splitDone){st.split={state:'done'};st.submit={state:'current',note};}
   else{st.split={state:'current',note};st.submit={state:'open',note:'step.note.checkAnytime'};}}   // D-91: Submit opens while splitting (its checklist says what is left)
  else{st.split={state:'done'};st.submit={state:'done'};}
  if(status==='FINALIZED'||['APPROVED','LOCKED'].includes(s))st.approved={state:'done',note:status==='FINALIZED'?null:'step.note.waitingExecutives'};
  else if(st.submit?.state==='done')st.approved={state:'current',note:beyond?'step.note.waitingExecutives':'step.note.waitingApproval'};
 }
 // whatever is not set yet is locked behind the step before it
 const out=[];
 for(const [i,k] of keys.entries()){
  const x=st[k]||{state:'locked',reason:!published?'lock.notPublished':'step.lock.afterPrev',prev:i?'step.'+keys[i-1]:null};
  out.push({key:k,label:'step.'+k,state:x.state,reason:x.reason||null,prev:x.prev||null,note:x.note||null,returned:x.returned||null});
 }
 // only one current step: the first one
 let seen=false;for(const x of out){if(x.state==='current'){if(seen){x.state='locked';x.reason='step.lock.afterPrev';x.prev=out[out.indexOf(x)-1].label;}seen=true;}}
 return out;
}
// SPLIT_FIXES Part 6 (D-138): someone with plans coming to them (a Director, Senior Manager or Manager with people
// below) requests approval from Reviews: the old Submit page leads there. Others keep the Request approval page.
export const tabFor=(tab,{field=false,hasReviews=false}={})=>tab==='submit'&&field&&hasReviews?'reviews':tab;
export const currentStep=steps=>steps.find(s=>s.state==='current')?.key??null;

// UX redesign slice 2 (D-85): Home — one sentence on where the plan stands and the one next action (a menu item).
// `home` is the server's /home answer; `steps` is stepperFor(...). Returns
// {waiting:true} when the target is not published (the waiting screen and nothing else), else
// {sentence:{key,params}, primary:{to,label}|null}. Order: sent back → plans to review → the current step → waiting.
export function homeFor(role,{status,steps=[],home=null,hasReviews=false}={}){
 if(!home||home.published===false)return {waiting:true,sentence:{key:'home.s.waiting',params:{}},primary:null};
 const cur=currentStep(steps),mine=home.mine||[],returned=home.returned||[],review=home.toReview||[];
 const ch=[...new Set(mine.map(m=>m.channel||m.name).filter(Boolean))].join(' · ');   // the channel (B2C), not the node name
 if(status==='FINALIZED')return {sentence:{key:'home.s.final',params:{}},primary:{to:'monthly',label:'home.act.monthly'}};
 if(returned.length||steps.some(s=>s.state==='returned'))return {sentence:{key:'home.s.returned',params:{}},primary:{to:'split',label:'home.act.fix'}};
 if(review.length)return {sentence:{key:'home.s.review',params:{n:review.length}},primary:{to:'reviews',label:'home.act.review'}};
 if(steps.find(s=>s.key==='approved')?.note==='step.note.waitingExecutives')return {sentence:{key:'home.s.executives',params:{}},primary:null};
 // D-87: no target figures yet → say whom we wait for and what that person must do
 if(cur==='target'){const up=home.upstream||{},who=up.name?'name':'admin';
  return {sentence:{key:`home.s.waitFor.${at(status)<at('TARGET_ALLOCATION')?'team':'split'}.${who}`,params:{name:up.name??''}},primary:null};}
 if(cur==='team')return {sentence:{key:'home.s.team',params:{ch}},primary:{to:'team',label:'home.act.team'}};
 if(cur==='split'){
  if(at(status)<at('TARGET_ALLOCATION'))return {sentence:{key:'home.s.notOpen',params:{ch}},primary:null};
  return {sentence:{key:(home.waiting||[]).length?'home.s.splitWaiting':'home.s.split',params:{ch,n:(home.waiting||[]).length}},primary:{to:'split',label:'home.act.split'}};
 }
 // SPLIT_FIXES Part 6 (D-138): after Submit (my split sent down) the next step is Reviews when plans come to me —
 // there I review them and request approval; without anyone below, the Request approval page
 if(cur==='submit')return hasReviews?{sentence:{key:'home.s.reviewRequest',params:{ch}},primary:{to:'reviews',label:'home.act.reviews'}}
  :{sentence:{key:'home.s.submit',params:{ch}},primary:{to:'submit',label:'home.act.submit'}};
 if(cur==='approved'){
  const r=mine.find(m=>m.reviewer)?.reviewer;
  return {sentence:{key:r?.name?'home.s.submittedTo':'home.s.submitted',params:{name:r?.name??''}},primary:null};
 }
 if(!cur&&at(status)<at('TARGET_ALLOCATION'))return {sentence:{key:'home.s.notOpen',params:{ch}},primary:null};
 return {sentence:{key:'home.s.submitted',params:{name:''}},primary:null};
}
// Whole days since a moment (for "waiting for 3 days"); null when unknown.
// Has this person's target been given (any company-channel with a figure)? Drives step 1 and the Home figures.
export const targetShownOf=home=>!!home?.published&&(home.targets||[]).some(x=>x.value!==null);
export const daysSince=(at,now=Date.now())=>at?Math.max(0,Math.floor((now-new Date(at).getTime())/86400000)):null;

// VOLUME_PLAN Part 7b (D-128): "Equally" seasonality — the same % for every month of the plan period (8.33 for 12
// months) with the rounding in the last month, so the months add up to exactly 100.00. months: [1..12] of the period;
// returns 12 strings with 2 decimals (0.00 outside the period). Integer hundredths, no floats.
export function equalPcts(months){
 const out=Array(12).fill('0.00'),n=months.length;if(!n)return out;
 const each=Math.floor(10000/n),last=10000-each*(n-1),txt=c=>`${Math.floor(c/100)}.${String(c%100).padStart(2,'0')}`;
 months.forEach((m,i)=>{out[m-1]=txt(i===n-1?last:each);});
 return out;
}
// UX redesign slice 4 (D-88): the state of one company-channel balance bar on Split Target.
// b = {assigned, distributed, remaining, ok} (decimal strings or engine values). 'none' = no target given yet.
export function barState(b){
 if(!b||b.assigned===null||b.assigned===undefined)return 'none';
 if(b.ok)return 'ok';
 const r=typeof b.remaining==='bigint'?b.remaining:b.remaining===null||b.remaining===undefined?null:Number(b.remaining);
 return r!==null&&r<0?'over':'under';
}
// Can "Submit" (to my team) run now? Every bar balanced and nothing unsaved; otherwise why (for the text by the button).
export function sendReadiness(bars,{dirty=false}={}){
 const open=bars.filter(b=>barState(b)!=='ok');
 if(dirty)return {ok:false,reason:'split.send.unsaved',n:0};
 return open.length?{ok:false,reason:'split.send.why',n:open.length}:{ok:true,reason:null,n:0};
}
// The Split Target page state for one company-channel (tested without a browser): locked (not editable), noTarget,
// under / over / balanced (from the live bar), sent (balanced and already sent to the team).
export function splitState({editable=true,noTarget=false,bar=null,sentAt=null}={}){
 if(noTarget)return 'noTarget';
 if(!editable)return 'locked';
 const s=barState(bar);
 if(s==='none')return 'noTarget';
 if(s==='ok')return sentAt?'sent':'balanced';
 return s;
}

// UX slice 5 (D-90): the Submit page. `pf` is the server's GET scopes/:node/preflight answer; its blockers are the
// shared submit check (validateScopeForSubmission, D-83) — these functions only group and count them, never check.
// Checklist item of each problem code; codes about the plan's state (not data to fix) are not checklist items.
const ITEM_OF={CHILD_NOT_APPROVED:'team',NOT_RECONCILED:'split',NO_ASSIGNED_TARGET:'split',REFERENCE_MISMATCH:'split',TARGET_NOT_PUBLISHED:'split',
 MISSING_TARGET:'people',EMPLOYEE_TOTAL_MISMATCH:'people',HIRE_NO_MONTH:'people',MISSING_ALLOCATION:'people'};
export const STATE_CODES=['ALREADY_SUBMITTED','STAGE','NOT_OWNER','ACT_AS_FIRST'];
// [{key, ok:true|false|null, problems:[…]}]; 'team' only when levels below submit to this person;
// D-98: no 'reasons' item (the reason is optional), 'other' only for a code not listed above (e.g. STALE_VERSION).
// 'people' is ok:null ("checked once your team is approved") while the team item is red and it has nothing yet:
// the shared check looks at people's targets only once the levels below in that company-channel are approved.
export function preflightItems(pf){
 const bl=(pf?.blockers||[]).filter(b=>!STATE_CODES.includes(b.code));
 const keys=[...((pf?.team||[]).length?['team']:[]),'split','people'];
 const items=keys.map(key=>{const problems=bl.filter(b=>ITEM_OF[b.code]===key);return {key,ok:!problems.length,problems};});
 const other=bl.filter(b=>!keys.includes(ITEM_OF[b.code]));
 if(other.length)items.push({key:'other',ok:false,problems:other});
 const team=items.find(i=>i.key==='team'),people=items.find(i=>i.key==='people');
 if(team&&!team.ok&&people.ok)people.ok=null;
 return items;
}
// Can Submit run? {ok, n (problems to fix), reason: i18n key for the text next to the button}.
export function submitReadiness(pf,items=preflightItems(pf)){
 const state=(pf?.blockers||[]).find(b=>STATE_CODES.includes(b.code));
 const n=items.reduce((a,i)=>a+i.problems.length,0);
 if(state)return {ok:false,n,reason:'submit.why.'+state.code};
 if(n)return {ok:false,n,reason:n===1?'submit.why.one':'submit.why.n'};
 return {ok:true,n:0,reason:null};
}
// The page state: blocked / ready / submitted / approved / readonly, plus `returned` (sent back, being fixed).
export function submitState(pf){
 const s=pf?.scope?.status||'NOT_STARTED',returned=s==='RETURNED_FOR_REVISION';
 if(['SUBMITTED','UNDER_REVIEW'].includes(s))return {state:'submitted',returned:false};
 if(['APPROVED','LOCKED'].includes(s))return {state:'approved',returned:false};
 if(!pf?.editable)return {state:'readonly',returned};
 return {state:submitReadiness(pf).ok?'ready':'blocked',returned};
}

// ------------------------------------------------------------------ UX slice 6 (D-91): Reviews, problems first
// The review page state from the server's GET reviews/:node answer: approved / sentBack / notSent / good (nothing to
// look at) / attention (n items, tone red when one would block the plan, else amber). Never re-checks anything.
export function reviewState(r){
 const s=r?.scope?.status||'NOT_STARTED',ps=r?.problems||[];
 if(['APPROVED','LOCKED'].includes(s))return {state:'approved',n:ps.length,tone:'green'};
 if(s==='RETURNED_FOR_REVISION')return {state:'sentBack',n:ps.length,tone:'red'};
 if(['NOT_STARTED','IN_PROGRESS','READY_FOR_SUBMISSION'].includes(s))return {state:'notSent',n:0,tone:'muted'};
 const red=ps.filter(p=>p.severity==='red').length;
 return ps.length?{state:'attention',n:ps.length,red,tone:red?'red':'amber'}:{state:'good',n:0,red:0,tone:'green'};
}
// The colour of a row in the review grid: its own worst problem, else 'path' when a problem sits below it.
export function reviewMarks(problems=[]){
 const out={},rank={red:3,amber:2,path:1},put=(id,m)=>{if(!out[id]||rank[m]>rank[out[id]])out[id]=m;};
 for(const p of problems){put(p.node,p.severity);for(const a of p.path||[])put(a,'path');}
 return out;
}
// One problem in plain words (also the lines of the "Send back" comment draft). `say` = t, `short` = lydShort.
export function problemWords(p,{say,locale='en',company=x=>x,short=x=>x,pct=x=>x,cur='LYD'}){
 const cell=p.company?`${company(p.company)} ${p.channel}`:'';
 if((p.code==='NOT_RECONCILED'||p.code==='EMPLOYEE_TOTAL_MISMATCH')&&p.kind&&p.amount!=null)return say('submit.p.'+p.kind,{cell,amount:short(p.amount),cur:p.unit||cur});   // D-119: split problems are in volume units
 if(p.code==='FAR_FROM_FORECAST')return say(p.reason?'rev.p.FAR.reason':'rev.p.FAR',{name:p.name||'',cell,pct:pct(p.pct),basis:say('flag2.basis.'+(p.basis||'FORECAST')),reason:p.reason||''});
 if(p.code==='CHANGED_SINCE_SUBMIT')return say('rev.p.CHANGED',{name:p.name||''});
 if(p.code==='VALUE_GAP')return say('flag2.VALUE_GAP',{cell,worth:short(p.worth),given:short(p.given),cur,pct:pct(p.pct)});   // D-119: information only
 return p.messages?.[locale]||p.message||p.code;
}
// The "Send back" comment draft: the plan and every detected problem, one per line (the reviewer edits it).
export function sendBackDraft(r,opts){
 const ps=r?.problems||[],say=opts.say;
 if(!ps.length)return say('rev.draft.none',{name:r?.node?.name||''});
 return [say('rev.draft.head',{name:r?.node?.name||''}),...ps.map(p=>'- '+problemWords(p,opts))].join('\n');
}

// ------------------------------------------------------------------ UX slice 7 (D-92): Approve + Control Tower
// A company × channel tile in words (i18n key + values) from the server's tile: never re-computed here.
export function tileText(tile){
 if(!tile||tile.state==='na')return {key:tile?.target===null||tile?.target===undefined?'ap.tile.noTarget':'ap.tile.notSplit',amount:null,n:0};
 if(tile.planned===null)return {key:'ap.tile.notSplit',amount:null,n:tile.red};
 if(tile.direction==='short'||tile.direction==='over')return {key:'ap.tile.'+tile.direction,amount:tile.amount,n:tile.red};
 if(tile.state==='red')return {key:'ap.tile.problems',amount:null,n:tile.red};
 return {key:'ap.tile.ok',amount:null,n:0};
}
// The problems grouped by the person who fixes them, then by plan: red first, most problems first.
export function problemsByOwner(problems=[]){
 const by=new Map();
 for(const p of problems){
  const k=p.owner?.employeeKey??'none',o=by.get(k)||{owner:p.owner||null,red:0,amber:0,scopes:new Map()};
  o[p.severity==='red'?'red':'amber']++;
  const s=o.scopes.get(p.scope.id)||{scope:p.scope,problems:[]};s.problems.push(p);o.scopes.set(p.scope.id,s);by.set(k,o);
 }
 return [...by.values()].map(o=>({...o,scopes:[...o.scopes.values()].sort((a,b)=>b.problems.filter(x=>x.severity==='red').length-a.problems.filter(x=>x.severity==='red').length)}))
  .sort((a,b)=>b.red-a.red||(b.red+b.amber)-(a.red+a.amber)||String(a.owner?.name??'').localeCompare(String(b.owner?.name??'')));
}
// Why "Pass the gate" is disabled (like Submit): not at the gate yet, else each failing check with its lines.
export function gateReasons(tower){
 if(!tower)return [];
 if(!tower.atGate)return [{code:'NOT_AT_GATE',status:tower.cycle?.status??null,lines:[]}];
 return (tower.gate?.checks||[]).filter(c=>!c.ok).map(c=>({code:c.code,n:c.n??null,detail:c.detail,lines:[...(c.items||[]).map(i=>({...i,kind:'item'})),...(c.problems||[]).map(p=>({...p,kind:'problem'}))]}));
}
// CCO → CFO → CEO as a 3-step line: done / current / returned / todo.
export function execSteps(executive=[],status=null){
 return executive.map(e=>({...e,state:e.status==='APPROVED'?'done':e.status==='PENDING'&&status==='PENDING_'+e.stage?'current':['RETURNED','INVALIDATED'].includes(e.status)?'returned':'todo'}));
}
// The problems behind one tile (the server lists each problem's company-channels as `cells`).
export const problemsOfTile=(problems=[],tile)=>problems.filter(p=>(p.cells||[p.cell]).includes(tile?.cell));

// D-93: the Admin setup wizard. Six steps in order; each is done (✓), missing (with exactly what is missing),
// warn (worth a look, does not block launch) or locked. Everything comes from the server's setup checklist
// (GET guide = the launch readiness checks, lib/cycle/setup.mjs), so the wizard and the launch gate never disagree.
export const WIZARD_STEPS=['settings','history','references','seasonality','people','launch'];
const GUIDE_TO_WIZARD={CONFIG:'settings',HISTORY:'history',PROVISIONAL:'history',MATRIX:'references',APPROVERS:'people'};
export function wizardFor({status=null,guide=null}={}){
 const mk=(key,state,items=[],extra={})=>({key,n:WIZARD_STEPS.indexOf(key)+1,state,items,...extra});
 if(!status||status==='DRAFT'){
  const steps=WIZARD_STEPS.map(k=>k==='settings'?mk(k,'missing',[{key:'wiz.miss.beginSetup'}]):mk(k,'locked',[{key:'wiz.lock.beginSetup'}]));
  return {steps,current:'settings',launched:false,canLaunch:false};
 }
 if(status!=='ADMIN_SETUP'){
  const steps=WIZARD_STEPS.map(k=>mk(k,'done',k==='launch'?[{key:'wiz.launched'}]:[]));
  return {steps,current:'launch',launched:true,canLaunch:false};
 }
 const g=c=>(guide?.steps||[]).find(s=>s.code===c)||null;
 const steps=[];
 {const s=g('CONFIG');steps.push(s?.status==='DONE'?mk('settings','done',[{key:'wiz.done.settings',vars:{v:s.configVersion}}]):mk('settings','missing',[{key:'wiz.miss.saveSettings'}]));}
 {const h=g('HISTORY'),p=g('PROVISIONAL'),items=[];
  if(!h||h.status!=='DONE')items.push({key:'wiz.miss.noHistory'});
  if(p?.status==='TODO')items.push({key:'wiz.miss.provisional',vars:{effective:p.effectiveCutoff,cutoff:p.cutoff}});
  steps.push(items.length?mk('history','missing',items):mk('history','done',[{key:'wiz.done.history'}]));}
 {const m=g('MATRIX'),items=[];
  if(m&&m.status!=='DONE'){
   if(m.missingTargets)items.push({key:'wiz.miss.targets',vars:{n:m.missingTargets,cells:m.cells}});
   if(m.missingAsps)items.push({key:'wiz.miss.asps',vars:{n:m.missingAsps,cells:m.cells}});
   if(!items.length)items.push({key:'wiz.miss.reconcile'});
  }
  steps.push(!m?mk('references','missing',[{key:'wiz.miss.targets',vars:{n:null,cells:null}}]):items.length?mk('references','missing',items):mk('references','done',[{key:'wiz.done.references'}]));}
 {const cells=guide?.seasonality?.cells||[],items=[];
  for(const x of cells){if(x.level===null)items.push({key:'wiz.warn.noProfile',vars:{company:x.company,channel:x.channel}});else if(x.lowConfidence)items.push({key:'wiz.warn.fallback',vars:{company:x.company,channel:x.channel,level:x.level}});}
  steps.push(items.length?mk('seasonality','warn',items,{blocking:false}):mk('seasonality','done',[{key:'wiz.done.seasonality'}],{blocking:false}));}
 {const a=g('APPROVERS'),items=[];
  if(a&&a.status!=='DONE'){
   if(a.missingExecutives?.length)items.push({key:'wiz.miss.executives',vars:{roles:a.missingExecutives}});
   if(a.dualExecutive)items.push({key:'wiz.miss.dual'});
   if(a.directorsWithoutLogin?.length)items.push({key:'wiz.miss.directors',vars:{names:a.directorsWithoutLogin}});
   if(a.organisationErrors)items.push({key:'wiz.miss.org',vars:{n:a.organisationErrors}});
   if(!items.length)items.push({key:'wiz.miss.people'});
  }
  steps.push(!a?mk('people','missing',[{key:'wiz.miss.people'}]):items.length?mk('people','missing',items):mk('people','done',[{key:'wiz.done.people'}]));}
 {const l=g('LAUNCH'),f=g('FORECAST'),ready=!!guide?.ready;
  const blocked=[...new Set((l?.blockers||[]).map(b=>GUIDE_TO_WIZARD[b]).filter(Boolean))];
  steps.push(ready?mk('launch','ready',[{key:'wiz.ready'}],{forecast:f?.run??null}):mk('launch','missing',[{key:'wiz.miss.finish',vars:{steps:blocked}}],{forecast:f?.run??null,blockedBy:blocked}));}
 const first=steps.find(s=>s.key!=='launch'&&s.state==='missing');
 return {steps,current:first?first.key:'launch',launched:false,canLaunch:!!guide?.ready};
}

// D-94: Monthly Targets / My Target before finalization — why the months are not there yet and who still has to
// approve, from the server's locked state ({status, executive: the CCO → CFO → CEO line of slice 7}).
export function targetsLock(locked){
 if(!locked)return null;
 const st=locked.status,line=locked.executive||[],left=line.filter(e=>e.status!=='APPROVED').map(e=>({stage:e.stage,holders:e.holders||[]}));
 const key=at(st)<at('ADMIN_REVIEW')?'mt.lock.planning':st==='ADMIN_REVIEW'?'mt.lock.admin':st==='FINALIZING'?'mt.lock.finalizing':st.startsWith('PENDING_')?'mt.lock.exec':'mt.lock.planning';
 const now=st.startsWith('PENDING_')?line.find(e=>'PENDING_'+e.stage===st)||null:null;
 return {key,stage:now?.stage??null,holders:now?.holders??[],left};
}
// The month to show as "this month" (server's `current`), or null when the plan year is over.
export const thisMonthOf=(current,months=[])=>current?months.find(m=>m.month===current.month)||null:null;

// ------------------------------------------------------------------ REVIEWS_CCO Part 1: the warning bar on Reviews
// From the server's preflight of my own plan (`pf`): one of
//  {state:'sent', at, waitingFor}                 every segment went up (no button)
//  {state:'ready', ready:[…]}                     everything can go (green, Request approval)
//  {state:'partly', ready:[…], waiting:[…]}       some segments can go (Request approval for those only, D-113)
//  {state:'notReady', waiting:[…], n}             nothing can go yet (amber; n = things to fix)
// waiting: [{cell, company, channel, names:[{node,name}], other}] — `names` are the people the segment waits for
// (each links to their row), `other` = the other problems of that segment (my own split, …). Never re-checks anything:
// the problems are the shared submit check's (submitBlockers). For a plan without segments the plan is one "segment".
const STAGE_WAIT={AT_ADMIN:'Admin',PENDING_CCO:'CCO',PENDING_CFO:'CFO',PENDING_CEO:'CEO'};
export function requestBar(pf){
 if(!pf)return {state:'none'};
 const hold=(pf.blockers||[]).find(b=>['STAGE','NOT_OWNER','ACT_AS_FIRST'].includes(b.code));
 const segs=pf.segments?.length?pf.segments:null;
 const upAt=x=>STAGE_WAIT[x.status]||null;
 if(segs){
  const open=segs.filter(x=>x.status==='BEING_SPLIT');
  const sent=segs.filter(x=>x.status!=='BEING_SPLIT').map(x=>({cell:x.cell,company:x.company,channel:x.channel,status:x.status,waitingFor:upAt(x)}));
  if(!open.length)return {state:'sent',at:pf.scope?.submittedAt??null,waitingFor:sent.find(x=>x.waitingFor)?.waitingFor??null,sent};
  if(hold)return {state:'locked',code:hold.code,sent};
  const waits=x=>({cell:x.cell,company:x.company,channel:x.channel,names:x.team?.waitingNodes??(x.team?.waiting||[]).map(name=>({node:null,name})),
   other:x.problems.filter(p=>p.code!=='CHILD_NOT_APPROVED').length,problems:x.problems});
  const ready=open.filter(x=>!x.problems.length).map(x=>({cell:x.cell,company:x.company,channel:x.channel}));
  const waiting=open.filter(x=>x.problems.length).map(waits),n=waiting.reduce((a,w)=>a+w.problems.length,0);
  return {state:!ready.length?'notReady':waiting.length?'partly':'ready',ready,waiting,n,sent};
 }
 const s=pf.scope?.status||'NOT_STARTED';
 if(['SUBMITTED','UNDER_REVIEW','APPROVED','LOCKED'].includes(s))return {state:'sent',at:pf.scope?.submittedAt??null,waitingFor:['APPROVED','LOCKED'].includes(s)?null:pf.reviewer?.name||pf.reviewer?.role||null,approved:['APPROVED','LOCKED'].includes(s),sent:[]};
 if(hold)return {state:'locked',code:hold.code,sent:[]};
 const bl=(pf.blockers||[]).filter(b=>!STATE_CODES.includes(b.code));
 if(!bl.length)return {state:'ready',ready:[{cell:null}],waiting:[],n:0,sent:[]};
 const teamOf=new Map((pf.team||[]).map(k=>[k.node,k]));
 const names=bl.filter(b=>b.code==='CHILD_NOT_APPROVED').map(b=>({node:b.node,name:teamOf.get(b.node)?.holder||b.name}));
 return {state:'notReady',ready:[],waiting:[{cell:null,names,other:bl.length-names.length,problems:bl}],n:bl.length,sent:[]};
}
// REVIEWS_CCO Part 4.4: a check is green only when its count is complete (n of n). ok:true with fewer approved than
// there are levels (e.g. 0 of 1: a level I act for, going up with my request) is pending, never green.
export function teamMark(ok,done,n){
 if(ok===false)return false;
 if(ok===null)return null;
 return n===undefined||n===null||done===n?true:null;
}

// REVIEWS_CCO Part 3: what makes the Split screen of one role different from another role of the same person. From
// the server's GET split answer: the title key, the role bar ('acting' purple bar, else none), what the rows are
// (teams / people) and whether there is anything to split at all ("Nothing to split: you gave this team 0").
export function splitHeading(d){
 const v=d?.view||{},a=v.actingAs||null,people=(d?.rows||[]).length>0&&(d.rows||[]).every(r=>!r.drill);
 return {title:a?'sv.title.team':v.mine?'sv.title':'sv.titleOther',bar:a?'acting':null,rows:people?'people':'teams',
  nothing:!!(a?a.nothing:v.nothing&&v.mine),back:a?.own??null,role:a?.type??null};
}

// REVIEWS_CCO Part 6: where a person lands after login — always Home, unless the address is a deep link (a link from a
// notification): ?page=<menu item>, ?review=<plan> (Reviews), ?segment=<segment> (the Admin's Control Tower / the
// executives' Approve). Only pages the role may open; anything else → Home.
export function landingFor(role,search=''){
 const q=new URLSearchParams(search||''),home=homeTarget(role),tabs=CYCLE_TABS[role]||[],ok=t=>t&&t.view==='cycle'?tabs.includes(t.tab):!!t;
 const page=q.get('page'),items=(MENUS[role]||[]);
 if(page&&items.includes(page)){const t=page==='home'?home:TO[page];if(ok(t))return {...t,deep:true};}
 if(q.get('review')&&tabs.includes('reviews'))return {view:'cycle',tab:'reviews',deep:true};
 if(q.get('segment')){const t=role==='Admin'?{view:'cycle',tab:'tower'}:{view:'cycle',tab:'approve'};if(ok(t))return {...t,deep:true};}
 return {...home,deep:false};
}

// D-141 (REVIEWS_CCO Part 7): the plan stepper of the Admin / executives — the approval chain comes from the cycle
// configuration (default: the CCO is the final approver).
export const stepsOf=(chain=['CCO'])=>['ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW',...chain.map(s=>'PENDING_'+s),'FINALIZED'];

// ------------------------------------------------------------------ REVIEWS_CCO Part 8: the CCO's pages
// The CCO's stepper: 1 See the group target → 2 Review the segments → 3 Approve → 4 Finalised, from the segments'
// stages (GET approve / group). Same shape as stepperFor (key, label, state, note).
export function ccoSteps(segments=[]){
 const n=segments.length,fin=segments.filter(s=>s.status==='FINALIZED').length,mine=segments.filter(s=>s.status==='PENDING_CCO').length;
 const ORDER=['ccoTarget','ccoSegments','ccoApprove','ccoFinal'];
 const mk=(key,state,note=null)=>{const i=ORDER.indexOf(key);return {key,label:'cco.step.'+key,state,reason:state==='locked'?'step.lock.afterPrev':null,prev:state==='locked'&&i?'cco.step.'+ORDER[i-1]:null,note};};
 if(n&&fin===n)return [mk('ccoTarget','done'),mk('ccoSegments','done'),mk('ccoApprove','done'),mk('ccoFinal','done')];
 if(mine)return [mk('ccoTarget','done'),mk('ccoSegments','done'),mk('ccoApprove','current',fin?'cco.note.partly':null),mk('ccoFinal','locked')];
 return [mk('ccoTarget','done'),mk('ccoSegments','current','cco.note.waiting'),mk('ccoApprove','locked'),mk('ccoFinal','locked')];
}
// The warning bar above the CCO's table (same pattern as Reviews, Part 8.4): the segments ready for the CCO (they may
// approve), still being split, with the Admin; 'final' when every one is finalised.
export function approveBar(segments=[]){
 const ready=segments.filter(s=>s.canApprove),splitting=segments.filter(s=>s.status==='BEING_SPLIT'),atAdmin=segments.filter(s=>s.status==='AT_ADMIN');
 const state=segments.length&&segments.every(s=>s.status==='FINALIZED')?'final':ready.length?(splitting.length||atAdmin.length?'partly':'ready'):'none';
 return {state,ready,splitting,atAdmin};
}
