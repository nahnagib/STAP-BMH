'use client';
// CR-06 app shell, ported from 07PREPORT: IconNavRail (navy rail), AppHeader (BMH lockup, title, selectors,
// theme toggle, user chip), AuthLayout (sign-in), ThemeProvider (light/dark) and the per-company logo swap.
import {apiUrl} from './net.js';
import {useEffect,useState} from 'react';
import Brand from './brand.js';
import {useConfirm} from './ux.js';
import {useT} from './i18n.js';
import {Settings,Target,Inbox,History,TrendingUp,Building2,Archive,Sun,Moon,LogOut,Menu,X,CalendarRange,Home,Users,CheckCircle2,Gauge,Database,UserCog} from 'lucide-react';
import './flow.css';
// "mark-dark" = dark ink for light backgrounds; "mark-light" = light ink for dark backgrounds.
const LOGOS={bmh:{alt:'Ben Moussa Holding',light:'/brand/bmh/BenMussa%20White%20-%20small.png',dark:'/brand/bmh/BenMussa%20%20Black%20-%20small.png'},
 majaal:{alt:'Majaal',light:'/brand/majaal/majaal-mark-dark.png',dark:'/brand/majaal/majaal-mark-light.png'},
 tika:{alt:'Tika',light:'/brand/tika/tika-mark-dark.png',dark:'/brand/tika/tika-mark-light.png'}};
