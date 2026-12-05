'use client';
// Pieces shared by Reviews (slice 6), Submit (slice 5), the executives' Approve page and the Admin's Control Tower
// (slice 7, D-92): amounts (lydShort, exact lydPlain on hover), the "Send back" dialog with its required comment, the
// compact approval timeline, the executive approval line (the configured chain, D-141), the company × channel tiles and the problems grouped by the
// person who fixes them. Everything shown comes from the server; nothing is re-checked here.
import {useEffect,useRef,useState} from 'react';
import {CheckCircle2,AlertTriangle,XCircle,CornerUpLeft,Circle,MinusCircle} from 'lucide-react';
import {useT} from '../i18n.js';
import {lydPlain,lydShort} from '../../lib/format.mjs';
import {tileText,execSteps,problemWords,daysSince,sendBackDraft} from '../../lib/ux/flow.mjs';
import {useConfirm} from '../ux.js';
import {Notice,useAction} from './common.js';
import SplitScreen from './split-screen.js';

export function Amount({v,cur='LYD'}){
 const {t}=useT();if(v===null||v===undefined)return <span className="sub" title={t('common.na')}>{t('common.na')}</span>;
 return <span className="n" title={t('submit.exact',{amount:lydPlain(v),cur})}>{lydShort(v)}</span>;
}
// The words options for problemWords / sendBackDraft (lib/ux/flow.mjs).
export function useWords(cur='LYD'){
 const {t,locale,company,num}=useT();
 return {say:t,locale,company,short:v=>lydShort(v),pct:v=>v===null||v===undefined?'—':`${Number(v)>0?'+':''}${num(v,1)}%`,cur};
}

// "Send back to <name>": the plan, a comment pre-filled with the problems (required, editable).
export function SendBack({name,plan,draft,busy,onSend,onClose}){
 const {t}=useT(),[text,setText]=useState(draft),ref=useRef(null),area=useRef(null);
 useEffect(()=>{ref.current?.showModal();area.current?.focus();},[]);
 const empty=!text.trim();
 return <dialog ref={ref} className="confirm-dialog rv-dialog" aria-labelledby="rv-dlg-title" onCancel={e=>{e.preventDefault();onClose();}}>
  <form onSubmit={e=>{e.preventDefault();if(!empty)onSend(text.trim());}}>
   <div className="dialog-body">
    <h2 id="rv-dlg-title">{t('rv.dlg.title',{name})}</h2>
    <p className="rv-dlg-scope"><span className="sub">{t('rv.dlg.scope')}:</span> <strong><bdi>{plan}</bdi></strong></p>
    <label className="field"><span>{t('rv.dlg.comment')}</span>
     <textarea ref={area} rows={8} required value={text} onChange={e=>setText(e.target.value)} aria-describedby="rv-dlg-hint"/></label>
    <p id="rv-dlg-hint" className="sub">{empty?t('rv.dlg.empty'):t('rv.dlg.hint')}</p>
   </div>
   <div className="dialog-actions"><button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button>
    <button type="submit" className="danger" disabled={empty||busy}>{t('rv.sendBack')}</button></div>
  </form></dialog>;
}

// The approval timeline of one plan, newest first, compact (restored for field roles, D-92).
export function Timeline({items=[]}){
 const {t,date,role}=useT();if(!items.length)return null;
 return <details className="ap-timeline"><summary>{t('ap.timeline',{n:items.length})}</summary>
  <ol>{items.map((x,i)=><li key={i}><span className="sub">{date(x.at)}</span> <strong>{t('act.'+x.action,{role:role(x.role)})}</strong>
   {x.actor?<> · <bdi>{x.actor}</bdi> <span className="sub">({role(x.role)})</span></>:null}
   {x.version>1?<span className="sub"> · {t('common.version',{v:x.version})}</span>:null}
   {x.comment?<q className="ap-tl-comment"><bdi>{x.comment}</bdi></q>:null}</li>)}</ol></details>;
}

