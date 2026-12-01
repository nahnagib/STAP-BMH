'use client';
// Approval inbox: what is waiting for the signed-in role in the 2027 plan.
import {useEffect,useState} from 'react';
import {lydTable} from '../lib/format.mjs';
import {Status} from './planning-page.js';
import {roleLabel} from '../lib/i18n/messages.mjs';
function List({title,rows,empty,onOpen,label}){
 return <section className="panel"><div className="panel-head"><h2>{title} ({rows.length})</h2></div><div className="table-wrap"><table><thead><tr><th>Part</th><th>From</th><th>Status</th><th className="num">Target · LYD</th><th className="num">Gap · LYD</th><th/></tr></thead><tbody>
  {rows.map(n=><tr key={n.id}><td><strong>{n.name}</strong></td><td>{n.splitter.name}<small className="cell-note">{roleLabel('en',n.splitter.role)}</small></td><td><Status s={n.status}/></td><td className="num">{n.assignedAnnual?lydTable(n.assignedAnnual):'—'}</td><td className="num">{n.assignedAnnual?lydTable(n.gapAnnual):''}</td><td><button className="primary" onClick={()=>onOpen(n.id)}>{label}</button></td></tr>)}
  {!rows.length?<tr><td colSpan={6} className="empty">{empty}</td></tr>:null}</tbody></table></div></section>;
}
export default function InboxPage({api,session,onOpen,onPlan}){
 const [d,setD]=useState(null),[error,setError]=useState('');
 useEffect(()=>{api('plan/inbox').then(setD).catch(e=>setError(e.message));},[api]);
 if(error)return <div className="notice error" role="alert">{error}</div>;
 if(!d)return <div className="skeleton-stack"><div className="ps-skeleton" style={{height:120}}/></div>;
 if(!d.plan)return <><div className="pagehead"><div><h1>Approval inbox</h1></div></div><div className="notice">The 2027 plan has not been started.</div></>;
 return <><div className="pagehead"><div><h1>Approval inbox</h1><div className="sub">{d.plan.name} · {roleLabel('en',session.role)}</div></div></div>
  {d.stage?<div className="notice warning" role="status">{d.stage==='admin'?'A segment is approved and ready: run the consistency check to send it to the CCO.':`Waiting for your decision as ${d.stage}: ${(d.packages||[]).map(p=>p.label).join('; ')}.`} <button className="primary" onClick={onPlan}>Open the plan</button></div>:null}
  <List title="Waiting for your approval" rows={d.approve} empty="Nothing is waiting for your approval." onOpen={onOpen} label="Review"/>
  <List title="Sent back to you" rows={d.rejected} empty="Nothing was sent back." onOpen={onOpen} label="Fix"/>
  <List title="Your open splits" rows={d.todo.filter(n=>n.status!=='rejected')} empty="You have no open splits." onOpen={onOpen} label="Split"/>
 </>;
}
