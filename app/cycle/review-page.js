'use client';
// UX slice 6 (D-91): Reviews for the Director / Senior Manager / Manager — the plans sent to me (status pill and
// problem count) and one plan's review page, problems first: "Looks good" or "n things need attention" with each
// item in plain words naming the person/team; their total against what I gave them per company-channel (growth vs
// last year, vs forecast, the biggest changes vs forecast); then the Split Target grid read-only with the problem
// rows and the path to them marked and a "Problems only" filter (Excel export works the same). Approve and Send back
// go through the workflow engine (approve / return routes) with the scope version shown; Send back opens a dialog
// pre-filled with the plan and the detected problems (editable, required). Everything shown comes from the server
// (GET reviews, GET reviews/:node); nothing is re-checked here.
import {useEffect,useState} from 'react';
import {CheckCircle2,AlertTriangle,XCircle,CornerUpLeft,Clock} from 'lucide-react';
import {useT} from '../i18n.js';
import {useConfirm,usePageParam} from '../ux.js';
import {Chip,Notice,useAction} from './common.js';
import SplitScreen from './split-screen.js';
import SubmitTab from './submit-tab.js';
import {SendBack,Timeline} from './approval-bits.js';
import {lydPlain,lydShort} from '../../lib/format.mjs';
import {reviewState,reviewMarks,problemWords,sendBackDraft} from '../../lib/ux/flow.mjs';

const SHOWN=6;   // problems listed before "Show all"
const key=()=>crypto.randomUUID?crypto.randomUUID():String(Date.now());

function Amount({v,cur}){
 const {t}=useT();if(v===null||v===undefined)return <span className="sub">—</span>;
 return <span className="n" title={t('submit.exact',{amount:lydPlain(v),cur})}>{lydShort(v)}</span>;
}
function Pct({v}){
 const {num}=useT();if(v===null||v===undefined)return <span className="sub">—</span>;
 const x=Number(v);return <span className={'n rv-pct'+(x<0?' neg':'')}>{x>0?'+':''}{num(v,1)}%</span>;
}
// The problem count in the list: red = would block, amber = to check, green = none, grey = not sent yet.
function Count({p}){
 const {t}=useT();
 if(p.problems===null)return <span className="rv-count muted">{t('rv.problems.notSent')}</span>;
 if(!p.problems)return <span className="rv-count green"><CheckCircle2 size={14} aria-hidden="true"/> {t('rv.problems.none')}</span>;
 return <span className={'rv-count '+(p.red?'red':'amber')}><AlertTriangle size={14} aria-hidden="true"/> {p.red?t('rv.problems.red',{n:p.red}):t('rv.problems.n',{n:p.problems})}</span>;
}

