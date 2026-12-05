'use client';
// Data › Upload prognosis (ADMIN_ONLY_STRUCTURE Part 5, D-158), Admin only: STAP_Template_Prognosis.xlsx (Persons +
// Cells). Choose the plan; Download the template; preview (persons per cell, Σ persons vs Cells, problems per row, the
// template's example rows ignored) → Load as a new uploaded version, kept next to the calculated prognosis; the plan
// setting "Prognosis used in the plan: Calculated / Uploaded" (asks first once splits have started); Compare: uploaded
// vs calculated per cell and per person, the difference in LYD and %.
import {useEffect,useState} from 'react';
import {useT} from './i18n.js';
import {useConfirm} from './ux.js';
import {Notice,useAction} from './cycle/common.js';
import {TemplateButton,ProblemList} from './upload-bits.js';

export default function PrognosisUploadPanel({api}){
 const {t,num,company,date}=useT(),act=useAction(),[confirmUi,confirm]=useConfirm();
 const [plans,setPlans]=useState([]),[plan,setPlan]=useState(''),[file,setFile]=useState(null),[p,setP]=useState(null),[v,setV]=useState(null),[cmp,setCmp]=useState(null),[pick,setPick]=useState(''),[people,setPeople]=useState(false);
 useEffect(()=>{act.run(async()=>{const ps=(await api('cycles')).filter(x=>!x.archivedAt&&!x.deletedAt);setPlans(ps);setPlan(x=>x||ps[0]?.id||'');});},[api]);
 const load=async(id=plan)=>{if(!id)return;const r=await api('data/prognosis-upload?cycle='+id);setV(r);setPick(x=>x||r.inUse||r.versions[0]?.id||'');};
 useEffect(()=>{if(plan){setCmp(null);setP(null);act.run(()=>load(plan));}},[plan]);
 const cur=plans.find(x=>x.id===plan),year=cur?.planningYear??cur?.year;
 const n2=x=>x===null||x===undefined?t('common.na'):num(Number(x),2),pc=x=>x===null||x===undefined?t('common.na'):num(Number(x),1)+'%';
 const preview=()=>act.run(async()=>{const f=new FormData();f.append('file',file);setP(await api('data/prognosis-upload/preview?cycle='+plan,{method:'POST',raw:f}));});
 const doLoad=()=>act.run(async()=>{const r=await api(`data/prognosis-upload/${p.batch}/load`,{method:'POST',data:{}});setP(null);setFile(null);setPick(r.batch);await load();},t('pgu.loaded'));
 const switchTo=async source=>{const send=c=>api(`cycles/${plan}/prognosis-source`,{method:'POST',data:{source,batch:source==='UPLOADED'?pick:null,confirm:c}});
  act.setError('');act.setMessage('');
  try{await send(false);}catch(e){if(e.details?.code!=='CONFIRM_PROGNOSIS_SOURCE'){act.setError(e.message);return;}
   if(!await confirm({title:t('pgu.switch.title'),message:t('pgu.switch.started'),confirmLabel:t('pgu.switch.ok')}))return;
   try{await send(true);}catch(e2){act.setError(e2.message);return;}}
  await act.run(()=>load());act.setMessage(t(source==='UPLOADED'?'pgu.switch.toUploaded':'pgu.switch.toCalculated'));};
 const compare=()=>act.run(async()=>setCmp(await api(`data/prognosis-upload/compare?cycle=${plan}&batch=${pick}`)));
 const D=x=>x.lyd===null?<span className="na">{t('common.na')}</span>:<span className={Number(x.lyd)===0?'':Number(x.lyd)>0?'xl-up':'xl-down'}>{n2(x.lyd)} · {pc(x.pct)}</span>;
 return <section className="panel prognosis-upload"><div className="panel-head"><h2>{t('pgu.title',{y:year||''})}</h2><div className="actions"><TemplateButton kind="prognosis"/></div></div><div className="panel-body stack">
  <Notice error={act.error} message={act.message}/>{confirmUi}
  <p className="sub">{t('pgu.note')}</p>
  <label>{t('su.plan')} <select value={plan} onChange={e=>setPlan(e.target.value)}>{plans.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
  {v?<div className="notice" role="status"><strong>{t('pgu.used')}</strong> {v.source==='UPLOADED'?t('pgu.usedUploaded',{file:v.versions.find(x=>x.id===v.inUse)?.fileName||'',date:date(v.versions.find(x=>x.id===v.inUse)?.committedAt)}):t('pgu.usedCalculated')}</div>:null}
  <div className="actions"><input aria-label={t('su.file')} type="file" accept=".xlsx" onChange={e=>{setFile(e.target.files[0]||null);setP(null);}}/>
   <button type="button" className="primary" disabled={act.busy||!file||!plan} onClick={preview}>{t('su.preview')}</button></div>
  {p?<div className="panel su-preview" role="region" aria-label={t('su.previewTitle')}><div className="panel-head"><h3>{t('su.previewTitle')} · <bdi>{p.fileName}</bdi></h3></div><div className="panel-body stack">
   <table className="mini"><thead><tr><th scope="col">{t('su.segment')}</th><th scope="col" className="n">{t('pgu.persons')}</th><th scope="col" className="n">{t('pgu.sumPersons')}</th><th scope="col" className="n">{t('pgu.cells')}</th></tr></thead>
    <tbody>{p.totals.map(x=><tr key={x.company+x.segment}><td>{company(x.company)} {x.segment}</td><td className="n">{x.persons}</td><td className="n">{n2(x.value)}</td><td className="n">{x.cell===null?t('common.na'):n2(x.cell)}</td></tr>)}</tbody></table>
   {p.examples.length?<div className="notice" role="status"><strong>{t('stu.examples',{n:p.examples.length})}</strong> {p.examples.map(x=>`${x.sheet} ${t('su.row',{n:x.row})}`).join(' · ')}</div>:null}
   <ProblemList problems={p.problems} level="error" title={t('stu.errors',{n:p.problems.filter(x=>x.level==='error').length})}/>
   <ProblemList problems={p.problems} level="warning" title={t('stu.warnings',{n:p.problems.filter(x=>x.level==='warning').length})}/>
   <div className="actions"><button type="button" className="primary" disabled={act.busy||!p.canLoad} onClick={doLoad}>{t('su.load')}</button><button type="button" className="ghost" onClick={()=>setP(null)}>{t('common.cancel')}</button></div>
  </div></div>:null}
  {v?.versions?.length?<div className="panel"><div className="panel-head"><h3>{t('pgu.versions')}</h3></div><div className="panel-body stack">
   <table className="mini"><thead><tr><th scope="col"/><th scope="col">{t('stu.version')}</th><th scope="col">{t('su.file')}</th><th scope="col">{t('pt.col.by')}</th><th scope="col">{t('su.loadedAt')}</th><th scope="col" className="n">{t('pgu.persons')}</th></tr></thead>
    <tbody>{v.versions.map(x=><tr key={x.id}><td><input type="radio" name="pgu-pick" aria-label={t('pgu.pick',{v:x.version})} checked={pick===x.id} onChange={()=>{setPick(x.id);setCmp(null);}}/></td><td>v{x.version}{x.id===v.inUse?' · '+t('pgu.inUse'):''}</td><td><bdi>{x.fileName}</bdi></td><td><bdi>{x.by}</bdi></td><td>{date(x.committedAt)}</td><td className="n">{x.persons}</td></tr>)}</tbody></table>
   <div className="actions"><span>{t('pgu.setting')}</span>
    <button type="button" className={v.source==='CALCULATED'?'primary':'ghost'} aria-pressed={v.source==='CALCULATED'} disabled={act.busy||v.source==='CALCULATED'} onClick={()=>switchTo('CALCULATED')}>{t('pgu.calculated')}</button>
    <button type="button" className={v.source==='UPLOADED'&&v.inUse===pick?'primary':'ghost'} aria-pressed={v.source==='UPLOADED'&&v.inUse===pick} disabled={act.busy||!pick||(v.source==='UPLOADED'&&v.inUse===pick)} onClick={()=>switchTo('UPLOADED')}>{t('pgu.uploaded')}</button>
    <button type="button" className="ghost" disabled={act.busy||!pick} onClick={compare}>{t('pgu.compare')}</button></div>
   {v.started?<p className="sub">{t('pgu.startedNote')}</p>:null}
  </div></div>:null}
  {cmp?<div className="panel pgu-compare"><div className="panel-head"><h3>{t('pgu.compareTitle')}</h3></div><div className="panel-body stack">
   {!cmp.run?<p className="sub">{t('pgu.noRun')}</p>:null}
   <table className="mini"><thead><tr><th scope="col">{t('su.segment')}</th><th scope="col" className="n">{t('pgu.uploaded')}</th><th scope="col" className="n">{t('pgu.calculated')}</th><th scope="col" className="n">{t('pgu.diff')}</th></tr></thead>
    <tbody>{cmp.cells.map(x=><tr key={x.company+x.segment}><td>{company(x.company)} {x.segment}</td><td className="n">{n2(x.uploaded)}</td><td className="n">{n2(x.calculated)}</td><td className="n">{D(x)}</td></tr>)}</tbody></table>
   <button type="button" className="link" onClick={()=>setPeople(x=>!x)}>{t(people?'su.hidePeople':'su.showPeople',{n:cmp.persons.length})}</button>
   {people?<table className="mini"><thead><tr><th scope="col">{t('su.person')}</th><th scope="col">{t('su.segment')}</th><th scope="col" className="n">{t('pgu.uploaded')}</th><th scope="col" className="n">{t('pgu.calculated')}</th><th scope="col" className="n">{t('pgu.diff')}</th></tr></thead>
    <tbody>{cmp.persons.map(x=><tr key={x.key+x.company+x.segment}><td><bdi>{x.name||x.key}</bdi></td><td>{company(x.company)} {x.segment}</td><td className="n">{n2(x.uploaded)}</td><td className="n">{n2(x.calculated)}</td><td className="n">{D(x)}</td></tr>)}</tbody></table>:null}
  </div></div>:null}
 </div></section>;
}
