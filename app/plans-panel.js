'use client';
// Admin setup → Plans (D-82): every plan with its period, stage and state; New plan (name, year, start and end
// month, cutoff); per plan Edit cutoff (while nothing is submitted), Reset, Archive / Unarchive and Delete. Each action
// opens a preview with the counts it touches and needs a confirm; Delete also needs the plan name typed (and takes a
// backup on the server). Every string from the EN/AR message files.
import {DateInput} from './ux.js';
import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {useT} from './i18n.js';
import DeletePlanDialog from './plan-delete.js';
import './cycle/cycle.css';
const MONTHS=[1,2,3,4,5,6,7,8,9,10,11,12];
export default function PlansPanel({api,onChange}){
 const {t,num,date}=useT();
 const [rows,setRows]=useState(null),[error,setError]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[act,setAct]=useState(null);
 const [cut,setCut]=useState({}),[del,setDel]=useState(null);
 const dlg=useRef();
 const load=useCallback(async()=>{try{setRows(await api('plans'));}catch(e){setError(e.message);}},[api]);
 useEffect(()=>{load();},[load]);
 useEffect(()=>{if(act&&!dlg.current?.open)dlg.current?.showModal();if(!act&&dlg.current?.open)dlg.current.close();},[act]);
 const range=p=>p.from===1&&p.to===12?`${t('period.full')} ${p.year}`:`${t('month.'+p.from)}–${t('month.'+p.to)} ${p.year}`;
 async function open(p,kind){setError('');setNote('');if(kind==='delete'){setDel(p);return;}try{const pv=await api(`plans/${p.id}/preview?action=${kind}`);setAct({plan:p,kind,pv,typed:'',error:''});}catch(e){setError(e.message);}}
 async function confirm(e){e.preventDefault();setBusy(true);
  try{const r=await api(`plans/${act.plan.id}/${act.kind}`,{method:'POST',data:{}});
   setNote(t('plans.done.'+act.kind,{name:act.plan.name,backup:r.backup||''}));setAct(null);await load();}
  catch(err){setAct(x=>({...x,error:err.message}));}finally{setBusy(false);}}
 async function saveCutoff(p){setError('');setNote('');setBusy(true);
  try{const c=await api('cycles/'+p.id);await api(`cycles/${p.id}/cutoff`,{method:'POST',data:{historicalCutoffDate:cut[p.id],version:c.cycle.version}});setNote(t('plans.cutoffSaved',{name:p.name}));setCut(x=>({...x,[p.id]:undefined}));await load();}
  catch(err){setError(err.message);}finally{setBusy(false);}}
 const counts=c=>[['allocations',c.allocations],['assignedTargets',c.assignedTargets],['scopeStatuses',c.scopeStatuses],['actingPeriods',c.actingPeriods],['approvals',c.approvals],['revisionRequests',c.revisionRequests],['referenceTargets',c.referenceTargets],['monthlyTargets',c.monthlyTargets]];
 const removes={reset:['allocations','scopeStatuses','actingPeriods','approvals','revisionRequests'],archive:[],unarchive:[]};
 const deleted=async r=>{const msg=t('plans.done.delete',{name:del.name,backup:r.backup||''});setNote(msg);setDel(null);await load();onChange?.({flash:msg});};
 return <section className="panel plans-panel"><div className="panel-head"><h2>{t('plans.title')}</h2></div>
  {error?<div className="notice error" role="alert">{error}</div>:null}{note?<div className="notice" role="status"><bdi>{note}</bdi></div>:null}
  <div className="table-wrap"><table><thead><tr><th>{t('plans.name')}</th><th>{t('plans.period')}</th><th>{t('plans.stage')}</th><th>{t('plans.state')}</th><th>{t('plans.cutoff')}</th><th>{t('plans.created')}</th><th>{t('acc.actions')}</th></tr></thead><tbody>
   {(rows||[]).map(p=><tr key={p.id} className={p.state!=='ACTIVE'?'muted-row':''}>
    <td><strong><bdi>{p.name}</bdi></strong></td><td className="nowrap">{range(p.period)}</td><td>{t('status.'+p.stage)}</td>
    <td><span className={'badge '+(p.state==='ACTIVE'?'':p.state==='ARCHIVED'?'warm':'red')}>{t('plans.st.'+p.state)}</span></td>
    <td className="nowrap">{p.state==='ACTIVE'&&!['DRAFT','ADMIN_SETUP','FINALIZING','FINALIZED'].includes(p.stage)?<span className="inline-edit">
      <DateInput aria-label={t('plans.cutoff')+' '+p.name} value={cut[p.id]??p.historicalCutoff} onChange={v=>setCut(x=>({...x,[p.id]:(v??'')}))}/>
      {cut[p.id]&&cut[p.id]!==p.historicalCutoff?<button className="small" disabled={busy} onClick={()=>saveCutoff(p)}>{t('common.save')}</button>:null}</span>:date(p.historicalCutoff)}</td>
    <td className="nowrap">{date(p.createdAt)}{p.createdBy?<small className="cell-note"><bdi>{p.createdBy}</bdi></small>:null}</td>
    <td>{p.state==='DELETED'?<span className="muted">—</span>:<div className="actions">
     {p.state==='ACTIVE'&&!['DRAFT','ADMIN_SETUP','WORKFORCE_PLANNING','FINALIZING','FINALIZED'].includes(p.stage)?<button className="small" onClick={()=>open(p,'reset')}>{t('plans.reset')}…</button>:null}
     {p.state==='ACTIVE'?<button className="small" onClick={()=>open(p,'archive')}>{t('plans.archive')}…</button>:<button className="small" onClick={()=>open(p,'unarchive')}>{t('plans.unarchive')}…</button>}
     <button className="small danger" onClick={()=>open(p,'delete')}>{t('plans.delete')}…</button></div>}</td></tr>)}
   {rows&&!rows.length?<tr><td colSpan={7} className="empty">{t('plans.none')}</td></tr>:null}
  </tbody></table></div>
  <h3>{t('plans.new')}</h3>
  <NewPlanForm api={api} onCreated={async(id,msg)=>{setNote(msg);await load();onChange?.({flash:msg,select:id});}}/>
  <div className="footnote">{t('plans.note')}</div>
 {del?<DeletePlanDialog api={api} plan={del} onClose={()=>setDel(null)} onDeleted={deleted}/>:null}
  {act?<dialog ref={dlg} aria-labelledby="pl-dlg" onCancel={e=>{e.preventDefault();setAct(null);}}><form onSubmit={confirm}>
   <div className="dialog-head"><h2 id="pl-dlg">{t('plans.dlg.'+act.kind,{name:act.plan.name})}</h2><button type="button" onClick={()=>setAct(null)}>{t('common.close')}</button></div>
   <div className="dialog-body">
    <p className="sub">{t('plans.why.'+act.kind)}</p>
    {act.pv.refused?<div className="notice error" role="alert">{t('plans.refused.'+act.pv.refused)}</div>:null}
    {act.pv.newVersion?<div className="notice" role="status">{t('plans.newVersion')}</div>:null}
    <table className="mini"><tbody>{counts(act.pv.counts).map(([k,v])=><tr key={k}><td>{t('plans.count.'+k)}</td><td className="n">{num(v,0)}</td><td>{removes[act.kind].includes(k)&&v?<strong>{t('plans.removed')}</strong>:<span className="muted">{t('plans.kept')}</span>}</td></tr>)}
     <tr><td>{t('plans.count.audit')}</td><td className="n">{num(act.pv.counts.kept.auditEvents,0)}</td><td><span className="muted">{t('plans.kept')}</span></td></tr></tbody></table>
    {act.error?<div className="notice error" role="alert">{act.error}</div>:null}
   </div>
   <div className="dialog-actions"><button type="button" onClick={()=>setAct(null)}>{t('common.cancel')}</button>
    <button className={act.kind==='delete'||act.kind==='reset'?'danger':'primary'} type="submit" disabled={busy||!!act.pv.refused}>{t('plans.go.'+act.kind)}</button></div>
  </form></dialog>:null}
 </section>;
}

