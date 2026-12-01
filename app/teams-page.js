'use client';
// The teams in the signed-in role's scope, with who leads, manages and directs them, and their targets.
// Team totals are sums of seat lines; nothing is added on top.
import {useCallback,useEffect,useState} from 'react';
import {lydTable} from '../lib/format.mjs';
import {gradeLabel} from '../lib/i18n/messages.mjs';
const rankName=r=>r&&r!=='No rank'?gradeLabel('en',r):r;   // D-89: rank display labels
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const sum=vals=>vals.reduce((a,v)=>a+Number(v||0),0);
export default function TeamsPage({api,scope}){
 const [rows,setRows]=useState(null),[open,setOpen]=useState(null),[year,setYear]=useState(2026),[detail,setDetail]=useState(null),[error,setError]=useState('');
 useEffect(()=>{api('teams').then(setRows).catch(e=>setError(e.message));},[api]);
 const show=useCallback(async(key,y=year)=>{setError('');try{setDetail(await api(`teams/${key}?year=${y}`));setOpen(key);}catch(e){setError(e.message);}},[api,year]);
 const t25=sum((rows||[]).map(r=>r.target_2025)),t26=sum((rows||[]).map(r=>r.target_2026));
 return <>
  <div className="pagehead"><div><h1>My teams</h1><div className="sub">{scope?.role} · {scope?.description}</div></div></div>
  {error?<div className="notice error" role="alert">{error}</div>:null}
  <section className="panel"><div className="panel-head"><h2>{rows?`${rows.length} team${rows.length===1?'':'s'} in your scope`:'Loading…'}</h2></div>
   <div className="table-wrap"><table><thead><tr><th>Team</th><th>Company · segment</th><th>Region · city</th><th>Manager</th><th>Senior Manager</th><th>Director</th><th className="num">Target 2025 · LYD</th><th className="num">Target 2026 · LYD</th><th/></tr></thead><tbody>
    {(rows||[]).map(r=><tr key={r.key}><td><strong>{r.display_name}</strong><small className="cell-note">{r.key}{r.active?'':' · inactive'}</small></td><td>{r.company} · {r.segment}</td><td>{r.region}{r.city?' · '+r.city:''}</td>
     <td>{r.team_leader||<span className="muted">None — {r.sales_manager?'the Senior Manager':'the Director'} splits</span>}</td><td>{r.sales_manager||<span className="muted">{r.segment==='B2C'?'— (B2C)':'None'}</span>}</td><td>{r.director}</td>
     <td className="num">{lydTable(r.target_2025)}</td><td className="num">{lydTable(r.target_2026)}</td><td><button onClick={()=>show(r.key)}>Open</button></td></tr>)}
    {rows?<tr className="total-row"><td colSpan={6}><strong>Total of your teams</strong><small className="cell-note">sum of the seat lines</small></td><td className="num"><strong>{lydTable(t25.toFixed(3))}</strong></td><td className="num"><strong>{lydTable(t26.toFixed(3))}</strong></td><td/></tr>:null}
   </tbody></table></div></section>
  {detail&&open?<section className="panel"><div className="panel-head"><h2>{detail.team.display_name} · {detail.year}</h2><div className="actions">{[2025,2026].map(y=><button key={y} className={year===y?'active':''} onClick={()=>{setYear(y);show(open,y);}}>{y}</button>)}<button onClick={()=>{setOpen(null);setDetail(null);}}>Close</button></div></div>
   <div className="table-wrap"><table><thead><tr><th>Seat · person</th>{MONTHS.map(m=><th key={m} className="num">{m}</th>)}<th className="num">Year</th></tr></thead><tbody>
    {detail.seats.map(s=><tr key={s.seat}><td>{s.people.join(' → ')}<small className="cell-note">{s.seat}{(()=>{const r=s.months.find(m=>m?.rank);return r?' · '+rankName(r.rank)+(r.assumed?' (assumed)':''):'';})()}</small></td>
     {s.months.map((m,i)=><td key={i} className="num" title={m?`${m.employee||'Vacant'} · ${m.type}`:''}>{m?<>{lydTable(m.revenue)}{m.vacant?<small className="cell-note">vacant</small>:null}</>:<span className="muted">—</span>}</td>)}
     <td className="num"><strong>{lydTable(sum(s.months.map(m=>m?.revenue)).toFixed(3))}</strong></td></tr>)}
    <tr className="total-row"><td><strong>Team total</strong></td>{detail.months.map((v,i)=><td key={i} className="num"><strong>{lydTable(v)}</strong></td>)}<td className="num"><strong>{lydTable(sum(detail.months).toFixed(3))}</strong></td></tr>
    {!detail.seats.length?<tr><td colSpan={14} className="empty">No targets for {detail.year}.</td></tr>:null}
   </tbody></table></div></section>:null}
 </>;
}