function Review({api,c,session,nodeId,onBack,onChange}){
 const {t,date,company,locale,num}=useT(),act=useAction(),[ui,confirm]=useConfirm();
 const [r,setR]=useState(null),[all,setAll]=useState(false),[dlg,setDlg]=useState(false);
 const load=async()=>{const x=await api(`cycles/${c.id}/reviews/${nodeId}`);setR(x);return x;};
 useEffect(()=>{setR(null);act.run(load);},[nodeId,c.version]);
 if(!r)return act.error?<><button className="link back" onClick={onBack}>← {t('rv.back')}</button><Notice error={act.error}/></>:<p className="sub">{t('common.loading')}</p>;
 const cur=r.cycle.currency||'LYD',st=reviewState(r),marks=reviewMarks(r.problems);
 const words={say:t,locale,company,short:v=>lydShort(v),pct:v=>v===null||v===undefined?'—':`${Number(v)>0?'+':''}${num(v,1)}%`,cur};
 const shown=all?r.problems:r.problems.slice(0,SHOWN);
 const post=(path,data,ok)=>act.run(async()=>{await api(`cycles/${c.id}/${path}`,{method:'POST',data:{idempotencyKey:key(),version:r.scope.version,...data}});await load();onChange?.();},ok);
 const approve=async()=>{if(await confirm({title:t('rv.approve'),message:t('rv.confirmApprove',{name:r.node.name}),confirmLabel:t('rv.approve')}))post(`scopes/${r.node.id}/approve`,{},t('rv.done.approved'));};
 const sendBack=comment=>{setDlg(false);post('return',{node:r.node.id,comment},t('rv.done.sent'));};
 const Icon=st.state==='good'||st.state==='approved'?CheckCircle2:st.state==='sentBack'?CornerUpLeft:st.state==='notSent'?Clock:st.tone==='red'?XCircle:AlertTriangle;
 const head=st.state==='good'?t('rv.good'):st.state==='attention'?(st.n===1?t('rv.attention.one'):t('rv.attention.n',{n:st.n})):t('rv.'+st.state);
 const sub=st.state==='good'?t('rv.good.sub'):st.state==='attention'?t('rv.attention.'+st.tone)
  :st.state==='approved'?t('rv.approved.sub',{by:r.approval?.decidedBy||'—',date:date(r.approval?.decidedAt)})
  :st.state==='sentBack'?t('rv.sentBack.sub',{by:r.sentBack?.by||'—',date:date(r.sentBack?.at)})
  :t('rv.notSent.sub',{name:r.node.holder||r.node.name});
 const decided=['approved','sentBack'].includes(st.state);
 return <section className="rv-page">{ui}
  <div className="rv-top"><button className="link back" onClick={onBack}>← {t('rv.back')}</button></div>
  <div className="sb-head"><div><h2><bdi>{r.node.name}</bdi> <Chip kind="scope" value={r.scope.status}/></h2>
   <p className="sub">{r.node.holder?<bdi>{r.node.holder}</bdi>:null}{r.approval?.submittedAt?<> · {t('rv.col.sent')} {date(r.approval.submittedAt)}</>:null}</p></div></div>
  <Notice error={act.error} message={act.message}/>
  {act.details?.problems?<div className="notice error"><ul>{act.details.problems.map((p,i)=><li key={i}>{p.messages?.[locale]||p.message}</li>)}</ul></div>:null}

  {/* problems first */}
  <div className={'rv-banner tone-'+st.tone} role="status">
   <div className="rv-banner-head"><Icon size={22} aria-hidden="true"/><div><h3>{head}</h3><p>{sub}</p></div>
    <span className="grow"/>
    {r.canAct?<div className="rv-actions"><button className="danger" disabled={act.busy} onClick={()=>setDlg(true)}>{t('rv.sendBack')}</button>
     <button className="primary" disabled={act.busy} onClick={approve}>{t('rv.approve')}</button></div>
     :!decided&&st.state!=='notSent'?<small className="sub">{['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(r.cycle.status)?t('rv.notYours'):t('rv.closed')}</small>:null}</div>
   {st.state==='sentBack'&&r.sentBack?.comment?<blockquote className="rv-comment"><bdi>{r.sentBack.comment}</bdi></blockquote>:null}
   {r.problems.length&&st.state!=='sentBack'?<ul className="rv-problems">{shown.map((p,i)=><li key={i} className={'sev-'+p.severity}>
     <span className={'rv-dot rv-'+p.severity} aria-hidden="true"/><span>{problemWords(p,words)}</span></li>)}</ul>:null}
   {r.problems.length>SHOWN&&st.state!=='sentBack'?<button className="link small" onClick={()=>setAll(x=>!x)}>{all?t('rv.less'):t('rv.more',{n:r.problems.length})}</button>:null}
  </div>

  <Timeline items={r.timeline}/>
  {/* their total against what I gave them */}
  {r.comparison.length?<section className="rv-compare"><h3>{t('rv.cmp.title')} <Chip kind="scope" value={r.scope.status}/>{r.canAct?<small className="sub"> · {t('rv.waitingYou')}</small>:null}</h3><div className="table-wrap"><table className="xl-mini rv-cmp">
   <thead><tr><th scope="col">{t('rv.cmp.cell')}</th><th scope="col" className="n">{t('rv.cmp.givenVol')}</th><th scope="col" className="n">{t('rv.cmp.totalVol')}</th><th scope="col" className="n">{t('rv.cmp.diff')}</th>
    <th scope="col" className="n">{t('rv.cmp.given')} ({cur})</th><th scope="col" className="n">{t('rv.cmp.worth')} ({cur})</th>
    <th scope="col" className="n">{t('rv.cmp.growth')}</th><th scope="col" className="n">{t('rv.cmp.vsF')}</th><th scope="col">{t('rv.cmp.biggest')}</th></tr></thead>
   <tbody>{r.comparison.map(x=>{const off=!!x.off;return <tr key={x.cell}>
    <th scope="row">{company(x.company)} {x.channel}</th><td className="n"><Amount v={x.givenVolume} cur={x.unit}/> <small className="sub">{x.unit}</small></td><td className="n"><Amount v={x.totalVolume} cur={x.unit}/> <small className="sub">{x.unit}</small></td>
    <td className={'n'+(off?' rv-off':'')}>{off?<Amount v={x.differenceVolume} cur={x.unit}/>:x.differenceVolume===null?'—':'✓'}</td>
    <td className="n"><Amount v={x.given} cur={cur}/></td><td className="n"><Amount v={x.total} cur={cur}/></td>
    <td className="n"><Pct v={x.growth}/></td><td className="n"><Pct v={x.vsForecast}/></td>
    <td className="rv-moves">{x.biggest.length?x.biggest.map(m=><span key={m.node} className="rv-move" title={t('submit.exact',{amount:lydPlain(m.plan),cur})}><bdi>{m.name}</bdi> <Pct v={m.pct}/></span>):<span className="sub">—</span>}</td></tr>;})}</tbody>
  </table></div></section>:null}

  {/* split-redesign Part 6: the same table and trend as Split my target, read-only (drill-down by name), problems marked */}
  <section className="rv-grid"><h3>{t('rv.grid')}</h3>
   <SplitScreen key={nodeId+'|'+r.scope.version} api={api} cycleId={c.id} session={session} start={nodeId} readOnly marks={marks}/></section>
  {dlg?<SendBack name={r.node.holder||r.node.name} plan={r.node.name} draft={sendBackDraft(r,words)} busy={act.busy} onSend={sendBack} onClose={()=>setDlg(false)}/>:null}
 </section>;
}

export default function ReviewPage({api,data,session,focus=null,onFix,onChange}){
 const {t,date,company}=useT(),act=useAction(),c=data.cycle;
 const [list,setList]=useState(null),[nonce,setNonce]=useState(0);
 // deep link: ?review=<scope> (also set by "Fix it" on the Submit page)
 const [node,setNode]=usePageParam('review');
 useEffect(()=>{if(focus?.scope&&focus.scope!==node)setNode(focus.scope);},[focus?.n]);
 useEffect(()=>{act.run(async()=>setList(await api(`cycles/${c.id}/reviews`)));},[c.id,c.version,nonce]);
 if(node)return <Review api={api} c={c} session={session} nodeId={node} onBack={()=>{setNode(null);setNonce(n=>n+1);}} onChange={()=>{setNonce(n=>n+1);onChange?.();}}/>;
 if(!list)return act.error?<Notice error={act.error}/>:<p className="sub">{t('common.loading')}</p>;
 // SPLIT_FIXES Part 6 (D-138): one row per person and segment — what I gave them, their total, where it stands, since
 // when; the rows waiting for me first (server order). Under the list: Request approval for my own plan.
 const rows=list.plans.flatMap(p=>(p.segments?.length?p.segments:[null]).map(sg=>({p,sg})));
 const qty=(v,unit)=>v===null||v===undefined?'—':<span title={`${lydPlain(v)} ${unit}`}>{lydShort(v)} {unit}</span>;
 return <section className="rv-page">
  <div className="sb-head"><div><h2>{t('rv.title')}</h2><p className="sub">{t('rv.intro')}</p></div></div>
  {!list.plans.length?<p className="sub">{t('rv.none')}</p>:<div className="table-wrap"><table className="rv-list">
   <thead><tr><th scope="col">{t('rv.col.plan')}</th><th scope="col">{t('rv.col.segment')}</th><th scope="col" className="n">{t('rv.col.given')}</th><th scope="col" className="n">{t('rv.col.total')}</th>
    <th scope="col">{t('rv.col.status')}</th><th scope="col">{t('rv.col.since')}</th><th scope="col">{t('rv.col.problems')}</th><th scope="col"><span className="sr-only">{t('rv.open')}</span></th></tr></thead>
   <tbody>{rows.map(({p,sg})=><tr key={p.node+(sg?.cell||'')} className={p.waiting?'waiting':''}>
    <th scope="row"><button className="link" onClick={()=>setNode(p.node)}><bdi>{p.holder||p.name}</bdi></button>{p.holder?<small className="sub"> · <bdi>{p.name}</bdi></small>:null}
     {p.waiting?<span className="rv-tag">{t('rv.waitingYou')}</span>:null}</th>
    <td>{sg?`${company(sg.company)} ${sg.channel}`:'—'}</td>
    <td className="n">{sg?<>{qty(sg.given,sg.unit)}{sg.givenValue!==null?<small className="sub rv-worth">{lydShort(sg.givenValue)} {list.cycle.currency}</small>:null}</>:'—'}</td>
    <td className="n">{sg?<>{qty(sg.total,sg.unit)}{sg.totalValue!==null?<small className="sub rv-worth">{lydShort(sg.totalValue)} {list.cycle.currency}</small>:null}</>:'—'}</td>
    <td><span className={'rv-state rv-state-'+(p.state||'').toLowerCase()}>{t('rv.state.'+(p.state||'WORKING'))}</span></td>
    <td className="sub">{p.since?date(p.since):'—'}</td><td><Count p={p}/></td>
    <td><button className={p.waiting?'primary small':'ghost small'} onClick={()=>setNode(p.node)}>{t('rv.open')}</button></td></tr>)}</tbody>
  </table></div>}
  <section className="rv-request" aria-labelledby="rv-request-h"><h3 id="rv-request-h">{t('submit.title')}</h3>
   <SubmitTab api={api} data={data} session={session} onFix={onFix} onChange={()=>{setNonce(n=>n+1);onChange?.();}} embedded/></section>
 </section>;
}
