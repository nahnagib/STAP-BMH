'use client';
// Small shared pieces of the planning-cycle screens. Every visible string comes from the translation files.
import {useState} from 'react';
import {useT} from '../i18n.js';

const TONES={APPROVED:'good',FULLY_ALLOCATED:'good',FINALIZED:'good',LOCKED:'good',READY_FOR_SUBMISSION:'info',SUBMITTED:'info',UNDER_REVIEW:'info',PENDING:'info',
 RETURNED_FOR_REVISION:'bad',RETURNED:'bad',OVER_ALLOCATED:'bad',INVALIDATED:'warn',UNDER_ALLOCATED:'warn',NOT_STARTED:'muted',IN_PROGRESS:'warn',NO_TARGET:'muted',SUPERSEDED:'muted'};
export function Chip({kind,value}){
 const {t}=useT();if(!value)return null;
 return <span className={'chip chip-'+(TONES[value]||'muted')}>{t(`${kind}.${value}`)}</span>;
}
export function Flags({list=[]}){
 const {t}=useT();if(!list?.length)return null;
 return <span className="flags">{list.map(f=><span key={f} className="flag" title={f}>{t('flag.'+f)!=='flag.'+f?t('flag.'+f):f}</span>)}</span>;
}
export function Notice({error,message}){
 return <>{error?<div className="notice error" role="alert">{error}</div>:null}{message?<div className="notice" role="status">{message}</div>:null}</>;
}
// Runs an async action with busy/error/message state; errors with details (e.g. failed checks) are kept.
export function useAction(){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[details,setDetails]=useState(null);
 const run=async(fn,ok)=>{setBusy(true);setError('');setMessage('');setDetails(null);try{const r=await fn();if(ok)setMessage(ok);return r;}catch(e){setError(e.message);setDetails(e.details||null);return null;}finally{setBusy(false);}};
 return {busy,error,message,details,run,setError,setMessage};
}
// A decimal string from the server shown as money, volume or ASP. N/A for null.
export function Num({v,kind='value',cycle}){
 const {num,t}=useT();
 if(v===null||v===undefined)return <span className="na" title={t('common.na')}>{t('common.na')}</span>;
 const dp=kind==='volume'?(cycle?.volumeDecimals??2):kind==='pct'?1:(cycle?.moneyDecimals??2);
 return <span className="num">{num(v,dp)}{kind==='pct'?'%':''}</span>;
}
export const download=(name,rows)=>{
 const csv=rows.map(r=>r.map(x=>{const s=x===null||x===undefined?'':String(x);return /[",\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;}).join(',')).join('\n');
 const url=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
// A button that asks for confirmation inline (no browser dialog) before it runs `onConfirm`.
export function ConfirmButton({label,confirm,onConfirm,disabled,className='primary',confirmLabel}){
 const {t}=useT(),[asking,setAsking]=useState(false);
 if(!asking)return <button type="button" className={className} disabled={disabled} onClick={()=>setAsking(true)}>{label}</button>;
 return <span className="confirm-inline" role="group" aria-label={label}><span className="confirm-text">{confirm}</span>
  <button type="button" className={className} disabled={disabled} onClick={async()=>{setAsking(false);await onConfirm();}}>{confirmLabel||t('common.confirm')}</button>
  <button type="button" className="ghost" onClick={()=>setAsking(false)}>{t('common.cancel')}</button></span>;
}

// The plan period in labels (D-82): '' for the full year, H1 / H2 / Q1…Q4, else "Jan–Jun". py() puts it before a year:
// "Actual H1 2026".
export function periodTag(t,p){
 if(!p||(p.from===1&&p.to===12))return '';
 const named={'1-6':'H1','7-12':'H2','1-3':'Q1','4-6':'Q2','7-9':'Q3','10-12':'Q4'}[`${p.from}-${p.to}`];
 return named?t('period.'+named):p.from===p.to?t('month.'+p.from):`${t('month.'+p.from)}–${t('month.'+p.to)}`;
}
export const py=(t,p,y)=>[periodTag(t,p),y].filter(x=>x!==''&&x!==null&&x!==undefined).join(' ');
export const periodRange=(t,p)=>p?(p.from===1&&p.to===12?t('period.full'):`${t('month.'+p.from)}–${t('month.'+p.to)}`)+` ${p.year??''}`.trimEnd():'';

// D-158: which prognosis a "Prognosis {y}" figure is — "calculated" or "uploaded 5 Dec" (the plan setting)
export function ProgTag({src}){
 const {t,date}=useT();if(!src)return null;
 return <small className={'prog-tag prog-'+String(src.kind).toLowerCase()} title={t('pg.tag.title')}>{src.kind==='UPLOADED'?t('pg.tag.uploaded',{date:src.at?date(src.at):''}):t('pg.tag.calculated')}</small>;
}
