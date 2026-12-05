'use client';
// /demo (DEMO_PROMPT Part 3a, D-133): the landing page — what STAP is, that this is a training demo whose work is never
// saved to the real plan, when the demo period ends, the process in nine steps — then "Start the demo" (a sandbox of
// one's own, opened as the Admin at step 1) or "Continue my demo". Inside, the real app (app/stap-app.js) runs against
// /api/demo with the demo banner. No sign-in is needed; the server rate-limits and caps new sandboxes.
import {useEffect,useState} from 'react';
import {LocaleProvider,useT,LanguageToggle} from '../i18n.js';
import {Logo} from '../shell.js';
import {setDemo} from '../net.js';
import {StapApp} from '../stap-app.js';

export default function DemoClient({ends,inApp=false}){return <LocaleProvider><Demo ends={ends} inApp={inApp}/></LocaleProvider>;}
async function post(url){
 const res=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:'{}',cache:'no-store'});
 const j=await res.json().catch(()=>({}));if(!res.ok){const e=new Error(j.error||`HTTP ${res.status}`);e.code=j.details?.code;throw e;}return j;
}
// D-153: inside the demo the address is /demo/app (Home, reloads and links stay in the demo); /demo is the landing,
// which shows "Continue my demo" to a visitor with an open demo
const toApp=()=>{if(window.location.pathname!=='/demo/app')window.history.replaceState(null,'','/demo/app'+window.location.search);};
function Demo({ends,inApp=false}){
 const {t}=useT();
 const [status,setStatus]=useState(null),[inside,setInside]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const load=()=>fetch('/api/demo/status',{cache:'no-store'}).then(r=>r.json()).then(s=>{if(!s.active){window.location.href='/login?demo=ended';return;}setStatus(s);
  if(inApp){if(s.hasSandbox){setDemo(true);setInside(true);}else window.location.replace('/demo');}}).catch(()=>setError(t('demo.unreachable')));
 useEffect(()=>{load();},[]);
 // the app's calls go to /api/demo from its very first request: set before it mounts (a parent's effect runs after the child's)
 const enter=()=>{setBusy(true);setError('');post('/api/demo/start').then(()=>{toApp();setDemo(true);setInside(true);}).catch(e=>{if(e.code==='DEMO_ENDED')window.location.href='/login?demo=ended';else setError(t('err.'+e.code)!=='err.'+e.code?t('err.'+e.code):e.message);}).finally(()=>setBusy(false));};
 if(inside)return <StapApp demo onExit={()=>{setDemo(false);setInside(false);window.history.replaceState(null,'','/demo');load();}}/>;
 if(inApp)return <main className="demo-landing"><p className="sub">{t('common.loading')}</p></main>;   // re-entering the open demo
 const shown=status?.ends||ends;
 return <main className="demo-landing">
  <div className="demo-landing-top"><Logo brand="bmh" className="demo-logo"/><LanguageToggle/></div>
  <section className="demo-hero">
   <span className="demo-tag">{t('demo.tag')}</span>
   <h1>{t('demo.landing.title')}</h1>
   <p>{t('demo.landing.what')}</p>
   <p className="demo-warn">{t('demo.landing.safe')}</p>
   {shown?<p>{t('demo.landing.ends',{date:shown.date,time:shown.time})}</p>:null}
   {error?<div className="notice error" role="alert">{error}</div>:null}
   <div className="demo-actions">
    <button type="button" className="primary" disabled={busy||!status} onClick={enter}>{busy?t('demo.starting'):status?.hasSandbox?t('demo.continue'):t('demo.start')}</button>
    <a className="demo-real" href="/login">{t('demo.realApp')}</a>
   </div>
   {status?.hasSandbox?<p className="sub">{t('demo.continue.note')}</p>:null}
  </section>
  <section className="demo-map"><h2>{t('demo.landing.process')}</h2>
   <ol>{[1,2,3,4,5,6,7,8,9].map(n=><li key={n}><strong>{t(`demo.step.${n}.title`)}</strong> — {t(`demo.map.${n}`)}</li>)}</ol>
  </section>
  <section className="demo-map demo-files"><h2>{t('demo.landing.files')}</h2>
   <ul><li><a href="/api/demo/files/demo-structure.xlsx" download>{t('demo.file.structure')}</a> <small className="sub">(demo-structure.xlsx)</small></li>
    <li><a href="/api/demo/files/demo-sales-history.xlsx" download>{t('demo.file.sales')}</a> <small className="sub">(demo-sales-history.xlsx)</small></li>
    {['structure','sales-history','prognosis'].map(k=><li key={k}><a href={`/api/demo/files/demo-template-${k}.xlsx`} download>{t('demo.file.tpl.'+k)}</a> <small className="sub">(demo-template-{k}.xlsx)</small></li>)}</ul>
  </section>
 </main>;
}
