'use client';
// Pieces shared by Reviews (slice 6), Submit (slice 5), the executives' Approve page and the Admin's Control Tower
// (slice 7, D-92): amounts (lydShort, exact lydPlain on hover), the "Send back" dialog with its required comment, the
// compact approval timeline, the CCO → CFO → CEO line, the company × channel tiles and the problems grouped by the
// person who fixes them. Everything shown comes from the server; nothing is re-checked here.
import {useEffect,useRef,useState} from 'react';
import {CheckCircle2,AlertTriangle,XCircle,CornerUpLeft,Circle,MinusCircle} from 'lucide-react';
import {useT} from '../i18n.js';
import {lydPlain,lydShort} from '../../lib/format.mjs';
import {tileText,execSteps,problemWords,daysSince} from '../../lib/ux/flow.mjs';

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

// CCO → CFO → CEO with names and dates.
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

// The company × channel tiles: green / red with the gap in words.
export function Tiles({tiles,cur,selected,onPick}){
 const {t,company}=useT();
 return <div className="ap-tiles" role="list">{tiles.map(x=>{const w=tileText(x),I=x.state==='green'?CheckCircle2:x.state==='red'?XCircle:AlertTriangle,on=selected===x.cell;
  return <button key={x.cell} type="button" role="listitem" className={'ap-tile '+x.state+(on?' on':'')} aria-pressed={on} onClick={()=>onPick?.(on?null:x.cell)}>
   <span className="ap-tile-name">{company(x.company)} {x.channel}</span>
   <span className="ap-tile-gap"><I size={20} aria-hidden="true"/> {w.amount!==null?<>{t(w.key+'.pre')}<Amount v={w.amount} cur={cur}/> {t(w.key)}</>:t(w.key,{n:w.n})}</span>
   <span className="ap-tile-sub">{t('ap.tile.target')} <Amount v={x.target} cur={cur}/> · {t('ap.tile.planned')} <Amount v={x.planned} cur={cur}/></span>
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
export const daysText=(t,at)=>{const d=daysSince(at);return d===null?t('common.na'):d===0?t('tw.today'):t('tw.days',{n:d});};
