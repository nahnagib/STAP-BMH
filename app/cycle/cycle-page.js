'use client';
// The planning cycle (docs/specs/target-planning-2027.md): one workspace whose tabs follow the acting role (§23).
// The server enforces the same role and scope on every call; tabs only decide what is shown.
import {useCallback,useEffect,useState} from 'react';
import {useT,LanguageToggle} from '../i18n.js';
import {Chip,Notice,useAction,periodRange} from './common.js';
import {CreateCycle} from './setup-tab.js';
import WorkforceTab from './workforce-tab.js';
import AllocationTab from './allocation-tab.js';
import FinalPlanPage from './final-plan-page.js';
import ReviewPage from './review-page.js';
import ApprovePage from './approve-page.js';
import ControlTower from './tower-page.js';
import {DashboardTab} from './reports-tabs.js';
import SetupWizard from './setup-wizard.js';
import {NewPlanForm} from '../plans-panel.js';
import Stepper from '../stepper.js';
import HomeTab,{WaitingScreen} from './home-tab.js';
import TeamTab from './team-tab.js';
import SubmitTab from './submit-tab.js';
import {MonthlyTargets,MyTarget} from './targets-page.js';
import GroupHome from './group-home.js';
import {ccoSteps,stepsOf,stepperFor,menuTarget,targetShownOf,FIELD_ROLES,ADMIN_ADVANCED_TABS,CYCLE_TABS,tabFor} from '../../lib/ux/flow.mjs';
import './cycle.css';


