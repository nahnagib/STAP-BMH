'use client';
// The planning cycle (docs/specs/target-planning-2027.md): one workspace whose tabs follow the acting role (§23).
// The server enforces the same role and scope on every call; tabs only decide what is shown.
import {useCallback,useEffect,useState} from 'react';
import {useT,LanguageToggle} from '../i18n.js';
import {Chip,Notice,useAction,periodRange} from './common.js';
import SetupTab,{CreateCycle} from './setup-tab.js';
import MatrixTab from './matrix-tab.js';
import WorkforceTab from './workforce-tab.js';
import AllocationTab from './allocation-tab.js';
import ReviewsTab from './reviews-tab.js';
import ReviewPage from './review-page.js';
import ApprovePage from './approve-page.js';
import ControlTower from './tower-page.js';
import {DashboardTab,MonthlyTab,AuditTab} from './reports-tabs.js';
import SetupGuide from './setup-guide.js';
import SetupWizard from './setup-wizard.js';
import Stepper from '../stepper.js';
import HomeTab,{WaitingScreen} from './home-tab.js';
import TeamTab from './team-tab.js';
import SubmitTab from './submit-tab.js';
import {MonthlyTargets,MyTarget} from './targets-page.js';
import {stepperFor,menuTarget,targetShownOf,FIELD_ROLES} from '../../lib/ux/flow.mjs';
import './cycle.css';

