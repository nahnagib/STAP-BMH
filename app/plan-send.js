'use client';
// Sending segments up the C-level chain. The Admin runs the consistency check on B2B, B2C or both and sends them
// to the CCO as one package; the CCO, CFO and CEO decide per package. Every failing part of a check is its own
// list item, linked to that part, with names isolated (<bdi>) so Arabic and English do not scramble each other.
import {useEffect,useState} from 'react';
const when=v=>new Date(v).toLocaleString('en-GB',{timeZone:'Africa/Tripoli',dateStyle:'medium',timeStyle:'short'});
const STAGE_TEXT={CCO:'With the CCO',CFO:'With the CFO',CEO:'With the CEO',approved:'Approved by the CEO',rejected:'Sent back by the CCO'};
export const segmentState=x=>x.status==='sent'?(x.stage==='CCO'?'Sent to CCO':STAGE_TEXT[x.stage]||'Sent to CCO'):x.status==='final'?'Approved by the CEO':x.status==='approved'?'Approved, ready to send':x.status==='rejected'?'Sent back':'Not approved yet';

export function CheckResults({checks,onFocus}){
 return <ul className="check-results">{checks.map((c,i)=><li key={i} className={c.ok?'ok':'fail'}>
  <span aria-hidden="true">{c.ok?'✓':'✕'}</span> <span className="sr-only">{c.ok?'Passed:':'Failed:'}</span> {c.label}{c.detail?<small className="cell-note">{c.detail}</small>:null}
  {c.items?.length?<ul>{c.items.map((it,k)=><li key={k}><button className="link" onClick={()=>onFocus(it.id)}><bdi dir="auto">{it.name}</bdi></button>{it.detail?<span className="sub"> — <bdi dir="auto">{it.detail}</bdi></span>:null}</li>)}</ul>:null}
 </li>)}</ul>;
}

export function AdminSend({o,api,busy,run,checks,setChecks,onFocus,reload}){
 const segs=o.segments||[],open=segs.filter(x=>!['sent','final'].includes(x.status)).map(x=>x.code);
 const [picked,setPicked]=useState(open);
 const key=segs.map(x=>x.code+x.status).join();
 useEffect(()=>{setPicked(segs.filter(x=>!['sent','final'].includes(x.status)).map(x=>x.code));},[key]);   // eslint-disable-line react-hooks/exhaustive-deps
 const why=!picked.length?'Tick at least one segment to send.':'';
 return <section className="panel"><div className="panel-head"><h2>Admin consistency check</h2></div>
  <div className="panel-body">
   <fieldset className="segment-pick"><legend>Send to the CCO</legend>
    {segs.map(x=>{const locked=['sent','final'].includes(x.status);return <label key={x.code} className="checkrow"><input type="checkbox" disabled={locked||busy} checked={picked.includes(x.code)} onChange={e=>setPicked(p=>e.target.checked?[...p,x.code]:p.filter(c=>c!==x.code))}/> <strong>{x.code}</strong> <span className="sub">{segmentState(x)}</span></label>;})}
   </fieldset>
   <div className="actions"><span title={why||undefined}><button className="primary" disabled={busy||!!why} onClick={()=>run(async()=>{const r=await api('plan/check',{method:'POST',data:{segments:picked}});setChecks(r.checks);await reload();})}>Run check and send to the CCO</button></span></div>
   <p className="sub">The check runs on the ticked segments only: every manager, team and seat approved, every split within the tolerance, no unreleased draft, and the segment's seat lines add up to its target. The Group split must pass too, so a sent segment's number cannot change later. The golden rule (all seat lines = Group target) is checked once every segment has been sent. A sent segment is locked until the C-level decides.</p>
   {checks?<CheckResults checks={checks} onFocus={onFocus}/>:null}
   {o.packages?.length?<><h3>Sent to the C-level</h3><div className="table-wrap"><table><thead><tr><th>Sent</th><th>Package</th><th>Stage</th></tr></thead><tbody>
    {[...o.packages].reverse().map(p=><tr key={p.id}><td className="nowrap">{when(p.sentAt)}<small className="cell-note">by {p.sentBy}</small></td><td>{p.label}{p.sent.join()!==p.segments.join()?<small className="cell-note">sent: {p.sent.join(' + ')}</small>:null}</td><td>{STAGE_TEXT[p.stage]}</td></tr>)}
   </tbody></table></div></>:null}
  </div></section>;
}

export function StageDecision({o,role,api,busy,run,reload}){
 const waiting=(o.packages||[]).filter(p=>p.stage===role);
 return <section className="panel"><div className="panel-head"><h2>{waiting.length?`Your decision as ${role}`:`Nothing is waiting for the ${role}`}</h2></div>
  {waiting.map(p=><Package key={p.id} p={p} role={role} api={api} busy={busy} run={run} reload={reload}/>)}
  {!waiting.length&&o.packages?.length?<div className="panel-body"><ul className="changes">{[...o.packages].reverse().map(p=><li key={p.id}><strong>{p.label}</strong> · {STAGE_TEXT[p.stage]}</li>)}</ul></div>:null}
 </section>;
}
function Package({p,role,api,busy,run,reload}){
 const [comment,setComment]=useState(''),[back,setBack]=useState(p.segments);
 const partial=p.label.includes(' only — ');
 return <div className="panel-body package">
  <p><strong>{p.label}</strong> {partial?<span className="badge warm">Partial</span>:null}<small className="cell-note">Sent by {p.sentBy} · {when(p.sentAt)}</small></p>
  <div className="field"><label htmlFor={'c-'+p.id}>Comment (required to reject)</label><textarea id={'c-'+p.id} value={comment} onChange={e=>setComment(e.target.value)}/></div>
  {role==='CCO'&&p.segments.length>1?<fieldset className="segment-pick"><legend>Reject sends back</legend>{p.segments.map(c=><label key={c} className="checkrow"><input type="checkbox" checked={back.includes(c)} onChange={e=>setBack(b=>e.target.checked?[...b,c]:b.filter(x=>x!==c))}/> {c}</label>)}</fieldset>:null}
  <div className="actions">
   <button className="primary" disabled={busy} onClick={()=>run(async()=>{await api('plan/approve',{method:'POST',data:{package:p.id,comment}});setComment('');await reload();})}>Approve {p.segments.join(' + ')}</button>
   <span title={!comment.trim()?'Give a reason first':role==='CCO'&&!back.length?'Tick the segments to send back':undefined}><button className="danger" disabled={busy||!comment.trim()||(role==='CCO'&&!back.length)} onClick={()=>run(async()=>{await api('plan/reject',{method:'POST',data:{package:p.id,comment,segments:role==='CCO'?back:undefined}});setComment('');await reload();})}>{role==='CCO'?`Send back ${back.join(' + ')||'…'} to its Director`:`Reject (back to the ${role==='CFO'?'CCO':'CFO'})`}</button></span>
  </div></div>;
}
