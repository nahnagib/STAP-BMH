'use client';
// The Admin's setup checklist (Admin setup stage): every step from the server (lib/cycle/setup.mjs#guide) with its
// status, the facts behind it and a button that opens the step. The server decides the statuses from the same
// readiness checks as the launch gate; this screen only words them.
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,useAction,py} from './common.js';

const TONE={DONE:'good',TODO:'warn',BLOCKED:'bad',OPTIONAL:'info',NOT_NEEDED:'muted'};
const MARK={DONE:'✓',BLOCKED:'✗',NOT_NEEDED:'–'};
export default function SetupGuide({api,data,onOpen,onAccounts,onChange}){
 const {t,date,money}=useT(),act=useAction(),c=data.cycle,[g,setG]=useState(null);
 useEffect(()=>{act.run(async()=>setG(await api(`cycles/${c.id}/guide`)));},[data]);
 if(!g)return <Notice error={act.error}/>;
 if(!g.steps.length)return null;
 const y=c.planningYear,cur=c.config.currency,done=g.steps.filter(s=>['DONE','NOT_NEEDED'].includes(s.status)).length;
 const first=g.steps.findIndex(s=>s.status==='TODO'||s.status==='BLOCKED');
 const run=()=>act.run(async()=>{await api(`cycles/${c.id}/forecasts/run`,{method:'POST',data:{reason:t('guide.forecastReason')}});onChange();},t('guide.forecastDone'));
 const text=s=>{switch(s.code){
  case 'HISTORY':{const h=s.history;if(s.status!=='DONE')return [t('guide.HISTORY.missing')];
   return [t('guide.HISTORY.done',{from:date(h.from),through:date(h.through),people:h.people,total:money(h.total,cur)}),
    t('guide.HISTORY.years',{y1:py(t,c.period,y-3),v1:money(h.years[y-3],cur),y2:py(t,c.period,y-2),v2:money(h.years[y-2],cur),y3:py(t,c.period,y-1),v3:money(h.years[y-1],cur),through:date(h.through)})];}
  case 'CONFIG':return [s.status==='DONE'?t('guide.CONFIG.done',{v:s.configVersion,cutoff:date(s.cutoff),effective:date(s.effectiveCutoff)}):t('guide.CONFIG.todo')];
  case 'MATRIX':return [s.status==='DONE'?t('guide.MATRIX.done'):s.missingTargets||s.missingAsps?t('guide.MATRIX.todo',{targets:s.missingTargets,asps:s.missingAsps,cells:s.cells}):t('guide.MATRIX.unreconciled')];
  case 'APPROVERS':if(s.status==='DONE')return [t('guide.APPROVERS.done')];
   return [s.missingExecutives.length?t('guide.APPROVERS.missingExec',{roles:s.missingExecutives.join(', ')}):null,s.dualExecutive?t('guide.APPROVERS.dual'):null,
    s.directorsWithoutLogin.length?t('guide.APPROVERS.directors',{names:s.directorsWithoutLogin.join(', ')}):null,s.organisationErrors?t('guide.APPROVERS.org',{n:s.organisationErrors}):null].filter(Boolean);
  case 'FORECAST':return [s.run?t('guide.FORECAST.done',{date:date(s.run.createdAt)}):t('guide.FORECAST.todo',{y:py(t,c.period,y),y1:py(t,c.period,y-1)})];
  case 'PROVISIONAL':{const v={effective:date(s.effectiveCutoff),cutoff:date(s.cutoff),y1:y-1};
   return [s.status==='NOT_NEEDED'?t('guide.PROVISIONAL.notNeeded',v):s.status==='DONE'?t('guide.PROVISIONAL.done',{date:date(s.acceptedAt)}):t('guide.PROVISIONAL.todo',v)];}
  case 'LAUNCH':return [s.status==='BLOCKED'?t('guide.LAUNCH.blocked',{steps:s.blockers.map(b=>t('guide.step.'+b)).join(' · ')}):t('guide.LAUNCH.ready')];
  default:return [];}};
 const button=(s,i)=>{
  const kind=i===first?'primary':'ghost';
  if(s.status==='NOT_NEEDED'||!s.open)return null;
  if(s.open==='run-forecast')return <button type="button" className="ghost" disabled={act.busy} onClick={run}>{s.run?t('guide.runAgain'):t('guide.runForecast')}</button>;
  if(s.open==='accounts')return s.status==='DONE'?null:<button type="button" className={kind} onClick={onAccounts}>{t('guide.openAccounts')}</button>;
  return <button type="button" className={kind} onClick={()=>onOpen(s.open)}>{t('guide.open')}: {t('tab.'+s.open)}</button>;
 };
 return <section className="panel guide" aria-labelledby="guide-title">
  <div className="panel-head"><h2 id="guide-title">{t('guide.title',{y:c.name||y})}</h2><span className="chip chip-info">{t('guide.progress',{done,total:g.steps.length})}</span></div>
  <div className="panel-body"><Notice error={act.error} message={act.message}/>
   <ol className="guide-steps">{g.steps.map((s,i)=><li key={s.code} className={'guide-step tone-'+TONE[s.status]} aria-current={i===first?'step':undefined}>
    <span className="guide-mark" aria-hidden="true">{MARK[s.status]||i+1}</span>
    <div className="guide-body"><div className="guide-head"><strong>{t('guide.step.'+s.code)}</strong> <span className={'chip chip-'+TONE[s.status]}>{t('guide.status.'+s.status)}</span></div>
     {text(s).map((p,j)=><p key={j} className="sub">{p}</p>)}</div>
    <div className="guide-action">{button(s,i)}</div></li>)}</ol>
  </div></section>;
}