const STEPS=['ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW','PENDING_CCO','PENDING_CFO','PENDING_CEO','FINALIZED'];
export const TABS_BY_ROLE={
 Admin:['wizard','dashboard','tower','setup','matrix','workforce','allocation','reviews','monthly','audit'],
 Director:['dashboard','workforce','allocation','submit','reviews','monthly','audit'],
 'Sales Manager':['dashboard','allocation','submit','reviews','monthly','audit'],
 'Team Leader':['dashboard','allocation','submit','reviews','monthly'],
 // D-92: the executives land on Approve; the other views stay secondary until slice 10
 CCO:['approve','dashboard','reviews','matrix','allocation','monthly','audit'],CFO:['approve','dashboard','reviews','matrix','allocation','monthly','audit'],CEO:['approve','dashboard','reviews','matrix','allocation','monthly','audit'],
 Salesperson:['mine'],
};
// What the acting role should do next at this stage (always shown under the stepper).
function nextStep(t,role,status){
 const has=k=>t(k)!==k;
 if(status==='FINALIZED')return role==='Salesperson'?t('next.seller.FINALIZED'):t('next.FINALIZED');
 const k=role==='Admin'?`next.admin.${status}`:role==='Director'&&status==='WORKFORCE_PLANNING'?'next.director.WORKFORCE_PLANNING'
  :['Director','Sales Manager','Team Leader'].includes(role)?`next.owner.${status}`:['CCO','CFO','CEO'].includes(role)&&status==='PENDING_'+role?'next.exec.mine':null;
 return k&&has(k)?t(k):t('next.wait',{status:t('status.'+status)});
}
export default function CyclePage({api,session,tab:navTab=null,onTab,onInfo,onAdminSetup}){
 const {t}=useT(),act=useAction();
 const [cycles,setCycles]=useState(null),[data,setData]=useState(null),[own,setOwn]=useState(null),[home,setHome]=useState(null),[tabState,setTabState]=useState(null),[nonce,setNonce]=useState(0);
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
  const pick=list.find(x=>x.id===sel)||list.find(x=>x.state==='ACTIVE')||list[0];
  const d=pick?await api('cycles/'+pick.id):null;setData(d);
  // the person's own plan status for the stepper (only once their target is published: the server locks it before)
  if(d&&field&&d.cycle.targetPublished){const mine=await api(`cycles/${d.cycle.id}/scopes`);setOwn(mine.find(x=>x.allocates&&x.status)||mine.find(x=>x.allocates)||null);setHome(await api(`cycles/${d.cycle.id}/home`));}else{setOwn(null);setHome(null);}
 },[api,sel]);
 const choose=id=>{try{localStorage.setItem('stap.plan',id);}catch{}setSel(id);};
 useEffect(()=>{act.run(load);},[load,nonce]);
 useEffect(()=>{if(!tab||!tabs.includes(tab))setTab(tabs[0]||null);},[session.role]);
 useEffect(()=>{if(data?.cycle)onInfo?.({status:data.cycle.status,targetPublished:data.cycle.targetPublished,hasReviews:data.cycle.hasReviews,workforceDone:data.cycle.workforceDone});},[data]);
 const refresh=()=>setNonce(n=>n+1);
 if(!cycles)return <div className="cycle"><Notice error={act.error}/>{t('common.loading')}</div>;
 const c=data?.cycle,idx=c?STEPS.indexOf(c.status):-1;
 const steps=c&&field?stepperFor(session.role,{status:c.status,published:c.targetPublished,scopeStatus:own?.status??null,workforceDone:c.workforceDone,targetShown:targetShownOf(home),splitDone:!!own?.splitDone}):[];
 return <div className="cycle">
  <div className="pagehead"><div><h1>{t('app.cycle')}{c?<> · <bdi>{c.name}</bdi></>:''}</h1>
   {c?<div className="sub"><Chip kind="status" value={c.status}/> · {periodRange(t,c.period)} · {t('common.version',{v:c.currentVersion})}</div>:null}</div>
   <div className="actions">{cycles.length>1?<label className="plan-pick">{t('plans.choose')} <select value={c?.id||''} onChange={e=>choose(e.target.value)}>{cycles.map(x=><option key={x.id} value={x.id}>{x.name}{x.state==='ARCHIVED'?' · '+t('plans.st.ARCHIVED'):''}</option>)}</select></label>:null}<LanguageToggle/></div></div>
  <Notice error={act.error}/>
  {c?.state==='ARCHIVED'?<div className="notice warn" role="status">{t('plans.archivedNote')}</div>:null}
  {!c?(session.role==='Admin'?<CreateCycle api={api} onDone={refresh}/>:<p>{t('cycle.none')}</p>)
  // D-85: before a field user's target is published, the waiting screen and nothing else
  :field&&!c.targetPublished?<WaitingScreen/>:<>
   {seller?null:field?<Stepper steps={steps} onGo={go}/>
    :tab==='wizard'&&session.role==='Admin'?null   // D-93: the wizard is its own stepper
    :<ol className="stepper" aria-label={t('app.cycle')}>{STEPS.map((s,i)=><li key={s} className={i<idx?'done':i===idx?'current':''} aria-current={i===idx?'step':undefined}>{t('status.'+s)}</li>)}</ol>}
   {tab==='wizard'&&session.role==='Admin'?null
   :session.role==='Admin'&&c.status==='ADMIN_SETUP'&&['dashboard','setup'].includes(tab)
    ?<SetupGuide api={api} data={data} onOpen={setTab} onAccounts={()=>onAdminSetup?.('accounts')} onChange={refresh}/>
    :field||seller?null:<div className="notice next-step" role="status"><strong>{t('next.title')}:</strong> {nextStep(t,session.role,c.status)}</div>}
   {/* field roles move with the sidebar menu; the Admin keeps the old tabs as "Advanced" and the executives as secondary views until slices 7–8 */}
   {tabs.length>1&&!field?<div className="tabs" role="tablist" aria-label={session.role==='Admin'?t('menu.advanced'):undefined}>{session.role==='Admin'?<span className="tabs-label">{t('menu.advanced')}:</span>:null}{tabs.filter(k=>k!=='tower'&&k!=='wizard').map(k=><button key={k} role="tab" aria-selected={tab===k} className={tab===k?'active':''} onClick={()=>setTab(k)}>{t('tab.'+k)}</button>)}</div>:null}
   {tab==='wizard'&&session.role==='Admin'?<SetupWizard api={api} data={data} session={session} onChange={refresh} onTab={setTab} onAdminSetup={onAdminSetup}/>
   :tab==='setup'?<SetupTab api={api} data={data} onChange={refresh}/>
   :tab==='matrix'?<MatrixTab api={api} data={data} session={session} onChange={refresh}/>
   // D-86: the director's My Team; the Admin keeps the detailed page under "Advanced"
   :tab==='workforce'&&session.role==='Director'?<TeamTab api={api} data={data} session={session} onChange={refresh} onGo={go} focus={focusOn('team')}/>
   :tab==='workforce'?<WorkforceTab api={api} data={data} session={session} onChange={refresh}/>
   :tab==='allocation'?<AllocationTab api={api} data={data} session={session} onTab={setTab} onGo={go} focus={focusOn('split')}/>
   :tab==='submit'&&field?<SubmitTab api={api} data={data} session={session} onFix={fix} onChange={refresh}/>
   // D-91: field roles review problems first; the Admin and the executives keep the older view until slice 7
   :tab==='reviews'&&field?<ReviewPage api={api} data={data} session={session} focus={focusOn('reviews')} onChange={refresh}/>
   :tab==='approve'?<ApprovePage api={api} data={data} session={session} onChange={refresh}/>
   :tab==='tower'?<ControlTower api={api} data={data} onChange={refresh}/>
   :tab==='reviews'?<ReviewsTab api={api} data={data} session={session} onChange={refresh}/>
   :tab==='dashboard'&&field?<HomeTab api={api} data={data} session={session} steps={steps} home={home} onGo={go} onChange={refresh}/>
   :tab==='dashboard'?<DashboardTab api={api} data={data} session={session} onOpen={setTab} onChange={refresh}/>
   // D-94: field roles see Monthly Targets (info block + monthly split + chart, each of their people); the Admin and
   // the executives keep the level table until slice 10
   :tab==='monthly'&&field?<MonthlyTargets api={api} data={data} session={session}/>
   :tab==='monthly'?<MonthlyTab api={api} data={data} session={session}/>
   :tab==='audit'?<AuditTab api={api} data={data}/>
   :tab==='mine'?<MyTarget api={api} data={data} session={session}/>
   :<p>{t('cycle.none')}</p>}
  </>}
 </div>;
}
