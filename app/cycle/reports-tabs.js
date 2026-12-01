'use client';
// Phase E screens: dashboard (§24), monthly targets by level (§21), audit trail (§22), and a salesperson's own
// targets (§23). Real data only: every series comes from the server's employee-level rows.
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,Num,useAction,py} from './common.js';

function Bars({title,rows,field='plan',label=r=>r.key}){
 const {num}=useT(),max=Math.max(1,...rows.map(r=>Number(r[field])||0));
 return <section className="panel chart"><div className="panel-head"><h3>{title}</h3></div><div className="panel-body">
  {rows.map(r=><div key={r.key} className="bar-row"><span className="bar-label">{label(r)}</span><span className="bar"><span style={{width:`${(Number(r[field])||0)/max*100}%`}}/></span><span className="num">{r[field]===null?'—':num(r[field],0)}</span></div>)}
 </div></section>;
}
// The series a company/channel chart shows: the most advanced figure that has data (plan → forecast → closed → actual).
const SERIES=[['plan','kpi.plan',0],['forecast','kpi.forecast',0],['closed','kpi.closed',-1],['actual2025','kpi.actual2025',-2]];
const seriesOf=rows=>SERIES.find(([f])=>rows.some(r=>r[f]!==null&&r[f]!==undefined))||SERIES[0];
export function DashboardTab({api,data,session,onOpen,onChange}){
 const {t,num,pct,company,date}=useT(),act=useAction(),c=data.cycle,[d,setD]=useState(null);
 useEffect(()=>{act.run(async()=>setD(await api(`cycles/${c.id}/dashboard`)));},[data]);
 if(!d)return <Notice error={act.error}/>;
 const y=d.cycle.planningYear,k=d.kpis,cy=c.config,why=d.why||{},admin=session?.role==='Admin';
 const runForecast=()=>act.run(async()=>{await api(`cycles/${c.id}/forecasts/run`,{method:'POST',data:{reason:t('guide.forecastReason')}});onChange?.();},t('guide.forecastDone'));
 // What fills an empty figure: a reason, and for the Admin the button that does it.
 const fix=r=>!admin?null:r==='NO_FORECAST_RUN'&&['ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION'].includes(c.status)?<button type="button" className="ghost small" disabled={act.busy} onClick={runForecast}>{t('guide.runForecast')}</button>
  :r==='NO_REFERENCE'?<button type="button" className="ghost small" onClick={()=>onOpen?.('matrix')}>{t('guide.open')}: {t('tab.matrix')}</button>:null;
 const card=(label,v,kind='value',field)=><div className="kpi" key={label}><span>{label}</span><strong>{kind==='pct'?pct(v):kind==='int'?v:<Num v={v} cycle={cy}/>}</strong>
  {(v===null||v===undefined)&&why[field]?<small className="why">{t('why.'+why[field])} {fix(why[field])}</small>:null}</div>;
 const [cf,cl,co]=seriesOf([...d.charts.byCompany,...d.charts.byChannel]),seriesTitle=key=>`${t(key)} · ${t(cl,{y:py(t,c.period,y+co)})}`;
 const src=d.source;
 return <div className="stack">
  <Notice error={act.error} message={act.message}/>
  {src?<p className="sub source-note">{src.history==='SALES_HISTORY'?t('dash.sourceHistory',{date:date(src.effectiveCutoff),y,y1:y-1}):t('dash.sourceRun',{date:date(src.run.createdAt),cutoff:date(src.effectiveCutoff)})}{src.provisional?` (${t('dash.provisional')})`:''}</p>:null}
  <div className="kpis">{[card(t('kpi.reference'),k.reference,'value','reference'),card(t('kpi.actual2024',{y:py(t,c.period,y-3)}),k.actual2024,'value','actual2024'),card(t('kpi.actual2025',{y:py(t,c.period,y-2)}),k.actual2025,'value','actual2025'),card(t('kpi.ytd',{y:py(t,c.period,y-1)}),k.ytd,'value','ytd'),card(t('kpi.closed',{y:py(t,c.period,y-1)}),k.closed,'value','closed'),
   card(t('kpi.forecast',{y:py(t,c.period,y)}),k.forecast,'value','forecast'),card(t('kpi.plan',{y:py(t,c.period,y)}),k.plan,'value','plan'),card(t('kpi.growth'),k.plannedGrowthPct,'pct','plannedGrowthPct'),card(t('kpi.variance'),k.forecastVariancePct,'pct','forecastVariancePct'),card(t('kpi.completion'),k.allocationCompletionPct,'pct','allocationCompletionPct'),
   card(t('kpi.headcount'),k.headcount,'int'),card(t('kpi.hires'),k.plannedHires,'int'),card(t('kpi.capacity'),k.effectiveCapacity===null?null:num(k.effectiveCapacity,2),'int'),card(t('kpi.approvals'),`${k.approvalProgress.approved} / ${k.approvalProgress.total}`,'int')]}</div>
  <div className="charts">
   <section className="panel chart"><div className="panel-head"><h3>{t('chart.history')}</h3></div><div className="panel-body">{[['kpi.actual2024',k.actual2024,y-3,'actual2024'],['kpi.actual2025',k.actual2025,y-2,'actual2025'],['kpi.closed',k.closed,y-1,'closed'],['kpi.forecast',k.forecast,y,'forecast'],['kpi.plan',k.plan,y,'plan']].map(([key,v,yy,f])=>{const max=Math.max(1,...[k.actual2024,k.actual2025,k.closed,k.forecast,k.plan].map(x=>Number(x)||0));return <div key={key} className="bar-row" title={v===null&&why[f]?t('why.'+why[f]):undefined}><span className="bar-label">{t(key,{y:py(t,c.period,yy)})}</span><span className="bar"><span style={{width:`${(Number(v)||0)/max*100}%`}}/></span><span className="num">{v===null?t('common.na'):num(v,0)}</span></div>;})}</div></section>
   <Bars title={seriesTitle('chart.byCompany')} rows={d.charts.byCompany} field={cf} label={r=>company(r.key)}/>
   <Bars title={seriesTitle('chart.byChannel')} rows={d.charts.byChannel} field={cf}/>
   {d.charts.byCategory.some(r=>r.forecast!==null)?<Bars title={t('chart.byCategory')} rows={d.charts.byCategory} field="forecast" label={r=>r.key==='—'?'—':t('cat.'+r.key)}/>
    :<section className="panel chart"><div className="panel-head"><h3>{t('chart.byCategory')}</h3></div><div className="panel-body"><p className="sub">{t('why.'+(why.forecast||'NO_FORECAST_RUN'))} {fix(why.forecast)}</p></div></section>}
   <Bars title={t('chart.byGrade')} rows={d.charts.byGrade} field="count" label={r=>r.key==='—'?'—':t('grade.'+r.key)}/>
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
 const {t,date,role:roleName}=useT(),act=useAction(),c=data.cycle,[f,setF]=useState({action:'',from:'',to:'',version:''}),[r,setR]=useState(null);
 const load=()=>act.run(async()=>{const q=new URLSearchParams(Object.entries(f).filter(([,v])=>v));setR(await api(`cycles/${c.id}/audit?${q}`));});
 useEffect(()=>{load();},[c.id]);
 return <section className="panel"><div className="panel-head"><h2>{t('tab.audit')}</h2></div><div className="panel-body stack"><Notice error={act.error}/>
  <form className="inline-form" onSubmit={e=>{e.preventDefault();load();}}>
   <select aria-label={t('audit.action')} value={f.action} onChange={e=>setF({...f,action:e.target.value})}><option value="">{t('audit.action')}: {t('common.all')}</option>{(r?.actions||[]).map(a=><option key={a}>{a}</option>)}</select>
   <label>{t('audit.from')} <input type="date" value={f.from} onChange={e=>setF({...f,from:e.target.value})}/></label><label>{t('audit.to')} <input type="date" value={f.to} onChange={e=>setF({...f,to:e.target.value})}/></label>
   <input aria-label={t('audit.version')} placeholder={t('audit.version')} inputMode="numeric" value={f.version} onChange={e=>setF({...f,version:e.target.value})}/>
   <button>{t('audit.filter')}</button></form>
  {r?<div className="table-wrap"><table><thead><tr><th>{t('rev.when')}</th><th>{t('rev.by')}</th><th>{t('audit.action')}</th><th>{t('audit.entity')}</th><th>v</th><th>{t('common.comment')}</th><th>{t('audit.before')} / {t('audit.after')}</th></tr></thead>
   <tbody>{r.rows.map(x=><tr key={x.id}><td>{date(x.created_at)}</td><td>{x.actor_name} ({roleName(x.acting_role)})</td><td><code>{x.action}</code></td><td>{x.entity_type}</td><td>{x.plan_version??''}</td><td>{x.comment||''}</td>
    <td><details><summary>JSON</summary><pre className="json">{JSON.stringify({before:x.before,after:x.after},null,1)}</pre></details></td></tr>)}</tbody></table></div>:null}
 </div></section>;
}
export function MineTab({api,data}){
 const {t}=useT(),act=useAction(),c=data.cycle,[r,setR]=useState(null);
 useEffect(()=>{act.run(async()=>setR(await api(`cycles/${c.id}/mine`)));},[c.id]);
 if(!r)return <Notice error={act.error}/>;
 if(!r.rows.length)return <p>{t('mine.none')}</p>;
 return <div className="stack">{r.rows.map((x,i)=><section key={i} className="panel"><div className="panel-head"><h2>{x.name} · {t('company.'+x.company)} {x.channel}</h2></div><div className="panel-body stack">
  <div className="kpis"><div className="kpi"><span>{t('kpi.actual2025',{y:py(t,c.period,r.year-2)})}</span><strong><Num v={x.history.actual2025} cycle={c.config}/></strong></div>
   <div className="kpi"><span>{t('kpi.closed',{y:py(t,c.period,r.year-1)})}</span><strong><Num v={x.history.closed} cycle={c.config}/></strong></div>
   {x.forecast!==undefined?<div className="kpi"><span>{t('kpi.forecast',{y:py(t,c.period,r.year)})}</span><strong><Num v={x.forecast} cycle={c.config}/></strong></div>:null}
   <div className="kpi"><span>{t('mine.annual')}</span><strong>{x.annual?<Num v={x.annual.value} cycle={c.config}/>:t('monthly.notFinal')}</strong></div></div>
  {x.months.length?<div className="table-wrap"><table><thead><tr>{x.months.map(m=><th key={m.month}>{t('month.'+m.month)}</th>)}</tr></thead><tbody><tr>{x.months.map(m=><td key={m.month}><Num v={m.value} cycle={c.config}/></td>)}</tr></tbody></table></div>:null}
 </div></section>)}</div>;
}
