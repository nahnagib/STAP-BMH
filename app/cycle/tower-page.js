'use client';
// UX slice 7 (D-92): the Admin's Control Tower — the technical gate first ("Pass the gate" behaves like Submit:
// disabled with the reasons, each line naming its owner with a link to them and "Send back to <owner>"), the
// company × channel tiles, one row per director / senior manager / manager with their stepper step and how long they
// have been on it, the problems by owner, and the executives' line. Everything comes from GET /cycles/:id/tower
// (the gate = gateChecks, the same check as every submit, D-83); Pass = POST gate (adminGate), Send back = POST
// return with the plan version shown (D-14). Nothing is re-checked here.
import {useEffect,useState} from 'react';
import {CheckCircle2,XCircle,ShieldCheck} from 'lucide-react';
import {useT} from '../i18n.js';
import {useConfirm} from '../ux.js';
import {Chip,Notice,useAction} from './common.js';
import {Amount,SendBack,ExecLine,Tiles,OwnerGroups,useWords,daysText} from './approval-bits.js';
import {problemsByOwner,problemsOfTile,gateReasons,problemWords,sendBackDraft} from '../../lib/ux/flow.mjs';

const key=()=>crypto.randomUUID?crypto.randomUUID():String(Date.now());
const RETURNABLE=['SUBMITTED','UNDER_REVIEW','APPROVED'];

// The technical gate: formatted numbers, the difference, the owner named, "Send back to owner" per failing line.
// Also used by the older Reviews view (Advanced) so both show the gate the same way.
export function GatePanel({api,c,gate,atGate,status,canSendBack,onDone,cur='LYD',ownerLink=false}){
 const {t,company,role}=useT(),act=useAction(),[ui,confirm]=useConfirm(),words=useWords(cur),[dlg,setDlg]=useState(null);
 const reasons=gateReasons({atGate,cycle:{status},gate}),ok=atGate&&gate?.ok;
 const pass=async()=>{if(await confirm({title:t('tw.pass'),message:t('rev.confirmGate'),confirmLabel:t('tw.pass')}))act.run(async()=>{await api(`cycles/${c.id}/gate`,{method:'POST',data:{idempotencyKey:key()}});onDone?.();},t('tw.passed'));};
 const send=comment=>{const s=dlg.scope;setDlg(null);act.run(async()=>{await api(`cycles/${c.id}/return`,{method:'POST',data:{node:s.id,version:s.version??undefined,comment,idempotencyKey:key()}});onDone?.();},t('rv.done.sent'));};
 const Owner=({o})=>{if(!o)return <span className="sub">{t('ap.noOwner')}</span>;const name=o.person||o.name;
  const tag=o.acting?<small className="sub"> ({t('sv.actingAs',{role:t(o.acting==='MANAGER'?'alloc.role.MANAGER':'alloc.role.TEAM_LEADER')})})</small>:null;   // D-103
  return <>{ownerLink&&o.employeeKey?<a className="link" href={'#tw-owner-'+o.employeeKey}><bdi>{name}</bdi></a>:<bdi>{name}</bdi>}{tag}</>;};
 const back=(scope,owner,line)=>canSendBack&&RETURNABLE.includes(scope.status)?<button type="button" className="danger small" onClick={()=>setDlg({scope,owner,
  draft:line.kind==='problem'?sendBackDraft({node:{name:scope.name},problems:[line]},words):t('rev.draft.none',{name:scope.name})})}>{t('ap.sendBackTo',{name:owner?.person||owner?.name||scope.name})}</button>:null;
 return <div className={'rv-banner tw-gate tone-'+(ok?'green':'red')}>{ui}
  <div className="rv-banner-head">{ok?<CheckCircle2 size={22} aria-hidden="true"/>:<ShieldCheck size={22} aria-hidden="true"/>}
   <div><h3>{t('rev.gate')}</h3><p>{ok?t('tw.gate.ok'):atGate?t('tw.gate.bad',{n:reasons.length}):t('tw.gate.notAt',{status:t('status.'+status)})}</p></div><span className="grow"/>
   <span title={ok?undefined:t('tw.gate.why')} aria-describedby={ok?undefined:'tw-why'}><button className="primary" disabled={!ok||act.busy} onClick={pass}>{t('tw.pass')}</button></span></div>
  <Notice error={act.error} message={act.message}/>
  {act.details?.checks?<div className="notice error"><ul>{act.details.checks.filter(x=>!x.ok).map(x=><li key={x.code}>{t('gate.'+x.code)}</li>)}</ul></div>:null}
  {atGate&&reasons.length?<ol className="tw-reasons" id="tw-why">{reasons.map(r=><li key={r.code}><strong>{t('gate.'+r.code)}</strong>
   {r.lines.length?<ul>{r.lines.map((l,i)=>{const scope=l.kind==='item'?{id:l.node,name:l.name,status:l.status,version:l.version}:{id:l.scope?.id,name:l.scope?.name,status:l.scope?.status,version:l.scope?.version};
    return <li key={i}>
     {l.kind==='item'?<span><bdi>{l.name}</bdi> · <Chip kind="scope" value={l.status}/></span>
      :<span>{l.company?<>{company(l.company)} {l.channel}: </>:null}{problemWords(l,words)}
       {l.expected!==null&&l.expected!==undefined?<span className="tw-nums"> · {t('tw.expected')} <Amount v={l.expected} cur={cur}/> · {t('tw.actual')} <Amount v={l.actual} cur={cur}/> · {t('tw.diff')} <Amount v={l.difference} cur={cur}/></span>:null}</span>}
     <span className="tw-owner"> · {t('tw.owner')}: <Owner o={l.owner}/>{l.owner?.role?<span className="sub"> ({role(l.owner.role)})</span>:null}</span>
     {back(scope,l.owner,l)}</li>;})}</ul>
   :<p className="sub">{t('tw.gate.fail.'+r.code,{n:r.n??0})}</p>}</li>)}</ol>:null}
  {dlg?<SendBack name={dlg.owner?.person||dlg.owner?.name||dlg.scope.name} plan={dlg.scope.name} draft={dlg.draft} busy={act.busy} onSend={send} onClose={()=>setDlg(null)}/>:null}
 </div>;
}

