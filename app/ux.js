'use client';
// CR-05 shared presentation components: every planning screen uses these, so they look and behave the same.
import {fileName,isDemo} from './net.js';
import {useEffect,useRef,useState} from 'react';
import {useT} from './i18n.js';
import {lydShort,lydTable,lydExact,lydPlain,toMilli,unitsText,dmyFromIso,isoFromDmy} from '../lib/format.mjs';
// A money figure: short or table form, the exact amount on hover and focus.
export function Money({v,short=false,unit=false}){
 const exact=lydExact(v);
 if(!exact)return <span className="muted" title="Unavailable">—</span>;
 return <span className="money" title={lydPlain(v)+' LYD'} tabIndex={-1}>{short?lydShort(v):lydTable(v)}{unit?<small> LYD</small>:null}</span>;
}
// Status pill: colour plus icon plus words, never colour alone.
export function Pill({tone='neutral',icon,text,title}){
 return <span className={'pill pill-'+tone} title={title||undefined}>{icon?<span aria-hidden="true" className="pill-icon">{icon}</span>:null}{text}</span>;
}
// Bullet chart (07PREPORT BulletChart): qualitative bands — to go, the on-target window, over — with the
// planned measure bar and a target tick. Status colour comes with the pill's icon and words, never alone.
export function TargetRail({target,planned,tolerance,oneSided=false,tone='none',small=false,label,scale=false}){
 const t=toMilli(target),p=toMilli(planned),tol=toMilli(tolerance)??0n;
 if(t===null||t<=0n)return <div className={'bullet'+(small?' bullet-small':'')} aria-hidden="true"/>;
 const max=Number(((p!==null&&p>t?p:t)*110n)/100n)||1,x=v=>Math.max(0,Math.min(100,Number(v)/max*100));
 const lo=x(t-tol),hi=x(oneSided?t:t+tol),w=Math.max(hi-lo,0.8);
 return <><div className={'bullet tone-'+tone+(small?' bullet-small':'')} role="img" aria-label={label||`Planned ${lydShort(p)} of ${lydShort(t)} LYD`}>
  <span className="bullet-band band-togo" style={{left:0,width:lo+'%'}}/>
  <span className="bullet-band band-ok" style={{left:lo+'%',width:w+'%'}}/>
  <span className="bullet-band band-over" style={{left:(lo+w)+'%',right:0}}/>
  <span className="bullet-measure" style={{width:x(p??0n)+'%'}}/>
  <span className="bullet-target" style={{left:x(t)+'%'}}/>
 </div>{scale?<div className="bullet-scale" aria-hidden="true"><span>0</span><span>Target {lydShort(t)}</span></div>:null}</>;
}
// Top of every planning page (KpiCard): is the plan on target, and what to do next.
export function ProgressBlock({id='plan-progress',target,planned,tolerance,oneSided=false,status,units,guidance,aside,caption='Value'}){
 const t=toMilli(target),p=toMilli(planned),gap=t===null||p===null?null:t-p;
 return <section className={'plan-overview tone-'+(status?.tone||'none')} id={id} tabIndex={-1} aria-label="Plan overview">
  <div className="overview-metrics" aria-live="polite"><div className="overview-stat"><span>{caption==='Value'?'Planned value':caption}</span><strong title={lydExact(planned)||''}>{lydShort(planned)}<small> LYD</small></strong><span>{status?<Pill tone={status.tone} icon={status.icon} text={status.text} title={status.title}/>:null}</span></div><div className="overview-stat"><span>Target value</span><strong title={lydExact(target)||''}>{t===null?'—':lydShort(target)}<small> LYD</small></strong><small>{oneSided?'Company & segment allocation':'Branch allocation'}</small></div><div className="overview-stat"><span>{gap!==null&&gap<0n?'Above target':'Remaining to target'}</span><strong title={lydExact(gap===null?null:gap<0n?-gap:gap)||''}>{gap===null?'—':lydShort(gap<0n?-gap:gap)}<small> LYD</small></strong><small>{status?.within?'Within the permitted tolerance':'Value is the binding measure'}</small></div>{units?<div className="overview-stat"><span>Planned volume</span><strong>{units.planned==null?'—':unitsText(units.planned)}<small> units</small></strong><small>{units.reference==null?'Calculated from the plan':`${units.referenceLabel||'Reference'}: ${unitsText(units.reference)}`}</small></div>:null}</div>
  {guidance||aside?<div className="overview-next">{guidance?<div><span className="next-label">NEXT STEP</span><p aria-live="polite">{guidance}</p></div>:null}{aside?<div className="overview-assist">{aside}</div>:null}</div>:null}
 </section>;
}
// Scroll to a row or panel, focus its first input, and flash it briefly.
export function jumpTo(id){
 if(typeof document==='undefined')return;window.dispatchEvent(new CustomEvent('stap-reveal',{detail:{id}}));setTimeout(()=>focusTarget(id),60);
}
function focusTarget(id){
 const el=document.getElementById(id)||document.getElementById('branch-workspace');if(!el)return;
 if(el.tagName==='TR'){const group=el.dataset.group;if(group)document.getElementById('group-'+group)?.dispatchEvent(new CustomEvent('stap-open'));}
 el.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 const focusable=el.querySelector('input,button,select,textarea');(focusable||el).focus({preventScroll:true});
 el.classList.remove('flash');void el.offsetWidth;el.classList.add('flash');
}
// Sticky action bar: one primary action, secondary actions, save state, and the reasons a disabled primary is blocked.
export function ActionBar({primary,secondary=[],reasons=[],saveState=null,note=null}){
 const blocked=primary&&primary.disabled&&reasons.length>0;
 return <div className="action-bar" role="region" aria-label="Actions">
  <div className="action-state">
   {saveState?<span className={'save-state '+saveState} aria-live="polite">{saveState==='saved'?'All changes saved':'Unsaved changes'}</span>:null}
   {note?<span className="action-note">{note}</span>:null}
   {blocked?<div className="reasons" aria-live="polite"><span className="reasons-label">To {primary.label.replace(/…$/,'').replace(/^./,c=>c.toLowerCase())}:</span><ul>{reasons.slice(0,6).map((r,i)=><li key={i}>{r.target?<button type="button" className="reason" onClick={()=>jumpTo(r.target)}>{r.text}</button>:<span className="reason static">{r.text}</span>}</li>)}{reasons.length>6?<li><span className="reason static">+{reasons.length-6} more</span></li>:null}</ul></div>:null}
  </div>
  <div className="action-buttons">
   {secondary.filter(Boolean).map(s=><button key={s.label} type="button" className={s.danger?'danger':''} disabled={s.disabled} onClick={s.onClick} title={s.title||undefined}>{s.label}</button>)}
   {primary?<button type="button" className="primary" disabled={primary.disabled} aria-describedby={blocked?undefined:undefined} onClick={primary.onClick}>{primary.label}</button>:null}
  </div>
 </div>;
}
// "ⓘ How these numbers work": long explanations one click away.
export function InfoPopover({children,label='How these numbers work'}){
 return <details className="info-pop"><summary><span aria-hidden="true">ⓘ</span> {label}</summary><div className="info-body">{children}</div></details>;
}
// A per-user preference kept in this browser (show history, etc.). Falls back to the default.
export function usePref(name,initial=false){
 const key=()=>`stap.ux.${(typeof window!=='undefined'&&window.__stapIdentity)||'anon'}.${name}`;
 const [v,setV]=useState(initial);
 useEffect(()=>{try{const s=localStorage.getItem(key());if(s!==null)setV(s==='1');}catch{}},[]);
 return [v,n=>{setV(n);try{localStorage.setItem(key(),n?'1':'0');}catch{}}];
}
// Enter or Tab moves down the Volume column; Shift+Tab moves up.
export function volumeKeys(e){
 if(e.key!=='Enter'&&e.key!=='Tab')return;
 const scope=e.currentTarget.closest('[data-vol-group]');if(!scope)return;
 const all=[...scope.querySelectorAll('input.vol-input:not([disabled])')],i=all.indexOf(e.currentTarget),next=all[i+(e.shiftKey?-1:1)];
 if(!next){if(e.key==='Enter')e.preventDefault();return;}
 e.preventDefault();next.focus();next.select();
}
export function VolumeInput({id,label,value,onChange,invalid=false}){
 return <input id={id} className={'vol-input'+(invalid?' invalid':'')} aria-label={label} aria-invalid={invalid||undefined} inputMode="numeric" autoComplete="off" value={value} onChange={e=>onChange(e.target.value)} onKeyDown={volumeKeys} onFocus={e=>e.target.select()}/>;
}
// Director vs team by month, as paired bars (Value). Table underneath carries the exact numbers.
export function MonthlyChart({rows,labels}){
 const max=Math.max(1,...rows.flatMap(r=>[r.a??0,r.b??0]));
 return <figure className="month-chart"><div className="month-bars" role="img" aria-label="Monthly value: Director plan compared with the team split">{rows.map((r,i)=><div key={i} className="month"><div className="bars"><span className="bar a" style={{height:(r.a??0)/max*100+'%'}}/><span className="bar b" style={{height:(r.b??0)/max*100+'%'}}/></div><small>{labels[i]}</small></div>)}</div>
  <figcaption><span className="key a"/>Director's branch plan <span className="key b"/>Team split</figcaption></figure>;
}

