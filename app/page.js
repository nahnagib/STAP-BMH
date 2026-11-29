'use client';
// People STAP: first-run Admin setup and sign-in (with the forced change of a one-time password), then per role:
// 2027 planning, the approval inbox, the teams in scope and reports; for the Admin also Admin setup
// (organisation, planning rules, accounts, imports, email status) and the activity log.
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
import {request,errorOf,onOffline,reachable} from './net.js';
import {AppShell,AuthLayout,useTheme} from './shell.js';
import CyclePage from './cycle/cycle-page.js';
import {LocaleProvider} from './i18n.js';
// The planning cycle is the planning workspace for every role. The earlier 2027 cascade (planning, inbox) is
// deprecated (DECISIONS.md D-21) and stays reachable for the Admin only, from Admin setup → Legacy tools; it is not in
// the sidebar, so nobody mistakes it for the planning cycle (D-69).
const NAVS=[['cycle','Planning cycle'],['planning','2027 cascade (legacy)'],['inbox','Legacy approval inbox'],['teams','My teams'],['reports','Reports'],['setup','Admin setup'],['activity','Activity log']];
const allowed=(id,role)=>['setup','activity','planning','inbox'].includes(id)?role==='Admin':role==='Salesperson'?id==='cycle':true;
const home=()=>'cycle';
const LEGACY=['planning','inbox'];
const SETUP_TABS=[['org','Organisation'],['rules','Planning rules'],['accounts','Accounts'],['import','Workbook import'],['history','Sales history'],['email','Email'],['legacy','Legacy tools']];
function Field({name,label,form,setForm,type='text',required=false}){return <div className="field"><label htmlFor={'f-'+name}>{label}</label><input id={'f-'+name} type={type} value={form[name]??''} required={required} autoComplete={type==='password'?'new-password':'off'} onChange={e=>setForm(f=>({...f,[name]:e.target.value}))}/></div>;}
function EmailStatus({api}){
 const [c,setC]=useState(null);useEffect(()=>{api('email').then(setC).catch(()=>setC({configured:false}));},[api]);
 return <section className="panel"><div className="panel-head"><h2>Email delivery</h2></div><div className="panel-body">
  {!c?'Loading…':c.configured?<p>Notifications are sent through <strong>{c.host}:{c.port}</strong>{c.secure?' (TLS)':''} from <strong>{c.from}</strong>.</p>:<p>No SMTP server is set, so notifications stay in the outbox.</p>}
  <p className="sub">SMTP is set on the server with the SMTP_* environment variables (see .env.example). Passwords are never shown here.</p></div></section>;
}
// The deprecated 2027 cascade screens (D-21), kept reachable for the Admin but out of the sidebar (D-69).
function LegacyTools({onOpen}){
 return <section className="panel"><div className="panel-head"><h2>Legacy tools</h2></div><div className="panel-body">
  <p>The earlier 2027 cascade and its approval inbox are replaced by the <strong>Planning cycle</strong>. They are kept only to read old data and are not part of the 2027 plan.</p>
  <div className="actions"><button className="ghost" onClick={()=>onOpen('planning')}>Open 2027 cascade (legacy)</button><button className="ghost" onClick={()=>onOpen('inbox')}>Open legacy approval inbox</button></div></div></section>;
}
export default function App(){return <LocaleProvider><StapApp/></LocaleProvider>;}
function StapApp(){
 const [ready,setReady]=useState(false),[needsSetup,setNeedsSetup]=useState(false),[session,setSession]=useState(null),[view,setView]=useState('cycle'),[tab,setTab]=useState('org');
 const [error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[focus,setFocus]=useState(null),[offline,setOffline]=useState(false),[reload,setReload]=useState(0);
 const [auth,setAuth]=useState({name:'',email:'',password:''}),[pw,setPw]=useState({current:'',password:'',repeat:''});
 const [theme,toggleTheme]=useTheme(session?.user?.id);
 const api=useCallback(async(route,{method='GET',data,raw,role}={})=>{
  const headers={};const r=role||session?.role;if(r)headers['x-stap-role']=r;if(session?.csrf)headers['x-csrf-token']=session.csrf;if(data!==undefined)headers['content-type']='application/json';
  const res=await request('/api/'+route,{method,headers,body:raw||(data!==undefined?JSON.stringify(data):undefined)});setOffline(false);
  if(!res.ok){if(res.status===401)setSession(null);const {message,details}=await errorOf(res);const e=new Error(message);e.details=details;throw e;}return res.json();
 },[session?.role,session?.csrf]);
 useEffect(()=>{(async()=>{try{const b=await api('bootstrap');setNeedsSetup(b.needsSetup);if(!b.needsSetup){const res=await request('/api/session');if(res.ok){const s=await res.json();setSession(s);setView(home(s.role));}}}catch(e){setError(e.message);}setReady(true);})();},[]);
 useEffect(()=>{onOffline(setOffline);},[]);
 useEffect(()=>{if(!offline)return;const t=setInterval(async()=>{if(await reachable()){setOffline(false);setReload(k=>k+1);}},5000);return ()=>clearInterval(t);},[offline]);
 const retry=async()=>{if(await reachable()){setOffline(false);setError('');setReload(k=>k+1);}};
 const banner=offline?<div className="offline-banner" role="alert"><span>Server not reachable — retrying every 5 seconds. If this stays, start STAP again (Start STAP.cmd).</span><button className="primary" onClick={retry}>Retry now</button></div>:null;
 async function run(fn){setBusy(true);setError('');setMessage('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 const signIn=e=>{e.preventDefault();run(async()=>{await api(needsSetup?'setup':'login',{method:'POST',data:auth});const s=await (await request('/api/session')).json();setNeedsSetup(false);setSession(s);setAuth({name:'',email:'',password:''});setView(home(s.role));});};
 const choosePassword=e=>{e.preventDefault();run(async()=>{if(pw.password!==pw.repeat)throw Error('The two new passwords are not the same.');await api('password',{method:'POST',data:{current:pw.current,password:pw.password}});setPw({current:'',password:'',repeat:''});setSession(await api('session'));setMessage('Your password is set. Use it from now on.');});};
 const logout=()=>run(async()=>{await api('logout',{method:'POST',data:{}});setSession(null);setFocus(null);});
 const changeRole=role=>run(async()=>{const s=await api('session',{role});setSession(s);setView(home(role));setFocus(null);});
 const openNode=id=>{setFocus(id);setView('planning');};
 if(!ready)return <main className="auth"><div className="auth-inner"><div className="skeleton-stack"><div className="ps-skeleton" role="status" aria-label="Starting STAP" style={{height:220}}/></div></div></main>;
 if(!session)return <AuthLayout title={needsSetup?'Set up the local Admin':'Sign in to STAP'} subtitle={needsSetup?'Create your own administrator account. No default password is provided.':'Sales Target Planning · Ben Moussa Holding'} foot="People STAP · Sales Target Planning">{banner}{error?<div className="notice error" role="alert">{error}</div>:null}<form onSubmit={signIn}>{needsSetup?<Field name="name" label="Your name" form={auth} setForm={setAuth} required/>:null}<Field name="email" label="Email" form={auth} setForm={setAuth} type="email" required/><Field name="password" label={needsSetup?'Password (at least 12 characters)':'Password'} form={auth} setForm={setAuth} type="password" required/><button className="primary" disabled={busy} type="submit">{busy?'Please wait…':needsSetup?'Create the Admin':'Sign in'}</button></form></AuthLayout>;
 if(session.mustChangePassword)return <AuthLayout title="Choose your own password" subtitle={`Signed in as ${session.user.name}. The one-time password you were given only lets you set a new one.`} foot="People STAP · Sales Target Planning">{banner}{error?<div className="notice error" role="alert">{error}</div>:null}<form onSubmit={choosePassword}><Field name="current" label="One-time password" form={pw} setForm={setPw} type="password" required/><Field name="password" label="New password (at least 12 characters)" form={pw} setForm={setPw} type="password" required/><Field name="repeat" label="New password again" form={pw} setForm={setPw} type="password" required/><button className="primary" disabled={busy} type="submit">{busy?'Please wait…':'Set my password'}</button></form><button className="ghost" type="button" onClick={logout}>Sign out</button></AuthLayout>;
 const items=NAVS.filter(([id])=>allowed(id,session.role)&&!LEGACY.includes(id)),v=allowed(view,session.role)?view:home(session.role),title=NAVS.find(n=>n[0]===v)?.[1];
 const tools=session.roles.length>1?<select aria-label="Acting business role" value={session.role} onChange={e=>changeRole(e.target.value)}>{session.roles.map(r=><option key={r}>{r}</option>)}</select>:null;
 return <AppShell session={session} items={items} view={v} onNav={id=>{setView(id);setError('');if(id!=='planning')setFocus(null);}} title={title} tools={tools} theme={theme} onTheme={toggleTheme} onLogout={logout} busy={busy}>
  {banner}{error?<div className="notice error" role="alert">{error}</div>:null}{message?<div className="notice" role="status">{message}</div>:null}
  <Fragment key={reload}>{v==='cycle'?<CyclePage key={session.role} api={api} session={session} onAdminSetup={t=>{setView('setup');setTab(t);}}/>
  :v==='planning'?<PlanningPage key={session.role} api={api} session={session} focus={focus} onFocus={setFocus}/>
  :v==='inbox'?<InboxPage key={session.role} api={api} session={session} onOpen={openNode} onPlan={()=>openNode(null)}/>
  :v==='teams'?<TeamsPage key={session.role} api={api} scope={session.scope}/>
  :v==='reports'?<ReportsPage key={session.role} api={api} role={session.role}/>
  :v==='activity'?<ActivityPage api={api} role={session.role}/>
  :<><div className="pagehead"><div><h1>Admin setup</h1><div className="sub">Organisation, planning rules, accounts and imports. No salespeople, teams or targets are invented.</div></div></div>
   <div className="tabs">{SETUP_TABS.map(([k,l])=><button key={k} className={tab===k?'active':''} onClick={()=>setTab(k)}>{l}</button>)}</div>
   {tab==='org'?<OrgPanel api={api}/>:tab==='rules'?<RulesPanel api={api}/>:tab==='accounts'?<AccountsPanel api={api} self={session.user.id}/>:tab==='import'?<ImportPanel api={api}/>:tab==='history'?<HistoryPanel api={api} role={session.role}/>:tab==='legacy'?<LegacyTools onOpen={setView}/>:<EmailStatus api={api}/>}</>}</Fragment>
 </AppShell>;
}
