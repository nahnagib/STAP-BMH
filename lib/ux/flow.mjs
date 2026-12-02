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
 approve:{view:'cycle',tab:'reviews'},explore:{view:'reports'},
 setup:{view:'cycle',tab:'setup'},tower:{view:'cycle',tab:'reviews'},data:{view:'setup',setupTab:'import'},users:{view:'setup',setupTab:'accounts'},audit:{view:'activity'},
};
export const menuTarget=id=>TO[id]||null;
const MENUS={
 Director:['home','team','split','reviews','monthly'],
 'Sales Manager':['home','split','reviews','monthly'],
 'Team Leader':['home','split','reviews','monthly'],
 Salesperson:['mytarget'],
 CCO:['approve','explore'],CFO:['approve','explore'],CEO:['approve','explore'],
 Admin:['setup','tower','data','users','audit'],
};
// Why a field user's menu item is not open yet (null = open). Items are shown greyed with this reason, not hidden.
function lockOf(id,{status,published}){
 if(id==='home')return null;
 if(!published)return 'lock.notPublished';
 if((id==='split'||id==='reviews')&&at(status)<at('TARGET_ALLOCATION'))return 'lock.splitOpens';
 if(id==='monthly'&&status!=='FINALIZED')return 'lock.monthlyAfterCeo';
 return null;
}
// The menu of a role: at most 5 items. `hasReviews` = someone below this person submits to them (else no Reviews).
export function menuFor(role,{status=null,published=true,hasReviews=true}={}){
 let ids=MENUS[role]||[];
 // D-87: a manager always sees Reviews (greyed with the reason when nobody sends them a plan); others only with submitters
 if(FIELD_ROLES.includes(role)&&!hasReviews&&role!=='Sales Manager')ids=ids.filter(i=>i!=='reviews');
 return ids.map(id=>{const lock=FIELD_ROLES.includes(role)?(lockOf(id,{status,published})||(id==='reviews'&&!hasReviews?'lock.noReviews':null)):null;
  return {id,label:'menu.'+id,...TO[id],locked:!!lock,reason:lock};});
}
// The menu item a view/tab belongs to (to highlight it).
export function activeItem(items,{view,tab,setupTab}){
 return (items.find(i=>i.view===view&&(i.tab?i.tab===tab:i.setupTab?i.setupTab===setupTab:true))||items.find(i=>i.view===view)||null)?.id??null;
}

// The work flow: See my target → (My team, Director) → Split → Submit → Approved.
// Each step: {key, label, state:'done'|'current'|'locked', reason?, note?}. A step after the current one is locked
// and says which step opens it.
const EDITABLE=['NOT_STARTED','IN_PROGRESS','READY_FOR_SUBMISSION','RETURNED_FOR_REVISION'];
// targetShown (D-87): step 1 is done only once the person's target figures are on screen (a manager waits for the director).
// splitDone (D-90): the shared check finds nothing left to split → Submit is the current step.
export function stepperFor(role,{status,published=true,scopeStatus=null,workforceDone=false,targetShown=true,splitDone=false}={}){
 const keys=role==='Director'?['target','team','split','submit','approved']:['target','split','submit','approved'];
 const st={};
 const s=scopeStatus||'NOT_STARTED',alloc=at(status)>=at('TARGET_ALLOCATION'),beyond=at(status)>at('ORGANIZATIONAL_REVIEW');
 if(!published){st.target={state:'current',note:'step.note.waitingTarget'};}
 else if(!targetShown&&!['APPROVED','LOCKED','SUBMITTED','UNDER_REVIEW'].includes(scopeStatus)){st.target={state:'current',note:'step.note.targetComing'};}
 else{
  st.target={state:'done'};
  if(role==='Director')st.team=status==='WORKFORCE_PLANNING'&&!workforceDone?{state:'current'}:alloc||workforceDone?{state:'done'}:{state:'current'};
  if(!alloc)st.split={state:'locked',reason:'lock.splitOpens'};
  else if(EDITABLE.includes(s)&&!beyond){const note=s==='RETURNED_FOR_REVISION'?'step.note.returned':null;
   if(splitDone){st.split={state:'done'};st.submit={state:'current',note};}
   else{st.split={state:'current',note};st.submit={state:'locked',reason:'step.lock.afterPrev',prev:'step.split'};}}
  else{st.split={state:'done'};st.submit={state:'done'};}
  if(status==='FINALIZED'||['APPROVED','LOCKED'].includes(s))st.approved={state:'done',note:status==='FINALIZED'?null:'step.note.waitingExecutives'};
  else if(st.submit?.state==='done')st.approved={state:'current',note:beyond?'step.note.waitingExecutives':'step.note.waitingApproval'};
 }
 // whatever is not set yet is locked behind the step before it
 const out=[];
 for(const [i,k] of keys.entries()){
  const x=st[k]||{state:'locked',reason:!published?'lock.notPublished':'step.lock.afterPrev',prev:i?'step.'+keys[i-1]:null};
  out.push({key:k,label:'step.'+k,state:x.state,reason:x.reason||null,prev:x.prev||null,note:x.note||null});
 }
 // only one current step: the first one
 let seen=false;for(const x of out){if(x.state==='current'){if(seen){x.state='locked';x.reason='step.lock.afterPrev';x.prev=out[out.indexOf(x)-1].label;}seen=true;}}
 return out;
}
export const currentStep=steps=>steps.find(s=>s.state==='current')?.key??null;

