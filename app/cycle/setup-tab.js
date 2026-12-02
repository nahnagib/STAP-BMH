'use client';
// Admin: create the cycle, begin setup (copy the organisation), configuration, provisional data and launch (§14).
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,useAction} from './common.js';

export function CreateCycle({api,onDone}){
 const {t}=useT(),act=useAction();
 const [f,setF]=useState({name:'',planningYear:new Date().getFullYear()+1,fromMonth:1,toMonth:12,historicalCutoffDate:`${new Date().getFullYear()}-12-11`});
 const submit=e=>{e.preventDefault();act.run(async()=>{await api('cycles',{method:'POST',data:{name:f.name,planningYear:Number(f.planningYear),fromMonth:Number(f.fromMonth),toMonth:Number(f.toMonth),historicalCutoffDate:f.historicalCutoffDate}});onDone();});};
 return <section className="panel"><div className="panel-head"><h2>{t('cycle.create')}</h2></div><form className="panel-body form-grid" onSubmit={submit}>
  <Notice error={act.error}/><p>{t('cycle.none')}</p>
  <div className="field"><label htmlFor="cy-year">{t('cycle.year')}</label><input id="cy-year" type="number" value={f.planningYear} onChange={e=>setF({...f,planningYear:e.target.value})}/></div>
  <div className="field"><label htmlFor="cy-name">{t('plans.name')}</label><input id="cy-name" maxLength={60} placeholder={t('plans.namePh')} value={f.name} onChange={e=>setF({...f,name:e.target.value})}/></div>
  <div className="field"><label htmlFor="cy-from">{t('plans.from')}</label><select id="cy-from" value={f.fromMonth} onChange={e=>setF({...f,fromMonth:e.target.value})}>{[1,2,3,4,5,6,7,8,9,10,11,12].map(m=><option key={m} value={m}>{t('month.'+m)}</option>)}</select></div>
  <div className="field"><label htmlFor="cy-to">{t('plans.to')}</label><select id="cy-to" value={f.toMonth} onChange={e=>setF({...f,toMonth:e.target.value})}>{[1,2,3,4,5,6,7,8,9,10,11,12].map(m=><option key={m} value={m}>{t('month.'+m)}</option>)}</select></div>
  <div className="field"><label htmlFor="cy-cut">{t('cycle.cutoff')}</label><input id="cy-cut" type="date" value={f.historicalCutoffDate} onChange={e=>setF({...f,historicalCutoffDate:e.target.value})}/></div>
  <button className="primary" disabled={act.busy}>{t('cycle.create')}</button></form></section>;
}
// Configuration with the suggested defaults (task 3): every field shows its suggestion; "Reset to suggested" fills
// the form; nothing changes until Save, and the server audits which fields match the suggestion.
const FIELDS=['historicalCutoffDate','lookbackDays','probationMonths','effectiveMonthsPolicy','Junior','Mid','Senior','tolerance','currency','referenceYears','varianceJustificationPct','referenceGrowthPct'];
const fromCycle=c=>({historicalCutoffDate:c.historicalCutoff,lookbackDays:String(c.config.lookbackDays),probationMonths:String(c.config.probationMonths),effectiveMonthsPolicy:c.config.effectiveMonthsPolicy,
 ...c.config.gradeWeights,tolerance:c.config.tolerance.value,currency:c.config.currency,referenceYears:c.config.referenceYears.join(', '),varianceJustificationPct:c.config.varianceJustificationPct,referenceGrowthPct:c.config.referenceGrowthPct??'10'});
const fromSuggestion=s=>({historicalCutoffDate:s.historicalCutoffDate,lookbackDays:String(s.lookbackDays),probationMonths:String(s.probationMonths),effectiveMonthsPolicy:s.effectiveMonthsPolicy,
 Junior:s.gradeWeights.Junior,Mid:s.gradeWeights.Mid,Senior:s.gradeWeights.Senior,tolerance:s.tolerance,currency:s.currency,referenceYears:s.referenceYears.join(', '),varianceJustificationPct:s.varianceJustificationPct,referenceGrowthPct:s.referenceGrowthPct});
