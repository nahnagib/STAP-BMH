'use client';
// UX slice 7 (D-92): Approve for the CCO / CFO / CEO — problems first at group level. The CCO → CFO → CEO line with
// names and dates; one banner (my turn / waiting / finalized) with Approve; the company × channel tiles, green or red
// with the gap in words; a tile opens where its gap comes from (director → senior manager → manager → person, each
// plan with its owner) with "Send back to <owner>" pre-filled, and the plan grid read-only with the problem rows
// marked and a "Problems only" filter (the Split Target grid, D-88/D-91). Approve = POST executive/approve (D-12,
// stale hash, idempotency, CEO → finalize); Send back = POST return with the plan version shown (D-14 invalidation).
// Everything comes from GET /cycles/:id/approve; nothing is re-checked here.
import {useEffect,useState} from 'react';
import {CheckCircle2,AlertTriangle,Clock,Flag} from 'lucide-react';
import {useT} from '../i18n.js';
import {useConfirm} from '../ux.js';
import {Notice,useAction} from './common.js';
import PlanningTable from './planning-table.js';
import {SendBack,ExecLine,Tiles,OwnerGroups,useWords} from './approval-bits.js';
import {problemsByOwner,problemsOfTile,reviewMarks,sendBackDraft} from '../../lib/ux/flow.mjs';

const key=()=>crypto.randomUUID?crypto.randomUUID():String(Date.now());

// Where a tile's gap comes from: the owners and their plans, then the grid of the channel plan (drill with ▸).
export function Drill({api,c,o,tile,session,onSendBack,cur}){
 const {t,company}=useT(),ps=problemsOfTile(o.problems,tile),red=ps.filter(p=>p.severity==='red'),amber=ps.filter(p=>p.severity==='amber');
 const [grid,setGrid]=useState(tile.director?.id??null),[show,setShow]=useState(false);
 useEffect(()=>{setGrid(tile.director?.id??null);setShow(false);},[tile.cell]);
 const byId=new Map(o.scopes.map(s=>[s.id,s])),g=grid?byId.get(grid):null,can=o.canSendBack&&g&&o.returnable.includes(g.status);
 const open=id=>{if(byId.has(id)){setGrid(id);setShow(true);}};
 return <section className="ap-drill" aria-labelledby="ap-drill-h">
  <h3 id="ap-drill-h">{t(red.length?'ap.drill.title':'ap.drill.titleOk',{cell:`${company(tile.company)} ${tile.channel}`})}</h3>
  {red.length?<OwnerGroups groups={problemsByOwner(red)} cur={cur} canSendBack={o.canSendBack} returnable={o.returnable} onSendBack={onSendBack} onOpen={open} showAmber={false}/>
   :<p className="sub">{t('ap.drill.none')}</p>}
  {amber.length?<details className="ap-amber"><summary><span className="rv-dot rv-amber" aria-hidden="true"/>{t('ap.drill.amber',{n:amber.length})}</summary>
   <OwnerGroups groups={problemsByOwner(amber)} cur={cur} canSendBack={o.canSendBack} returnable={o.returnable} onSendBack={onSendBack} onOpen={open}/></details>:null}
  {/* the plan grid read-only (problem rows marked, "Problems only" filter): closed until asked for or a path is clicked */}
  {grid?<details className="rv-grid ap-gridbox" open={show} onToggle={e=>setShow(e.currentTarget.open)}><summary>{t('ap.gridShow')}</summary>{show?<><div className="ap-grid-head"><h3>{t('ap.grid',{name:g?.name||tile.director?.name||''})}</h3>
    {grid!==tile.director?.id?<button type="button" className="link small" onClick={()=>setGrid(tile.director.id)}>← <bdi>{tile.director.name}</bdi></button>:null}
    <span className="grow"/>
    {can?<button type="button" className="danger small" onClick={()=>onSendBack(g,g.owner,problemsOfTile(o.problems,tile).filter(p=>p.scope.id===g.id))}>{t('ap.sendBackTo',{name:g.owner?.name||g.name})}</button>:null}</div>
   <PlanningTable key={grid} api={api} cycleId={c.id} nodeId={grid} role={session.role} readOnly marks={reviewMarks(ps)} hideHead onOpen={open}/></>:null}</details>:null}
 </section>;
}

