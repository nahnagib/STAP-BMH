'use client';
// UX slice 7 (D-92), per-segment since D-112: the Admin's Control Tower. Four company × channel tiles, each with its own
// stage pill (Being split · At Admin · With CCO … · Finalised · Returned by CFO, and since when); clicking one opens that
// segment's plan (Control Tower › Majaal B2B: what the Admin gave against their total, the checks, the Split screen
// read-only with drill-down and the trend) with "Approve and send to CCO" and "Send back to <owner>", and filters the
// people table and the problems to it. One line says how many segments are ready / still being split, with "Send all
// ready segments to CCO". Everything comes from GET /cycles/:id/tower; actions go through the workflow engine
// (POST segments/send, POST return). Nothing is re-checked here.
import {useEffect,useState} from 'react';
import {CheckCircle2,XCircle,Send} from 'lucide-react';
import {useT} from '../i18n.js';
import {Chip,Notice,useAction} from './common.js';
import {SendBack,ExecLine,Tiles,OwnerGroups,SegmentView,SegmentPill,useWords,daysText} from './approval-bits.js';
import {problemsByOwner,problemsOfTile,sendBackDraft} from '../../lib/ux/flow.mjs';
import {lydShort} from '../../lib/format.mjs';
import {useConfirm,usePageParam} from '../ux.js';
import GroupHome from './group-home.js';

const key=()=>crypto.randomUUID?crypto.randomUUID():String(Date.now());

