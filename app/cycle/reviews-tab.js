'use client';
// Reviews & approvals (§17–§20) for every role: submit my scopes, approve or return what waits for me, the Admin
// technical gate, the executive step, revision requests, the approval timeline and plan versions. The server decides
// who may act; this screen only offers what the inbox says.
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {useConfirm} from '../ux.js';
import {Chip,Notice,useAction,ConfirmButton} from './common.js';

// Rows far from the forecast (D-72): shown so approvers can ask; they never block approval.
function FlagList({flags}){
 const {t,num,company}=useT();if(!flags?.length)return null;
 const p=s=>`${Number(s)>0?'+':''}${num(s,1)}%`;
 return <details className="flag-list"><summary>⚠ {t('rev.flags',{n:flags.length})}</summary><p className="sub">{t('rev.flagsNote')}</p>
  <ul>{flags.map((f,i)=><li key={i}><bdi>{f.name}</bdi> · {company(f.company)} {f.channel}: <span className="n">{num(f.plan,0)}</span> ({p(f.pct)} {f.basis==='FORECAST'?t('warn.basis.FORECAST'):t('warn.basis.CLOSED')})</li>)}</ul></details>;
}
function ReturnForm({api,c,scopes,fixed,onDone}){
 const {t}=useT(),act=useAction(),[f,setF]=useState({node:fixed||'',comment:''}),[asking,setAsking]=useState(false);
 const send=()=>act.run(async()=>{await api(`cycles/${c.id}/return`,{method:'POST',data:f});setF({node:fixed||'',comment:''});onDone();},t('rev.returned'));
 return <form className="inline-form" onSubmit={e=>{e.preventDefault();setAsking(true);}}>
  <Notice error={act.error}/>
  {!fixed?<select aria-label={t('rev.returnScope')} required value={f.node} onChange={e=>setF({...f,node:e.target.value})}><option value="">{t('rev.returnScope')}</option>{scopes.map(s=><option key={s.node} value={s.node}>{s.name} · {t('scope.'+s.status)}</option>)}</select>:null}
  <input aria-label={t('rev.returnComment')} placeholder={t('rev.returnComment')} required value={f.comment} onChange={e=>setF({...f,comment:e.target.value})}/>
  {asking?<span className="confirm-inline"><span className="confirm-text">{t('rev.confirmReturn')}</span><button type="button" className="danger" disabled={act.busy} onClick={()=>{setAsking(false);send();}}>{t('rev.return')}</button><button type="button" className="ghost" onClick={()=>setAsking(false)}>{t('common.cancel')}</button></span>
   :<button disabled={act.busy||!f.comment.trim()||!f.node}>{t('rev.return')}</button>}<Notice message={act.message}/></form>;
}
export default function ReviewsTab({api,data,session,onChange}){
 const {t,date,locale,role:roleName}=useT(),act=useAction(),[ui,confirm]=useConfirm(),c=data.cycle;
 const [box,setBox]=useState(null),[gate,setGate]=useState(null),[nonce,setNonce]=useState(0);
 const refresh=()=>{setNonce(n=>n+1);onChange();};
 useEffect(()=>{act.run(async()=>{setBox(await api(`cycles/${c.id}/approvals`));if(session.role==='Admin'&&c.status==='ADMIN_REVIEW')setGate(await api(`cycles/${c.id}/gate`));else setGate(null);});},[c.id,c.version,nonce]);
 if(!box)return act.error?<Notice error={act.error}/>:<div className="notice" role="status">{t('common.loading')}</div>;
 const key=()=>crypto.randomUUID?crypto.randomUUID():String(Date.now());
 const post=(path,data,ok)=>act.run(async()=>{await api(`cycles/${c.id}/${path}`,{method:'POST',data:{idempotencyKey:key(),...data}});refresh();},ok);
 const returnable=box.scopes.filter(s=>['SUBMITTED','UNDER_REVIEW','APPROVED'].includes(s.status));
 const isExec=['CCO','CFO','CEO'].includes(session.role),myStage=isExec&&box.stage===session.role;
 return <div className="stack">{ui}
  <Notice error={act.error} message={act.message}/>
  {act.details?.problems?<div className="notice error"><ul>{act.details.problems.map((p,i)=><li key={i}>{p.messages?.[locale]||p.message}</li>)}</ul></div>:null}
  {act.details?.checks?<div className="notice error"><ul>{act.details.checks.filter(x=>!x.ok).map(x=><li key={x.code}>{t('gate.'+x.code)}: {x.detail}</li>)}</ul></div>:null}
  {box.mine.length?<section className="panel"><div className="panel-head"><h2>{t('rev.mine')}</h2></div><div className="panel-body"><table><tbody>{box.mine.map(m=><tr key={m.node}><th scope="row">{m.name}</th><td><Chip kind="scope" value={m.status}/></td>
   <td>{m.problems?<small className="sub">{t('rev.problems',{n:m.problems})}</small>:null}</td>
   <td>{['NOT_STARTED','IN_PROGRESS','READY_FOR_SUBMISSION','RETURNED_FOR_REVISION'].includes(m.status)?<ConfirmButton label={t('rev.submit')} confirm={t('rev.confirmSubmit',{name:m.name})} disabled={act.busy} onConfirm={()=>post(`scopes/${m.node}/submit`,{version:m.version,planVersion:box.cycle.planVersion,referenceVersion:box.cycle.referenceVersion},t('rev.submitted'))}/>:null}</td></tr>)}</tbody></table></div></section>:null}
  <section className="panel"><div className="panel-head"><h2>{t('rev.waiting')}</h2></div><div className="panel-body stack">
   {!box.waiting.length&&!myStage&&!(session.role==='Admin'&&gate)?<p className="sub">{t('rev.nothing')}</p>:null}
   {box.waiting.filter(w=>w.stage==='SCOPE').map(w=><div key={w.id} className="review-item"><div><strong>{w.nodeName}</strong> · {w.submittedBy} · {date(w.submittedAt)}</div><FlagList flags={w.flags}/>
    <div className="toolbar"><ConfirmButton label={t('rev.approve')} confirm={t('rev.confirmScopeApprove',{name:w.nodeName})} disabled={act.busy} onConfirm={()=>post(`scopes/${w.node}/approve`,{},t('rev.approved'))}/>
     <ReturnForm api={api} c={c} scopes={[]} fixed={w.node} onDone={refresh}/></div></div>)}
   {session.role==='Admin'&&gate?<div className="stack"><h3>{t('rev.gate')}</h3><ul className="checks">{gate.checks.map(x=><li key={x.code} className={x.ok?'ok':'bad'}><strong>{t('gate.'+x.code)}</strong> — {x.detail}</li>)}</ul>
    <ConfirmButton label={t('rev.passGate')} confirm={t('rev.confirmGate')} disabled={act.busy||!gate.ok} onConfirm={()=>post('gate',{},t('rev.approved'))}/>
    <ReturnForm api={api} c={c} scopes={returnable} onDone={refresh}/></div>:null}
   {(myStage||(session.role==='Admin'&&gate))&&box.flags?.length?<FlagList flags={box.flags}/>:null}
   {myStage?<div className="stack"><h3>{t('rev.executive')} · {t('stage.'+session.role)}</h3>{session.role==='CEO'?<p className="sub">{t('rev.finalizeNote')}</p>:null}
    <button className="primary" disabled={act.busy} onClick={async()=>{if(await confirm({title:t('rev.approve'),message:t('rev.confirmApprove',{role:t('stage.'+session.role)}),confirmLabel:t('rev.approve')}))post('executive/approve',{},t('rev.approved'));}}>{t('rev.approve')}</button>
    <ReturnForm api={api} c={c} scopes={returnable} onDone={refresh}/></div>:null}
  </div></section>
  <section className="panel"><div className="panel-head"><h2>{t('rev.executive')}</h2></div><div className="panel-body"><ol className="stepper">{box.executive.map(e=><li key={e.stage} className={e.status==='APPROVED'?'done':e.status==='PENDING'?'current':''}>{t('stage.'+e.stage)}{e.status?` · ${t('approval.'+e.status)}`:''}</li>)}</ol></div></section>
  {box.scopes.length?<section className="panel"><div className="panel-head"><h2>{t('rev.subordinates')}</h2></div><div className="panel-body"><ul className="team-list">{box.scopes.map(s=><li key={s.node}>{s.name} <small className="sub">{t('node.'+s.type)}</small> <Chip kind="scope" value={s.status}/></li>)}</ul></div></section>:null}
  {box.revisions.length?<section className="panel"><div className="panel-head"><h2>{t('rev.revisions')}</h2></div><div className="panel-body"><table><thead><tr><th>{t('rev.returnScope')}</th><th>{t('common.comment')}</th><th>{t('rev.by')}</th><th>{t('rev.when')}</th><th>{t('col.status')}</th></tr></thead>
   <tbody>{box.revisions.map(r=><tr key={r.id}><td>{r.nodeName}</td><td>{r.comment}</td><td>{r.by} ({roleName(r.role)})</td><td>{date(r.createdAt)}</td><td>{t('revision.'+r.status)!=='revision.'+r.status?t('revision.'+r.status):r.status}</td></tr>)}</tbody></table></div></section>:null}
  <section className="panel"><div className="panel-head"><h2>{t('rev.versions')}</h2></div><div className="panel-body"><ul className="team-list">{box.versions.map(v=><li key={v.version}>{t('common.version',{v:v.version})} · {t('version.'+v.status)} · {v.reason} · {date(v.created_at)}</li>)}</ul></div></section>
  <section className="panel"><div className="panel-head"><h2>{t('rev.timeline')}</h2></div><div className="panel-body"><div className="table-wrap"><table><thead><tr><th>{t('rev.when')}</th><th>{t('rev.stage')}</th><th>{t('rev.returnScope')}</th><th>{t('col.status')}</th><th>{t('rev.by')}</th><th>{t('common.comment')}</th></tr></thead>
   <tbody>{[...box.timeline].reverse().slice(0,200).map((x,i)=><tr key={i}><td>{date(x.at)}</td><td>{t('stage.'+x.stage)} · v{x.version}</td><td>{x.nodeName||t('group')}</td><td>{t('act.'+x.action,{role:roleName(x.role)})}</td><td>{x.actor||'—'} ({roleName(x.role)})</td><td>{x.comment||''}</td></tr>)}</tbody></table></div></div></section>
 </div>;
}
