'use client';
// Data › Upload sales history (Excel) (SPLIT_CLEANUP Part 6, D-146), Admin only: the golden-file format (Sales_Monthly,
// People, Assumptions, optional Expected_Results / Cells / Persons) instead of waiting for the Odoo connection.
// Preview first (months, rows, totals per year and segment, people not in STAP, teams skipped, Assumptions), then Load
// (replaces the months in the file; the version before is kept and can be restored), then Recalculate prognosis for
// the plan (the engine — the sheet's own prognosis is never copied) and compare it with the sheet: ✓ within 0.01 LYD.
// The server checks the Admin role on every call.
import {useEffect,useState} from 'react';
import {useT} from './i18n.js';
import {useConfirm} from './ux.js';
import {Notice,useAction} from './cycle/common.js';
import {TemplateButton} from './upload-bits.js';

const OPEN=['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'],SETUP=['DRAFT','ADMIN_SETUP'];
export default function SalesUploadPanel({api}){
 const {t,num,company,date}=useT(),act=useAction(),[confirmUi,confirm]=useConfirm();
 const [file,setFile]=useState(null),[p,setP]=useState(null),[v,setV]=useState(null),[plans,setPlans]=useState([]),[plan,setPlan]=useState(''),[cmp,setCmp]=useState(null),[showPeople,setShowPeople]=useState(false);
 const load=async()=>{setV(await api('data/sales-upload'));const ps=(await api('cycles')).filter(x=>!x.archivedAt&&!x.deletedAt);setPlans(ps);setPlan(x=>x||ps[0]?.id||'');};
 useEffect(()=>{act.run(load);},[api]);
 const ymTxt=s=>{if(!s)return '—';const [y,m]=String(s).split('-');return `${t('month.'+Number(m))} ${y}`;};
 const n0=x=>x===null||x===undefined?'—':num(Number(x),0),n2=x=>x===null||x===undefined?'—':num(Number(x),2);
 const preview=()=>act.run(async()=>{const f=new FormData();f.append('file',file);setCmp(null);setP(await api('data/sales-upload/preview',{method:'POST',raw:f}));});
 const doLoad=async()=>{if(p.replaces&&!await confirm({title:t('su.load'),message:t('su.replaceConfirm',{n:p.replaces.months,file:p.replaces.fileName}),confirmLabel:t('su.load')}))return;
  act.run(async()=>{const r=await api(`data/sales-upload/${p.batch}/load`,{method:'POST',data:{cycleId:plan||null}});setP(null);setFile(null);await load();return r;},t('su.loaded'));};
 const cancel=()=>act.run(async()=>{await api(`data/sales-upload/${p.batch}/cancel`,{method:'POST',data:{}});setP(null);});
 const restore=async x=>{if(!await confirm({title:t('su.restore'),message:t('su.restoreConfirm',{file:x.fileName}),confirmLabel:t('su.restore')}))return;act.run(async()=>{await api(`data/sales-upload/${x.id}/restore`,{method:'POST',data:{}});await load();},t('su.restored'));};
 const cur=plans.find(x=>x.id===plan);
 // in setup the forecast is run; once targets are planned the plan's prognosis is refreshed (D-126)
 const recalc=()=>act.run(async()=>{await api(`cycles/${plan}/forecasts/${SETUP.includes(cur.stage)?'run':'refresh'}`,{method:'POST',data:{reason:'Prognosis recalculated from the uploaded sales history'}});setCmp(await api(`data/sales-upload/compare?cycle=${plan}`));},t('su.recalculated'));
 const compare=()=>act.run(async()=>setCmp(await api(`data/sales-upload/compare?cycle=${plan}`)));
 const apply=()=>act.run(async()=>{await api('data/sales-upload/apply-settings',{method:'POST',data:{cycle:plan}});await load();},t('su.applied'));
 const mark=x=>x?.ok===null||x?.ok===undefined?<span className="sub">—</span>:x.ok?<span className="xl-ok" aria-label={t('su.match')}>✓</span>:<span className="xl-bad" aria-label={t('su.mismatch')}>✗ {n2(x.diff)}</span>;
 const inForce=v?.versions?.find(x=>x.state==='committed');
 return <section className="panel sales-upload"><div className="panel-head"><h2>{t('su.title')}</h2><div className="actions"><TemplateButton kind="sales"/></div></div><div className="panel-body stack">
  <Notice error={act.error} message={act.message}/>{confirmUi}
  <p className="sub">{t('su.note')}</p>
  <p>{inForce?t('su.inForce',{file:inForce.fileName,date:date(inForce.committedAt),from:ymTxt(inForce.months?.first),to:ymTxt(inForce.months?.last)}):t('su.none')}</p>
  <div className="actions"><input aria-label={t('su.file')} type="file" accept=".xlsx" onChange={e=>{setFile(e.target.files[0]||null);setP(null);}}/>
   <button type="button" className="primary" disabled={act.busy||!file} onClick={preview}>{t('su.preview')}</button></div>

  {p?<div className="panel su-preview" role="region" aria-label={t('su.previewTitle')}><div className="panel-head"><h3>{t('su.previewTitle')} · <bdi>{p.fileName}</bdi></h3></div><div className="panel-body stack">
   <dl className="demo-period-facts">
    <dt>{t('su.months')}</dt><dd>{ymTxt(p.months.first)} – {ymTxt(p.months.last)} ({t('su.monthCount',{n:p.months.count})})</dd>
    <dt>{t('su.rows')}</dt><dd>{n0(p.rows)} · {t('su.inScope',{n:n0(p.inScopeRows)})}</dd>
    <dt>{t('su.people')}</dt><dd>{n0(p.people)}</dd>
    {p.units?<><dt>{t('su.units')}</dt><dd>{Object.entries(p.units).map(([co,u])=>`${company(co)} ${u.unit} (${t('su.unitFrom.'+u.source)})`).join(' · ')}</dd></>:null}
    {p.replaces?<><dt>{t('su.replaces')}</dt><dd>{t('su.replacesText',{n:p.replaces.months,file:p.replaces.fileName})}</dd></>:null}
   </dl>
   <table className="mini su-totals"><caption>{t('su.totals')}</caption><thead><tr><th scope="col">{t('su.year')}</th><th scope="col">{t('su.segment')}</th><th scope="col" className="n">{t('su.value')}</th></tr></thead>
    <tbody>{p.totals.map(x=><tr key={x.year+x.company+x.segment}><td>{x.year}</td><td>{company(x.company)} {x.segment}</td><td className="n">{n0(x.value)}</td></tr>)}</tbody></table>
   {p.examples?.length?<div className="notice" role="status"><strong>{t('su.examples',{n:p.examples.length})}</strong> {p.examples.map(x=>`${t('su.row',{n:x.row})}: ${x.name||x.key}`).join(' · ')}</div>:null}
   {p.unknownPeople.length?<div className="notice warn" role="status"><strong>{t('su.unknownPeople',{n:p.unknownPeople.length})}</strong> {p.unknownPeople.map(x=>`${x.name||'—'} (${x.key})`).join(' · ')}</div>:null}
   {p.skipped.rows?<div className="notice" role="status"><strong>{t('su.skipped',{n:p.skipped.rows})}</strong> {p.skipped.teams.map(x=>`${x.team||x.odooTeamId} (${x.segment})`).join(' · ')}</div>:null}
   {p.errorCount?<div className="notice error" role="alert"><strong>{t('su.errors',{n:p.errorCount})}</strong><ul>{p.errors.map((e,i)=><li key={i}>{e.sheet}{e.row?' '+t('su.row',{n:e.row}):''}: {e.message}</li>)}</ul></div>:null}
   {p.assumptions?<p className="sub">{t('su.assumptions',{cutoff:p.suggestedSettings?.historicalCutoffDate?date(p.suggestedSettings.historicalCutoffDate):'—',uplift:p.assumptions.aspUplift===null?'—':num(Number(p.assumptions.aspUplift)*100,1)})}</p>:null}
   {p.expected?<p className="sub">{t('su.expectedNote',{cells:p.expected.cells,persons:p.expected.persons})}</p>:null}
   <div className="actions"><button type="button" className="primary" disabled={act.busy||!p.canLoad} onClick={doLoad}>{t('su.load')}</button><button type="button" className="ghost" disabled={act.busy} onClick={cancel}>{t('common.cancel')}</button></div>
  </div></div>:null}

  {inForce?<div className="panel"><div className="panel-head"><h3>{t('su.after')}</h3></div><div className="panel-body stack">
   <label>{t('su.plan')} <select value={plan} onChange={e=>{setPlan(e.target.value);setCmp(null);}}>{plans.map(x=><option key={x.id} value={x.id}>{x.name} · {t('status.'+x.stage)}</option>)}</select></label>
   <div className="actions">
    <button type="button" className="primary" disabled={act.busy||!cur||![...OPEN,...SETUP].includes(cur.stage)} title={cur&&![...OPEN,...SETUP].includes(cur.stage)?t('su.recalcWhen'):undefined} onClick={recalc}>{t('tw.prog.refresh')}</button>
    <button type="button" className="ghost" disabled={act.busy||!plan} onClick={compare}>{t('su.compare')}</button>
    <button type="button" className="ghost" disabled={act.busy||!cur||!['DRAFT','ADMIN_SETUP'].includes(cur.stage)} title={cur&&!['DRAFT','ADMIN_SETUP'].includes(cur.stage)?t('su.applyWhen'):undefined} onClick={apply}>{t('su.apply')}</button></div>
   {cmp?!cmp.available?<p className="sub">{t('su.noExpected')}</p>:!cmp.run?<p className="sub">{t('su.noRun')}</p>:<>
    <p>{cmp.allOk?<strong className="xl-ok">✓ {t('su.allOk')}</strong>:<strong className="xl-bad">{t('su.someOff',{n:cmp.mismatches})}</strong>} <span className="sub">· {t('su.runAt',{date:date(cmp.run.at)})}</span></p>
    <table className="mini su-compare"><thead><tr><th scope="col">{t('su.segment')}</th><th scope="col" className="n">{t('su.system')}</th><th scope="col" className="n">{t('su.sheet')}</th><th scope="col">{t('su.check')}</th></tr></thead>
     <tbody>{cmp.cells.map(c=><tr key={c.company+c.segment}><td>{company(c.company)} {c.segment}</td><td className="n">{n2(c.prognosis.got)}</td><td className="n">{n2(c.prognosis.want)}</td><td>{mark(c.prognosis)}</td></tr>)}
      <tr className="xl-total"><th scope="row">{t('su.group')}</th><td className="n"><strong>{n2(cmp.group.got)}</strong></td><td className="n">{n2(cmp.group.want)}</td><td>{mark(cmp.group)}</td></tr></tbody></table>
    <button type="button" className="link" onClick={()=>setShowPeople(x=>!x)}>{t(showPeople?'su.hidePeople':'su.showPeople',{n:cmp.persons.length})}</button>
    {showPeople?<table className="mini su-compare"><thead><tr><th scope="col">{t('su.person')}</th><th scope="col">{t('su.segment')}</th><th scope="col" className="n">{t('su.system')}</th><th scope="col" className="n">{t('su.sheet')}</th><th scope="col">{t('su.check')}</th></tr></thead>
     <tbody>{cmp.persons.map(x=><tr key={x.key+x.company+x.segment}><td><bdi>{x.name}</bdi></td><td>{company(x.company)} {x.segment}</td><td className="n">{n2(x.prognosis.got)}</td><td className="n">{n2(x.prognosis.want)}</td><td>{mark(x.prognosis)}</td></tr>)}</tbody></table>:null}
   </>:null}
  </div></div>:null}

  {v?.versions?.length?<details className="su-versions"><summary>{t('su.versions',{n:v.versions.length})}</summary>
   <table className="mini"><thead><tr><th scope="col">{t('su.file')}</th><th scope="col">{t('su.months')}</th><th scope="col">{t('su.loadedAt')}</th><th scope="col">{t('su.state')}</th><th/></tr></thead>
    <tbody>{v.versions.map(x=><tr key={x.id}><td><bdi>{x.fileName}</bdi></td><td>{ymTxt(x.months?.first)} – {ymTxt(x.months?.last)}</td><td>{date(x.committedAt)}</td><td>{t(x.state==='committed'?'su.stateInForce':'su.stateKept')}</td>
     <td>{x.state!=='committed'?<button type="button" className="ghost small" disabled={act.busy} onClick={()=>restore(x)}>{t('su.restore')}</button>:null}</td></tr>)}</tbody></table></details>:null}
 </div></section>;
}
