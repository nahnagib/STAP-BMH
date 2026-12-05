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
import {SendBack,Timeline} from './approval-bits.js';
import {lydPlain,lydShort} from '../../lib/format.mjs';
import {reviewState,reviewMarks,problemWords,sendBackDraft,requestBar} from '../../lib/ux/flow.mjs';
import {apiUrl} from '../net.js';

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

function Review({api,c,session,nodeId,onBack,onChange,onActed}){
 const {t,date,company,locale,num}=useT(),act=useAction(),[ui,confirm]=useConfirm();
 const [r,setR]=useState(null),[all,setAll]=useState(false),[dlg,setDlg]=useState(false);
 const load=async()=>{const x=await api(`cycles/${c.id}/reviews/${nodeId}`);setR(x);return x;};
 useEffect(()=>{setR(null);act.run(load);},[nodeId,c.version]);
 if(!r)return act.error?<><button className="link back" onClick={onBack}>← {t('rv.back')}</button><Notice error={act.error}/></>:<p className="sub">{t('common.loading')}</p>;
 const cur=r.cycle.currency||'LYD',st=reviewState(r),marks=reviewMarks(r.problems);
 const words={say:t,locale,company,short:v=>lydShort(v),pct:v=>v===null||v===undefined?'—':`${Number(v)>0?'+':''}${num(v,1)}%`,cur};
 const shown=all?r.problems:r.problems.slice(0,SHOWN);
 // D-152: done → back to the list I came from (refetched, the message there, my row highlighted); without a list, stay here
 const post=(path,data,ok)=>act.run(async()=>{await api(`cycles/${c.id}/${path}`,{method:'POST',data:{idempotencyKey:key(),version:r.scope.version,...data}});onChange?.();
  if(onActed){onActed(ok,r.node.id);return;}await load();},onActed?undefined:ok);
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
    {r.auto?<span className="rv-tag rv-auto">{t('rv.auto',{role:t(r.auto.role==='MANAGER'?'alloc.role.MANAGER':r.auto.role==='DIRECTOR'?'node.DIRECTOR':'alloc.role.TEAM_LEADER')})}</span>
    :r.canAct?<div className="rv-actions"><button className="danger" disabled={act.busy} onClick={()=>setDlg(true)}>{t('rv.sendBack')}</button>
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

// REVIEWS_CCO Part 1: one warning bar above the Reviews table instead of the Request approval box under it. The
// state comes from requestBar (lib/ux/flow.mjs) over the server's preflight of my own plan; the problems themselves
// live in the table's Problems column only. Each name links to its row; Request approval sends the ready segments
// only (D-113) through the workflow engine with the versions this bar was built on.
function RequestBar({api,c,onGoRow,onDone,flash}){
 const {t,date,company,locale}=useT(),act=useAction(),[ui,confirm]=useConfirm();
 const [mine,setMine]=useState(null),[pf,setPf]=useState(null);
 const load=async()=>{const s=(await api(`cycles/${c.id}/scopes`)).filter(x=>x.allocates);setMine(s);
  const first=s[0]?.id||null;setPf(first?await api(`cycles/${c.id}/scopes/${first}/preflight`):null);};
 useEffect(()=>{act.run(load);},[c.id,c.version]);
 if(!mine)return act.error?<Notice error={act.error}/>:null;
 if(!pf)return null;
 const bar=requestBar(pf),segName=x=>x.cell&&x.company?`${company(x.company)} ${x.channel}`:pf.node.name;
 const and=locale==='ar'?' و':' and ',comma=locale==='ar'?'، ':', ',list=xs=>xs.length<2?xs.join(''):xs.slice(0,-1).join(comma)+and+xs.at(-1);
 const segs=!!pf.segments?.length;
 const names=w=>w.names.map((n,i)=><span key={(n.node||'')+i}>{i?(i===w.names.length-1?and:comma):null}
  {n.node?<button type="button" className="link" onClick={()=>onGoRow(n.node,w.cell)}><bdi>{n.name}</bdi></button>:<bdi>{n.name}</bdi>}</span>);
 const waitLine=w=><span className="rb-wait">{segs?<strong>{segName(w)}</strong>:null} {w.names.length?<>{t('rb.waitingFor')} {names(w)}</>:null}
  {w.other?<>{w.names.length?' · ':' '}<button type="button" className="link" onClick={()=>onGoRow(null,w.cell,w.problems.find(p=>p.code!=='CHILD_NOT_APPROVED')?.fix)}>{t('rb.other',{n:w.other})}</button></>:null}</span>;
 const request=async()=>{const cells=bar.ready.map(x=>x.cell).filter(Boolean),what=segs?list(bar.ready.map(segName)):pf.node.name;
  if(!await confirm({title:t('submit.button'),message:t('submit.confirm',{name:what}),confirmLabel:t('submit.button')}))return;
  act.run(async()=>{await api(`cycles/${c.id}/scopes/${pf.node.id}/submit`,{method:'POST',data:{version:pf.scope.version,planVersion:pf.cycle.planVersion,referenceVersion:pf.cycle.referenceVersion,...(segs?{cells}:{})}});
   await load();onDone?.(t('rb.requested',{what}));});};
 const tone=bar.state==='ready'||bar.state==='sent'?'green':bar.state==='locked'?'muted':'amber';
 const who=x=>['Admin','CCO'].includes(x)?t('rb.who.'+x):x;
 const sentLine=bar.sent?.length&&bar.state!=='sent'?<p className="sub">{bar.sent.map(x=>t('rb.segSent',{cell:segName(x),who:x.waitingFor?who(x.waitingFor):t('seg.stage.'+x.status)})).join(' · ')}</p>:null;
 const Icon=bar.state==='sent'||bar.state==='ready'?CheckCircle2:AlertTriangle;
 return <div className={'rb-bar tone-'+tone} role="status" aria-live="polite" data-state={bar.state}>{ui}
  {flash?<p className="rb-flash"><CheckCircle2 size={16} aria-hidden="true"/> <bdi>{flash}</bdi></p>:null}
  <Notice error={act.error}/>
  <div className="rb-main"><Icon size={20} aria-hidden="true"/>
   <p>{bar.state==='sent'?<>{bar.approved?t('rb.approved'):t('rb.sent',{date:bar.at?date(bar.at):'—'})} {bar.waitingFor?t('rb.waitingWho',{who:who(bar.waitingFor)}):null}</>
    :bar.state==='locked'?t('submit.why.'+bar.code)
    :bar.state==='ready'?<strong>{t('rb.allReady')}</strong>
    :bar.state==='partly'?<><strong>{t('rb.segReady',{cells:list(bar.ready.map(segName))})}</strong> {t('rb.still')} {bar.waiting.map((w,i)=><span key={i}>{i?' · ':''}{waitLine(w)}</span>)}</>
    :<><strong>{t(bar.n===1?'rb.fix.one':'rb.fix.n',{n:bar.n})}</strong> {bar.waiting.map((w,i)=><span key={i}>{i?' · ':''}{waitLine(w)}</span>)}</>}</p>
   <span className="grow"/>{bar.state==='ready'||bar.state==='partly'?<button className="primary" disabled={act.busy} onClick={request}>{t('submit.button')}</button>:null}</div>
  {sentLine}
 </div>;
}

// Sortable column keys of the Reviews table (REVIEWS_CCO Part 2).
const numOf=v=>v===null||v===undefined?null:Number(v);
const SORTS={plan:r=>(r.p.holder||r.p.name).toLowerCase(),segment:r=>`${r.sg?.company}${r.sg?.channel}`,given:r=>numOf(r.sg?.given),total:r=>numOf(r.sg?.total),diff:r=>r.sg?.off?Math.abs(numOf(r.sg.difference)):r.sg?.total==null?null:0,
 givenValue:r=>numOf(r.sg?.givenValue),worth:r=>numOf(r.sg?.totalValue),ly:r=>numOf(r.sg?.vsLastYear),fc:r=>numOf(r.sg?.vsForecast),big:r=>r.sg?.biggest?Math.abs(numOf(r.sg.biggest.pct)):null,
 status:r=>r.p.state,since:r=>r.p.since?new Date(r.p.since).getTime():null,problems:r=>r.p.problems};
function sortRows(rows,{key=null,dir=1}={}){
 if(!key||!SORTS[key])return rows;
 const f=SORTS[key];return [...rows].sort((a,b)=>{const x=f(a),y=f(b);if(x===y)return 0;if(x===null)return 1;if(y===null)return -1;return (x<y?-1:1)*dir;});
}

export default function ReviewPage({api,data,session,focus=null,onFix,onChange,flash=null}){
 const {t,date,company,locale,num}=useT(),act=useAction(),c=data.cycle;
 const [list,setList]=useState(null),[nonce,setNonce]=useState(0),[sort,setSort]=useState({key:null,dir:1}),[hot,setHot]=useState(null),[msg,setMsg]=useState(flash);
 useEffect(()=>{if(flash)setMsg(flash);},[flash]);
 // deep link: ?review=<scope> (also set by "Fix it" on the Submit page)
 const [node,setNode]=usePageParam('review');
 useEffect(()=>{if(focus?.scope&&focus.scope!==node)setNode(focus.scope);},[focus?.n]);
 useEffect(()=>{act.run(async()=>setList(await api(`cycles/${c.id}/reviews`)));},[c.id,c.version,nonce]);
 const acted=(m,id)=>{setNode(null);setMsg(m);setNonce(n=>n+1);setHot(`rv-${id}-`);setTimeout(()=>setHot(h=>h===`rv-${id}-`?null:h),4000);};
 if(node)return <Review api={api} c={c} session={session} nodeId={node} onBack={()=>{setNode(null);setNonce(n=>n+1);}} onChange={()=>{onChange?.();}} onActed={acted}/>;
 if(!list)return act.error?<Notice error={act.error}/>:<p className="sub">{t('common.loading')}</p>;
 const cur=list.cycle.currency||'LYD';
 // REVIEWS_CCO Part 2: one row per person × segment — what I gave them against their plan, rows waiting for me first
 const rows=sortRows(list.plans.flatMap(p=>(p.segments?.length?p.segments:[null]).map(sg=>({p,sg}))),sort);
 const dash=<span className="sub">—</span>;
 const qty=(v,unit)=>v===null||v===undefined?dash:<span title={`${lydPlain(v)} ${unit}`}>{lydShort(v)} <small className="sub">{unit}</small></span>;
 const val=v=>v===null||v===undefined?dash:<span title={`${lydPlain(v)} ${cur}`}>{lydShort(v)}</span>;
 const pct=(v,far)=>v===null||v===undefined?dash:<span className={'n rv-pct'+(far?' rv-far':'')} title={far?t('rv.far'):undefined}>{Number(v)>0?'+':''}{num(v,1)}%</span>;
 const goRow=(id,cell,fix)=>{if(!id){if(fix)onFix?.(fix);return;}const el=document.getElementById(`rv-${id}-${cell||''}`)||document.querySelector(`[id^="rv-${id}-"]`);
  if(el){el.scrollIntoView({behavior:'smooth',block:'center'});setHot(el.id);setTimeout(()=>setHot(null),2400);}};
 const th=(k,label,cls='')=><th scope="col" className={cls} aria-sort={sort.key===k?(sort.dir>0?'ascending':'descending'):undefined}>
  <button type="button" className="th-sort" onClick={()=>setSort(s=>({key:k,dir:s.key===k?-s.dir:1}))}>{label}{sort.key===k?(sort.dir>0?' ▲':' ▼'):''}</button></th>;
 const exportXlsx=()=>act.run(async()=>{const res=await fetch(apiUrl(`cycles/${c.id}/reviews/export?lang=${locale}`),{headers:session?.role?{'x-stap-role':session.role}:{}});
  if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||res.statusText);
  const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download='STAP-reviews.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
 return <section className="rv-page">
  <div className="sb-head"><div><h2>{t('rv.title')}</h2><p className="sub">{t('rv.intro')}</p></div>
   {list.plans.length?<div className="actions"><button type="button" className="ghost" onClick={exportXlsx}>{t('rv.export')}</button></div>:null}</div>
  <Notice error={act.error}/>
  <RequestBar api={api} c={c} flash={msg} onGoRow={goRow} onDone={m=>{setMsg(m);setNonce(n=>n+1);onChange?.();}}/>
  {!list.plans.length?<p className="sub">{t('rv.none')}</p>:<div className="table-wrap"><table className="rv-list rv-sum">
   <thead><tr>{th('plan',t('rv.col.plan'))}{th('segment',t('rv.col.segment'))}{th('given',t('rv.x.givenVol'),'n')}{th('total',t('rv.x.theirVol'),'n')}{th('diff',t('rv.x.diff'),'n')}
    {th('givenValue',t('rv.x.givenVal',{cur}),'n')}{th('worth',t('rv.x.worth',{cur}),'n')}{th('ly',t('rv.cmp.growth'),'n')}{th('fc',t('rv.cmp.vsF'),'n')}{th('big',t('rv.x.biggest'))}
    {th('status',t('rv.col.status'))}{th('since',t('rv.col.since'))}{th('problems',t('rv.col.problems'))}<th scope="col"><span className="sr-only">{t('rv.open')}</span></th></tr></thead>
   <tbody>{rows.map(({p,sg})=>{const id=`rv-${p.node}-${sg?.cell||''}`;return <tr key={id} id={id} className={(p.waiting?'waiting':'')+(hot&&(hot===id||id.startsWith(hot))?' rv-hot':'')}>
    <th scope="row"><button className="link" onClick={()=>setNode(p.node)}><bdi>{p.holder||p.name}</bdi></button>
     {p.waiting?<span className="rv-tag">{t('rv.waitingYou')}</span>:null}{p.auto?<span className="rv-tag rv-auto">{t('rv.auto',{role:t(p.auto.role==='MANAGER'?'alloc.role.MANAGER':p.auto.role==='DIRECTOR'?'node.DIRECTOR':'alloc.role.TEAM_LEADER')})}</span>:null}</th>
    <td>{sg?`${company(sg.company)} ${sg.channel}`:'—'}</td>
    <td className="n">{sg?qty(sg.given,sg.unit):dash}</td><td className="n">{sg?qty(sg.total,sg.unit):dash}</td>
    <td className={'n'+(sg?.off?' rv-off':'')}>{!sg||sg.total===null?dash:sg.off?qty(sg.difference,sg.unit):<span className="rv-ok" title={t('rv.x.within')}>✓</span>}</td>
    <td className="n">{sg?val(sg.givenValue):dash}</td><td className="n">{sg?val(sg.totalValue):dash}</td>
    <td className="n">{pct(sg?.vsLastYear,sg?.farLastYear)}</td><td className="n">{pct(sg?.vsForecast,sg?.farForecast)}</td>
    <td>{sg?.biggest?<span className="rv-move"><bdi>{sg.biggest.name}</bdi> {pct(sg.biggest.pct,false)}</span>:dash}</td>
    <td><span className={'rv-state rv-state-'+(p.state||'').toLowerCase()}>{t('rv.state.'+(p.state||'WORKING'))}</span></td>
    <td className="sub">{p.since?date(p.since):'—'}</td><td><Count p={p}/></td>
    <td><button className={p.waiting?'primary small':'ghost small'} onClick={()=>setNode(p.node)}>{t('rv.open')}</button></td></tr>;})}</tbody>
   {list.totals?.length?<tfoot>{list.totals.map(x=><tr key={x.cell} className="rv-total"><th scope="row">{t('rv.total')}</th><td>{company(x.company)} {x.channel}</td>
    <td className="n">{qty(x.given,x.unit)}</td><td className="n">{qty(x.total,x.unit)}</td><td/><td className="n">{val(x.givenValue)}</td><td className="n">{val(x.totalValue)}</td><td colSpan={7}/></tr>)}</tfoot>:null}
  </table></div>}
 </section>;
}
