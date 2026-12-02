'use client';
// Delete a plan (Admin only; D-97): a preview of everything that goes (stage, versions, people with targets,
// allocations, approvals, monthly targets…), the plan name typed to confirm, then the server takes a backup and removes
// the plan in one transaction. Every refusal is shown in plain words (EN/AR), never a silent failure: the button
// works as soon as something is typed, and a wrong name is refused with the reason.
import {useEffect,useRef,useState} from 'react';
import {useT} from './i18n.js';
import {confirmMatches} from '../lib/cycle/confirm-text.mjs';

// what the preview lists (all removed); the audit trail is always kept
const REMOVED=['planVersions','peopleWithTargets','allocations','assignedTargets','scopeStatuses','actingPeriods','approvals','approvalActions','revisionRequests','referenceTargets','monthlyTargets'];
const REMOVED_HISTORY=['forecastRuns','workforce','orgNodes'];

export default function DeletePlanDialog({api,plan,onClose,onDeleted}){
 const {t,num}=useT(),dlg=useRef();
 const [pv,setPv]=useState(null),[typed,setTyped]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{if(!dlg.current?.open)dlg.current?.showModal();setPv(null);setError('');
  api(`plans/${plan.id}/preview?action=delete`).then(setPv).catch(e=>setError(e.message));},[plan.id]);
 // D-96: name or year, Western or Arabic digits, spaces ignored (the server decides with the same rule)
 const matches=confirmMatches(typed,{name:plan.name,planningYear:pv?.plan?.planningYear??plan.planningYear});
 const close=()=>{if(dlg.current?.open)dlg.current.close();onClose?.();};
 async function go(e){e.preventDefault();setError('');
  if(!matches){setError(t('err.CONFIRM_MISMATCH',{name:plan.name}));return;}
  setBusy(true);
  try{const r=await api(`plans/${plan.id}/delete`,{method:'POST',data:{name:typed}});if(dlg.current?.open)dlg.current.close();onDeleted?.(r);}
  catch(err){setError(err.message);}finally{setBusy(false);}}
 const c=pv?.counts;
 return <dialog ref={dlg} className="plan-delete" aria-labelledby="pd-title" onCancel={e=>{e.preventDefault();close();}}><form onSubmit={go}>
  <div className="dialog-head"><h2 id="pd-title">{t('plans.dlg.delete',{name:plan.name})}</h2><button type="button" onClick={close}>{t('common.close')}</button></div>
  <div className="dialog-body">
   <p className="sub">{t('plans.why.delete')}</p>
   {pv?<p>{t('plans.stage')}: <strong>{t('status.'+pv.plan.stage)}</strong></p>:null}
   {pv?.finalized?<div className="notice error" role="alert"><strong>{t('plans.finalizedWarn')}</strong></div>:null}
   {pv?.refused?<div className="notice error" role="alert">{t('plans.refused.'+pv.refused)}</div>:null}
   {c?<table className="mini"><tbody>
    {REMOVED.filter(k=>c[k]!==undefined).map(k=><tr key={k}><td>{t('plans.count.'+k)}</td><td className="n">{num(c[k],0)}</td><td>{c[k]?<strong>{t('plans.removed')}</strong>:<span className="muted">—</span>}</td></tr>)}
    {REMOVED_HISTORY.map(k=><tr key={k}><td>{t('plans.count.'+k)}</td><td className="n">{num(c.kept[k],0)}</td><td>{c.kept[k]?<strong>{t('plans.removed')}</strong>:<span className="muted">—</span>}</td></tr>)}
    <tr><td>{t('plans.count.audit')}</td><td className="n">{num(c.kept.auditEvents,0)}</td><td><span className="muted">{t('plans.kept')}</span></td></tr>
   </tbody></table>:error?null:<div className="notice" role="status">{t('common.loading')}</div>}
   <div className="field"><label htmlFor="pd-type">{t('plans.typeName',{name:plan.name})}</label>
    <input id="pd-type" autoComplete="off" dir="auto" value={typed} onChange={e=>{setTyped(e.target.value);setError('');}}/></div>
   {error?<div className="notice error" role="alert">{error}</div>:null}
  </div>
  <div className="dialog-actions"><button type="button" onClick={close}>{t('common.cancel')}</button>
   <button className="danger" type="submit" disabled={busy||!pv||!!pv.refused||!typed.trim()}>{busy?t('plans.deleting'):t('plans.go.delete')}</button></div>
 </form></dialog>;
}
