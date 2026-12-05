'use client';
// REVIEWS_CCO Part 8 (D-141): the CCO's "Review the segments" and "Approve" — one table, one row per segment (Majaal
// B2B, Majaal B2C, Tika B2B, Tika B2C) with the same layout as the Reviews table: target, plan total, difference, value,
// vs last year, vs forecast, biggest change, status, waiting since, problems. Rows ready for the CCO first; segments not
// ready are greyed with the reason, never hidden. Above the table the same warning bar as Reviews says how many are
// ready, with "Approve all ready"; each ready row has Approve and Return to Admin (comment required). Approve asks first
// ("This is the final approval…") and stays on this page with "<segment> finalised." Open → the segment page (summary,
// then Director → Senior Manager → teams → people read-only with the Justifications). No CCO / CFO / CEO tiles, no
// "What to do next" box, no second list. Everything comes from GET /cycles/:id/approve; the server decides again
// on every action (segments.executiveApprove: order, stale hash, idempotency, the last step of the chain finalises).
import {useEffect,useState} from 'react';
import {CheckCircle2,AlertTriangle} from 'lucide-react';
import {useT} from '../i18n.js';
import {useConfirm,usePageParam} from '../ux.js';
import {Notice,useAction} from './common.js';
import {SegmentView,SegmentPill,SendBack,daysText} from './approval-bits.js';
import {approveBar} from '../../lib/ux/flow.mjs';
import {lydPlain,lydShort} from '../../lib/format.mjs';

const key=()=>crypto.randomUUID?crypto.randomUUID():String(Date.now());

