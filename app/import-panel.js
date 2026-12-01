'use client';
// Admin: preview and commit the sales targets workbook (sales_targets_V4.xlsx). Nothing is written until Commit.
import {useState} from 'react';
import {useT} from './i18n.js';
import {lydTable} from '../lib/format.mjs';
const COUNT_LABELS=[['teams','Selling teams'],['newTeams','… with a new key'],['inactiveTeams','… inactive'],['employees','People'],['ranks','Rank periods'],['seats','Seats'],
 ['lines2025','Target lines 2025'],['lines2026','Target lines 2026'],['vacantLines','… vacant seat-months'],['revenue2025','Target 2025 · LYD'],['revenue2026','Target 2026 · LYD'],
 ['teamLeaders','Manager periods'],['managerRules','Senior Manager scope rules'],['directorScopes','Director scopes'],['turnoverEvents','Turnover events (history)'],['logins','Logins to create'],['droppedRows','Rows not imported (no team)']];
const money=v=>v===null||v===undefined?'—':lydTable(typeof v==='string'&&!v.includes('.')?BigInt(v):v);
const ym=c=>c.ym||`${c.year}-${String(c.month).padStart(2,'0')}`;
export default function ImportPanel({api,onDone}){
 const {t,role:roleName}=useT();
 const [file,setFile]=useState(null),[preview,setPreview]=useState(null),[done,setDone]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[show,setShow]=useState('error');
 async function run(fn){setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 const upload=()=>run(async()=>{const f=new FormData();f.append('file',file);setDone(null);setPreview(await api('imports/v4/preview',{method:'POST',raw:f}));});
 const commit=()=>run(async()=>{setDone(await api('imports/'+preview.id+'/commit',{method:'POST',data:{}}));setPreview(null);setFile(null);onDone?.();});
 const issues=preview?.issues||[],counts=done?.counts||preview?.counts,checks=done?.checks||preview?.checks||[];
 return <>
  <section className="panel"><div className="panel-head"><h2>{t('setup.h.workbook')}</h2></div><div className="panel-body">
   <p className="sub">Loads the 2026 organisation, people, ranks, seats, turnover history and the 2025–2026 targets. 2027 is planned in STAP. Re-importing replaces what the workbook owns; accounts and the activity log are kept.</p>
   <div className="actions"><input aria-label="Sales targets workbook" type="file" accept=".xlsx" onChange={e=>{setFile(e.target.files[0]);setPreview(null);}}/><button className="primary" onClick={upload} disabled={busy||!file}>{busy&&!preview?'Reading…':'Preview workbook'}</button></div>
   {error?<div className="notice error" role="alert">{error}</div>:null}
   {done?<div className="notice success" role="status">Imported. {done.logins.length?`Logins created (no password yet): ${done.logins.map(l=>`${l.name} · ${roleName(l.role)}`).join(', ')}.`:'No new logins were needed.'}</div>:null}
  </div></section>
  {counts?<section className="panel"><div className="panel-head"><h2>{done?t('setup.h.imported'):t('setup.h.preview')}</h2><div className="actions">{preview?(preview.canCommit?<button className="primary" onClick={commit} disabled={busy}>{busy?'Committing…':'Commit to STAP'}</button>:<span className="badge red">Errors block the import</span>):null}</div></div>
   <div className="table-wrap"><table><tbody>{COUNT_LABELS.filter(([k])=>counts[k]!==undefined).map(([k,l])=><tr key={k}><td>{l}</td><td className="num">{k.startsWith('revenue')?money(counts[k]):counts[k].toLocaleString('en')}</td></tr>)}</tbody></table></div></section>:null}
  {checks.length?<section className="panel"><div className="panel-head"><h2>{t('setup.h.checks')}</h2></div><div className="table-wrap"><table><thead><tr><th>Month</th><th className="num">Salesperson · LYD</th><th className="num">Teams</th><th className="num">Senior Managers</th><th className="num">Directors</th><th className="num">Workbook Checks</th><th>Status</th></tr></thead><tbody>
   {checks.map(c=><tr key={ym(c)}><td>{ym(c)}</td><td className="num">{money(c.salesperson??c.salesperson_total)}</td><td className="num">{money(c.team??c.team_total)}</td><td className="num">{money(c.manager??c.manager_total)}</td><td className="num">{money(c.director??c.director_total)}</td><td className="num">{money(c.workbook?.withTeam??c.workbook_checks)}</td><td>{c.status==='OK'?<span className="badge">OK</span>:<span className="badge red" title={(c.mismatches||c.details?.mismatches||[]).join(', ')}>CHECK</span>}</td></tr>)}
  </tbody></table></div><div className="footnote">Teams, senior managers and directors are accountability views of the same money: each must equal the salesperson total, never be added to it. Director rows in Targets and all of Manager_Targets are used only to verify.</div></section>:null}
  {issues.length?<section className="panel"><div className="panel-head"><h2>{t('setup.h.validation')}</h2><div className="actions">{['error','warning','info'].map(s=><button key={s} className={show===s?'active':''} onClick={()=>setShow(s)}>{s==='error'?'Errors':s==='warning'?'Warnings':'Notes'} ({issues.filter(i=>i.severity===s).length})</button>)}</div></div>
   <div className="table-wrap"><table><thead><tr><th>Sheet</th><th>Row</th><th>Field</th><th>Message</th></tr></thead><tbody>{issues.filter(i=>i.severity===show).map((i,n)=><tr key={n}><td>{i.sheet}</td><td>{i.row??''}</td><td>{i.field??''}</td><td className="wrap">{i.message}</td></tr>)}
   {!issues.some(i=>i.severity===show)?<tr><td colSpan={4} className="empty">None.</td></tr>:null}</tbody></table></div></section>:null}
 </>;
}
