'use client';
// The demo banner (DEMO_PROMPT Part 3b, D-133): fixed on every page of the demo, a colour unlike the live app. The role
// switcher changes the demo session's user (the server then applies that user's real role and scope), the guided
// steps panel ticks each step from the demo plan's real workflow state, and Reset / Exit act on this visitor's
// sandbox only. Printed pages carry "DEMO — not official".
import {useCallback,useEffect,useRef,useState} from 'react';
import {useT} from '../i18n.js';
import {useConfirm} from '../ux.js';
import {CheckCircle2,Circle,ListChecks,RotateCcw,LogOut,X} from 'lucide-react';

export function DemoBar({api,session,onSwitched,onGo,onExit}){
 const {t,role:roleName}=useT();
 const [groups,setGroups]=useState([]),[steps,setSteps]=useState(null),[open,setOpen]=useState(()=>{try{return localStorage.getItem('stap.demo.steps')!=='closed';}catch{return true;}});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const [confirmUi,confirm]=useConfirm();
 const ends=session?.demo?.ends;
 useEffect(()=>{api('users').then(setGroups).catch(e=>setError(e.message));},[api]);
 const loadSteps=useCallback(()=>api('steps').then(setSteps).catch(()=>{}),[api]);
 // the steps follow the real state: read again when the panel opens, when the user changes and every 15 seconds
 useEffect(()=>{if(!open)return;loadSteps();const i=setInterval(loadSteps,15000);return ()=>clearInterval(i);},[open,loadSteps,session?.user?.id,session?.role]);
 useEffect(()=>{try{localStorage.setItem('stap.demo.steps',open?'open':'closed');}catch{}},[open]);
 const run=async fn=>{setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const switchTo=(userId,role,menu=null)=>run(async()=>{const s=await api('switch',{method:'POST',data:{userId,role}});onSwitched(s,menu);});
 const reset=()=>run(async()=>{if(!await confirm({title:t('demo.reset.title'),message:t('demo.reset.message'),confirmLabel:t('demo.reset'),danger:true}))return;
  await api('reset',{method:'POST',data:{}});const s=await api('session',{role:'Admin'});onSwitched(s,'setup');});
 const exit=()=>run(async()=>{if(!await confirm({title:t('demo.exit.title'),message:t('demo.exit.message'),confirmLabel:t('demo.exit')}))return;
  await api('exit',{method:'POST',data:{}});onExit();});
 const current=`${session.user.id}|${session.role}`;
 // D-149: a person by name and place in the tree, not by technical role
 const posOf=u=>{const p=u.position||{};return p.kind==='DIRECTOR'?t('demo.pos.director',{segment:p.segment||''}):p.kind==='REPORTS_TO'?t('demo.pos.reportsTo',{name:p.manager}):p.kind==='CCO'?t('demo.pos.cco'):p.kind==='Admin'?t('demo.pos.admin'):roleName(u.role);};
 // the page starts below the banner, whatever its height (it wraps on narrow screens and in Arabic)
 const bar=useRef(null);
 useEffect(()=>{const el=bar.current;if(!el)return;const set=()=>document.documentElement.style.setProperty('--demo-h',el.offsetHeight+'px');set();const o=new ResizeObserver(set);o.observe(el);return ()=>{o.disconnect();document.documentElement.style.removeProperty('--demo-h');};},[]);
 return <>
  <div ref={bar} className="demo-bar" role="region" aria-label={t('demo.tag')}>
   <span className="demo-tag">{t('demo.tag')}</span>
   <span className="demo-msg">{t('demo.bar.msg')}{ends?<> <span className="demo-ends">{t('demo.endsOn',{date:ends.date,time:ends.time})}</span></>:null}</span>
   <label className="demo-switch"><span>{t('demo.switch')}</span>
    <select value={current} disabled={busy} onChange={e=>{const [u,r]=e.target.value.split('|');switchTo(u,r);}} aria-label={t('demo.switch')}>
     {groups.map(g=><optgroup key={g.key} label={t('demo.group.'+g.key)}>{g.users.map(u=><option key={u.id+g.key} value={`${u.id}|${u.role}`}>{u.name} · {posOf(u)}</option>)}</optgroup>)}
    </select></label>
   <button type="button" className="demo-btn" aria-expanded={open} onClick={()=>setOpen(o=>!o)}><ListChecks size={15} aria-hidden="true"/> {t('demo.steps.button')}</button>
   <button type="button" className="demo-btn" disabled={busy} onClick={reset}><RotateCcw size={15} aria-hidden="true"/> {t('demo.reset')}</button>
   <button type="button" className="demo-btn" disabled={busy} onClick={exit}><LogOut size={15} aria-hidden="true"/> {t('demo.exit')}</button>
   {error?<span className="demo-error" role="alert">{error}</span>:null}
  </div>
  <div className="print-only demo-print-mark">{t('demo.watermark')}</div>
  {open?<aside className="demo-steps" aria-label={t('demo.steps.title')}>
   <div className="demo-steps-head"><h2>{t('demo.steps.title')}</h2><button type="button" className="icon-button" onClick={()=>setOpen(false)} aria-label={t('demo.steps.close')}><X size={16} aria-hidden="true"/></button></div>
   <p className="sub">{t('demo.steps.intro')}</p>
   <ol className="demo-step-list">{(steps?.steps||[]).map(s=><li key={s.n} className={(s.done?'done ':'')+(steps.next===s.n?'next':'')}>
    <div className="demo-step-title">{s.done?<CheckCircle2 size={16} aria-label={t('demo.steps.done')}/>:<Circle size={16} aria-hidden="true"/>}<strong>{s.n}. {t(`demo.step.${s.n}.title`)}</strong></div>
    <p>{t(`demo.step.${s.n}.body`)}</p>
    {t(`demo.step.${s.n}.try`)!==`demo.step.${s.n}.try`?<p className="demo-try">{t('demo.try')} {t(`demo.step.${s.n}.try`)}</p>:null}
    {s.go?<button type="button" className="ghost" disabled={busy} onClick={()=>switchTo(s.go.userId,s.go.role,s.go.menu)}>{t('demo.takeMe',{role:roleName(s.go.role),name:s.go.name})}</button>:null}
   </li>)}</ol>
  </aside>:null}
  {confirmUi}
 </>;
}
