'use client';
// Shared pieces of the Admin's three uploads (D-157): the "Download the template" button (the file as it is; in the
// demo the made-up demo version) and a problem list (sheet · row · the README rule's text).
import {useState} from 'react';
import {useT} from './i18n.js';
import {request,apiUrl,errorOf,fileName,isDemo} from './net.js';

const NAMES={structure:'STAP_Template_Structure.xlsx',sales:'STAP_Template_Sales_History.xlsx',prognosis:'STAP_Template_Prognosis.xlsx'};
export function TemplateButton({kind}){
 const {t}=useT(),[busy,setBusy]=useState(false),[err,setErr]=useState('');
 const go=async()=>{setBusy(true);setErr('');try{
  const res=await request(apiUrl('data/templates/'+kind),{headers:{'x-stap-role':'Admin'}});if(!res.ok)throw Error((await errorOf(res)).message);
  const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download=isDemo()?fileName(NAMES[kind]):NAMES[kind];a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
 }catch(e){setErr(e.message);}finally{setBusy(false);}};
 return <><button type="button" className="ghost" disabled={busy} onClick={go}>{t('up.template')}</button>{err?<span className="notice error" role="alert">{err}</span>:null}</>;
}
export function ProblemList({problems,level,title}){
 const {t}=useT();const list=(problems||[]).filter(p=>p.level===level);if(!list.length)return null;
 return <div className={'notice '+(level==='error'?'error':'warn')} role={level==='error'?'alert':'status'}><strong>{title}</strong>
  <ul>{list.map((p,i)=><li key={i}>{p.sheet?<span className="sub">{p.sheet}{p.row?' · '+t('su.row',{n:p.row}):''} · </span>:null}{t('pt.problem.'+p.code,{key:p.key??'',name:p.name??p.key??'',to:p.reportsTo??p.leader??p.team??p.to??''})}</li>)}</ul></div>;
}
