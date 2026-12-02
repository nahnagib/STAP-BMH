'use client';
// D-93 (UX slice 8): the Admin's setup as one linear wizard — Cycle settings → Historical data check → Reference
// targets & ASP → Seasonality check → Directors & executives → Review & Launch. Every step's ✓ or "what is missing"
// comes from the server's setup checklist (GET guide = the launch readiness checks) through the pure wizardFor
// (lib/ux/flow.mjs); the steps reuse the existing screens (configuration, plans, matrix, accounts). Launch is the only
// action that freezes the reference version (server, lib/cycle/setup.mjs#launch).
import {Fragment,useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,useAction,py,ConfirmButton} from './common.js';
import {Config} from './setup-tab.js';
import MatrixTab from './matrix-tab.js';
import PlansPanel from '../plans-panel.js';
import AccountsPanel from '../accounts-panel.js';
import {wizardFor,WIZARD_STEPS} from '../../lib/ux/flow.mjs';

const MARK={done:'✓',missing:'!',warn:'!',ready:'→',locked:'·'};
const TONE={done:'good',missing:'bad',warn:'warn',ready:'info',locked:'muted'};

export default function SetupWizard({api,data,session,onChange,onTab,onAdminSetup}){
 const {t,date,money,num,company,role}=useT(),act=useAction(),c=data.cycle,cur=c.config?.currency;
 const [g,setG]=useState(null),[sel,setSel]=useState(null),[reason,setReason]=useState('');
 useEffect(()=>{if(c.status==='ADMIN_SETUP')act.run(async()=>setG(await api(`cycles/${c.id}/guide`)));else setG(null);},[c.id,c.status,c.version]);
 if(c.status==='ADMIN_SETUP'&&!g)return act.error?<Notice error={act.error}/>:<div className="notice" role="status">{t('common.loading')}</div>;
 const w=wizardFor({status:c.status,guide:g}),key=sel&&WIZARD_STEPS.includes(sel)?sel:w.current,step=w.steps.find(s=>s.key===key);
 const done=w.steps.filter(s=>s.state==='done').length,idx=WIZARD_STEPS.indexOf(key);
 const post=(path,body,ok)=>act.run(async()=>{await api(`cycles/${c.id}/${path}`,{method:'POST',data:{version:c.version,...body}});onChange();},ok);
 const gs=code=>(g?.steps||[]).find(s=>s.code===code)||null,y=c.planningYear;
 const list=v=>Array.isArray(v)?v.join(' · '):v;
 const words=it=>{const v=it.vars||{};switch(it.key){
  case 'wiz.miss.provisional':return t(it.key,{effective:date(v.effective),cutoff:date(v.cutoff)});
  case 'wiz.miss.executives':return t(it.key,{roles:v.roles.map(r=>role(r)).join(' · ')});
  case 'wiz.miss.directors':return t(it.key,{names:list(v.names)});
  case 'wiz.miss.finish':return t(it.key,{steps:v.steps.map(s=>t('wiz.step.'+s)).join(' · ')});
  case 'wiz.warn.fallback':return t(it.key,{cell:`${company(v.company)} ${t('channel.'+v.channel)}`,level:t(v.level==='COMPANY_CHANNEL'?'wiz.level.COMPANY_CHANNEL':'split.season.level.'+v.level)});
  case 'wiz.warn.noProfile':return t(it.key,{cell:`${company(v.company)} ${t('channel.'+v.channel)}`});
  case 'wiz.launched':return t(it.key,{date:date(c.launchedAt),v:c.referenceVersion});
  default:return t(it.key,v);}};
 const status=s=><div className={'wiz-status tone-'+TONE[s.state]} role="status">
  <strong>{s.state==='done'?'✓ '+t('wiz.state.done'):s.state==='ready'?t('wiz.state.ready'):s.state==='warn'?t('wiz.state.warn'):s.state==='locked'?t('wiz.state.locked'):t('wiz.state.missing')}</strong>
  {s.items.length?<ul>{s.items.map((it,i)=><li key={i}>{words(it)}</li>)}</ul>:null}</div>;

 const body=()=>{switch(key){
  case 'settings':return <>
   {c.status==='DRAFT'?<p><button className="primary" disabled={act.busy} onClick={()=>post('begin-setup',{},t('wiz.setupBegun'))}>{t('cycle.beginSetup')}</button></p>:null}
   <Config key={c.version} api={api} data={data} onChange={onChange}/>
   <details className="wiz-more"><summary>{t('wiz.plans')}</summary><PlansPanel api={api} onChange={onChange}/></details></>;
  case 'history':{const h=gs('HISTORY')?.history,p=gs('PROVISIONAL');
   return <>
    {h&&gs('HISTORY').status==='DONE'?<dl className="facts">
     <dt>{t('wiz.history.span')}</dt><dd>{date(h.from)} – {date(h.through)}</dd>
     <dt>{t('wiz.history.people')}</dt><dd>{h.people}</dd>
     {[y-3,y-2].map(k=><Fragment key={k}><dt>{t('wiz.history.actual',{y:py(t,c.period,k)})}</dt><dd>{money(h.years[k],cur)}</dd></Fragment>)}
     <dt>{t('wiz.history.ytd',{y:py(t,c.period,y-1),through:date(h.through)})}</dt><dd>{money(h.years[y-1],cur)}</dd>
     <dt>{t('wiz.history.cutoff')}</dt><dd>{date(c.historicalCutoff)} · {t('cycle.effectiveCutoff')}: {date(c.effectiveCutoff)}</dd>
    </dl>:c.status!=='ADMIN_SETUP'?<dl className="facts"><dt>{t('wiz.history.cutoff')}</dt><dd>{date(c.historicalCutoff)} · {t('cycle.effectiveCutoff')}: {date(c.effectiveCutoff)}</dd></dl>:null}
    {p?.status==='TODO'?<div className="inline-form"><input aria-label={t('cycle.acceptReason')} placeholder={t('cycle.acceptReason')} value={reason} onChange={e=>setReason(e.target.value)}/>
     <button disabled={act.busy||!reason.trim()} onClick={()=>post('accept-provisional',{comment:reason},t('wiz.provisionalAccepted'))}>{t('cycle.acceptProvisional')}</button></div>:null}
    {p?.status==='DONE'?<p className="sub">{t('guide.PROVISIONAL.done',{date:date(p.acceptedAt)})}</p>:null}
    <p><button className="ghost" onClick={()=>onAdminSetup?.('import')}>{t('wiz.openData')}</button></p></>;}
  case 'references':return <>
   {w.launched?<div className="notice warn" role="status">{t('wiz.refAfterLaunch',{v:c.referenceVersion})}</div>:<p className="sub">{t('wiz.refIntro')}</p>}
   <MatrixTab api={api} data={data} session={session} onChange={onChange}/></>;
  case 'seasonality':{const cells=g?.seasonality?.cells||[];
   if(!cells.length)return <p className="sub">{w.launched?t('wiz.season.afterLaunch'):t('wiz.season.none')}</p>;
   return <div className="table-wrap"><table className="wiz-season"><thead><tr><th>{t('matrix.company')}</th><th>{t('wiz.season.profile')}</th>{[1,2,3,4,5,6,7,8,9,10,11,12].map(m=><th key={m} className="num">{t('month.'+m)}</th>)}</tr></thead>
    <tbody>{cells.map(x=><tr key={x.cell}><th scope="row">{company(x.company)} · {t('channel.'+x.channel)}</th>
     <td>{x.level?t(x.level==='COMPANY_CHANNEL'?'wiz.level.COMPANY_CHANNEL':'split.season.level.'+x.level):t('common.na')} {x.lowConfidence?<span className="chip chip-warn">{t('wiz.season.low')}</span>:x.level?<span className="chip chip-good">{t('split.season.ok')}</span>:null}</td>
     {(x.indices||Array(12).fill(null)).map((v,i)=><td key={i} className="num">{num(v,2)}</td>)}</tr>)}</tbody></table>
    <p className="sub">{t('wiz.season.note')}</p></div>;}
  case 'people':return <>
   <p className="sub">{t('wiz.people.intro')}</p>
   <div className="actions"><button className="primary" onClick={()=>onAdminSetup?.('accounts')}>{t('wiz.openUsers')}</button>
    {gs('APPROVERS')?.organisationErrors?<button className="ghost" onClick={()=>onTab?.('workforce')}>{t('wiz.openWorkforce')}</button>:null}</div>
   <details className="wiz-more"><summary>{t('wiz.accountsHere')}</summary><AccountsPanel api={api} self={session.user?.id}/></details></>;
  case 'launch':{const run=step.forecast;
   return <>
    <ol className="wiz-summary">{w.steps.filter(s=>s.key!=='launch').map(s=><li key={s.key} className={'tone-'+TONE[s.state]}>
     <span className="wiz-mark" aria-hidden="true">{MARK[s.state]}</span><button type="button" className="linklike" onClick={()=>setSel(s.key)}>{t('wiz.step.'+s.key)}</button>
     {s.state==='done'?<span/>:<span className="sub">{s.items.map(words).join(' ')}</span>}</li>)}</ol>
    {w.launched?<div className="actions"><button className="primary" onClick={()=>onTab?.('tower')}>{t('wiz.openTower')}</button></div>:<>
     <p className="sub">{run?t('guide.FORECAST.done',{date:date(run.createdAt)}):t('guide.FORECAST.todo',{y:py(t,c.period,y),y1:py(t,c.period,y-1)})}{' '}
      <button type="button" className="ghost" disabled={act.busy} onClick={()=>act.run(async()=>{await api(`cycles/${c.id}/forecasts/run`,{method:'POST',data:{reason:t('guide.forecastReason')}});onChange();},t('guide.forecastDone'))}>{run?t('guide.runAgain'):t('guide.runForecast')}</button></p>
     <div className="notice" role="note">{t('wiz.launchNote')}</div>
     <div className="actions"><ConfirmButton label={t('cycle.launch')} confirm={t('wiz.launchConfirm',{name:c.name||y})} disabled={act.busy||!w.canLaunch} onConfirm={()=>post('launch',{},t('wiz.launchedNow'))}/>
      {!w.canLaunch?<span className="sub">{t('cycle.launchBlocked')}</span>:null}</div></>}</>;}
  default:return null;}};

 return <section className="panel wizard" aria-labelledby="wiz-title">
  <div className="panel-head"><h2 id="wiz-title">{t('wiz.title',{name:c.name||y})}</h2>
   <span className={'chip '+(w.launched?'chip-good':'chip-info')}>{w.launched?t('wiz.launchedChip'):t('guide.progress',{done,total:WIZARD_STEPS.length})}</span></div>
  <div className="panel-body">
   <ol className="wiz-rail" aria-label={t('wiz.title',{name:c.name||y})}>{w.steps.map(s=><li key={s.key} className={'tone-'+TONE[s.state]+(s.key===key?' active':'')}>
    <button type="button" aria-current={s.key===key?'step':undefined} disabled={s.state==='locked'} onClick={()=>setSel(s.key)}>
     <span className="wiz-mark" aria-hidden="true">{s.state==='done'?'✓':s.n}</span><span className="wiz-label">{t('wiz.step.'+s.key)}</span>
     {s.state==='missing'||s.state==='warn'?<span className="wiz-flag" aria-label={t('wiz.state.'+s.state)}>!</span>:null}</button></li>)}</ol>
   <Notice error={act.error} message={act.message}/>
   <div className="wiz-step">
    <h3>{t('wiz.stepOf',{n:step.n,total:WIZARD_STEPS.length})} · {t('wiz.step.'+key)}</h3>
    {key!=='launch'?status(step):w.launched?status(step):null}
    {body()}
    <div className="wiz-nav">
     {idx>0?<button type="button" className="ghost" onClick={()=>setSel(WIZARD_STEPS[idx-1])}>{t('wiz.back')}</button>:<span/>}
     {idx<WIZARD_STEPS.length-1?<button type="button" className={step.state==='done'||step.state==='warn'?'primary':'ghost'} disabled={w.steps[idx+1].state==='locked'} onClick={()=>setSel(WIZARD_STEPS[idx+1])}>{t('wiz.next')}: {t('wiz.step.'+WIZARD_STEPS[idx+1])}</button>:null}
    </div>
   </div>
  </div></section>;
}