const same=(a,b)=>{const x=String(a??'').trim(),y=String(b??'').trim();return x===y||(x!==''&&y!==''&&!isNaN(Number(x))&&Number(x)===Number(y));};
export function Config({api,data,onChange}){
 const {t,date}=useT(),act=useAction(),c=data.cycle,editable=['DRAFT','ADMIN_SETUP'].includes(c.status);
 const [f,setF]=useState(fromCycle(c)),[sug,setSug]=useState(null);
 useEffect(()=>{act.run(async()=>{const r=await api(`cycles/${c.id}/suggestions`);setSug(fromSuggestion(r.config.suggested));});},[c.id,c.version]);
 const save=()=>act.run(async()=>{await api(`cycles/${c.id}/config`,{method:'POST',data:{version:c.version,historicalCutoffDate:f.historicalCutoffDate,config:{lookbackDays:Number(f.lookbackDays),probationMonths:Number(f.probationMonths),
  effectiveMonthsPolicy:f.effectiveMonthsPolicy,varianceJustificationPct:f.varianceJustificationPct,referenceGrowthPct:f.referenceGrowthPct,gradeWeights:{Junior:f.Junior,Mid:f.Mid,Senior:f.Senior},
  tolerance:{value:f.tolerance},currency:f.currency.trim().toUpperCase(),referenceYears:f.referenceYears.split(/[\s,]+/).filter(Boolean).map(Number)}}});onChange();},t('common.saved'));
 const dirty=FIELDS.some(k=>!same(f[k],fromCycle(c)[k])),differs=sug?FIELDS.filter(k=>!same(f[k],sug[k])):[];
 const hint=k=>sug?(same(f[k],sug[k])?<span className="chip chip-good">{t('sug.suggested')}</span>:<small className="sub">{t('sug.suggestedValue',{v:k==='historicalCutoffDate'?date(sug[k]):k==='effectiveMonthsPolicy'?t('policy.'+sug[k]):sug[k]})}</small>):null;
 const field=(k,label,props={})=><div className="field" key={k}><label htmlFor={'cfg-'+k}>{label} {hint(k)}</label><input id={'cfg-'+k} value={f[k]??''} disabled={!editable} onChange={e=>setF({...f,[k]:e.target.value})} {...props}/></div>;
 return <section className="panel"><div className="panel-head"><h2>{t('cycle.config')} · {t('common.version',{v:c.configVersion})}</h2>{sug?(differs.length?<span className="chip chip-warn">{t('sug.changedFields',{n:differs.length})}</span>:<span className="chip chip-good">{t('sug.configMatches')}</span>):null}</div><div className="panel-body form-grid">
  <Notice error={act.error} message={act.message}/>
  {field('historicalCutoffDate',t('config.cutoffDate'),{type:'date'})}
  <div className="field"><label htmlFor="cfg-lb">{t('config.lookbackDays')} {hint('lookbackDays')}</label><select id="cfg-lb" disabled={!editable} value={f.lookbackDays} onChange={e=>setF({...f,lookbackDays:e.target.value})}><option value="60">60</option><option value="90">90</option></select></div>
  {field('probationMonths',t('config.probationMonths'),{type:'number',min:0,max:12})}
  <div className="field"><label htmlFor="cfg-pol">{t('config.effectiveMonthsPolicy')} {hint('effectiveMonthsPolicy')}</label><select id="cfg-pol" disabled={!editable} value={f.effectiveMonthsPolicy} onChange={e=>setF({...f,effectiveMonthsPolicy:e.target.value})}>{['DATE_BASED_FULL_MONTHS','SPEC_FORMULA'].map(p=><option key={p} value={p}>{t('policy.'+p)}</option>)}</select></div>
  {['Junior','Mid','Senior'].map(g=>field(g,`${t('config.gradeWeights')} · ${t('grade.'+g)}`,{inputMode:'decimal'}))}
  {field('tolerance',t('config.tolerance'),{inputMode:'decimal'})}
  {field('currency',t('config.currency'),{maxLength:3})}
  {field('referenceYears',t('config.referenceYears'),{className:'ltr'})}
  {field('varianceJustificationPct',t('config.varianceJustificationPct'),{inputMode:'decimal'})}
  {field('referenceGrowthPct',t('config.referenceGrowthPct'),{inputMode:'decimal'})}
  {editable?<div className="actions">{dirty?<span className="chip chip-warn">{t('matrix.unsaved')}</span>:null}
   <button type="button" className="ghost" disabled={!sug||act.busy} onClick={()=>setF(sug)}>{t('sug.reset')}</button>
   <button className="primary" disabled={act.busy} onClick={save}>{!dirty&&!differs.length?t('sug.accept'):t('common.save')}</button></div>:null}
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
