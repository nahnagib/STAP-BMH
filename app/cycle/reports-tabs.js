'use client';
// Phase E screens: dashboard (§24), monthly targets by level (§21), audit trail (§22), and a salesperson's own
// targets (§23). Real data only: every series comes from the server's employee-level rows.
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,Num,useAction} from './common.js';

function Bars({title,rows,field='plan',label=r=>r.key}){
 const {num}=useT(),max=Math.max(1,...rows.map(r=>Number(r[field])||0));
 return <section className="panel chart"><div className="panel-head"><h3>{title}</h3></div><div className="panel-body">
  {rows.map(r=><div key={r.key} className="bar-row"><span className="bar-label">{label(r)}</span><span className="bar"><span style={{width:`${(Number(r[field])||0)/max*100}%`}}/></span><span className="num">{r[field]===null?'—':num(r[field],0)}</span></div>)}
 </div></section>;
}
export function DashboardTab({api,data}){
 const {t,num,pct,company}=useT(),act=useAction(),c=data.cycle,[d,setD]=useState(null);
 useEffect(()=>{act.run(async()=>setD(await api(`cycles/${c.id}/dashboard`)));},[c.id,c.version]);
 if(!d)return <Notice error={act.error}/>;
 const y=d.cycle.planningYear,k=d.kpis,cy=c.config;
 const card=(label,v,kind='value')=><div className="kpi" key={label}><span>{label}</span><strong>{kind==='pct'?pct(v):kind==='int'?v:<Num v={v} cycle={cy}/>}</strong></div>;
 return <div className="stack">
  <div className="kpis">{[card(t('kpi.reference'),k.reference),card(t('kpi.actual2024',{y:y-3}),k.actual2024),card(t('kpi.actual2025',{y:y-2}),k.actual2025),card(t('kpi.ytd',{y:y-1}),k.ytd),card(t('kpi.closed',{y:y-1}),k.closed),
   card(t('kpi.forecast',{y}),k.forecast),card(t('kpi.plan',{y}),k.plan),card(t('kpi.growth'),k.plannedGrowthPct,'pct'),card(t('kpi.variance'),k.forecastVariancePct,'pct'),card(t('kpi.completion'),k.allocationCompletionPct,'pct'),
   card(t('kpi.headcount'),k.headcount,'int'),card(t('kpi.hires'),k.plannedHires,'int'),card(t('kpi.capacity'),k.effectiveCapacity===null?null:num(k.effectiveCapacity,2),'int'),card(t('kpi.approvals'),`${k.approvalProgress.approved} / ${k.approvalProgress.total}`,'int')]}</div>
  <div className="charts">
   <section className="panel chart"><div className="panel-head"><h3>{t('chart.history')}</h3></div><div className="panel-body">{[['kpi.actual2025',k.actual2025,y-2],['kpi.closed',k.closed,y-1],['kpi.forecast',k.forecast,y],['kpi.plan',k.plan,y]].map(([key,v,yy])=>{const max=Math.max(1,...[k.actual2025,k.closed,k.forecast,k.plan].map(x=>Number(x)||0));return <div key={key} className="bar-row"><span className="bar-label">{t(key,{y:yy})}</span><span className="bar"><span style={{width:`${(Number(v)||0)/max*100}%`}}/></span><span className="num">{v===null?t('common.na'):num(v,0)}</span></div>;})}</div></section>
   <Bars title={t('chart.byCompany')} rows={d.charts.byCompany} label={r=>company(r.key)}/>
   <Bars title={t('chart.byChannel')} rows={d.charts.byChannel}/>
   <Bars title={t('chart.byCategory')} rows={d.charts.byCategory} field="forecast" label={r=>r.key==='—'?'—':t('cat.'+r.key)}/>
   <Bars title={t('chart.byGrade')} rows={d.charts.byGrade} field="count"/>
   {d.charts.monthly?<Bars title={t('chart.monthly')} rows={d.charts.monthly.map((v,i)=>({key:String(i+1),plan:v}))} label={r=>t('month.'+r.key)}/>:null}
   {d.charts.recruitment.length?<section className="panel chart"><div className="panel-head"><h3>{t('chart.recruitment')}</h3></div><div className="panel-body"><ul className="team-list">{d.charts.recruitment.sort((a,b)=>a.joining.localeCompare(b.joining)).map((r,i)=><li key={i}>{r.joining} · {r.title} · {r.grade}</li>)}</ul></div></section>:null}
  </div>
 </div>;
}
export function MonthlyTab({api,data,session}){
 const {t}=useT(),act=useAction(),c=data.cycle,[level,setLevel]=useState(session.role==='Salesperson'?'employee':'team'),[r,setR]=useState(null);
 useEffect(()=>{act.run(async()=>setR(await api(`cycles/${c.id}/monthly?level=${level}`)));},[c.id,level]);
 if(!r)return <Notice error={act.error}/>;
 if(!r.finalized)return <p className="sub">{t('monthly.notFinal')}</p>;
 const exportXlsx=()=>act.run(async()=>{const res=await fetch(`/api/cycles/${c.id}/monthly/export?level=${level}`,{headers:{'x-stap-role':session.role}});if(!res.ok)throw Error((await res.json()).error);const url=URL.createObjectURL(await res.blob());const a=document.createElement('a');a.href=url;a.download='STAP-monthly-targets.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
 return <section className="panel"><div className="panel-head"><h2>{t('tab.monthly')}</h2><div className="toolbar">
  {session.role!=='Salesperson'?<label>{t('monthly.level')} <select value={level} onChange={e=>setLevel(e.target.value)}>{['employee','team','manager','director','company','channel','group'].map(l=><option key={l} value={l}>{t('level.'+l)}</option>)}</select></label>:null}
  <button className="ghost" onClick={exportXlsx}>{t('monthly.export')}</button></div></div>
  <div className="panel-body"><Notice error={act.error}/><div className="table-wrap sticky"><table className="six-col monthly"><thead><tr><th className="name-col">{t('col.name')}</th><th>{t('monthly.annual')}</th>{Array.from({length:12},(_,i)=><th key={i}>{t('month.'+(i+1))}</th>)}</tr></thead>
   <tbody>{r.rows.map(x=><tr key={x.key}><th scope="row" className="name-col">{level==='company'?t('company.'+x.name):x.name}<small className="sub"> · {x.members} {t('monthly.members')}</small></th><td><Num v={x.annual.value} cycle={c.config}/></td>{x.months.map((m,i)=><td key={i}><Num v={m.value} cycle={c.config}/></td>)}</tr>)}</tbody>
   <tfoot><tr><th className="name-col">{t('matrix.total')}</th><td><Num v={r.total} cycle={c.config}/></td><td colSpan={12}/></tr></tfoot></table></div></div></section>;
}
export function AuditTab({api,data}){
 const {t,date}=useT(),act=useAction(),c=data.cycle,[f,setF]=useState({action:'',from:'',to:'',version:''}),[r,setR]=useState(null);
 const load=()=>act.run(async()=>{const q=new URLSearchParams(Object.entries(f).filter(([,v])=>v));setR(await api(`cycles/${c.id}/audit?${q}`));});
 useEffect(()=>{load();},[c.id]);
 return <section className="panel"><div className="panel-head"><h2>{t('tab.audit')}</h2></div><div className="panel-body stack"><Notice error={act.error}/>
  <form className="inline-form" onSubmit={e=>{e.preventDefault();load();}}>
   <select aria-label={t('audit.action')} value={f.action} onChange={e=>setF({...f,action:e.target.value})}><option value="">{t('audit.action')}: {t('common.all')}</option>{(r?.actions||[]).map(a=><option key={a}>{a}</option>)}</select>
   <label>{t('audit.from')} <input type="date" value={f.from} onChange={e=>setF({...f,from:e.target.value})}/></label><label>{t('audit.to')} <input type="date" value={f.to} onChange={e=>setF({...f,to:e.target.value})}/></label>
   <input aria-label={t('audit.version')} placeholder={t('audit.version')} inputMode="numeric" value={f.version} onChange={e=>setF({...f,version:e.target.value})}/>
   <button>{t('audit.filter')}</button></form>
  {r?<div className="table-wrap"><table><thead><tr><th>{t('rev.when')}</th><th>{t('rev.by')}</th><th>{t('audit.action')}</th><th>{t('audit.entity')}</th><th>v</th><th>{t('common.comment')}</th><th>{t('audit.before')} / {t('audit.after')}</th></tr></thead>
   <tbody>{r.rows.map(x=><tr key={x.id}><td>{date(x.created_at)}</td><td>{x.actor_name} ({x.acting_role})</td><td><code>{x.action}</code></td><td>{x.entity_type}</td><td>{x.plan_version??''}</td><td>{x.comment||''}</td>
    <td><details><summary>JSON</summary><pre className="json">{JSON.stringify({before:x.before,after:x.after},null,1)}</pre></details></td></tr>)}</tbody></table></div>:null}
 </div></section>;
}
export function MineTab({api,data}){
 const {t}=useT(),act=useAction(),c=data.cycle,[r,setR]=useState(null);
 useEffect(()=>{act.run(async()=>setR(await api(`cycles/${c.id}/mine`)));},[c.id]);
 if(!r)return <Notice error={act.error}/>;
 if(!r.rows.length)return <p>{t('mine.none')}</p>;
 return <div className="stack">{r.rows.map((x,i)=><section key={i} className="panel"><div className="panel-head"><h2>{x.name} · {t('company.'+x.company)} {x.channel}</h2></div><div className="panel-body stack">
  <div className="kpis"><div className="kpi"><span>{t('kpi.actual2025',{y:r.year-2})}</span><strong><Num v={x.history.actual2025} cycle={c.config}/></strong></div>
   <div className="kpi"><span>{t('kpi.closed',{y:r.year-1})}</span><strong><Num v={x.history.closed} cycle={c.config}/></strong></div>
   {x.forecast!==undefined?<div className="kpi"><span>{t('kpi.forecast',{y:r.year})}</span><strong><Num v={x.forecast} cycle={c.config}/></strong></div>:null}
   <div className="kpi"><span>{t('mine.annual')}</span><strong>{x.annual?<Num v={x.annual.value} cycle={c.config}/>:t('monthly.notFinal')}</strong></div></div>
  {x.months.length?<div className="table-wrap"><table><thead><tr>{x.months.map(m=><th key={m.month}>{t('month.'+m.month)}</th>)}</tr></thead><tbody><tr>{x.months.map(m=><td key={m.month}><Num v={m.value} cycle={c.config}/></td>)}</tr></tbody></table></div>:null}
 </div></section>)}</div>;
}