export const TABS_BY_ROLE=CYCLE_TABS;   // D-95: lib/ux/flow.mjs (tested)
// What the acting role should do next at this stage (always shown under the stepper).
function nextStep(t,role,status,segments=null){
 const has=k=>t(k)!==k;
 // D-115: segments move on their own — what waits for me is per segment, not the plan status
 const at=st=>segments?.find(x=>x.status===st)?.n||0;
 if(role==='Admin'&&at('AT_ADMIN'))return t('next.admin.segments',{n:at('AT_ADMIN')});
 if(role==='CCO'&&at('PENDING_CCO'))return t('next.exec.segments',{n:at('PENDING_'+role)});
 if(status==='FINALIZED')return role==='Salesperson'?t('next.seller.FINALIZED'):t('next.FINALIZED');
 const k=role==='Admin'?`next.admin.${status}`:role==='Director'&&status==='WORKFORCE_PLANNING'?'next.director.WORKFORCE_PLANNING'
  :['Director','Sales Manager','Team Leader'].includes(role)?`next.owner.${status}`:role==='CCO'&&status==='PENDING_CCO'?'next.exec.mine':null;
 return k&&has(k)?t(k):t('next.wait',{status:t('status.'+status)});
}
export default function CyclePage({api,session,tab:navTab=null,onTab,onInfo,onAdminSetup}){
 const {t}=useT(),act=useAction();
 const [cycles,setCycles]=useState(null),[data,setData]=useState(null),[own,setOwn]=useState(null),[home,setHome]=useState(null),[tabState,setTabState]=useState(null),[nonce,setNonce]=useState(0),[flash,setFlash]=useState('');
 // the sidebar menu chooses the tab (D-84); without it the page keeps its own
 const tab=navTab??tabState,setTab=x=>{setTabState(x);onTab?.(x);};
 // D-90: "Fix it" on Submit opens the exact place (a row on Split Target, a person on My Team, Reviews)
 const [focus,setFocus]=useState(null);
 const FIX_TAB={split:'allocation',team:'workforce',reviews:'reviews'};
 const fix=f=>{setFocus({...f,n:Date.now()});setTab(FIX_TAB[f.page]);};
 const go=id=>{setFocus(null);setTab(menuTarget(id).tab);};
 const focusOn=page=>focus&&FIX_TAB[focus.page]===tab&&focus.page===page?focus:null;
 const field=FIELD_ROLES.includes(session.role),seller=session.role==='Salesperson';
 const [sel,setSel]=useState(()=>{try{return localStorage.getItem('stap.plan');}catch{return null;}});   // the chosen plan (D-82)
 const tabs=TABS_BY_ROLE[session.role]||[];
 const load=useCallback(async()=>{
  const list=await api('cycles');setCycles(list);
  // D-97: the plan this browser last showed was deleted by the Admin → say so (once), then show what is left
  let last=null;try{last=localStorage.getItem('stap.lastPlan');}catch{}
  if(last&&!list.some(x=>x.id===last)){try{await api('cycles/'+last);}catch(e){if(e.details?.code==='PLAN_DELETED')setFlash(f=>f||e.message);}try{localStorage.removeItem('stap.lastPlan');}catch{}}
  const pick=list.find(x=>x.id===sel)||list.find(x=>x.state==='ACTIVE')||list[0];
  const d=pick?await api('cycles/'+pick.id):null;setData(d);
  if(pick){try{localStorage.setItem('stap.lastPlan',pick.id);}catch{}}
  // the person's own plan status for the stepper (only once their target is published: the server locks it before)
  if(d&&field&&d.cycle.targetPublished){const mine=await api(`cycles/${d.cycle.id}/scopes`);setOwn(mine.find(x=>x.allocates&&x.status)||mine.find(x=>x.allocates)||null);setHome(await api(`cycles/${d.cycle.id}/home`));}else{setOwn(null);setHome(null);}
 },[api,sel]);
 const choose=id=>{try{localStorage.setItem('stap.plan',id);}catch{}setSel(id);};
 useEffect(()=>{act.run(load);},[load,nonce]);
 useEffect(()=>{if(!tab||!tabs.includes(tab))setTab(tabs[0]||null);},[session.role]);
 // SPLIT_FIXES Part 6 (D-138): people with plans coming to them request approval from Reviews — the old Submit page leads there
 useEffect(()=>{const to=tabFor(tab,{field,hasReviews:!!data?.cycle?.hasReviews});if(to!==tab)setTab(to);},[tab,data?.cycle?.hasReviews]);
 useEffect(()=>{if(data?.cycle)onInfo?.({status:data.cycle.status,targetPublished:data.cycle.targetPublished,hasReviews:data.cycle.hasReviews,workforceDone:data.cycle.workforceDone,hasFinal:!!data.cycle.hasFinal});},[data]);
 const refresh=x=>{if(x?.flash)setFlash(x.flash);if(x?.select){choose(x.select);setTab('wizard');}setNonce(n=>n+1);};
 const [newPlan,setNewPlan]=useState(false);
 if(!cycles)return <div className="cycle"><Notice error={act.error}/>{t('common.loading')}</div>;
 const c=data?.cycle,STEPS=stepsOf(c?.approvalChain),idx=c?STEPS.indexOf(c.status):-1;
 const steps=c&&field?stepperFor(session.role,{status:c.status,published:c.targetPublished,scopeStatus:own?.status??null,workforceDone:c.workforceDone,channelOpen:c.channelOpen!==false,targetShown:targetShownOf(home),splitDone:!!own?.splitDone,
  returned:own?.status==='RETURNED_FOR_REVISION'?(home?.returned?.find(r=>r.node===own?.id)||home?.returned?.[0]||null):null}):[];
 return <div className="cycle">
  <div className="pagehead"><div><h1>{t('app.cycle')}{c?<> · <bdi>{c.name}</bdi></>:''}</h1>
   {c?<div className="sub"><Chip kind="status" value={c.status}/> · {periodRange(t,c.period)} · {t('common.version',{v:c.currentVersion})}</div>:null}</div>
   <div className="actions">{session.role==='Admin'&&c?<button type="button" className="primary" onClick={()=>setNewPlan(true)}>{t('plans.new')}</button>:null}{cycles.length>1?<label className="plan-pick">{t('plans.choose')} <select value={c?.id||''} onChange={e=>choose(e.target.value)}>{cycles.map(x=><option key={x.id} value={x.id}>{x.name}{x.state==='ARCHIVED'?' · '+t('plans.st.ARCHIVED'):''}</option>)}</select></label>:null}<LanguageToggle/></div></div>
  <Notice error={act.error}/>
  {newPlan?<section className="panel plans-panel"><div className="panel-head"><h2>{t('plans.new')}</h2></div>
   <NewPlanForm api={api} onCancel={()=>setNewPlan(false)} onCreated={(id,msg)=>{setNewPlan(false);refresh({flash:msg,select:id});}}/></section>:null}
  {flash?<div className="notice" role="status"><bdi>{flash}</bdi> <button type="button" className="small ghost" onClick={()=>setFlash('')}>{t('common.close')}</button></div>:null}
  {c?.state==='ARCHIVED'?<div className="notice warn" role="status">{t('plans.archivedNote')}</div>:null}
  {!c?(session.role==='Admin'?<CreateCycle api={api} onDone={refresh}/>:<p>{t('cycle.none')}</p>)
  // D-85: before a field user's target is published, the waiting screen and nothing else
  :field&&!c.targetPublished?<WaitingScreen/>:<>
   {seller?null:field?<Stepper steps={steps} onGo={go}/>
    // REVIEWS_CCO Part 8.1: the CCO's own stepper (group target → segments → approve → finalised), no "What to do next" box
    :session.role==='CCO'?<Stepper steps={ccoSteps(c.segmentStages||[])} onGo={id=>setTab(id==='home'?'home':menuTarget(id).tab)}/>
    :tab==='wizard'&&session.role==='Admin'?null   // D-93: the wizard is its own stepper
    :<><ol className="stepper" aria-label={t('app.cycle')}>{STEPS.map((s,i)=><li key={s} className={i<idx?'done':i===idx?'current':''} aria-current={i===idx?'step':undefined}>{t('status.'+s)}</li>)}</ol>
     {/* D-115: each segment moves on its own — where they are, e.g. "1 With CCO · 1 At Admin · 2 Being split" */}
     {c.segments?.some(x=>x.status!=='BEING_SPLIT')?<p className="seg-strip sub" role="status">{c.segments.map(x=>t('seg.strip',{n:x.n,stage:t('seg.stage.'+x.status)})).join(' · ')}</p>:null}</>}
   {tab==='wizard'&&session.role==='Admin'||field||seller||session.role==='CCO'?null:<div className="notice next-step" role="status"><strong>{t('next.title')}:</strong> {nextStep(t,session.role,c.status,c.segments)}</div>}
   {/* D-124: B2B and B2C move on their own — each channel's state, and a channel that still waits names its own director */}
   {!field&&!seller&&session.role!=='CCO'&&c.channels?.length>1&&['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)?<p className="ch-strip sub" role="status">{c.channels.map(x=>t(x.workforceDone?'ch.splitting':'ch.planning',{channel:x.channel,director:x.director})).join(' · ')}</p>:null}
   {field&&c.waitingFor?.length&&!c.workforceDone&&session.role!=='Director'?<div className="notice" role="status">{c.waitingFor.map(x=>t('ch.waitMine',{channel:x.channel,director:x.director})).join(' ')}</div>:null}
   {/* D-95: everyone moves with the sidebar menu; the Admin's Monthly Targets sits beside the Control Tower and the
       Advanced details lead back to Data › Advanced */}
   {session.role==='Admin'&&['tower','monthly'].includes(tab)?<div className="tabs" role="tablist">{['tower','monthly'].map(k=><button key={k} role="tab" aria-selected={tab===k} className={tab===k?'active':''} onClick={()=>setTab(k)}>{t('menu.'+k)}</button>)}</div>
    :session.role==='Admin'&&ADMIN_ADVANCED_TABS.includes(tab)?<div className="toolbar"><button type="button" className="ghost" onClick={()=>onAdminSetup?.('advanced')}>{t('adv.back')}</button><strong>{t('adv.'+tab)}</strong></div>:null}
   {tab==='wizard'&&session.role==='Admin'?<SetupWizard api={api} data={data} session={session} onChange={refresh} onTab={setTab} onAdminSetup={onAdminSetup}/>
   // D-86: the director's My Team; the Admin keeps the detailed page under Data › Advanced (D-95)
   :tab==='workforce'&&session.role==='Director'?<TeamTab api={api} data={data} session={session} onChange={refresh} onGo={go} focus={focusOn('team')}/>
   :tab==='workforce'?<WorkforceTab api={api} data={data} session={session} onChange={refresh}/>
   // REVIEWS_CCO Part 5: after Submit, step 3 "Review & request approval" (Reviews when plans come to me) with the message
   :tab==='final'?<FinalPlanPage api={api} data={data} session={session}/>
   :tab==='allocation'?<AllocationTab api={api} data={data} session={session} onTab={setTab} onGo={go} focus={focusOn('split')} onSent={x=>{setFlash(x.message);setFocus(null);setTab('submit');setNonce(n=>n+1);}}/>
   :tab==='submit'&&field?<SubmitTab api={api} data={data} session={session} onFix={fix} onChange={refresh}/>
   // D-91: field roles review problems first; the Admin and the executives use Control Tower / Approve (D-92, D-95)
   :tab==='reviews'&&field?<ReviewPage api={api} data={data} session={session} focus={focusOn('reviews')} onFix={fix} onChange={refresh}/>
   :tab==='home'?<GroupHome api={api} data={data} session={session} onFinal={()=>setTab('final')} onApprovals={()=>{try{const u=new URL(window.location.href);u.searchParams.delete('segments');u.searchParams.delete('segment');window.history.pushState(null,'',u);}catch{}setTab('approve');}} onOpenSegment={cell=>{try{const u=new URL(window.location.href);u.searchParams.set('segment',cell);window.history.pushState(null,'',u);}catch{}setTab('approve');}} onOpenSegments={cells=>{try{const u=new URL(window.location.href);u.searchParams.set('segments',cells.join(','));u.searchParams.delete('segment');window.history.pushState(null,'',u);}catch{}setTab('approve');}}/>
   :tab==='approve'?<ApprovePage api={api} data={data} session={session} onChange={refresh}/>
   :tab==='tower'?<ControlTower api={api} data={data} session={session} onChange={refresh} onFinal={()=>setTab('final')}/>
   :tab==='dashboard'&&field?<HomeTab api={api} data={data} session={session} steps={steps} home={home} onGo={go} onChange={refresh}/>
   :tab==='dashboard'?<DashboardTab api={api} data={data} session={session} onOpen={setTab} onChange={refresh}/>
   // D-94/D-95: Monthly Targets for every role but the salesperson (Admin and executives: the whole group)
   :tab==='monthly'?<MonthlyTargets api={api} data={data} session={session}/>
   :tab==='mine'?<MyTarget api={api} data={data} session={session}/>
   :<p>{t('cycle.none')}</p>}
  </>}
 </div>;
}
