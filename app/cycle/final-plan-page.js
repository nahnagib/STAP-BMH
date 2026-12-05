'use client';
// "Final plan 2027" (RETURNED_STEP Part 2, D-151): the finalised plan person by person, read-only, from the server's
// final-plan answer (the approved version, the actor's scope). One row per person × segment in the tree's order, a
// subtotal per manager and per segment, the group in value only; "Monthly" shows Jan … Dec instead of the history.
// Filters narrow what is shown (the totals stay the server's and show only without filters). Excel and PDF exports.
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {apiUrl,fileName} from '../net.js';
import {printPage,PrintHead} from '../ux.js';
import {Notice,useAction,ProgTag} from './common.js';
import {fixed,D} from '../../lib/engine/decimal.mjs';

export default function FinalPlanPage({api,data,session}){
 const {t,num,company,date,locale}=useT(),act=useAction(),c=data.cycle;
 const [f,setF]=useState(null),[monthly,setMonthly]=useState(false),[flt,setFlt]=useState({company:'',channel:'',manager:'',team:'',q:''}),[printing,setPrinting]=useState(false);
 useEffect(()=>{act.run(async()=>setF(await api(`cycles/${c.id}/final-plan`)));},[c.id,c.version]);
 if(!f)return <Notice error={act.error}/>;
 const cur=f.cycle.currency||'LYD',y=Number(f.cycle.year),n0=x=>x===null||x===undefined?'—':num(Number(fixed(D(x),0)),0),n2=x=>x===null||x===undefined?'—':num(Number(x),2);
 const pc=x=>x===null||x===undefined?'—':`${Number(x)>0?'+':''}${num(Number(x),1)}%`;
 const seg=r=>`${company(r.company)} ${r.channel}`,cellName=id=>{const x=f.cells.find(c=>c.id===id);return x?`${company(x.company)} ${x.channel}`:'';};
 const managers=f.rows.filter(r=>r.kind==='subtotal'),teams=[...new Set(f.rows.filter(r=>r.kind==='row'&&r.team).map(r=>r.team))].sort();
 const filtered=!!(flt.company||flt.channel||flt.manager||flt.team||flt.q);
 const keep=r=>r.kind==='row'?(!flt.company||r.company===flt.company)&&(!flt.channel||r.channel===flt.channel)&&(!flt.manager||r.path.includes(flt.manager))&&(!flt.team||r.team===flt.team)&&(!flt.q||(r.self?t('sv.me'):r.name).toLowerCase().includes(flt.q.toLowerCase()))
  :!filtered;
 const rows=f.rows.filter(keep);
 const hv=(x,unit)=>x&&x.value!==null&&x.value!==undefined?<><span className="hc-v">{n0(x.value)}</span><small className="hc-s">{x.volume===null||x.volume===undefined?'':`${n0(x.volume)} ${unit}`}</small></>:<span className="sub">—</span>;
 const exportXlsx=()=>act.run(async()=>{const res=await fetch(apiUrl(`cycles/${c.id}/final-plan/export?lang=${locale}`),{headers:session?.role?{'x-stap-role':session.role}:{}});
  if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||res.statusText);const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download=fileName(`STAP-final-plan-${y}.xlsx`);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
 const label=r=>r.kind==='row'?(r.self?<strong>{t('sv.me')}</strong>:<bdi>{r.name}</bdi>):r.kind==='segment'?t('fp.segmentTotal',{name:cellName(r.cell)}):t('fp.subtotal',{name:r.name});
 return <section className="final-plan rv-page sv" data-monthly={monthly?'1':'0'}>
  <PrintHead plan={f.cycle.name} version={f.cycle.version} segments={f.finalCells.map(cellName).join(' · ')} owner={f.approval?.by||''} status={t('fp.final')} user={session?.user?.name}/>
  <header className="sv-head"><h2 className="xl-title">{t('fp.title',{y})}</h2>
   {f.approval?<p className="fp-final"><span className="chip chip-ok">{t('fp.final')}</span> {t('fp.approvedBy',{by:f.approval.by||'—',date:date(f.approval.at),version:f.cycle.version})}</p>:null}</header>
  <Notice error={act.error}/>
  {!f.finalCells.length?<div className="notice" role="status">{t('fp.none')}</div>:null}
  {f.notFinal.length&&f.finalCells.length?<ul className="fp-notfinal">{f.notFinal.map(x=><li key={x.cell}>{t('fp.notFinal',{cell:`${company(x.company)} ${x.channel}`,stage:t('seg.stage.'+x.status)})}</li>)}</ul>:null}
  {f.finalCells.length?<>
  <div className="fp-tools">
   <select aria-label={t('fp.col.company')} value={flt.company} onChange={e=>setFlt(x=>({...x,company:e.target.value}))}><option value="">{t('fp.f.company')}</option>{[...new Set(f.cells.map(x=>x.company))].map(x=><option key={x} value={x}>{company(x)}</option>)}</select>
   <select aria-label={t('fp.col.segment')} value={flt.channel} onChange={e=>setFlt(x=>({...x,channel:e.target.value}))}><option value="">{t('fp.f.segment')}</option>{['B2B','B2C'].map(x=><option key={x} value={x}>{x}</option>)}</select>
   <select aria-label={t('fp.f.manager')} value={flt.manager} onChange={e=>setFlt(x=>({...x,manager:e.target.value}))}><option value="">{t('fp.f.manager')}</option>{managers.map(m=><option key={m.node} value={m.node}>{m.name} · {cellName(m.cell)}</option>)}</select>
   <select aria-label={t('fp.col.team')} value={flt.team} onChange={e=>setFlt(x=>({...x,team:e.target.value}))}><option value="">{t('fp.f.team')}</option>{teams.map(x=><option key={x} value={x}>{x}</option>)}</select>
   <input type="search" className="search" aria-label={t('sv.find')} placeholder={t('sv.find')} value={flt.q} onChange={e=>setFlt(x=>({...x,q:e.target.value}))}/>
   <label className="fp-switch"><input type="checkbox" checked={monthly} onChange={e=>setMonthly(e.target.checked)}/> {t('fp.monthly')}</label>
   <span className="grow"/>
   <button type="button" className="ghost small" disabled={act.busy} onClick={exportXlsx}>{t('sv.export')}</button>
   <button type="button" className="ghost small" onClick={()=>printPage(`STAP_Final_plan_${y}`,{before:()=>setPrinting(true),after:()=>setPrinting(false)})}>{t('sv.print')}</button>
  </div>
  {filtered?<p className="sub">{t('fp.filteredNote')}</p>:null}
  <div className="xl-wrap"><table className="xl-grid sv-grid fp-grid" aria-label={t('fp.title',{y})}>
   <thead><tr><th scope="col" className="xl-person">{t('fp.col.name')}</th>
    {monthly?<><th scope="col">{t('fp.col.segment')}</th>{Array.from({length:12},(_,i)=><th key={i} scope="col" className="n">{t('month.'+(i+1))}</th>)}</>
    :<><th scope="col">{t('fp.col.reportsTo')}</th><th scope="col">{t('fp.col.team')}</th><th scope="col">{t('fp.col.segment')}</th>
     <th scope="col" className="n">{y-3}</th><th scope="col" className="n">{y-2}</th><th scope="col" className="n">{t('sv.col.closedY',{y:y-1})}</th><th scope="col" className="n">{t('sv.col.prognosis',{y})} <ProgTag src={c.prognosisSource}/></th>
     <th scope="col" className="n">{t('fp.col.volume',{y})}</th><th scope="col" className="n">{t('fp.col.value',{y})}</th><th scope="col" className="n">{t('fp.col.asp')}</th>
     <th scope="col" className="n">{t('fp.col.vsClosed',{y:y-1})}</th><th scope="col" className="n">{t('fp.col.vsPrognosis')} <ProgTag src={c.prognosisSource}/></th><th scope="col">{t('fp.col.justification')}</th></>}</tr></thead>
   <tbody>{rows.map(r=><tr key={r.kind+r.node+r.cell} className={r.kind==='row'?'xl-row':'xl-total fp-'+r.kind} data-kind={r.kind}>
    <th scope="row" className="xl-person" style={{paddingInlineStart:r.kind==='row'?(8+r.depth*10)+'px':undefined}}>{label(r)}</th>
    {monthly?<><td>{r.kind==='row'?seg(r):r.kind==='segment'?'':cellName(r.cell)}</td>{Array.from({length:12},(_,i)=>{const m=r.months?.[i];return <td key={i} className="n hc">{m?<><span className="hc-v">{n0(m.value)}</span><small className="hc-s">{m.volume===null?'':`${n0(m.volume)} ${r.unit}`}</small></>:<span className="sub">—</span>}</td>;})}</>
    :r.kind==='row'?<><td><bdi>{r.reportsTo||'—'}</bdi></td><td><bdi>{r.team||'—'}</bdi></td><td><span className="sv-tag">{seg(r)}</span></td>
     <td className="n hc">{hv(r.h.y24,r.unit)}</td><td className="n hc">{hv(r.h.y25,r.unit)}</td><td className="n hc">{hv(r.h.closed,r.unit)}</td><td className="n hc">{hv(r.h.prognosis,r.unit)}</td>
     <td className="n"><strong>{n0(r.volume)}</strong> <small>{r.unit}</small></td><td className="n"><strong>{n0(r.value)}</strong> <small>{cur}</small></td><td className="n">{n2(r.asp)}</td>
     <td className="n">{pc(r.vsClosed)}</td><td className="n">{pc(r.vsPrognosis)}</td><td className="xl-reason">{r.justification?<bdi>{r.justification}</bdi>:''}</td></>
    :<><td/><td/><td>{r.kind==='subtotal'?cellName(r.cell):''}</td><td/><td/><td/><td/><td className="n"><strong>{n0(r.volume)}</strong> <small>{r.unit}</small></td><td className="n"><strong>{n0(r.value)}</strong> <small>{cur}</small></td><td/><td/><td/><td/></>}
   </tr>)}</tbody>
   {!filtered?<tfoot><tr className="xl-total sv-grandtotal"><th scope="row" className="xl-person">{t('fp.groupTotal',{cur})}</th>
    {monthly?<><td/>{f.group.months.map((m,i)=><td key={i} className="n"><strong>{m?n0(m.value):'—'}</strong></td>)}</>:<><td/><td/><td/><td/><td/><td/><td/><td/><td className="n"><strong>{n0(f.group.value)}</strong> <small>{cur}</small></td><td/><td/><td/><td/></>}</tr></tfoot>:null}
  </table></div></>:null}
 </section>;
}