// UX redesign slice 2 (D-85): Home — one sentence on where the plan stands and the one next action (a menu item).
// `home` is the server's /home answer; `steps` is stepperFor(...). Returns
// {waiting:true} when the target is not published (the waiting screen and nothing else), else
// {sentence:{key,params}, primary:{to,label}|null}. Order: sent back → plans to review → the current step → waiting.
export function homeFor(role,{status,steps=[],home=null}={}){
 if(!home||home.published===false)return {waiting:true,sentence:{key:'home.s.waiting',params:{}},primary:null};
 const cur=currentStep(steps),mine=home.mine||[],returned=home.returned||[],review=home.toReview||[];
 const ch=[...new Set(mine.map(m=>m.channel||m.name).filter(Boolean))].join(' · ');   // the channel (B2C), not the node name
 if(status==='FINALIZED')return {sentence:{key:'home.s.final',params:{}},primary:{to:'monthly',label:'home.act.monthly'}};
 if(returned.length||steps.some(s=>s.note==='step.note.returned'))return {sentence:{key:'home.s.returned',params:{}},primary:{to:'split',label:'home.act.fix'}};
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
 if(cur==='submit')return {sentence:{key:'home.s.submit',params:{ch}},primary:{to:'submit',label:'home.act.submit'}};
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

// UX redesign slice 4 (D-88): the state of one company-channel balance bar on Split Target.
// b = {assigned, distributed, remaining, ok} (decimal strings or engine values). 'none' = no target given yet.
export function barState(b){
 if(!b||b.assigned===null||b.assigned===undefined)return 'none';
 if(b.ok)return 'ok';
 const r=typeof b.remaining==='bigint'?b.remaining:b.remaining===null||b.remaining===undefined?null:Number(b.remaining);
 return r!==null&&r<0?'over':'under';
}
// Can "Send to my team" run now? Every bar balanced and nothing unsaved; otherwise why (for the text by the button).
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
 MISSING_TARGET:'people',EMPLOYEE_TOTAL_MISMATCH:'people',HIRE_NO_MONTH:'people',MISSING_ALLOCATION:'people',REASON_MISSING:'reasons'};
export const STATE_CODES=['ALREADY_SUBMITTED','STAGE','NOT_OWNER','ACT_AS_FIRST'];
// [{key, ok:true|false|null, problems:[…]}]; 'team' only when levels below submit to this person, 'reasons' only when
// the cycle requires them (config farReasonRequired), 'other' only for a code not listed above (e.g. STALE_VERSION).
// 'people' is ok:null ("checked once your team is approved") while the team item is red and it has nothing yet:
// the shared check looks at people's targets only once the levels below in that company-channel are approved.
export function preflightItems(pf){
 const bl=(pf?.blockers||[]).filter(b=>!STATE_CODES.includes(b.code));
 const keys=[...((pf?.team||[]).length?['team']:[]),'split','people',...(pf?.reasonRequired?['reasons']:[])];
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
