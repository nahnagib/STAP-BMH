'use client';
// UX slice 7 (D-92), per segment since D-112: Approve for the CCO / CFO / CEO. The segments waiting for me, one row
// each (segment, amount, vs last year, vs forecast, waiting since) with "Approve all", then every segment with its own
// stage pill. Opening one shows its plan read-only (SegmentView: what the Admin gave against their total, the checks,
// the Split screen with drill-down and trend) with Approve (CEO: approve and finalise) and Return to the Admin
// (comment required). Order is enforced per segment by the server (segments.executiveApprove: D-12, stale hash,
// idempotency, CEO → finalise the segment). Everything comes from GET /cycles/:id/approve.
import {useEffect,useState} from 'react';
import {CheckCircle2,Clock,Flag} from 'lucide-react';
import {useT} from '../i18n.js';
import {useConfirm,usePageParam} from '../ux.js';
import {Notice,useAction} from './common.js';
import {ExecLine,Tiles,SegmentView,SegmentPill,Amount,daysText} from './approval-bits.js';

const key=()=>crypto.randomUUID?crypto.randomUUID():String(Date.now());

export default function ApprovePage({api,data,session,onChange}){
 const {t,company,num,date,locale}=useT(),act=useAction(),[ui,confirm]=useConfirm(),c=data.cycle;
 const [o,setO]=useState(null),[nonce,setNonce]=useState(0),[pick,setPick]=usePageParam('segment');
 useEffect(()=>{act.run(async()=>setO(await api(`cycles/${c.id}/approve`)));},[c.id,c.version,nonce]);
 const cur=o?.cycle.currency||'LYD';
 if(!o)return act.error?<Notice error={act.error}/>:<p className="sub">{t('common.loading')}</p>;
 const reload=()=>{setNonce(n=>n+1);onChange?.();};
 const name=s=>`${company(s.company)} ${s.channel}`,pct=v=>v===null||v===undefined?'—':`${Number(v)>0?'+':''}${num(v,1)}%`;
 const stage=o.stage,mine=o.segments.filter(s=>s.canApprove),fin=o.cycle.status==='FINALIZED';
 const approveAll=async()=>{if(!mine.length)return;
  if(await confirm({title:t('seg.ap.approveAll'),message:`${t('seg.ap.confirmAll',{stage:t('stage.'+stage)})} ${mine.map(name).join(' · ')}`,confirmLabel:(c.approvalChain||['CCO']).at(-1)===stage?t('seg.ap.approveFinal'):t('seg.ap.approveAll')}))
   act.run(async()=>{await api(`cycles/${c.id}/segments/approve`,{method:'POST',data:{cells:mine.map(s=>s.cell),idempotencyKey:key()}});reload();},t('seg.ap.approved',{cells:mine.map(name).join(', ')}));};
 if(pick&&o.segments.some(s=>s.cell===pick))return <section className="rv-page ap-page"><SegmentView key={pick} api={api} c={c} session={session} cell={pick} crumb={t('seg.crumbAp')} onBack={()=>{setPick(null);reload();}} onDone={reload}/></section>;
 return <section className="rv-page ap-page">{ui}
  <div className="sb-head"><div><h2>{t('ap.title')}</h2><p className="sub">{t('ap.intro')}</p></div></div>
  <ExecLine executive={o.executive} status={o.cycle.status}/>
  <Notice error={act.error} message={act.message}/>
  {act.details?.messages?<div className="notice error">{act.details.messages[locale]}</div>:null}
  {stage?<section className="seg-mine" aria-labelledby="seg-mine-h">
   <div className={'rv-banner tone-'+(fin?'green':mine.length?'amber':'green')} role="status"><div className="rv-banner-head">
    {fin?<CheckCircle2 size={22} aria-hidden="true"/>:<Clock size={22} aria-hidden="true"/>}
    <div><h3 id="seg-mine-h">{fin?t('ap.finalized'):t('seg.ap.title')}</h3><p>{fin?t('ap.finalized.sub'):mine.length?null:t('seg.ap.none')}</p></div><span className="grow"/>
    {mine.length>1?<button className="primary" disabled={act.busy} onClick={approveAll}><Flag size={16} aria-hidden="true"/> {t('seg.ap.approveAll')}</button>:null}</div>
    {o.approveReason==='DUAL_ROLE'?<p className="sub">{t('ap.why.DUAL_ROLE')}</p>:null}</div>
   {mine.length?<div className="table-wrap"><table className="rv-list">
    <thead><tr><th scope="col">{t('seg.col.segment')}</th><th scope="col" className="n">{t('seg.col.amount')} ({cur})</th><th scope="col" className="n">{t('seg.col.ly')}</th><th scope="col" className="n">{t('seg.col.fc')}</th><th scope="col">{t('seg.col.since')}</th><th scope="col"><span className="sr-only">{t('seg.ap.open')}</span></th></tr></thead>
    <tbody>{mine.map(s=><tr key={s.cell} className="waiting">
     <th scope="row"><button className="link" onClick={()=>setPick(s.cell)}>{name(s)}</button> <SegmentPill s={s}/></th>
     <td className="n"><Amount v={s.total??s.target} cur={cur}/></td><td className="n">{pct(s.vsLastYear)}</td><td className="n">{pct(s.vsForecast)}</td>
     <td className="sub" title={s.waitingFor?.since?date(s.waitingFor.since):undefined}>{daysText(t,s.waitingFor?.since,'seg')}</td>
     <td><button className="primary small" onClick={()=>setPick(s.cell)}>{t('seg.ap.open')}</button></td></tr>)}</tbody></table></div>:null}
  </section>:null}
  <h3 className="tw-h">{t('seg.ap.all')}</h3>
  <Tiles tiles={o.tiles} cur={cur} selected={pick} onPick={setPick} segments={o.segments}/>
 </section>;
}
