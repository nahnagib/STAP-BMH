'use client';
// Activity log (Admin): every plan action, decision, notification and setup change. Append-only.
import {request,errorOf,apiUrl,fileName} from './net.js';
import {useEffect,useState,useCallback} from 'react';
import {unitsText} from '../lib/format.mjs';
import {Money,DateInput} from './ux.js';
import {roleLabel} from '../lib/i18n/messages.mjs';
const when=v=>v?new Date(v).toLocaleString('en-GB',{timeZone:'Africa/Tripoli',dateStyle:'medium',timeStyle:'short'}):'—';
export default function ActivityPage({api,role}){
 const [f,setF]=useState({year:'',plan:'',user:'',action:'',from:'',to:'',q:''}),[data,setData]=useState(null),[error,setError]=useState('');
 const params=()=>new URLSearchParams(Object.entries(f).filter(([,v])=>v));
 const load=useCallback(async()=>{try{setError('');setData(await api('activity?'+params()));}catch(e){setError(e.message);}},[api,f]);
 useEffect(()=>{const t=setTimeout(load,250);return ()=>clearTimeout(t);},[load]);
 async function exportXlsx(){try{const res=await request(apiUrl('activity/export?'+params()),{headers:{'x-stap-role':role}});if(!res.ok)throw Error((await errorOf(res)).message);const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download=fileName('STAP-activity-log.xlsx');a.click();URL.revokeObjectURL(url);}catch(e){setError(e.message);}}
 const set=k=>e=>setF(x=>({...x,[k]:e.target.value}));
 return <><div className="pagehead"><div><h1>Activity log</h1><p className="sub">Every plan action, decision, notification and setup change, recorded automatically. Nobody can edit or delete an entry.</p></div><button onClick={exportXlsx}>Export to Excel</button></div>
  {error?<div className="notice error" role="alert">{error}</div>:null}
  <section className="panel"><div className="panel-body filter-grid">
   <div className="field"><label htmlFor="al-q">Search</label><input id="al-q" placeholder="Name, plan, comment…" value={f.q} onChange={set('q')}/></div>
   <div className="field"><label htmlFor="al-year">Planning year</label><select id="al-year" value={f.year} onChange={set('year')}><option value="">All</option>{data?.years.map(y=><option key={y}>{y}</option>)}</select></div>
   <div className="field"><label htmlFor="al-plan">Plan</label><select id="al-plan" value={f.plan} onChange={set('plan')}><option value="">All</option>{data?.plans.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
   <div className="field"><label htmlFor="al-user">User</label><select id="al-user" value={f.user} onChange={set('user')}><option value="">All</option>{data?.users.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
   <div className="field"><label htmlFor="al-action">Action</label><select id="al-action" value={f.action} onChange={set('action')}><option value="">All</option>{data?Object.entries(data.actions).map(([k,v])=><option key={k} value={k}>{v}</option>):null}</select></div>
   <div className="field"><label htmlFor="al-from">From</label><DateInput id="al-from" value={f.from} onChange={v=>set('from')({target:{value:v??''}})}/></div>
   <div className="field"><label htmlFor="al-to">To</label><DateInput id="al-to" value={f.to} onChange={v=>set('to')({target:{value:v??''}})}/></div>
   <div className="field"><label>&nbsp;</label><button onClick={()=>setF({year:'',plan:'',user:'',action:'',from:'',to:'',q:''})}>Clear filters</button></div>
  </div></section>
  <section className="panel"><div className="panel-head"><h2>Entries</h2><span className="scope">{data?`${data.rows.length.toLocaleString('en')}${data.rows.length===2000?'+ (showing the latest 2,000)':''} entries`:'Loading…'}</span></div><div className="table-wrap"><table className="grid log-table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Plan</th><th>From → to</th><th>Comment</th><th className="num">Plan value (LYD)</th><th className="num">Units</th></tr></thead><tbody>
   {(data?.rows||[]).map(r=><tr key={r.id}><td className="nowrap">{when(r.created_at)}</td><td>{r.actor_name}<small className="cell-note">{roleLabel('en',r.actor_role)}</small></td><td>{data.actions[r.action]||r.action}</td><td>{r.plan_name||'—'}</td><td>{r.from_stage||'—'}<small className="cell-note">→ {[r.to_stage,r.recipient_name].filter(Boolean).join(' · ')||'—'}</small></td><td className="wrap">{r.comment||'—'}</td><td className="num"><Money v={r.plan_value}/></td><td className="num">{r.plan_volume===null?'—':unitsText(r.plan_volume)}</td></tr>)}
   {data&&!data.rows.length?<tr><td colSpan={8} className="empty">No entries match these filters.</td></tr>:null}
  </tbody></table></div></section></>;
}