export default function ApprovePage({api,data,session,onChange}){
 const {t}=useT(),act=useAction(),[ui,confirm]=useConfirm(),c=data.cycle;
 const [o,setO]=useState(null),[pick,setPick]=useState(null),[dlg,setDlg]=useState(null),[nonce,setNonce]=useState(0);
 useEffect(()=>{act.run(async()=>setO(await api(`cycles/${c.id}/approve`)));},[c.id,c.version,nonce]);
 const cur=o?.cycle.currency||'LYD',words=useWords(cur);
 if(!o)return act.error?<Notice error={act.error}/>:<p className="sub">{t('common.loading')}</p>;
 const reload=()=>{setNonce(n=>n+1);onChange?.();};
 const red=o.tiles.filter(x=>x.state==='red').length,na=o.tiles.filter(x=>x.state==='na').length,mine=!!o.stage&&o.cycle.status==='PENDING_'+o.stage;
 const fin=o.cycle.status==='FINALIZED',current=o.executive.find(e=>o.cycle.status==='PENDING_'+e.stage);
 const tone=fin?'green':red?'red':na?'amber':'green',Icon=fin||!red&&!na?CheckCircle2:red?AlertTriangle:Clock;
 const head=fin?t('ap.finalized'):red?t(red===1?'ap.red.one':'ap.red.n',{n:red}):na?t('ap.na',{n:na}):t('ap.green',{n:o.tiles.length});
 const sub=fin?t('ap.finalized.sub'):mine?(o.stage==='CEO'?t('ap.mine.ceo'):t('ap.mine')):current?t('ap.waitingFor',{stage:t('stage.'+current.stage),name:current.holders.join(', ')||'—'})
  :t('ap.notYet',{status:t('status.'+o.cycle.status)});
 const approve=async()=>{
  if(!await confirm({title:t('ap.approve'),message:t(o.stage==='CEO'?'ap.confirm.ceo':'ap.confirm',{stage:t('stage.'+o.stage)}),confirmLabel:t('ap.approve')}))return;
  act.run(async()=>{await api(`cycles/${c.id}/executive/approve`,{method:'POST',data:{idempotencyKey:key()}});reload();},t('rv.done.approved'));
 };
 const sendBack=(scope,owner,ps)=>setDlg({scope,owner,draft:sendBackDraft({node:{name:scope.name},problems:ps},words)});
 const send=comment=>{const s=dlg.scope;setDlg(null);act.run(async()=>{await api(`cycles/${c.id}/return`,{method:'POST',data:{node:s.id,version:s.version,comment,idempotencyKey:key()}});setPick(null);reload();},t('rv.done.sent'));};
 const tile=o.tiles.find(x=>x.cell===pick);
 return <section className="rv-page ap-page">{ui}
  <div className="sb-head"><div><h2>{t('ap.title')}</h2><p className="sub">{t('ap.intro')}</p></div></div>
  <ExecLine executive={o.executive} status={o.cycle.status}/>
  <Notice error={act.error} message={act.message}/>
  {act.details?.problems?<div className="notice error"><ul>{act.details.problems.map((p,i)=><li key={i}>{p.messages?.[words.locale]||p.message}</li>)}</ul></div>:null}
  <div className={'rv-banner tone-'+tone} role="status">
   <div className="rv-banner-head"><Icon size={22} aria-hidden="true"/><div><h3>{head}</h3><p>{sub}</p></div><span className="grow"/>
    {mine||o.approveReason==='DUAL_ROLE'?<div className="rv-actions"><span title={o.canApprove?undefined:t('ap.why.'+o.approveReason)}>
     <button className="primary" disabled={!o.canApprove||act.busy} onClick={approve}><Flag size={16} aria-hidden="true"/> {o.stage==='CEO'?t('ap.approveFinal'):t('ap.approve')}</button></span></div>:null}</div>
   {!o.canApprove&&o.approveReason==='DUAL_ROLE'?<p className="sub">{t('ap.why.DUAL_ROLE')}</p>:null}
   {mine&&red?<p className="ap-hint">{t('ap.redHint')}</p>:null}
  </div>
  <Tiles tiles={o.tiles} cur={cur} selected={pick} onPick={setPick}/>
  {tile?<Drill api={api} c={c} o={o} tile={tile} session={session} onSendBack={sendBack} cur={cur}/>:<p className="sub ap-pick">{t('ap.pickTile')}</p>}
  {dlg?<SendBack name={dlg.owner?.name||dlg.scope.name} plan={dlg.scope.name} draft={dlg.draft} busy={act.busy} onSend={send} onClose={()=>setDlg(null)}/>:null}
 </section>;
}
