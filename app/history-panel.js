'use client';
// Admin: sales history template and import (preview → commit, errors per row).
import {request,errorOf,apiUrl,fileName} from './net.js';
import {useState} from 'react';
import {useT} from './i18n.js';
export default function HistoryPanel({api,role}){
 const {t}=useT();
 const [file,setFile]=useState(null),[p,setP]=useState(null),[done,setDone]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[show,setShow]=useState('error');
 async function run(fn){setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function download(){await run(async()=>{const res=await request(apiUrl('history/template'),{headers:{'x-stap-role':role}});if(!res.ok)throw Error((await errorOf(res)).message);const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download=fileName('STAP-Sales-History-Template.xlsx');a.click();URL.revokeObjectURL(url);});}
 const issues=p?.issues||[];
 return <>
  <section className="panel"><div className="panel-head"><h2>{t('setup.tab.history')}</h2><div className="actions"><button onClick={download} disabled={busy}>Download template</button></div></div><div className="panel-body">
   <p className="sub">Monthly actuals per salesperson, per team (sales not tied to a person) and, for months before people-level data, per company and segment. They power actual vs target, the rank prognosis and the forecast. ASP is calculated, never typed. Re-importing a month replaces it for the same keys.</p>
   <div className="actions"><input aria-label="Sales history workbook" type="file" accept=".xlsx" onChange={e=>{setFile(e.target.files[0]);setP(null);setDone(null);}}/><button className="primary" disabled={busy||!file} onClick={()=>run(async()=>{const f=new FormData();f.append('file',file);setP(await api('imports/history/preview',{method:'POST',raw:f}));})}>Preview</button></div>
   {error?<div className="notice error" role="alert">{error}</div>:null}
   {done?<div className="notice success" role="status">Imported: {done.counts.salesperson} salesperson rows, {done.counts.team} team rows, {done.counts.segment} segment rows ({done.counts.months?.[0]} to {done.counts.months?.at(-1)}).</div>:null}
  </div></section>
  {p?<section className="panel"><div className="panel-head"><h2>{t('setup.h.preview')}</h2><div className="actions">{p.canCommit?<button className="primary" disabled={busy} onClick={()=>run(async()=>{setDone(await api('imports/'+p.id+'/commit',{method:'POST',data:{}}));setP(null);setFile(null);})}>Commit</button>:<span className="badge red">Fix the errors and preview again</span>}</div></div>
   <div className="panel-body"><p>{p.counts.salesperson??0} salesperson rows · {p.counts.team??0} team rows · {p.counts.segment??0} segment rows{p.counts.months?.length?` · ${p.counts.months[0]} to ${p.counts.months.at(-1)}`:''}</p>
    <div className="tabs">{['error','warning'].map(s=><button key={s} className={show===s?'active':''} onClick={()=>setShow(s)}>{s==='error'?'Errors':'Warnings'} ({issues.filter(i=>i.severity===s).length})</button>)}</div></div>
   <div className="table-wrap"><table><thead><tr><th>Sheet</th><th>Row</th><th>Field</th><th>Message</th></tr></thead><tbody>
    {issues.filter(i=>i.severity===show).map((i,k)=><tr key={k}><td>{i.sheet}</td><td>{i.row??''}</td><td>{i.field??''}</td><td className="wrap">{i.message}</td></tr>)}
    {!issues.some(i=>i.severity===show)?<tr><td colSpan={4} className="empty">None.</td></tr>:null}</tbody></table></div></section>:null}
 </>;
}