export default function ControlTower({api,data,session,onChange,onFinal}){
 const {t,role,date,company}=useT(),act=useAction(),[ui,confirm]=useConfirm(),c=data.cycle;
 const [x,setX]=useState(null),[dlg,setDlg]=useState(null),[nonce,setNonce]=useState(0);
 const [pick,setPick]=usePageParam('segment');   // deep link: ?segment=<cell>
 useEffect(()=>{act.run(async()=>setX(await api(`cycles/${c.id}/tower`)));},[c.id,c.version,nonce]);
 const cur=x?.cycle.currency||'LYD',words=useWords(cur);
 if(!x)return act.error?<Notice error={act.error}/>:<p className="sub">{t('common.loading')}</p>;
 const reload=()=>{setNonce(n=>n+1);onChange?.();};
 const [doneMsg,setDone]=useState('');   // D-152: back on the Control Tower after an action in one segment, with its message
 const tile=x.tiles.find(y=>y.cell===pick),ps=tile?problemsOfTile(x.problems,tile):x.problems,groups=problemsByOwner(ps);
 const send=comment=>{const s=dlg.scope;setDlg(null);act.run(async()=>{await api(`cycles/${c.id}/return`,{method:'POST',data:{node:s.id,version:s.version,cell:pick||undefined,comment,idempotencyKey:key()}});reload();},t('rv.done.sent'));};
 const segName=s=>`${company(s.company)} ${s.channel}`;
 const ready=x.segments.filter(s=>s.ready),split=x.segments.filter(s=>s.status==='BEING_SPLIT');
 const up=x.segments.filter(s=>['PENDING_CCO','PENDING_CFO','PENDING_CEO'].includes(s.status)),fin=x.segments.filter(s=>s.status==='FINALIZED');
 const sendAll=async()=>{if(!ready.length)return;
  if(await confirm({title:t('seg.sendAll'),message:`${t('seg.sendAll.confirm')} ${ready.map(s=>`${segName(s)} (${lydShort(s.total??s.target)} ${cur})`).join(' · ')}`,confirmLabel:t('seg.send.yes')}))
   act.run(async()=>{await api(`cycles/${c.id}/segments/send`,{method:'POST',data:{cells:ready.map(s=>s.cell),idempotencyKey:key()}});reload();},t('seg.sent',{cells:ready.map(segName).join(', ')}));};
 const rows=pick?x.rows.filter(r=>r.cells?.includes(pick)):x.rows;
 const segOf=r=>x.segments.filter(s=>r.cells?.includes(s.cell));
 return <section className="rv-page tw-page">{ui}
  {/* REVIEWS_CCO Part 6 / 8.2: the Admin's Home — the group target boxes (total first, blue), then the Control Tower */}
  {pick?null:<GroupHome api={api} data={data} session={session} onOpenSegment={setPick} onApprovals={null} onFinal={onFinal}/>}
  <div className="sb-head"><div><h2>{t('tw.title')}</h2><p className="sub">{t('tw.intro')}</p></div></div>
  <Notice error={act.error} message={act.message}/>
  {x.prognosis?.stale&&session.role==='Admin'?<div className="notice warn" role="status"><span>{x.prognosis.reason==='NO_SOURCE'?t('sv.prog.noSource.admin'):t('sv.prog.stale',{what:t(x.prognosis.usedActuals?'sv.prog.actuals':'sv.prog.older'),date:x.prognosis.inForceAt?date(x.prognosis.inForceAt):'—'})}</span>
   {['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)?<button type="button" className="primary small" disabled={act.busy} onClick={async()=>{if(await confirm({title:t('tw.prog.refresh'),message:t('tw.prog.confirm'),confirmLabel:t('tw.prog.refresh')}))act.run(async()=>{await api(`cycles/${c.id}/forecasts/refresh`,{method:'POST',data:{reason:'Prognosis refreshed from the sales source in force'}});reload();},t('tw.prog.done'));}}>{t('tw.prog.refresh')}</button>:null}</div>:null}
  {act.details?.segments?<div className="notice error"><ul>{act.details.segments.map(s=><li key={s.cell}>{s.why?t(s.why.key,{...s.why.params,stage:s.why.params?.stage?t('seg.stage.'+s.why.params.stage):undefined}):s.cell}</li>)}</ul></div>:null}
  {/* D-112: the all-or-nothing technical gate is replaced by one line and a shortcut */}
  <div className={'rv-banner tw-gate tone-'+(ready.length?'green':'amber')} role="status"><div className="rv-banner-head">
   {ready.length?<CheckCircle2 size={22} aria-hidden="true"/>:<Send size={22} aria-hidden="true"/>}
   <div><h3>{[t('seg.summary.ready',{n:ready.length}),split.length?t('seg.summary.split',{n:split.length}):null,up.length?t('seg.summary.up',{n:up.length}):null,fin.length?t('seg.summary.final',{n:fin.length}):null].filter(Boolean).join(' · ')}</h3>
    {!ready.length?<p className="sub">{t('seg.sendAll.none')}</p>:null}</div><span className="grow"/>
   <button className="primary" disabled={!ready.length||act.busy} onClick={sendAll}>{t('seg.sendAll')}</button></div></div>
  {up.length||fin.length?<ExecLine executive={x.executive} status={x.cycle.status}/>:null}
  <Tiles tiles={x.tiles} cur={cur} selected={pick} onPick={setPick} segments={x.segments}/>
  {doneMsg&&!tile?<div className="notice" role="status">{doneMsg}</div>:null}{tile?<SegmentView key={pick} api={api} c={c} session={session} cell={pick} crumb={t('seg.crumb')} onBack={()=>setPick(null)} onDone={(m)=>{setPick(null);setDone(m);reload();}}/>:null}
  <section><h3 className="tw-h">{tile?t('seg.people',{cell:`${company(tile.company)} ${tile.channel}`}):t('tw.people')}</h3><div className="table-wrap"><table className="rv-list tw-rows">
   <thead><tr><th scope="col">{t('tw.col.person')}</th><th scope="col">{t('tw.col.plan')}</th><th scope="col">{t('seg.col.segment')}</th><th scope="col">{t('tw.col.step')}</th><th scope="col">{t('tw.col.since')}</th><th scope="col">{t('tw.col.status')}</th><th scope="col">{t('tw.col.problems')}</th></tr></thead>
   <tbody>{rows.map(r=><tr key={r.node}>
    <th scope="row" style={{paddingInlineStart:12+r.depth*18}}><bdi>{r.holder||'—'}</bdi> <small className="sub">{role(r.role)}</small></th>
    <td><bdi>{r.name}</bdi></td>
    <td>{segOf(r).map(s=><div key={s.cell} className="seg-cellline"><button type="button" className="link small" onClick={()=>setPick(s.cell)}>{segName(s)}</button> <SegmentPill s={s}/></div>)}</td>
    <td>{r.step==='done'?<span className="rv-count green"><CheckCircle2 size={14} aria-hidden="true"/> {t('tw.step.done')}</span>:r.step==='approved'?t('tw.step.waiting'):r.step?<>{t('step.'+r.step)}{r.status==='RETURNED_FOR_REVISION'?<small className="rv-count red"> · {t('tw.step.sentBack')}</small>:null}</>:'—'}</td>
    <td className="sub" title={r.since?date(r.since):undefined}>{daysText(t,r.since)}</td>
    <td><Chip kind="scope" value={r.status}/></td>
    <td>{r.problems?<a className="rv-count red" href={'#tw-owner-'+r.employeeKey}><XCircle size={14} aria-hidden="true"/> {r.problems}</a>:<span className="sub">0</span>}</td></tr>)}</tbody>
  </table></div></section>
  <section><h3 className="tw-h">{tile?t('tw.byOwnerIn',{cell:`${company(tile.company)} ${tile.channel}`}):t('tw.byOwner')}</h3>
   <OwnerGroups groups={groups} cur={cur} canSendBack={x.canSendBack} returnable={x.returnable} anchor collapse onSendBack={(scope,owner,list)=>setDlg({scope,owner,draft:sendBackDraft({node:{name:scope.name},problems:list},words)})}/></section>
  {dlg?<SendBack name={dlg.owner?.name||dlg.scope.name} plan={dlg.scope.name} draft={dlg.draft} busy={act.busy} onSend={send} onClose={()=>setDlg(null)}/>:null}
 </section>;
}