export default function ControlTower({api,data,onChange}){
 const {t,role,date}=useT(),act=useAction(),c=data.cycle;
 const [x,setX]=useState(null),[pick,setPick]=useState(null),[dlg,setDlg]=useState(null),[nonce,setNonce]=useState(0);
 useEffect(()=>{act.run(async()=>setX(await api(`cycles/${c.id}/tower`)));},[c.id,c.version,nonce]);
 const cur=x?.cycle.currency||'LYD',words=useWords(cur);
 if(!x)return act.error?<Notice error={act.error}/>:<p className="sub">{t('common.loading')}</p>;
 const reload=()=>{setNonce(n=>n+1);onChange?.();};
 const tile=x.tiles.find(y=>y.cell===pick),ps=tile?problemsOfTile(x.problems,tile):x.problems,groups=problemsByOwner(ps);
 const send=comment=>{const s=dlg.scope;setDlg(null);act.run(async()=>{await api(`cycles/${c.id}/return`,{method:'POST',data:{node:s.id,version:s.version,comment,idempotencyKey:key()}});reload();},t('rv.done.sent'));};
 const exec=['PENDING_CCO','PENDING_CFO','PENDING_CEO','FINALIZED'].includes(x.cycle.status);
 return <section className="rv-page tw-page">
  <div className="sb-head"><div><h2>{t('tw.title')}</h2><p className="sub">{t('tw.intro')}</p></div></div>
  <Notice error={act.error} message={act.message}/>
  {exec?<ExecLine executive={x.executive} status={x.cycle.status}/>:null}
  <GatePanel api={api} c={c} gate={x.gate} atGate={x.atGate} status={x.cycle.status} canSendBack={x.canSendBack} onDone={reload} cur={cur} ownerLink/>
  <Tiles tiles={x.tiles} cur={cur} selected={pick} onPick={setPick}/>
  <section><h3 className="tw-h">{t('tw.people')}</h3><div className="table-wrap"><table className="rv-list tw-rows">
   <thead><tr><th scope="col">{t('tw.col.person')}</th><th scope="col">{t('tw.col.plan')}</th><th scope="col">{t('tw.col.step')}</th><th scope="col">{t('tw.col.since')}</th><th scope="col">{t('tw.col.status')}</th><th scope="col">{t('tw.col.problems')}</th></tr></thead>
   <tbody>{x.rows.map(r=><tr key={r.node}>
    <th scope="row" style={{paddingInlineStart:12+r.depth*18}}><bdi>{r.holder||'—'}</bdi> <small className="sub">{role(r.role)}</small></th>
    <td><bdi>{r.name}</bdi></td>
    <td>{r.step==='done'?<span className="rv-count green"><CheckCircle2 size={14} aria-hidden="true"/> {t('tw.step.done')}</span>:r.step==='approved'?t('tw.step.waiting'):r.step?<>{t('step.'+r.step)}{r.status==='RETURNED_FOR_REVISION'?<small className="rv-count red"> · {t('tw.step.sentBack')}</small>:null}</>:'—'}</td>
    <td className="sub" title={r.since?date(r.since):undefined}>{daysText(t,r.since)}</td>
    <td><Chip kind="scope" value={r.status}/></td>
    <td>{r.problems?<a className="rv-count red" href={'#tw-owner-'+r.employeeKey}><XCircle size={14} aria-hidden="true"/> {r.problems}</a>:<span className="sub">0</span>}</td></tr>)}</tbody>
  </table></div></section>
  <section><h3 className="tw-h">{tile?t('tw.byOwnerIn',{cell:`${t('company.'+tile.company)} ${tile.channel}`}):t('tw.byOwner')}</h3>
   <OwnerGroups groups={groups} cur={cur} canSendBack={x.canSendBack} returnable={x.returnable} anchor collapse onSendBack={(scope,owner,list)=>setDlg({scope,owner,draft:sendBackDraft({node:{name:scope.name},problems:list},words)})}/></section>
  {dlg?<SendBack name={dlg.owner?.name||dlg.scope.name} plan={dlg.scope.name} draft={dlg.draft} busy={act.busy} onSend={send} onClose={()=>setDlg(null)}/>:null}
 </section>;
}
