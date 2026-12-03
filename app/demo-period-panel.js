'use client';
// Data › Demo period (DEMO_PROMPT Part 4, D-134), live Admin only: whether the demo is Active or Ended, its end date
// (dd/mm/yyyy hh:mm, Libya time), the open demo sandboxes, Enable / Disable, change the end date and reset every
// sandbox. The server checks the Admin role, writes each change to the live audit trail and decides `/` from it.
import {useEffect,useState} from 'react';
import {useT} from './i18n.js';
import {DateInput,useConfirm} from './ux.js';
import {Notice,useAction} from './cycle/common.js';

export default function DemoPeriodPanel({api}){
 const {t}=useT(),act=useAction(),[confirmUi,confirm]=useConfirm();
 const [p,setP]=useState(null),[date,setDate]=useState(''),[time,setTime]=useState('18:00');
 const show=d=>{setP(d);if(d.ends){setDate(d.ends.input.slice(0,10));setTime(d.ends.time);}};
 useEffect(()=>{act.run(async()=>show(await api('demo-period')));},[api]);
 const save=(data,ok)=>act.run(async()=>show(await api('demo-period',{method:'POST',data})),ok);
 const saveEnd=e=>{e.preventDefault();if(!date||!/^\d{2}:\d{2}$/.test(time)){act.setError(t('err.DEMO_END_INVALID'));return;}save({endsAt:`${date}T${time}`},t('demoPeriod.saved'));};
 const toggle=async()=>{if(p.enabled&&!await confirm({title:t('demoPeriod.disable.title'),message:t('demoPeriod.disable.message'),confirmLabel:t('demoPeriod.disable'),danger:true}))return;save({enabled:!p.enabled},t('demoPeriod.saved'));};
 const resetAll=async()=>{if(!await confirm({title:t('demoPeriod.reset.title'),message:t('demoPeriod.reset.message',{n:p.activeSandboxes}),confirmLabel:t('demoPeriod.reset'),danger:true}))return;
  act.run(async()=>show(await api('demo-period/reset-sandboxes',{method:'POST',data:{}})),t('demoPeriod.resetDone'));};
 return <section className="panel"><div className="panel-head"><h2>{t('demoPeriod.title')}</h2></div><div className="panel-body stack">
  <Notice error={act.error} message={act.message}/>
  {!p?<p className="sub">{t('common.loading')}</p>:!p.available?<p>{t('err.DEMO_NOT_SET_UP')}</p>:<>
   <p className="sub">{t('demoPeriod.note')}</p>
   <dl className="demo-period-facts">
    <dt>{t('demoPeriod.status')}</dt><dd><span className={'pill '+(p.active?'ok':'')}>{t(p.active?'demoPeriod.active':'demoPeriod.ended')}</span>{!p.enabled?<span className="sub"> · {t('demoPeriod.disabled')}</span>:null}</dd>
    <dt>{t('demoPeriod.ends')}</dt><dd>{p.ends?t('demoPeriod.endsAt',{date:p.ends.date,time:p.ends.time}):t('common.na')}</dd>
    <dt>{t('demoPeriod.sandboxes')}</dt><dd>{t('demoPeriod.sandboxCount',{n:p.activeSandboxes,max:p.maxSandboxes})}</dd>
   </dl>
   {p.override.enabled||p.override.endsAt?<div className="notice" role="status">{t('demoPeriod.override')}</div>:null}
   <form className="form-grid" onSubmit={saveEnd}>
    <div className="field"><label htmlFor="demo-end-date">{t('demoPeriod.endDate')}</label><DateInput id="demo-end-date" value={date} onChange={v=>setDate(v||'')} required/></div>
    <div className="field"><label htmlFor="demo-end-time">{t('demoPeriod.endTime')}</label><input id="demo-end-time" dir="ltr" inputMode="numeric" placeholder="hh:mm" value={time} onChange={e=>setTime(e.target.value)} required/></div>
    <div className="field"><button className="primary" type="submit" disabled={act.busy}>{t('demoPeriod.saveEnd')}</button></div>
   </form>
   <div className="actions">
    <button type="button" className={p.enabled?'danger':'primary'} disabled={act.busy} onClick={toggle}>{t(p.enabled?'demoPeriod.disable':'demoPeriod.enable')}</button>
    <button type="button" className="ghost" disabled={act.busy||!p.activeSandboxes} onClick={resetAll}>{t('demoPeriod.reset')}</button>
   </div>
  </>}
  {confirmUi}
 </div></section>;
}