// New plan (D-96): always available to the Admin. If its period overlaps an active plan, the server names that plan
// and the screen offers "Delete the existing <plan> and start over" (the same delete flow: preview, typed name,
// backup) or Cancel; after the delete the plan is created and the caller continues into the wizard.
export function NewPlanForm({api,onCreated,onCancel}){
 const {t}=useT(),uid=useId();
 const y=new Date().getFullYear()+1,[f,setF]=useState({name:'',planningYear:y,fromMonth:1,toMonth:12,historicalCutoffDate:`${y-1}-11-30`});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[clash,setClash]=useState(null),[del,setDel]=useState(null);
 async function create(e){e?.preventDefault();setError('');setClash(null);setBusy(true);
  try{const r=await api('cycles',{method:'POST',data:{...f,planningYear:Number(f.planningYear),fromMonth:Number(f.fromMonth),toMonth:Number(f.toMonth)}});
   setF(x=>({...x,name:''}));await onCreated?.(r.id,t('plans.created_ok'));}
  catch(err){if(err.details?.code==='PERIOD_OVERLAP')setClash(err.details.plans);else setError(err.message);}finally{setBusy(false);}}
 return <>
  <form className="actions plans-form" onSubmit={create}>
   <div className="field"><label htmlFor={uid+"-name"}>{t('plans.name')}</label><input id={uid+"-name"} maxLength={60} placeholder={t('plans.namePh')} value={f.name} onChange={e=>setF({...f,name:e.target.value})}/></div>
   <div className="field"><label htmlFor={uid+"-year"}>{t('cycle.year')}</label><input id={uid+"-year"} type="number" min={2020} max={2100} value={f.planningYear} onChange={e=>setF({...f,planningYear:e.target.value,historicalCutoffDate:`${Number(e.target.value)-1}-11-30`})}/></div>
   <div className="field"><label htmlFor={uid+"-from"}>{t('plans.from')}</label><select id={uid+"-from"} value={f.fromMonth} onChange={e=>setF({...f,fromMonth:e.target.value})}>{MONTHS.map(m=><option key={m} value={m}>{t('month.'+m)}</option>)}</select></div>
   <div className="field"><label htmlFor={uid+"-to"}>{t('plans.to')}</label><select id={uid+"-to"} value={f.toMonth} onChange={e=>setF({...f,toMonth:e.target.value})}>{MONTHS.map(m=><option key={m} value={m}>{t('month.'+m)}</option>)}</select></div>
   <div className="field"><label htmlFor={uid+"-cut"}>{t('cycle.cutoff')}</label><DateInput id={uid+"-cut"} value={f.historicalCutoffDate} onChange={v=>setF({...f,historicalCutoffDate:(v??'')})}/></div>
   <button className="primary" type="submit" disabled={busy}>{t('plans.create')}</button>
   {onCancel?<button type="button" onClick={onCancel}>{t('common.cancel')}</button>:null}
  </form>
  {error?<div className="notice error" role="alert">{error}</div>:null}
  {clash?<div className="notice warn plan-clash" role="alert"><p>{t('plans.clash',{plans:clash.map(p=>p.name).join(', '),year:f.planningYear})}</p>
   <div className="actions">{clash.map(p=><button key={p.id} type="button" className="danger" onClick={()=>setDel(p)}>{t('plans.startOver',{name:p.name})}</button>)}
    <button type="button" onClick={()=>{setClash(null);onCancel?.();}}>{t('common.cancel')}</button></div></div>:null}
  {del?<DeletePlanDialog api={api} plan={del} onClose={()=>setDel(null)} onDeleted={async()=>{setDel(null);await create();}}/>:null}
 </>;
}