export default function ApprovePage({api,data,session,onChange}){
 const {t,company,num,date,locale}=useT(),act=useAction(),[ui,confirm]=useConfirm(),c=data.cycle;
 const [hot,setHot]=useState([]),flashRows=cells=>{setHot(cells);setTimeout(()=>setHot(h=>h===cells?[]:h),4000);};
 const [o,setO]=useState(null),[nonce,setNonce]=useState(0),[pick,setPick]=usePageParam('segment'),[only]=usePageParam('segments'),[dlg,setDlg]=useState(null);
 useEffect(()=>{act.run(async()=>setO(await api(`cycles/${c.id}/approve`)));},[c.id,c.version,nonce]);
 if(!o)return act.error?<Notice error={act.error}/>:<p className="sub">{t('common.loading')}</p>;
 const cur=o.cycle.currency||'LYD',reload=(flash=null)=>{setNonce(n=>n+1);onChange?.(flash?{flash}:undefined);};   // Part 5 rule: stay here, with the message at the top
 const name=s=>`${company(s.company)} ${s.channel}`,and=locale==='ar'?' و':' and ',list=xs=>xs.length<2?xs.join(''):xs.slice(0,-1).join(locale==='ar'?'، ':', ')+and+xs.at(-1);
 if(pick&&o.segments.some(s=>s.cell===pick))return <section className="rv-page ap-page"><SegmentView key={pick} api={api} c={c} session={session} cell={pick} crumb={t('cco.crumb')} onBack={()=>{setPick(null);reload();}} onDone={(m,cell)=>{setPick(null);flashRows([cell]);reload(m);}}/></section>;
 const shown=only?o.segments.filter(s=>only.split(',').includes(s.cell)):o.segments;
 const bar=approveBar(shown),mine=bar.ready;
 const rows=[...shown].sort((a,b)=>(b.canApprove-a.canApprove)||(a.status==='FINALIZED')-(b.status==='FINALIZED'));
 const approve=async xs=>{if(!xs.length)return;const what=list(xs.map(name));
  if(!await confirm({title:t('cco.approve.title',{cells:what}),message:t('cco.approve.confirm',{cells:what}),confirmLabel:t('cco.approve')}))return;
  act.run(async()=>{await api(`cycles/${c.id}/segments/approve`,{method:'POST',data:{cells:xs.map(s=>s.cell),idempotencyKey:key()}});flashRows(xs.map(s=>s.cell));reload(t('cco.finalised',{cells:what}));});};
 const ret=comment=>{const s=dlg;setDlg(null);act.run(async()=>{await api(`cycles/${c.id}/segments/return`,{method:'POST',data:{cell:s.cell,comment,idempotencyKey:key()}});flashRows([s.cell]);reload(t('cco.returned',{cell:name(s)}));});};
 const dash=<span className="sub">—</span>;
 const qty=(v,unit)=>v===null||v===undefined?dash:<span title={`${lydPlain(v)} ${unit}`}>{lydShort(v)} <small className="sub">{unit}</small></span>;
 const val=v=>v===null||v===undefined?dash:<span title={`${lydPlain(v)} ${cur}`}>{lydShort(v)}</span>;
 const pct=(v,far)=>v===null||v===undefined?dash:<span className={'n rv-pct'+(far?' rv-far':'')}>{Number(v)>0?'+':''}{num(v,1)}%</span>;
 const why=s=>s.status==='BEING_SPLIT'?t('cco.why.split',{n:s.problemCount??0}):s.status==='AT_ADMIN'?t('cco.why.admin'):s.status==='FINALIZED'?t('cco.why.final'):null;
 return <section className="rv-page ap-page">{ui}
  <div className="sb-head"><div><h2>{t('cco.title')}</h2><p className="sub">{t('cco.intro')}</p></div>
   {only?<div className="actions"><button type="button" className="ghost" onClick={()=>{const u=new URL(window.location.href);u.searchParams.delete('segments');window.location.assign(u);}}>{t('cco.all')}</button></div>:null}</div>
  <Notice error={act.error} message={act.message}/>
  {act.details?.messages?<div className="notice error">{act.details.messages[locale]}</div>:null}
  <div className={'rb-bar tone-'+(bar.state==='ready'||bar.state==='final'?'green':'amber')} role="status" data-state={bar.state}>
   <div className="rb-main">{bar.state==='ready'||bar.state==='final'?<CheckCircle2 size={20} aria-hidden="true"/>:<AlertTriangle size={20} aria-hidden="true"/>}
    <p>{bar.state==='final'?<strong>{t('cco.bar.final')}</strong>:<>{mine.length?<strong>{t(mine.length===1?'cco.bar.ready.one':'cco.bar.ready.n',{n:mine.length})}</strong>:<strong>{t('cco.bar.none')}</strong>}
     {bar.splitting.length?<> {t('cco.bar.splitting',{cells:list(bar.splitting.map(name)),n:bar.splitting.length})}</>:null}
     {bar.atAdmin.length?<> {t('cco.bar.admin',{cells:list(bar.atAdmin.map(name)),n:bar.atAdmin.length})}</>:null}</>}</p>
    <span className="grow"/>{session.role==='CCO'&&mine.length?<button className="primary" disabled={act.busy} onClick={()=>approve(mine)}>{t('cco.approveAll')}</button>:null}</div></div>
  <div className="table-wrap"><table className="rv-list rv-sum cco-table">
   <thead><tr><th scope="col">{t('seg.col.segment')}</th><th scope="col" className="n">{t('cco.col.target')}</th><th scope="col" className="n">{t('cco.col.plan')}</th><th scope="col" className="n">{t('rv.x.diff')}</th>
    <th scope="col" className="n">{t('cco.col.value',{cur})}</th><th scope="col" className="n">{t('rv.x.worth',{cur})}</th><th scope="col" className="n">{t('rv.cmp.growth')}</th><th scope="col" className="n">{t('rv.cmp.vsF')}</th>
    <th scope="col">{t('rv.x.biggest')}</th><th scope="col">{t('rv.col.status')}</th><th scope="col">{t('rv.col.since')}</th><th scope="col">{t('rv.col.problems')}</th><th scope="col"><span className="sr-only">{t('cco.col.actions')}</span></th></tr></thead>
   <tbody>{rows.map(s=>{const ready=s.canApprove,w=ready?null:why(s);return <tr key={s.cell} className={(ready?'waiting':'cco-later')+(hot.includes(s.cell)?' rv-hot':'')} aria-disabled={!ready&&s.status!=='FINALIZED'?true:undefined}>
    <th scope="row"><button className="link" onClick={()=>setPick(s.cell)}>{name(s)}</button></th>
    <td className="n">{qty(s.targetVolume,s.unit)}<small className="sub rv-worth">{val(s.target)} {cur}</small></td>
    <td className="n">{qty(s.totalVolume,s.unit)}</td>
    <td className={'n'+(s.off?' rv-off':'')}>{s.differenceVolume===null?dash:s.off?qty(s.differenceVolume,s.unit):<span className="rv-ok">✓</span>}</td>
    <td className="n">{val(s.target)}</td><td className="n">{val(s.total)}</td>
    <td className="n">{pct(s.vsLastYear,s.farLastYear)}</td><td className="n">{pct(s.vsForecast,s.farForecast)}</td>
    <td>{s.biggest?<span className="rv-move"><bdi>{s.biggest.name}</bdi> {pct(s.biggest.pct,false)}</span>:dash}</td>
    <td><SegmentPill s={s}/>{w?<small className="sub cco-why">{w}</small>:null}</td>
    <td className="sub">{s.status==='FINALIZED'?'—':daysText(t,s.waitingFor?.since??s.since,'seg')}</td>
    <td>{s.status==='BEING_SPLIT'?<span className={'rv-count '+(s.problemCount?'amber':'muted')}>{s.problemCount?t('rv.problems.red',{n:s.problemCount}):t('rv.problems.none')}</span>:<span className="rv-count green">{t('rv.problems.none')}</span>}</td>
    <td className="cco-actions">{ready&&session.role==='CCO'?<><button className="primary small" disabled={act.busy} onClick={()=>approve([s])}>{t('cco.approve')}</button>
     <button className="danger small" disabled={act.busy} onClick={()=>setDlg(s)}>{t('cco.return')}</button></>:null}
     <button className="ghost small" onClick={()=>setPick(s.cell)}>{t('rv.open')}</button></td></tr>;})}</tbody>
  </table></div>
  {dlg?<SendBack name={t('acc.role.Admin')} plan={name(dlg)} draft="" busy={act.busy} onSend={ret} onClose={()=>setDlg(null)}/>:null}
 </section>;
}
