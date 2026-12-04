'use client';
// Data › People structure (SPLIT_CLEANUP Part 4, D-147), Admin only: who reports to whom. Import the structure
// workbook (People + Org + Org_View) with a preview first (added, changed, skipped, Reports to filled from the team's
// Director, problems), then the people as a table (search, "Reports to" chosen from the active people) and as a tree
// from the Directors. Changing someone's manager while a plan is open asks first and names whose plans change. The
// server checks the Admin role, refuses loops and a person reporting to themself, and audits every change.
import {useEffect,useMemo,useState} from 'react';
import {useT} from './i18n.js';
import {useConfirm} from './ux.js';
import {Notice,useAction} from './cycle/common.js';

export default function PeopleStructurePanel({api}){
 const {t,company}=useT(),act=useAction(),[confirmUi,confirm]=useConfirm();
 const [s,setS]=useState(null),[q,setQ]=useState(''),[view,setView]=useState('table'),[file,setFile]=useState(null),[p,setP]=useState(null);
 const load=async()=>setS(await api('people/structure'));
 useEffect(()=>{act.run(load);},[api]);
 const by=useMemo(()=>new Map((s?.people||[]).map(x=>[x.key,x])),[s]);
 const active=(s?.people||[]).filter(x=>x.status==='Active');
 const kids=k=>active.filter(x=>x.reportsTo===k);
 const preview=()=>act.run(async()=>{const f=new FormData();f.append('file',file);setP(await api('data/people-structure/preview',{method:'POST',raw:f}));});
 const doLoad=()=>act.run(async()=>{await api(`data/people-structure/${p.batch}/load`,{method:'POST',data:{}});setP(null);setFile(null);await load();},t('ps.loaded'));
 const move=async(x,to)=>{const send=c=>api(`people/${x.key}/reports-to`,{method:'POST',data:{reportsTo:to||null,confirm:c}});
  act.setError('');act.setMessage('');
  try{await send(false);}catch(e){
   if(e.details?.code!=='CONFIRM_MOVE'){act.setError(e.message);return;}
   const names=e.details.managers.map(m=>t('ps.plansOf',{name:m.name||m.key}));
   if(!await confirm({title:t('ps.move'),message:t('ps.moveConfirm',{n:names.length,names:names.join(t('sv.and'))}),confirmLabel:t('ps.move')}))return;
   await act.run(()=>send(true));}
  await act.run(load);act.setMessage(t('ps.moved',{name:x.name}));};
 const rows=active.filter(x=>!q||x.name.toLowerCase().includes(q.toLowerCase())||String(x.key)===q.trim());
 const Tree=({k,d})=>{const x=by.get(k),ks=kids(k);return <li><span className={'ps-node'+(ks.length?' ps-lead':'')}><bdi>{x.name}</bdi> <small className="sub">{x.roleTitle||''}{x.company?` · ${company(x.company)}`:''} {x.segment||''}{ks.length?' · '+t('ps.reports',{n:ks.length}):''}</small></span>
  {ks.length?<ul>{ks.map(c=><Tree key={c.key} k={c.key} d={d+1}/>)}</ul>:null}</li>;};
 return <section className="panel people-structure"><div className="panel-head"><h2>{t('ps.title')}</h2></div><div className="panel-body stack">
  <Notice error={act.error} message={act.message}/>{confirmUi}
  <p className="sub">{t('ps.note')}</p>
  <div className="actions"><input aria-label={t('ps.file')} type="file" accept=".xlsx" onChange={e=>{setFile(e.target.files[0]||null);setP(null);}}/><button type="button" className="primary" disabled={act.busy||!file} onClick={preview}>{t('su.preview')}</button></div>
  {p?<div className="panel ps-preview" role="region" aria-label={t('ps.previewTitle')}><div className="panel-head"><h3>{t('ps.previewTitle')} · <bdi>{p.fileName}</bdi></h3></div><div className="panel-body stack">
   <p>{t('ps.counts',p.counts)}</p>
   {p.filled.length?<div className="notice" role="status"><strong>{t('ps.filled',{n:p.filled.length})}</strong><ul>{p.filled.map(f=><li key={f.key}><bdi>{f.name}</bdi> → <bdi>{by.get(f.reportsTo)?.name||p.added.find(a=>a.key===f.reportsTo)?.name||p.changed.find(a=>a.key===f.reportsTo)?.name||f.reportsTo}</bdi> <small className="sub">({f.team})</small></li>)}</ul></div>:null}
   {p.problems.length?<div className="notice warn" role="alert"><strong>{t('ps.problems',{n:p.problems.length})}</strong><ul>{p.problems.map((x,i)=><li key={i}><bdi>{x.name}</bdi>: {t('ps.problem.'+x.code,{to:x.reportsTo??''})}</li>)}</ul></div>:null}
   {p.changed.length?<details><summary>{t('ps.changed',{n:p.changed.length})}</summary><ul>{p.changed.map(x=><li key={x.key}><bdi>{x.name}</bdi>: {x.fields.map(f=>t('ps.field.'+f)).join(', ')}</li>)}</ul></details>:null}
   {p.added.length?<details><summary>{t('ps.added',{n:p.added.length})}</summary><ul>{p.added.map(x=><li key={x.key}><bdi>{x.name}</bdi> ({x.key})</li>)}</ul></details>:null}
   <details><summary>{t('ps.skipped',{n:p.skipped.length})}</summary><ul>{p.skipped.map(x=><li key={x.key}><bdi>{x.name}</bdi> ({x.key}) · {t('ps.skip.'+x.why)}</li>)}</ul></details>
   <div className="actions"><button type="button" className="primary" disabled={act.busy||!p.canLoad} onClick={doLoad}>{t('su.load')}</button><button type="button" className="ghost" onClick={()=>setP(null)}>{t('common.cancel')}</button></div>
  </div></div>:null}
  {s?<>
   <div className="seg" role="tablist"><button type="button" role="tab" aria-selected={view==='table'} className={view==='table'?'active':''} onClick={()=>setView('table')}>{t('ps.table')}</button><button type="button" role="tab" aria-selected={view==='tree'} className={view==='tree'?'active':''} onClick={()=>setView('tree')}>{t('ps.tree')}</button></div>
   {!active.length?<p className="sub">{t('ps.empty')}</p>:view==='tree'?<ul className="ps-tree">{s.tops.map(k=><Tree key={k} k={k} d={0}/>)}</ul>:<>
    <input type="search" className="search" aria-label={t('ps.find')} placeholder={t('ps.find')} value={q} onChange={e=>setQ(e.target.value)}/>
    <table className="mini ps-table"><thead><tr><th scope="col">{t('ps.person')}</th><th scope="col">{t('ps.role')}</th><th scope="col">{t('su.segment')}</th><th scope="col">{t('ps.team')}</th><th scope="col">{t('ps.reportsTo')}</th></tr></thead>
     <tbody>{rows.map(x=><tr key={x.key}><td><bdi>{x.name}</bdi> <small className="sub">({x.key})</small></td><td>{x.roleTitle||''}</td><td>{x.company?company(x.company)+' ':''}{x.segment||''}</td><td><bdi>{x.team||''}</bdi></td>
      <td><input list="ps-people" aria-label={t('ps.reportsToOf',{name:x.name})} defaultValue={x.reportsTo?`${by.get(x.reportsTo)?.name||''} (${x.reportsTo})`:''} disabled={act.busy}
       onBlur={e=>{const v=e.target.value.trim(),m=v.match(/\((\d+)\)\s*$/),to=v===''?null:m?Number(m[1]):undefined;if(to===undefined){act.setError(t('ps.pick'));return;}if(to!==(x.reportsTo??null))move(x,to);}}/></td></tr>)}</tbody></table>
    <datalist id="ps-people">{active.map(x=><option key={x.key} value={`${x.name} (${x.key})`}/>)}</datalist></>}
  </>:null}
 </div></section>;
}