// The executive approval line (the configured chain, D-141) with names and dates.
export function ExecLine({executive,status}){
 const {t,date}=useT(),steps=execSteps(executive,status);
 const icon={done:CheckCircle2,current:Circle,returned:CornerUpLeft,todo:MinusCircle};
 return <ol className="ap-line" aria-label={t('ap.line')}>{steps.map(s=>{const I=icon[s.state];return <li key={s.stage} className={'ap-step '+s.state} aria-current={s.state==='current'?'step':undefined}>
  <I size={18} aria-hidden="true"/><div><strong>{t('stage.'+s.stage)}</strong>
   <small>{s.state==='done'?<><bdi>{s.by||'—'}</bdi> · {date(s.at)}</>
    :s.state==='current'?<>{t('ap.step.waiting')}{s.holders?.length?<> · <bdi>{s.holders.join(', ')}</bdi></>:null}{s.since?<> · {t('ap.step.since',{date:date(s.since)})}</>:null}</>
    :s.state==='returned'?<>{t('ap.step.returned')}{s.by?<> · <bdi>{s.by}</bdi></>:null}</>
    :<>{s.holders?.length?<bdi>{s.holders.join(', ')}</bdi>:t('ap.step.todo')}</>}</small></div></li>;})}</ol>;
}

// D-112: a segment's own stage — Being split · At Admin · With CCO … · Finalised · Returned by CFO — with since when.
export function SegmentPill({s}){
 const {t,date}=useT();if(!s)return null;
 const tone=s.status==='FINALIZED'?'done':s.returned?'returned':s.status==='BEING_SPLIT'?'todo':'current';
 const since=s.waitingFor?.since??s.since;
 return <span className={'seg-pill '+tone} title={since?date(since):undefined}>{s.returned?t('seg.pill.returned',{role:t('stage.'+s.returned.role)}):t('seg.stage.'+s.status)}
  {since&&s.status!=='FINALIZED'?<small> · {t('seg.pill.since',{when:daysText(t,since,'seg')})}</small>:null}</span>;
}
// The company × channel tiles: green / red with the gap in words; with `segments`, each tile carries its stage pill.
export function Tiles({tiles,cur,selected,onPick,segments=null}){
 const {t,company}=useT();
 return <div className="ap-tiles" role="list">{tiles.map(x=>{const w=tileText(x),I=x.state==='green'?CheckCircle2:x.state==='red'?XCircle:AlertTriangle,on=selected===x.cell;
  return <button key={x.cell} type="button" role="listitem" className={'ap-tile '+x.state+(on?' on':'')} aria-pressed={on} onClick={()=>onPick?.(on?null:x.cell)}>
   <span className="ap-tile-name">{company(x.company)} {x.channel}</span>
   {segments?<SegmentPill s={segments.find(y=>y.cell===x.cell)}/>:null}
   <span className="ap-tile-gap"><I size={20} aria-hidden="true"/> {w.amount!==null?<>{t(w.key+'.pre')}<Amount v={w.amount} cur={x.unit}/> {x.unit} {t(w.key)}</>:t(w.key,{n:w.n})}</span>
   {/* D-119: target and plan in volume (the checked number) with what it is worth in value */}
   <span className="ap-tile-sub">{t('ap.tile.target')} <Amount v={x.targetVolume} cur={x.unit}/> {x.unit} (<Amount v={x.target} cur={cur}/> {cur}) · {t('ap.tile.planned')} <Amount v={x.plannedVolume} cur={x.unit}/> {x.unit} (<Amount v={x.planned} cur={cur}/> {cur})</span>
   {x.red&&w.key!=='ap.tile.problems'?<span className="ap-tile-sub red">{t('ap.tile.problems',{n:x.red})}</span>:x.amber?<span className="ap-tile-sub amber">{t('ap.tile.amber',{n:x.amber})}</span>:null}
  </button>;})}</div>;
}

