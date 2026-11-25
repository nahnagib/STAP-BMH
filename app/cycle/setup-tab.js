'use client';
// Admin: create the cycle, begin setup (copy the organisation), configuration, provisional data and launch (§14).
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,useAction} from './common.js';

export function CreateCycle({api,onDone}){
 const {t}=useT(),act=useAction();
 const [f,setF]=useState({planningYear:new Date().getFullYear()+1,historicalCutoffDate:`${new Date().getFullYear()}-12-11`});
 const submit=e=>{e.preventDefault();act.run(async()=>{await api('cycles',{method:'POST',data:{planningYear:Number(f.planningYear),historicalCutoffDate:f.historicalCutoffDate}});onDone();});};
 return <section className="panel"><div className="panel-head"><h2>{t('cycle.create')}</h2></div><form className="panel-body form-grid" onSubmit={submit}>
  <Notice error={act.error}/><p>{t('cycle.none')}</p>
  <div className="field"><label htmlFor="cy-year">{t('cycle.year')}</label><input id="cy-year" type="number" value={f.planningYear} onChange={e=>setF({...f,planningYear:e.target.value})}/></div>
  <div className="field"><label htmlFor="cy-cut">{t('cycle.cutoff')}</label><input id="cy-cut" type="date" value={f.historicalCutoffDate} onChange={e=>setF({...f,historicalCutoffDate:e.target.value})}/></div>
  <button className="primary" disabled={act.busy}>{t('cycle.create')}</button></form></section>;
}
function Config({api,data,onChange}){
 const {t}=useT(),act=useAction(),c=data.cycle,editable=['DRAFT','ADMIN_SETUP'].includes(c.status);
 const [f,setF]=useState({lookbackDays:c.config.lookbackDays,probationMonths:c.config.probationMonths,effectiveMonthsPolicy:c.config.effectiveMonthsPolicy,varianceJustificationPct:c.config.varianceJustificationPct,...c.config.gradeWeights});
 const save=()=>act.run(async()=>{await api(`cycles/${c.id}/config`,{method:'POST',data:{version:c.version,config:{lookbackDays:Number(f.lookbackDays),probationMonths:Number(f.probationMonths),effectiveMonthsPolicy:f.effectiveMonthsPolicy,varianceJustificationPct:f.varianceJustificationPct,gradeWeights:{Junior:f.Junior,Mid:f.Mid,Senior:f.Senior}}}});onChange();},t('common.saved'));
 const field=(k,label,props={})=><div className="field" key={k}><label htmlFor={'cfg-'+k}>{label}</label><input id={'cfg-'+k} value={f[k]??''} disabled={!editable} onChange={e=>setF({...f,[k]:e.target.value})} {...props}/></div>;
 return <section className="panel"><div className="panel-head"><h2>{t('cycle.config')} · {t('common.version',{v:c.configVersion})}</h2></div><div className="panel-body form-grid">
  <Notice error={act.error} message={act.message}/>
  <div className="field"><label htmlFor="cfg-lb">{t('config.lookbackDays')}</label><select id="cfg-lb" disabled={!editable} value={f.lookbackDays} onChange={e=>setF({...f,lookbackDays:e.target.value})}><option value={60}>60</option><option value={90}>90</option></select></div>
  {field('probationMonths',t('config.probationMonths'),{type:'number',min:0,max:12})}
  <div className="field"><label htmlFor="cfg-pol">{t('config.effectiveMonthsPolicy')}</label><select id="cfg-pol" disabled={!editable} value={f.effectiveMonthsPolicy} onChange={e=>setF({...f,effectiveMonthsPolicy:e.target.value})}>{['DATE_BASED_FULL_MONTHS','SPEC_FORMULA'].map(p=><option key={p} value={p}>{t('policy.'+p)}</option>)}</select></div>
  {['Junior','Mid','Senior'].map(g=>field(g,`${t('config.gradeWeights')} · ${g}`,{inputMode:'decimal'}))}
  {field('varianceJustificationPct',t('config.varianceJustificationPct'),{inputMode:'decimal'})}
  <div className="field"><label>{t('config.tolerance')}</label><input disabled value={c.config.tolerance.value}/></div>
  <div className="field"><label>{t('config.currency')}</label><input disabled value={c.config.currency}/></div>
  {editable?<button className="primary" disabled={act.busy} onClick={save}>{t('common.save')}</button>:null}
 </div></section>;
}
export default function SetupTab({api,data,onChange}){
 const {t,date}=useT(),act=useAction(),c=data.cycle;
 const [ready,setReady]=useState(null),[seed,setSeed]=useState(null),[reason,setReason]=useState('');
 useEffect(()=>{if(c.status==='ADMIN_SETUP')act.run(async()=>setReady(await api(`cycles/${c.id}/readiness`)));},[c.id,c.status,c.version]);
 const post=(path,body,ok)=>act.run(async()=>{const r=await api(`cycles/${c.id}/${path}`,{method:'POST',data:{version:c.version,...body}});if(path==='begin-setup')setSeed(r);onChange();return r;},ok);
 return <div className="stack">
  <Notice error={act.error} message={act.message}/>
  {c.provisional?<div className="notice warn" role="status">{t('cycle.provisionalNote',{date:date(c.effectiveCutoff),cutoff:date(c.historicalCutoff),year:c.planningYear-1})}</div>:null}
  <section className="panel"><div className="panel-head"><h2>{t('app.cycle')} {c.planningYear}</h2></div><div className="panel-body">
   <dl className="facts"><dt>{t('cycle.cutoff')}</dt><dd>{date(c.historicalCutoff)}</dd><dt>{t('cycle.effectiveCutoff')}</dt><dd>{date(c.effectiveCutoff)}{c.provisional?` · ${t('common.provisional')}`:''}</dd></dl>
   {c.status==='DRAFT'?<button className="primary" disabled={act.busy} onClick={()=>post('begin-setup')}>{t('cycle.beginSetup')}</button>:null}
   {seed?<><p>{t('cycle.seeded',seed.counts)}</p>{seed.exceptions.length?<details><summary>{t('cycle.exceptions')} ({seed.exceptions.length})</summary><ul>{seed.exceptions.map((e,i)=><li key={i}><code>{e.kind}</code> {e.message}</li>)}</ul></details>:null}</>:null}
  </div></section>
  <Config key={c.version} api={api} data={data} onChange={onChange}/>
  {c.status==='ADMIN_SETUP'&&ready?<section className="panel"><div className="panel-head"><h2>{t('cycle.readiness')}</h2></div><div className="panel-body">
   <ul className="checks">{ready.checks.map(x=><li key={x.code} className={x.ok?'ok':x.blocking?'bad':'warn'}><strong>{t('check.'+x.code)}</strong> — {x.detail}</li>)}</ul>
   {c.provisional&&!c.provisionalAcceptedAt?<div className="inline-form"><input aria-label={t('cycle.acceptReason')} placeholder={t('cycle.acceptReason')} value={reason} onChange={e=>setReason(e.target.value)}/><button disabled={act.busy||!reason.trim()} onClick={()=>post('accept-provisional',{comment:reason})}>{t('cycle.acceptProvisional')}</button></div>:null}
   {!ready.ok?<p className="sub">{t('cycle.launchBlocked')}</p>:null}
   <button className="primary" disabled={act.busy||!ready.ok} onClick={()=>post('launch')}>{t('cycle.launch')}</button>
  </div></section>:null}
 </div>;
}
