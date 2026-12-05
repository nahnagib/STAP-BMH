'use client';
// People STAP: first-run Admin setup and sign-in (with the forced change of a one-time password), then the menu of
// the role (lib/ux/flow.mjs menuFor): the planning cycle pages, Explore for the executives, and for the Admin
// Data (imports, history, reports, organisation, planning rules, email, Advanced), Users and Audit (D-95).
import {Fragment,useCallback,useEffect,useState} from 'react';
import ActivityPage from './activity-page.js';
import ImportPanel from './import-panel.js';
import AccountsPanel from './accounts-panel.js';
import TeamsPage from './teams-page.js';
import PlanningPage from './planning-page.js';
import InboxPage from './inbox-page.js';
import ReportsPage from './reports-page.js';
import {OrgPanel,RulesPanel} from './org-panel.js';
import HistoryPanel from './history-panel.js';
import DemoPeriodPanel from './demo-period-panel.js';
import SalesUploadPanel from './sales-upload-panel.js';
import PeopleTeamsPage from './people-teams-page.js';
import StructureUploadPanel from './structure-upload-panel.js';
import PrognosisUploadPanel from './prognosis-upload-panel.js';
import {request,errorOf,onOffline,onUpdated,reachable,apiUrl} from './net.js';
import {DemoBar} from './demo/demo-bar.js';
import {menuTarget} from '../lib/ux/flow.mjs';
import {AppShell,AuthLayout,useTheme} from './shell.js';
import CyclePage from './cycle/cycle-page.js';
import {AuditTab} from './cycle/reports-tabs.js';
import {LocaleProvider,useT} from './i18n.js';
import {menuFor,activeItem,landingFor} from '../lib/ux/flow.mjs';
// The planning cycle is the planning workspace for every role (D-95: only the new pages are in the menus). The
// executives also open Explore (reports). Everything else is the Admin's: Data, Users, Audit, and under Data ›
// Advanced the details that have no other home yet, incl. the deprecated 2027 cascade (D-21, D-69).
const EXEC=['CCO','CFO','CEO'];
const allowed=(id,role)=>role==='Admin'?true:EXEC.includes(role)?['cycle','reports'].includes(id):id==='cycle';
const home=()=>'cycle';
// D-95: Data = imports, sales history, reports, organisation, planning rules, email, Advanced; Users = accounts.
const DATA_TABS=[['import','setup.tab.import'],['upload','su.tab'],['prognosis','pgu.tab'],['people','ps.tab'],['history','setup.tab.history'],['reports','nav.reports'],['rules','setup.tab.rules'],['email','setup.tab.email'],['demo','demoPeriod.title'],['advanced','menu.advanced']];
function Field({name,label,form,setForm,type='text',required=false}){return <div className="field"><label htmlFor={'f-'+name}>{label}</label><input id={'f-'+name} type={type} value={form[name]??''} required={required} autoComplete={type==='password'?'new-password':'off'} onChange={e=>setForm(f=>({...f,[name]:e.target.value}))}/></div>;}
function EmailStatus({api}){
 const {t}=useT();
 const [c,setC]=useState(null);useEffect(()=>{api('email').then(setC).catch(()=>setC({configured:false}));},[api]);
 return <section className="panel"><div className="panel-head"><h2>{t('setup.email.title')}</h2></div><div className="panel-body">
  {!c?t('common.loading'):c.configured?<p>{t('setup.email.on',{server:`${c.host}:${c.port}${c.secure?' (TLS)':''}`,from:c.from})}</p>:<p>{t('setup.email.off')}</p>}
  <p className="sub">{t('setup.email.note')}</p></div></section>;
}
// D-95: Data › Advanced — the Admin's details that no new page offers yet (see DECISIONS.md D-95): the detailed
// workforce page, splits by level, the plan figures, the 2026 teams list and the deprecated 2027 cascade (D-21).
function AdvancedPanel({api,scope,onCycle,onOpen}){
 const {t}=useT(),[teams,setTeams]=useState(false);
 const item=(key,go)=><li key={key}><button type="button" className="ghost" onClick={go}>{t('adv.'+key)}</button> <span className="sub">{t('adv.'+key+'.note')}</span></li>;
 return <><section className="panel"><div className="panel-head"><h2>{t('menu.advanced')}</h2></div><div className="panel-body stack">
  <p className="sub">{t('adv.note')}</p>
  <ul className="adv-list">{item('workforce',()=>onCycle('workforce'))}{item('allocation',()=>onCycle('allocation'))}{item('dashboard',()=>onCycle('dashboard'))}
   {item('teams',()=>setTeams(x=>!x))}{item('cascade',()=>onOpen('planning'))}{item('inbox',()=>onOpen('inbox'))}</ul></div></section>
  {teams?<TeamsPage api={api} scope={scope}/>:null}</>;
}
// D-95: the Audit page = the activity log and the planning cycle's audit trail (before/after of every change).
function AuditPage({api,role}){
 const {t}=useT(),[tab,setTab]=useState('activity'),[cycle,setCycle]=useState(null);
 useEffect(()=>{if(tab!=='cycle'||cycle)return;api('cycles').then(list=>{let sel=null;try{sel=localStorage.getItem('stap.plan');}catch{}
  setCycle(list.find(x=>x.id===sel)||list.find(x=>x.state==='ACTIVE')||list[0]||false);}).catch(()=>setCycle(false));},[tab]);
 return <><div className="tabs" role="tablist">{['activity','cycle'].map(k=><button key={k} role="tab" aria-selected={tab===k} className={tab===k?'active':''} onClick={()=>setTab(k)}>{t('auditpage.'+k)}</button>)}</div>
  {tab==='activity'?<ActivityPage api={api} role={role}/>:cycle===null?<p className="sub">{t('common.loading')}</p>:cycle?<AuditTab api={api} data={{cycle}}/>:<p>{t('cycle.none')}</p>}</>;
}
export default function App(){return <LocaleProvider><StapApp/></LocaleProvider>;}
// The whole app. Live at /login (D-134; / also serves it when the proxy is not in front); in the demo (D-133) the same app runs against /api/demo with the demo banner, no
// sign-in form (the demo session comes from /demo) and Exit instead of Sign out.
export function StapApp({demo=false,onExit=null}){
 const {t,role:roleName}=useT();
 const [ready,setReady]=useState(false),[needsSetup,setNeedsSetup]=useState(false),[session,setSession]=useState(null),[view,setView]=useState('cycle'),[tab,setTab]=useState('import'),[cycleTab,setCycleTab]=useState(null),[info,setInfo]=useState(null);
 const [error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[focus,setFocus]=useState(null),[offline,setOffline]=useState(false),[reload,setReload]=useState(0);
 const [auth,setAuth]=useState({name:'',email:'',password:''}),[pw,setPw]=useState({current:'',password:'',repeat:''});
 const [theme,toggleTheme]=useTheme(session?.user?.id);
 const api=useCallback(async(route,{method='GET',data,raw,role}={})=>{
  const headers={};const r=role||session?.role;if(r)headers['x-stap-role']=r;if(session?.csrf)headers['x-csrf-token']=session.csrf;if(data!==undefined)headers['content-type']='application/json';
  const res=await request(apiUrl(route),{method,headers,body:raw||(data!==undefined?JSON.stringify(data):undefined)});setOffline(false);
  if(!res.ok){const {message,details}=await errorOf(res);
   // demo: an ended or expired demo session goes back to /demo (which sends to /login once the period is over)
   if(demo&&(res.status===401||res.status===410)){onExit?.();throw Error(message);}
   if(res.status===401)setSession(null);
   // D-97: a refusal with a code is said in the screen's language (err.<code>); otherwise the server's own words
   const k=details?.code?'err.'+details.code:null,said=k&&t(k,details)!==k?t(k,details):message;
   const e=new Error(said);e.details=details;e.status=res.status;throw e;}return res.json();
 },[session?.role,session?.csrf,t]);
// REVIEWS_CCO Part 6: after login every role lands on Home; a deep link (?page= / ?review= / ?segment=) opens its page
 const land=(role,search=typeof window==='undefined'?'':window.location.search)=>{const to=landingFor(role,search);setView(to.view);setCycleTab(to.tab??null);};
 useEffect(()=>{(async()=>{try{
  if(demo){const s=await api('session');setSession(s);setView(home(s.role));setCycleTab('wizard');}
  else{const b=await api('bootstrap');setNeedsSetup(b.needsSetup);if(!b.needsSetup){const res=await request(apiUrl('session'));if(res.ok){const s=await res.json();setSession(s);land(s.role);}}
   // D-134: /demo sends here once the demo period is over
   if(new URLSearchParams(window.location.search).get('demo')==='ended')setMessage(t('demo.ended'));}
 }catch(e){setError(e.message);}setReady(true);})();},[]);
 useEffect(()=>{if(!demo)return;document.documentElement.classList.add('demo-mode');return ()=>document.documentElement.classList.remove('demo-mode');},[demo]);
 useEffect(()=>{onOffline(setOffline);},[]);
 const [updated,setUpdated]=useState(false);useEffect(()=>{onUpdated(setUpdated);},[]);
 useEffect(()=>{if(!offline)return;const t=setInterval(async()=>{if(await reachable()){setOffline(false);setReload(k=>k+1);}},5000);return ()=>clearInterval(t);},[offline]);
 const retry=async()=>{if(await reachable()){setOffline(false);setError('');setReload(k=>k+1);}};
 const banner=updated?<div className="offline-banner" role="alert"><span>{t('app.updated')}</span><button className="primary" onClick={()=>window.location.reload()}>{t('app.reload')}</button></div>:offline?<div className="offline-banner" role="alert"><span>Server not reachable — retrying every 5 seconds. If this stays, start STAP again (Start STAP.cmd).</span><button className="primary" onClick={retry}>Retry now</button></div>:null;
 async function run(fn){setBusy(true);setError('');setMessage('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 const signIn=e=>{e.preventDefault();run(async()=>{await api(needsSetup?'setup':'login',{method:'POST',data:auth});const s=await (await request(apiUrl('session'))).json();setNeedsSetup(false);setSession(s);setAuth({name:'',email:'',password:''});land(s.role);});};
 const choosePassword=e=>{e.preventDefault();run(async()=>{if(pw.password!==pw.repeat)throw Error('The two new passwords are not the same.');await api('password',{method:'POST',data:{current:pw.current,password:pw.password}});setPw({current:'',password:'',repeat:''});setSession(await api('session'));setMessage('Your password is set. Use it from now on.');});};
 const logout=()=>run(async()=>{if(demo){await api('exit',{method:'POST',data:{}});onExit?.();return;}await api('logout',{method:'POST',data:{}});setSession(null);setFocus(null);});
 // demo role switcher / guided steps: the new user's session, then (optionally) the menu item of the step
 // the plan info (menu locks) is kept when the same person is chosen again: their page is not reloaded, so it would not come back
 const switched=(s,menuId)=>{const other=s.user.id!==session?.user?.id||s.role!==session?.role;setSession(s);setView(home(s.role));setCycleTab(null);if(other)setInfo(null);setFocus(null);setError('');
  const to=menuId?menuTarget(menuId):null;if(to){setView(to.view);if(to.tab)setCycleTab(to.tab);if(to.setupTab)setTab(to.setupTab);}};
 const changeRole=role=>run(async()=>{const s=await api('session',{role});setSession(s);setInfo(null);setFocus(null);land(role,'');});
 const openNode=id=>{setFocus(id);setView('planning');};
 if(!ready)return <main className="auth"><div className="auth-inner"><div className="skeleton-stack"><div className="ps-skeleton" role="status" aria-label="Starting STAP" style={{height:220}}/></div></div></main>;
 if(!session&&demo)return <main className="auth"><div className="auth-inner">{error?<div className="notice error" role="alert">{error}</div>:<div className="ps-skeleton" style={{height:220}}/>}</div></main>;
 if(!session)return <AuthLayout title={needsSetup?'Set up the local Admin':'Sign in to STAP'} subtitle={needsSetup?'Create your own administrator account. No default password is provided.':'Sales Target Planning · Ben Moussa Holding'} foot="People STAP · Sales Target Planning">{banner}{error?<div className="notice error" role="alert">{error}</div>:null}{message?<div className="notice" role="status">{message}</div>:null}<form onSubmit={signIn}>{needsSetup?<Field name="name" label="Your name" form={auth} setForm={setAuth} required/>:null}<Field name="email" label="Email" form={auth} setForm={setAuth} type="email" required/><Field name="password" label={needsSetup?'Password (at least 12 characters)':'Password'} form={auth} setForm={setAuth} type="password" required/><button className="primary" disabled={busy} type="submit">{busy?'Please wait…':needsSetup?'Create the Admin':'Sign in'}</button></form></AuthLayout>;
 if(session.mustChangePassword)return <AuthLayout title="Choose your own password" subtitle={`Signed in as ${session.user.name}. The one-time password you were given only lets you set a new one.`} foot="People STAP · Sales Target Planning">{banner}{error?<div className="notice error" role="alert">{error}</div>:null}<form onSubmit={choosePassword}><Field name="current" label="One-time password" form={pw} setForm={setPw} type="password" required/><Field name="password" label="New password (at least 12 characters)" form={pw} setForm={setPw} type="password" required/><Field name="repeat" label="New password again" form={pw} setForm={setPw} type="password" required/><button className="primary" disabled={busy} type="submit">{busy?'Please wait…':'Set my password'}</button></form><button className="ghost" type="button" onClick={logout}>Sign out</button></AuthLayout>;
 // D-84: one menu per role (max 5); steps not open yet are greyed with the reason (the server still enforces it)
 const menu=menuFor(session.role,{status:info?.status??null,published:info?.targetPublished??true,hasReviews:info?.hasReviews??true,hasFinal:!!info?.hasFinal});
 const items=menu.map(m=>[m.id,t(m.label),{locked:m.locked,reason:m.reason?t(m.reason):''}]),v=allowed(view,session.role)?view:home(session.role);
 // D-90: Submit is a step of the flow, not a menu item — its own title, no menu item highlighted
 const onSubmit=v==='cycle'&&cycleTab==='submit',current=onSubmit?null:activeItem(menu,{view:v,tab:cycleTab,setupTab:tab,role:session.role}),title=onSubmit?t('tab.submit'):current?t('menu.'+current):t('nav.'+v);
 const go=id=>{const m=menu.find(x=>x.id===id);if(!m||m.locked)return;setView(m.view);if(m.tab)setCycleTab(m.tab);if(m.setupTab)setTab(m.setupTab);setError('');setFocus(null);};
 const tools=session.roles.length>1?<select aria-label="Business role" value={session.role} onChange={e=>changeRole(e.target.value)}>{session.roles.map(r=><option key={r} value={r}>{roleName(r)}</option>)}</select>:null;
 const dataTabs=demo?DATA_TABS.filter(([k])=>k!=='email'&&k!=='demo'):DATA_TABS;
 return <>{demo?<DemoBar api={api} session={session} onSwitched={switched} onExit={()=>onExit?.()}/>:null}<AppShell demo={demo} session={session} items={items} view={current} onNav={go} onHome={()=>go('home')} title={title} tools={tools} theme={theme} onTheme={toggleTheme} onLogout={logout} busy={busy}>
  {banner}{error?<div className="notice error" role="alert">{error}</div>:null}{message?<div className="notice" role="status">{message}</div>:null}
  <Fragment key={reload}>{v==='cycle'?<CyclePage key={session.user.id+session.role} api={api} session={session} tab={cycleTab} onTab={setCycleTab} onInfo={setInfo} onAdminSetup={t=>{setView('setup');setTab(t);}}/>
  :v==='planning'?<PlanningPage key={session.user.id+session.role} api={api} session={session} focus={focus} onFocus={setFocus}/>
  :v==='inbox'?<InboxPage key={session.user.id+session.role} api={api} session={session} onOpen={openNode} onPlan={()=>openNode(null)}/>
  :v==='reports'?<ReportsPage key={session.user.id+session.role} api={api} role={session.role}/>
  :v==='activity'?<AuditPage api={api} role={session.role}/>
  :tab==='people-teams'?<PeopleTeamsPage api={api} self={session.user.id}/>   // D-156: the Admin's People & Teams (menu "People & Teams")
  :tab==='accounts'?<AccountsPanel api={api} self={session.user.id}/>
  :<><div className="tabs" role="tablist">{dataTabs.map(([k,l])=><button key={k} role="tab" aria-selected={tab===k} className={tab===k?'active':''} onClick={()=>setTab(k)}>{t(l)}</button>)}</div>
   {tab==='org'?<OrgPanel api={api}/>:tab==='rules'?<RulesPanel api={api}/>:tab==='import'?<ImportPanel api={api}/>:tab==='upload'?<SalesUploadPanel api={api}/>:tab==='people'?<StructureUploadPanel api={api}/>:tab==='prognosis'?<PrognosisUploadPanel api={api}/>:tab==='history'?<HistoryPanel api={api} role={session.role}/>:tab==='reports'?<ReportsPage api={api} role={session.role}/>
    :tab==='demo'&&!demo?<DemoPeriodPanel api={api}/>
    :tab==='advanced'?<AdvancedPanel api={api} scope={session.scope} onCycle={k=>{setView('cycle');setCycleTab(k);}} onOpen={setView}/>:<EmailStatus api={api}/>}</>}</Fragment>
 </AppShell></>;
}