// Both files are rendered; CSS shows the one for the current theme, so the right ink is used even before
// React runs, and the hidden copy (display:none) is not read by screen readers.
export function Logo({brand='bmh',className='',on=null}){const l=LOGOS[brand];if(on==='dark')return <img className={className} src={l.dark} alt={l.alt}/>;return <><img className={'logo-light-theme '+className} src={l.light} alt={l.alt}/><img className={'logo-dark-theme '+className} src={l.dark} alt={l.alt}/></>;}
export const companyKey=(name='',code='')=>{const s=(code+' '+name).toLowerCase();return /majaal|\bmj\b/.test(s)?'majaal':/tika|\btk\b/.test(s)?'tika':null;};
// A company's mark next to its name; a neutral initials badge when the company has no logo file.
export function CompanyMark({name,code,size='sm'}){
 const key=companyKey(name,code);
 if(key)return <span className={'co-mark size-'+size}><Logo brand={key}/></span>;
 const initials=String(name||code||'?').replace(/\(.*\)/,'').trim().split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
 return <span className="co-initials" role="img" aria-label={name||code}>{initials}</span>;
}
export const businessUnit=(name,code)=>companyKey(name,code)||undefined;
// Light/dark theme, remembered per user in this browser (with a device-wide fallback for the sign-in page).
export function useTheme(userId){
 const [theme,setTheme]=useState('light');
 useEffect(()=>{let t='light';try{t=(userId&&localStorage.getItem('stap.theme.'+userId))||localStorage.getItem('stap.theme')||'light';}catch{}setTheme(t);},[userId]);
 useEffect(()=>{document.documentElement.setAttribute('data-theme',theme);},[theme]);
 const toggle=()=>setTheme(t=>{const n=t==='light'?'dark':'light';try{localStorage.setItem('stap.theme',n);if(userId)localStorage.setItem('stap.theme.'+userId,n);}catch{}return n;});
 return [theme,toggle];
}
const ICONS={home:Home,team:Users,split:Target,reviews:Inbox,monthly:CalendarRange,mytarget:Target,approve:CheckCircle2,explore:TrendingUp,tower:Gauge,data:Database,users:UserCog,audit:History,cycle:CalendarRange,teams:Building2,reports:TrendingUp,setup:Settings,planning:Archive,inbox:Inbox,activity:History,performance:TrendingUp,holding:Building2,legacy:Archive};
// An item is [id, label] or [id, label, {locked, reason}]: a step that is not open yet stays visible, greyed, with why (D-84).
function NavItems({items,view,onNav}){return items.map(([id,label,x={}])=>{const Icon=ICONS[id]||Target,locked=!!x.locked;return <button key={id} type="button" className={'rail-item'+(view===id?' active':'')+(locked?' locked':'')} aria-current={view===id?'page':undefined} aria-disabled={locked||undefined} title={locked?`${label}: ${x.reason}`:label} aria-label={locked?`${label}. ${x.reason}`:label} onClick={()=>{if(!locked)onNav(id);}}><Icon size={20} aria-hidden="true"/><span className="rail-label rail-text"><span>{label}</span>{locked?<small className="rail-reason">{x.reason}</small>:null}</span></button>;});}
export function AppShell({demo=false,session,items,view,onNav,onHome,title,tools,theme,onTheme,onLogout,busy,children}){
 const {t,role:roleName}=useT();
 const [drawer,setDrawer]=useState(false),[build,setBuild]=useState(null);
 // D-97/D-99: every user sees which version runs in the sidebar footer (package version, commit, build time; "+" = built from uncommitted code)
 useEffect(()=>{fetch(apiUrl('health'),{cache:'no-store'}).then(r=>r.json()).then(h=>setBuild(h.version||{})).catch(()=>{});},[]);
 const [confirmUi,confirm]=useConfirm();
 const leave=async action=>{if(!window.dispatchEvent(new Event('stap-before-leave',{cancelable:true}))&&!(await confirm({title:'Leave with unsaved changes?',message:'Save your plan before leaving to keep your changes.',confirmLabel:'Leave without saving',danger:true})))return;action();};
 const navigate=id=>leave(()=>{if(id!==view)window.history.replaceState(null,'',window.location.pathname);onNav(id);});
 useEffect(()=>{const base=title?`${title} | STAP · Sales Target Planning`:'STAP · Sales Target Planning';document.title=demo?'DEMO · '+base:base;},[title,demo]);
 const initials=String(session.user.name||'U').replace(/\(.*\)/,'').trim().split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
 return <>
  <a className="skip" href="#main">{t('shell.skip')}</a>
  <div className="app">
   <aside className="sidebar">{onHome&&items.some(i=>i[0]==='home')?<button type="button" className="brand-home" onClick={()=>navigate('home')} aria-label={t('menu.home')}><Brand inverse/></button>:<Brand inverse/>}<div className="nav-section-label">{t('shell.workspace')}</div><nav className="nav" aria-label="Application views"><NavItems items={items} view={view} onNav={navigate}/></nav><div className="sidebar-foot"><span className="connection-dot"/> Local workspace<p>{t('shell.company')}<br/>{t('shell.tagline')}</p>{build?<p className="build-version" data-testid="build-version">{build.commit?t('shell.version',{v:build.version,commit:build.commit+(build.changed?' +':''),built:new Date(build.builtAt).toLocaleString()}):t('shell.versionUnknown')}</p>:null}</div></aside>
   <div className="app-main">
    <header className="app-header">
     <button type="button" className="icon-button menu-button" aria-label={t('shell.openNav')} onClick={()=>setDrawer(true)}><Menu size={18} aria-hidden="true"/></button>
     <div className="header-mobile-logo">{onHome&&items.some(i=>i[0]==='home')?<button type="button" className="brand-home" onClick={()=>navigate('home')} aria-label={t('menu.home')}><Logo brand="bmh"/></button>:<Logo brand="bmh"/>}</div><div className="header-crumb">STAP <span>/</span></div>
     <div className="header-title">{title}</div>
     <div className="header-tools">
      {tools}
      <button type="button" className="icon-button" onClick={onTheme} aria-label={theme==='light'?t('shell.dark'):t('shell.light')} title={theme==='light'?t('shell.dark'):t('shell.light')}>{theme==='light'?<Moon size={16} aria-hidden="true"/>:<Sun size={16} aria-hidden="true"/>}</button>
      <div className="user-chip" title={`Signed in as ${session.user.name} · ${roleName(session.role)}`}><span className="avatar" aria-hidden="true">{initials}</span><span className="who">{session.user.name}<small>{roleName(session.role)}</small></span>
       <button type="button" className="icon-button" onClick={()=>leave(()=>{window.history.replaceState(null,'',window.location.pathname);onLogout();})} disabled={busy} aria-label={t('shell.signOut')} title={t('shell.signOut')}><LogOut size={17} aria-hidden="true"/></button></div>
     </div>
    </header>
    <main className="content" id="main">{demo&&view&&t('demo.help.'+view)!=='demo.help.'+view?<details className="demo-help"><summary>{t('demo.help.label')}</summary><p>{t('demo.help.'+view)}</p></details>:null}{children}</main>
   </div>
  </div>
  {confirmUi}
  {drawer?<><div className="drawer-scrim" onClick={()=>setDrawer(false)}/><nav className="drawer" aria-label="Application views"><button type="button" className="rail-item" onClick={()=>setDrawer(false)} aria-label={t('shell.closeNav')}><X size={20} aria-hidden="true"/><span className="rail-label">Close</span></button><NavItems items={items} view={view} onNav={id=>{setDrawer(false);navigate(id);}}/></nav></>:null}
 </>;
}
// Sign-in scaffold (AuthLayout): BMH logo over one card.
export function AuthLayout({title,subtitle,children,foot}){
 return <main className="login-shell"><section className="login-intro"><div className="eyebrow">BENMUSSA HOLDING</div><h2>One plan.<br/>Every branch.<br/>A shared direction.</h2><p>Bring your targets, teams, and approvals together in one focused workspace.</p><div className="intro-stages"><span>Plan your targets</span><span>Align your teams</span><span>Approve with clarity</span></div></section><div className="login-card"><div className="auth-logo"><Logo brand="bmh"/></div><h1>{title}</h1>{subtitle?<p className="sub">{subtitle}</p>:null}{children}{foot?<p className="login-security">{foot}</p>:null}</div></main>;
}