// Shared confirmation dialog: keyboard focus stays in the modal and returns on close.
export function useConfirm(){
 const {t}=useT();
 const [request,setRequest]=useState(null),resolve=useRef(null),dialog=useRef(null);
 const finish=value=>{dialog.current?.close();resolve.current?.(value);resolve.current=null;setRequest(null);};
 useEffect(()=>{if(request&&!dialog.current?.open)dialog.current?.showModal();},[request]);
 useEffect(()=>()=>{resolve.current?.(false);},[]);
 const ask=options=>new Promise(done=>{resolve.current?.(false);resolve.current=done;setRequest(options);});
 const ui=request?<dialog ref={dialog} className="confirm-dialog" aria-labelledby="confirm-title" onCancel={e=>{e.preventDefault();finish(false);}}><div className="dialog-body"><h2 id="confirm-title">{request.title}</h2><p>{request.message}</p></div><div className="dialog-actions"><button autoFocus onClick={()=>finish(false)}>{t('common.cancel')}</button><button className={request.danger?'danger':'primary'} onClick={()=>finish(true)}>{request.confirmLabel||'Continue'}</button></div></dialog>:null;
 return [ui,ask];
}
export function LoadingSkeleton(){return <div className="skeleton-stack" role="status" aria-label="Loading workspace"><div className="ps-skeleton" style={{height:120}}/><div className="ps-skeleton" style={{height:260}}/></div>;}
export function EmptyState({title='Nothing here yet',children}){return <div className="directory-empty"><h3>{title}</h3>{children}</div>;}
export function useUnsavedChanges(dirty){
 useEffect(()=>{if(!dirty)return;const unload=e=>{e.preventDefault();e.returnValue='';};const leave=e=>e.preventDefault();window.addEventListener('beforeunload',unload);window.addEventListener('stap-before-leave',leave);return()=>{window.removeEventListener('beforeunload',unload);window.removeEventListener('stap-before-leave',leave);};},[dirty]);
}
export function usePageParam(name){
 const read=()=>typeof window==='undefined'?null:new URLSearchParams(window.location.search).get(name);
 const [value,setValue]=useState(read);
 useEffect(()=>{const sync=()=>setValue(read());window.addEventListener('popstate',sync);return()=>window.removeEventListener('popstate',sync);},[name]);
 const update=next=>{const url=new URL(window.location.href);if(next)url.searchParams.set(name,next);else{url.searchParams.delete(name);url.hash='';}window.history.pushState(null,'',url);setValue(next);};
 return [value,update];
}
// A date typed as dd/mm/yyyy (the same in English and Arabic). `value` and `onChange` use YYYY-MM-DD; while the text
// is not a valid date the field is marked invalid and onChange gets null.
export function DateInput({id,value,onChange,disabled,label,required,className='',...rest}){
 const [txt,setTxt]=useState(dmyFromIso(value));
 useEffect(()=>{if(isoFromDmy(txt)!==(value||''))setTxt(dmyFromIso(value));},[value]);
 const bad=txt!==''&&isoFromDmy(txt)===null;
 return <input {...rest} id={id} dir="ltr" className={('date-in '+className).trim()} inputMode="numeric" placeholder="dd/mm/yyyy" aria-label={label??rest['aria-label']} aria-invalid={bad||undefined} required={required}
  disabled={disabled} value={txt} onChange={e=>{setTxt(e.target.value);onChange?.(isoFromDmy(e.target.value));}}/>;
}
// VOLUME_PLAN Part 9 (D-130): "Print as PDF" = the browser's print to PDF of what is on screen (print stylesheet in
// globals.css: A4 landscape, header repeated, no controls, page numbers). `before` lets the page switch to its
// printed form (read-only cells) before the dialog opens; the suggested file name is the document title meanwhile.
export function printPage(name,{before=null,after=null}={}){
 const old=document.title;
 const done=()=>{document.title=old;window.removeEventListener('afterprint',done);after?.();};
 window.addEventListener('afterprint',done);
 before?.();document.title=fileName(name);
 setTimeout(()=>window.print(),60);
}
// The header printed on every report: plan, version, segment(s), owner, status, printed on / by.
export function PrintHead({plan,version,segments,owner,status,user}){
 const {t,date}=useT(),now=new Date();
 return <div className="print-only print-head"><div>{isDemo()?<div className="print-demo">{t('demo.watermark')}</div>:null}<h1>{plan}</h1><div>{t('print.version',{v:version})}{segments?` · ${segments}`:''}{owner?` · ${owner}`:''}</div></div>
  <div className="print-meta"><div>{status}</div><div>{t('print.printed',{date:date(now.toISOString()),time:now.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),user:user||''})}</div></div></div>;
}