// Problems grouped by the person who fixes them (problemsByOwner), each plan with its path and "Send back to …".
export function OwnerGroups({groups,cur,canSendBack,returnable=[],onSendBack,onOpen,anchor=false,showAmber=true,collapse=false}){
 const {t,role}=useT(),words=useWords(cur);
 if(!groups.length)return <p className="sub">{t('ap.noProblems')}</p>;
 // collapse: each owner folds (the first two open) so a long list stays readable (Control Tower)
 const wrap=(g,i,children)=>{const id=anchor&&g.owner?.employeeKey?'tw-owner-'+g.owner.employeeKey:undefined;
  const k=g.owner?.employeeKey??'none';return collapse?<details key={k} className="ap-owner" id={id} open={i<2}>{children}</details>:<section key={k} className="ap-owner" id={id}>{children}</section>;};
 const H=collapse?'summary':'h4';   // the path shown is the path to the plan itself
 return <div className="ap-owners">{groups.map((g,i)=>wrap(g,i,<>
  <H className={'ap-owner-h'+(collapse?' ap-owner-sum':'')}><bdi>{g.owner?.name||t('ap.noOwner')}</bdi>{g.owner?.acting?<small className="sub"> ({t('sv.actingAs',{role:t(g.owner.acting==='MANAGER'?'alloc.role.MANAGER':'alloc.role.TEAM_LEADER')})})</small>:g.owner?.role?<small className="sub"> · {role(g.owner.role)}</small>:null}
   <span className="ap-counts">{g.red?<span className="rv-count red">{t('rv.problems.red',{n:g.red})}</span>:null}{g.amber&&showAmber?<span className="rv-count amber">{t('rv.problems.n',{n:g.amber})}</span>:null}</span></H>
  {g.scopes.map(s=>{const ps=showAmber?s.problems:s.problems.filter(p=>p.severity==='red');if(!ps.length)return null;
   const full=ps[0].path,at=full.findIndex(x=>x.id===s.scope.id),path=at<0?[s.scope]:full.slice(0,at+1),can=canSendBack&&returnable.includes(s.scope.status);
   return <div key={s.scope.id} className="ap-scope">
    <div className="ap-scope-head"><nav className="ap-path" aria-label={t('ap.path')}>{path.map((x,i)=><span key={x.id}>{i?<span aria-hidden="true" className="ap-sep"> › </span>:null}
      {onOpen?<button type="button" className="link small" onClick={()=>onOpen(x.id)}><bdi>{x.name}</bdi></button>:<bdi>{x.name}</bdi>}</span>)}</nav>
     {can?<button type="button" className="danger small" onClick={()=>onSendBack(s.scope,g.owner,ps)}>{t('ap.sendBackTo',{name:g.owner?.name||s.scope.name})}</button>:null}</div>
    <ul className="rv-problems">{ps.map((p,i)=><li key={i} className={'sev-'+p.severity}><span className={'rv-dot rv-'+p.severity} aria-hidden="true"/><span>{problemWords(p,words)}</span></li>)}</ul>
   </div>;})}
 </>))}</div>;
}
export const daysText=(t,at,ns='tw')=>{const d=daysSince(at);return d===null?t('common.na'):d===0?t(ns+'.today'):t(ns+'.days',{n:d});};

