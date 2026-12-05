'use client';
// Data › Upload people & teams (ADMIN_ONLY_STRUCTURE Part 3, D-157), Admin only: the STAP_Template_Structure.xlsx format
// (and the older Sales_Target_Structure.xlsx). Download the template; preview before anything is saved — teams and
// people added / changed / unchanged / skipped (the template's example rows are ignored and listed), problems per row,
// the tree as it will be, the open plans it touches; Load only without blocking problems (asks first when open plans
// change); versions with Restore (or why not). Rows missing from the file are never deleted.
import {useEffect,useState} from 'react';
import {useT} from './i18n.js';
import {useConfirm} from './ux.js';
import {Notice,useAction} from './cycle/common.js';
import {TemplateButton,ProblemList} from './upload-bits.js';

export default function StructureUploadPanel({api}){
 const {t,company,date}=useT(),act=useAction(),[confirmUi,confirm]=useConfirm();
 const [file,setFile]=useState(null),[p,setP]=useState(null),[v,setV]=useState(null),[showTree,setShowTree]=useState(false);
 const load=async()=>setV(await api('data/structure-upload'));
 useEffect(()=>{act.run(load);},[api]);
 const preview=()=>act.run(async()=>{const f=new FormData();f.append('file',file);setShowTree(false);setP(await api('data/structure-upload/preview',{method:'POST',raw:f}));});
 const doLoad=async()=>{
  const plans=p.plans||[];
  if(plans.length&&!await confirm({title:t('pt.confirm.title'),message:t('pt.confirm.change',{n:plans.length,plans:plans.map(x=>x.name).join(t('sv.and'))})+' '+t('pt.confirm.rule'),confirmLabel:t('su.load')}))return;
  act.run(async()=>{const r=await api(`data/structure-upload/${p.batch}/load`,{method:'POST',data:{confirm:true}});setP(null);setFile(null);await load();return r;},t('ps.loaded'));};
 const restore=async x=>{if(!await confirm({title:t('su.restore'),message:t('stu.restoreConfirm',{v:x.version,file:x.fileName}),confirmLabel:t('su.restore')}))return;
  act.run(async()=>{await api(`data/structure-upload/${x.id}/restore`,{method:'POST',data:{}});await load();},t('su.restored'));};
 const tree=p?.tree||[],by=new Map(tree.map(x=>[x.key,x])),kids=k=>tree.filter(x=>x.reportsTo===k),tops=tree.filter(x=>!x.reportsTo||!by.has(x.reportsTo));
 const Tree=({x})=>{const ks=kids(x.key);return <li><span className={'ps-node'+(ks.length?' ps-lead':'')}><bdi>{x.name}</bdi></span> <small className="sub">{x.title||''}{x.company?` · ${company(x.company)||x.company}`:''} {x.segment||''}</small>{ks.length?<ul>{ks.map(c=><Tree key={c.key} x={c}/>)}</ul>:null}</li>;};
 const C=p?.counts;
 return <section className="panel structure-upload"><div className="panel-head"><h2>{t('stu.title')}</h2><div className="actions"><TemplateButton kind="structure"/></div></div><div className="panel-body stack">
  <Notice error={act.error} message={act.message}/>{confirmUi}
  <p className="sub">{t('stu.note')}</p>
  <div className="actions"><input aria-label={t('su.file')} type="file" accept=".xlsx" onChange={e=>{setFile(e.target.files[0]||null);setP(null);}}/>
   <button type="button" className="primary" disabled={act.busy||!file} onClick={preview}>{t('su.preview')}</button></div>
  {p&&p.format==='template'?<div className="panel su-preview" role="region" aria-label={t('ps.previewTitle')}><div className="panel-head"><h3>{t('ps.previewTitle')} · <bdi>{p.fileName}</bdi></h3></div><div className="panel-body stack">
   <table className="mini stu-counts"><thead><tr><th scope="col"/><th scope="col" className="n">{t('stu.added')}</th><th scope="col" className="n">{t('stu.changed')}</th><th scope="col" className="n">{t('stu.unchanged')}</th><th scope="col" className="n">{t('stu.skipped')}</th></tr></thead>
    <tbody>{['teams','people'].map(k=><tr key={k}><th scope="row">{t('pt.tab.'+k)}</th><td className="n">{C[k].added}</td><td className="n">{C[k].changed}</td><td className="n">{C[k].unchanged}</td><td className="n">{C[k].skipped}</td></tr>)}</tbody></table>
   {p.examples.length?<div className="notice" role="status"><strong>{t('stu.examples',{n:p.examples.length})}</strong> {p.examples.map(x=>`${x.sheet} ${t('su.row',{n:x.row})}: ${x.name||x.key}`).join(' · ')}</div>:null}
   <ProblemList problems={p.problems} level="error" title={t('stu.errors',{n:C.errors})}/>
   <ProblemList problems={p.problems} level="warning" title={t('stu.warnings',{n:C.warnings})}/>
   {p.plans.length?<div className="notice warn" role="status">{t('pt.confirm.change',{n:p.plans.length,plans:p.plans.map(x=>x.name+(x.follows?' ('+t('pt.follows')+')':'')).join(', ')})}</div>:null}
   {p.teams.changed.length+p.people.changed.length?<details><summary>{t('stu.changedList',{n:p.teams.changed.length+p.people.changed.length})}</summary><ul>
    {[...p.teams.changed,...p.people.changed].map(x=><li key={(x.sheet||'')+x.key}><bdi>{x.name}</bdi> ({x.key}): {x.fields.map(f=>t('stu.field.'+f)).join(', ')}</li>)}</ul></details>:null}
   {p.teams.added.length+p.people.added.length?<details><summary>{t('stu.addedList',{n:p.teams.added.length+p.people.added.length})}</summary><ul>
    {[...p.teams.added,...p.people.added].map(x=><li key={String(x.key)}><bdi>{x.name}</bdi> ({x.key})</li>)}</ul></details>:null}
   <button type="button" className="link" onClick={()=>setShowTree(x=>!x)}>{t(showTree?'stu.hideTree':'stu.showTree')}</button>
   {showTree?<ul className="ps-tree">{tops.map(x=><Tree key={x.key} x={x}/>)}</ul>:null}
   <div className="actions"><button type="button" className="primary" disabled={act.busy||!p.canLoad} onClick={doLoad}>{t('su.load')}</button><button type="button" className="ghost" onClick={()=>setP(null)}>{t('common.cancel')}</button>
    {!p.canLoad?<span className="sub">{t('stu.fixFirst')}</span>:null}</div>
  </div></div>:null}
  {p&&p.format==='old'?<div className="panel su-preview" role="region" aria-label={t('ps.previewTitle')}><div className="panel-head"><h3>{t('ps.previewTitle')} · <bdi>{p.fileName}</bdi> · {t('stu.oldFormat')}</h3></div><div className="panel-body stack">
   <p>{t('ps.counts',p.counts)}</p>
   {p.problems.length?<div className="notice warn" role="alert"><strong>{t('ps.problems',{n:p.problems.length})}</strong><ul>{p.problems.map((x,i)=><li key={i}><bdi>{x.name}</bdi>: {t('ps.problem.'+x.code,{to:x.reportsTo??''})}</li>)}</ul></div>:null}
   <details><summary>{t('ps.skipped',{n:p.skipped.length})}</summary><ul>{p.skipped.map(x=><li key={x.key}><bdi>{x.name}</bdi> ({x.key}) · {t('ps.skip.'+x.why)}</li>)}</ul></details>
   <div className="actions"><button type="button" className="primary" disabled={act.busy||!p.canLoad} onClick={()=>act.run(async()=>{await api(`data/structure-upload/${p.batch}/load`,{method:'POST',data:{}});setP(null);setFile(null);await load();},t('ps.loaded'))}>{t('su.load')}</button><button type="button" className="ghost" onClick={()=>setP(null)}>{t('common.cancel')}</button></div>
  </div></div>:null}
  {v?.versions?.length?<details className="su-versions" open><summary>{t('stu.versions',{n:v.versions.length})}</summary>
   <table className="mini"><thead><tr><th scope="col">{t('stu.version')}</th><th scope="col">{t('su.file')}</th><th scope="col">{t('pt.col.by')}</th><th scope="col">{t('su.loadedAt')}</th><th scope="col">{t('stu.countsCol')}</th><th scope="col">{t('su.state')}</th><th/></tr></thead>
    <tbody>{v.versions.map(x=><tr key={x.id}><td>v{x.version}</td><td><bdi>{x.fileName}</bdi></td><td><bdi>{x.by}</bdi></td><td>{date(x.committedAt)}</td>
     <td>{t('stu.countsText',{ta:x.counts.teams.added,tc:x.counts.teams.changed,pa:x.counts.people.added,pc:x.counts.people.changed})}</td>
     <td>{x.state==='rolled_back'?t('stu.restoredState',{date:date(x.rolledBackAt)}):t('su.stateInForce')}</td>
     <td>{x.state==='committed'?(x.canRestore?<button type="button" className="ghost small" disabled={act.busy} onClick={()=>restore(x)}>{t('su.restore')}</button>:<small className="sub">{t('stu.noRestore.'+x.whyNot)}</small>):null}</td></tr>)}</tbody></table></details>:null}
 </div></section>;
}
