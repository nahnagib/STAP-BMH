'use client';
// Directors: workforce planning for their channel (§15) — existing workforce, planned recruitment, teams and Team
// Leaders, reassignment, the completion gate and revisions. The Admin and executives see it read-only.
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,Num,Flags,useAction} from './common.js';

function Channel({api,c,ch,editable,onChange}){
 const {t,date,company,num}=useT(),act=useAction();
 const [hire,setHire]=useState({title:'',parent:'',grade:'Junior',joiningDate:'',probationMonths:'',companyId:''}),[team,setTeam]=useState({name:'',parent:ch.director.id,companyId:''}),[reason,setReason]=useState('');
 const nodes=new Map(ch.structure.map(n=>[n.id,n])),companies=[...new Set(ch.members.map(m=>m.companyId))];
 const label=n=>n?`${t('node.'+n.type)} · ${n.name}`:t('common.na');
 const post=(path,data,ok)=>act.run(async()=>{await api(`cycles/${c.id}/workforce/${path}`,{method:'POST',data});onChange();},ok||t('common.saved'));
 const parents=ch.structure.filter(n=>['DIRECTOR','MANAGER','TEAM'].includes(n.type));
 const coName=id=>company(ch.members.find(m=>m.companyId===id)?.companyCode||'')||id;
 const existing=ch.members.filter(m=>m.kind==='EXISTING'),planned=ch.members.filter(m=>m.kind==='PLANNED'&&m.status!=='CANCELLED');
 const row=m=><tr key={m.id}><td>{m.name}</td><td>{m.grade||t('common.na')}</td><td>{m.category?t('cat.'+m.category):t('common.na')}</td>
  <td>{m.kind==='PLANNED'?date(m.expectedJoining):<>{date(m.employmentStart)}{m.employmentStartInferred?<small className="sub"> ({t('wf.inferred')})</small>:null}</>}</td>
  <td>{m.targetStart?date(m.targetStart):'—'}</td><td className="num">{m.effectiveMonths}</td><td className="num">{num(m.strengthScore,4)}</td>
  <td>{editable?<select aria-label={t('wf.move')} value={m.parent||''} onChange={e=>post(`move/${m.id}`,{parent:e.target.value,version:m.nodeVersion})}>{parents.map(p=><option key={p.id} value={p.id}>{label(p)}</option>)}</select>:label(nodes.get(m.parent))}</td>
  <td>{editable&&m.kind==='PLANNED'?<button className="ghost" onClick={()=>post(`hires/${m.id}`,{cancel:true,version:m.version})}>{t('wf.cancelHire')}</button>:null}</td></tr>;
 const head=<thead><tr><th>{t('col.name')}</th><th>{t('wf.grade')}</th><th>{t('wf.category')}</th><th>{t('wf.employmentStart')}</th><th>{t('wf.targetStart')}</th><th>{t('wf.effectiveMonths')}</th><th>{t('wf.strength')}</th><th>{t('wf.reportsTo')}</th><th/></tr></thead>;
 const problems=act.details?.problems||[];
 return <section className="panel"><div className="panel-head"><h2>{ch.director.name}</h2>{ch.completedAt?<span className="chip chip-good">{t('wf.completed',{date:date(ch.completedAt)})}</span>:null}</div><div className="panel-body stack">
  <Notice error={act.error} message={act.message}/>
  {problems.length?<div className="notice error"><strong>{t('wf.problems')}</strong><ul>{problems.map((p,i)=><li key={i}>{p.message}</li>)}</ul></div>:null}
  <h3>{t('wf.existing')} ({existing.length})</h3><div className="table-wrap"><table>{head}<tbody>{existing.map(row)}</tbody></table></div>
  <h3>{t('wf.planned')} ({planned.length})</h3><div className="table-wrap"><table>{head}<tbody>{planned.map(row)}</tbody></table></div>
  {editable?<form className="form-grid" onSubmit={e=>{e.preventDefault();post('hires',{...hire,probationMonths:hire.probationMonths===''?null:Number(hire.probationMonths),companyId:hire.companyId||undefined});}}>
   <h3>{t('wf.addHire')}</h3>
   <div className="field"><label htmlFor="h-title">{t('wf.title')}</label><input id="h-title" required value={hire.title} onChange={e=>setHire({...hire,title:e.target.value})}/></div>
   <div className="field"><label htmlFor="h-parent">{t('wf.reportsTo')}</label><select id="h-parent" required value={hire.parent} onChange={e=>setHire({...hire,parent:e.target.value})}><option value=""/>{parents.map(p=><option key={p.id} value={p.id}>{label(p)}</option>)}</select></div>
   {nodes.get(hire.parent)?.type==='DIRECTOR'?<div className="field"><label htmlFor="h-co">{t('wf.company')}</label><select id="h-co" required value={hire.companyId} onChange={e=>setHire({...hire,companyId:e.target.value})}><option value=""/>{companies.map(x=><option key={x} value={x}>{coName(x)}</option>)}</select></div>:null}
   <div className="field"><label htmlFor="h-grade">{t('wf.grade')}</label><select id="h-grade" value={hire.grade} onChange={e=>setHire({...hire,grade:e.target.value})}>{['Junior','Mid','Senior'].map(g=><option key={g}>{g}</option>)}</select></div>
   <div className="field"><label htmlFor="h-join">{t('wf.joining')}</label><input id="h-join" type="date" required value={hire.joiningDate} onChange={e=>setHire({...hire,joiningDate:e.target.value})}/></div>
   <div className="field"><label htmlFor="h-prob">{t('wf.probation')}</label><input id="h-prob" type="number" min="0" max="12" placeholder={String(c.config.probationMonths)} value={hire.probationMonths} onChange={e=>setHire({...hire,probationMonths:e.target.value})}/></div>
   <button className="primary" disabled={act.busy}>{t('wf.addHire')}</button></form>:null}
  <h3>{t('wf.teams')}</h3>
  <ul className="team-list">{ch.structure.filter(n=>n.type==='TEAM').map(n=>{const ms=ch.members.filter(m=>m.parent===n.id&&m.kind==='EXISTING'&&m.employee);
   return <li key={n.id}><strong>{n.name}</strong> · {label(nodes.get(n.parent))} · {t('wf.teamLeader')}: {editable?<select aria-label={t('wf.teamLeader')} value={ms.find(m=>m.employee===n.teamLeader)?.id||''} onChange={e=>post(`team-leader/${n.id}`,{member:e.target.value||null,version:n.version})}><option value="">{t('wf.none')}</option>{ms.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>:(ms.find(m=>m.employee===n.teamLeader)?.name||t('wf.none'))}</li>;})}</ul>
  {editable?<form className="inline-form" onSubmit={e=>{e.preventDefault();post('teams',{...team,companyId:team.companyId||undefined});}}>
   <input aria-label={t('wf.teamName')} placeholder={t('wf.teamName')} required value={team.name} onChange={e=>setTeam({...team,name:e.target.value})}/>
   <select aria-label={t('wf.reportsTo')} value={team.parent} onChange={e=>setTeam({...team,parent:e.target.value})}>{parents.filter(p=>p.type!=='TEAM').map(p=><option key={p.id} value={p.id}>{label(p)}</option>)}</select>
   {nodes.get(team.parent)?.type==='DIRECTOR'?<select aria-label={t('wf.company')} required value={team.companyId} onChange={e=>setTeam({...team,companyId:e.target.value})}><option value=""/>{companies.map(x=><option key={x} value={x}>{coName(x)}</option>)}</select>:null}
   <button disabled={act.busy}>{t('wf.addTeam')}</button></form>:null}
  {editable?<button className="primary" disabled={act.busy} onClick={()=>post('complete',{})}>{t('wf.complete')}</button>:null}
  {ch.completedAt&&ch.canReopen?<div className="inline-form"><input aria-label={t('wf.reopenReason')} placeholder={t('wf.reopenReason')} value={reason} onChange={e=>setReason(e.target.value)}/><button disabled={act.busy||!reason.trim()} onClick={()=>post('reopen',{comment:reason})}>{t('wf.reopen')}</button></div>:null}
 </div></section>;
}
export default function WorkforceTab({api,data,session,onChange}){
 const act=useAction(),[wf,setWf]=useState(null),c=data.cycle;
 const load=()=>act.run(async()=>setWf(await api(`cycles/${c.id}/workforce`)));
 useEffect(()=>{load();},[c.id,c.version]);
 if(!wf)return <Notice error={act.error}/>;
 const cells=data.cells,code=id=>cells.find(x=>x.companyId===id)?.company;
 return <div className="stack">{wf.channels.map(ch=>{
  const withCodes={...ch,members:ch.members.map(m=>({...m,companyCode:code(m.companyId)})),canReopen:session.role==='Director'&&['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)};
  return <Channel key={ch.director.id} api={api} c={c} ch={withCodes} editable={session.role==='Director'&&c.status==='WORKFORCE_PLANNING'&&!ch.completedAt} onChange={()=>{load();onChange();}}/>;})}</div>;
}