// D-112: one segment's plan for the Admin (Control Tower) or an executive (Approve): what they gave against the
// total, the checks in plain words, far-from-forecast rows (information only), the Split screen read-only for this
// company-channel (rows, drill-down, seasonality, trend), the segment's timeline, and the buttons of the viewer's
// stage. Everything comes from GET segments/:cell; the server decides again on every action.
export function SegmentView({api,c,session,cell,crumb,onBack,onDone}){
 const {t,company,role,num}=useT(),act=useAction(),[ui,confirm]=useConfirm(),words=useWords();
 const [x,setX]=useState(null),[dlg,setDlg]=useState(null);
 const load=async()=>setX(await api(`cycles/${c.id}/segments/${cell}`));
 useEffect(()=>{setX(null);act.run(load);},[cell,c.version]);
 if(!x)return act.error?<><button className="link back" onClick={onBack}>← {crumb}</button><Notice error={act.error}/></>:<p className="sub">{t('common.loading')}</p>;
 const s=x.segment,cur=x.cycle.currency||'LYD',name=`${company(s.company)} ${s.channel}`,w={...words,cur};
 const pct=v=>v===null||v===undefined?'—':`${Number(v)>0?'+':''}${num(v,1)}%`;
 const why=s.why?t(s.why.key,{...s.why.params,cell:name,stage:s.why.params?.stage?t('seg.stage.'+s.why.params.stage):undefined}):null;
 const done=async msg=>{if(onDone){onDone(msg,cell);return;}await load();act.setMessage(msg);};   // D-152: back to the table
 const post=(path,data)=>api(`cycles/${c.id}/${path}`,{method:'POST',data:{idempotencyKey:crypto.randomUUID?crypto.randomUUID():String(Date.now()),...data}});
 const send=async()=>{if(await confirm({title:t('seg.send'),message:t('seg.send.confirm',{cell:name,amount:lydShort(s.total??s.target),cur}),confirmLabel:t('seg.send.yes')}))
  act.run(async()=>{await post('segments/send',{cells:[cell],versions:{[cell]:s.version}});await done(t('seg.sent',{cells:name}));});};
 // D-141: the last step of the approval chain (the CCO by default) is the final approval
 const isFinal=(c.approvalChain||['CCO']).at(-1)===session.role;
 const approve=async()=>{const ceo=isFinal;if(await confirm({title:ceo?t('seg.ap.approveFinal'):t('seg.ap.approve'),message:t(ceo?'seg.ap.confirm.final':'seg.ap.confirm',{cell:name,stage:t('stage.'+session.role)}),confirmLabel:ceo?t('seg.ap.approveFinal'):t('seg.ap.approve')}))
  act.run(async()=>{await post('segments/approve',{cells:[cell]});await done(t('seg.ap.approved',{cells:name}));});};
 const sendDlg=comment=>{const d=dlg;setDlg(null);act.run(async()=>{
  if(d.kind==='return')await post('segments/return',{cell,comment});else await post('return',{node:s.director.id,cell,comment});
  await done(d.kind==='return'?t('seg.ap.returned'):t('seg.sentBack',{name:d.name}));});};
 const owner=s.director?.holder||s.director?.name||'—';
 const draft=sendBackDraft({node:{name},problems:x.problems.map(p=>({...p,severity:'red'}))},w)||t('rev.draft.none',{name});
 return <section className="seg-view" aria-labelledby="seg-h">{ui}
  <nav className="sv-crumbs" aria-label={t('sv.crumbs')}><ol><li><button type="button" className="link" onClick={onBack}>{crumb}</button></li><li><strong aria-current="page">{name}</strong></li></ol></nav>
  <div className="sb-head"><div><h2 id="seg-h">{name} <SegmentPill s={s}/></h2>
   <p className="sub">{s.director?<>{t('seg.ownerOf',{name:owner})} · </>:null}{s.waitingFor?.names?.length?t('seg.ap.notYours',{who:s.waitingFor.names.join(', ')}):null}</p></div></div>
  <Notice error={act.error} message={act.message}/>
  {act.details?.checks?<div className="notice error"><ul>{act.details.checks.map(k=><li key={k.code}>{t('seg.check.'+k.code)}</li>)}</ul></div>:null}
  {act.details?.messages?<div className="notice error">{act.details.messages[w.locale]}</div>:null}
  {s.returned?<blockquote className="rv-comment"><strong>{t('seg.returnedBy',{role:t('stage.'+s.returned.role)})}</strong> <bdi>{s.returned.comment}</bdi></blockquote>:null}
  <section className="rv-compare"><h3>{t('seg.cmp.title')}</h3><div className="table-wrap"><table className="xl-mini rv-cmp">
   <thead><tr><th scope="col" className="n">{t('seg.cmp.targetVol')} ({s.unit})</th><th scope="col" className="n">{t('seg.cmp.totalVol')} ({s.unit})</th><th scope="col" className="n">{t('seg.cmp.diff')} ({s.unit})</th>
    <th scope="col" className="n">{t('seg.cmp.target')} ({cur})</th><th scope="col" className="n">{t('seg.cmp.worth')} ({cur})</th><th scope="col" className="n">{t('seg.cmp.valueGap')}</th><th scope="col" className="n">{t('seg.cmp.ly')}</th><th scope="col" className="n">{t('seg.cmp.fc')}</th></tr></thead>
   <tbody><tr><td className="n"><Amount v={s.targetVolume} cur={s.unit}/></td><td className="n"><Amount v={s.totalVolume} cur={s.unit}/></td>
    <td className={'n'+(s.off?' rv-off':'')}>{s.differenceVolume===null?'—':!s.off?'✓':<Amount v={s.differenceVolume} cur={s.unit}/>}</td>
    <td className="n"><Amount v={s.target} cur={cur}/></td><td className="n"><Amount v={s.total} cur={cur}/></td>
    <td className="n sub">{s.difference===null?'—':<Amount v={s.difference} cur={cur}/>}</td>
    <td className="n">{pct(s.vsLastYear)}</td><td className="n">{pct(s.vsForecast)}</td></tr></tbody></table></div></section>
  <section className="seg-checks"><h3>{t('seg.checks')}</h3><ul>{x.checks.map(k=>{const I=k.ok?CheckCircle2:k.info?AlertTriangle:XCircle;
   return <li key={k.code} className={k.ok?'ok':k.info?'info':'bad'}><I size={16} aria-hidden="true"/> {t('seg.check.'+k.code)}
    {!k.ok&&k.info?<small className="sub"> · {t('seg.check.missing',{n:k.items.length})}</small>:null}
    {!k.ok&&k.items?.length&&!k.info?<small className="sub"> · {k.items.map(i=>i.name).join(', ')}</small>:null}
    {!k.ok&&k.problems?.length?<ul className="rv-problems">{k.problems.map((p,i)=><li key={i} className="sev-red"><span className="rv-dot rv-red" aria-hidden="true"/><span>{problemWords({...p,severity:'red'},w)}</span></li>)}</ul>:null}</li>;})}</ul>
   {x.flags.length?<details className="ap-amber"><summary><span className="rv-dot rv-amber" aria-hidden="true"/>{t('seg.flags',{n:x.flags.length})}</summary>
    <ul className="rv-problems">{x.flags.map((f,i)=><li key={i} className="sev-amber"><span className="rv-dot rv-amber" aria-hidden="true"/><span>{problemWords({...f,code:'FAR_FROM_FORECAST',warning:f.code,severity:'amber'},w)}</span></li>)}</ul></details>:null}</section>
  <div className="rv-actions seg-actions">
   {s.canSend||session.role==='Admin'?<>{!s.canSend||!s.ready?<small className="sub send-why" id="seg-why">{why}</small>:null}
    <span aria-describedby={s.ready?undefined:'seg-why'}><button className="primary" disabled={!s.ready||act.busy} onClick={send}>{t('seg.send')}</button></span>
    {s.canSendBack&&s.director?<button className="danger" disabled={act.busy} onClick={()=>setDlg({kind:'back',name:owner})}>{t('seg.sendBackTo',{name:owner})}</button>:null}</>:null}
   {s.canReturn?<button className="danger" disabled={act.busy} onClick={()=>setDlg({kind:'return',name:role('Admin')})}>{t('seg.ap.return')}</button>:null}
   {s.canReturn?<span title={s.canApprove?undefined:t('ap.why.'+(s.approveWhy||'NOT_YOUR_TURN'))}><button className="primary" disabled={!s.canApprove||act.busy} onClick={approve}>{isFinal?t('seg.ap.approveFinal'):t('seg.ap.approve')}</button></span>:null}
  </div>
  <section className="rv-grid"><h3>{t('seg.rows')}</h3>
   {s.director?<SplitScreen key={cell+'|'+s.version} api={api} cycleId={c.id} session={session} start={s.director.id} cell={cell} readOnly/>:<p className="sub">{t('common.na')}</p>}</section>
  <Timeline items={x.timeline.map(i=>({...i,version:1}))}/>
  {dlg?<SendBack name={dlg.name} plan={name} draft={dlg.kind==='return'?'':draft} busy={act.busy} onSend={sendDlg} onClose={()=>setDlg(null)}/>:null}
 </section>;
}
