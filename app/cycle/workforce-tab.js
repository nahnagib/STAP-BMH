'use client';
// Workforce planning (§15): existing workforce, planned recruitment, teams and Team Leaders, the completion gate and
// revisions. Every person can be edited (grade, company, channel, reporting line, employment start, Team Leader),
// removed (soft, with a reason) and restored, and people can be added. The server decides who may edit (the channel's
// Director, or the Admin for any channel); the screen only shows what the server allows (ch.canEdit).
import {DateInput} from '../ux.js';
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,useAction,ConfirmButton} from './common.js';

const GRADES_EXISTING=['Junior','Mid','Senior','Lead'],GRADES_HIRE=['Junior','Mid','Senior'];
const parentsOf=ch=>ch.structure.filter(n=>['DIRECTOR','MANAGER','TEAM'].includes(n.type));

function EditRow({m,ch,all,isAdmin,companies,coName,label,onSave,onCancel,busy,cols}){
 const {t}=useT(),teamOf=id=>all.flatMap(x=>x.structure).find(n=>n.id===id);
 const curTeam=teamOf(m.parent),isTl=curTeam?.type==='TEAM'&&m.employee&&curTeam.teamLeader===m.employee;
 const [f,setF]=useState({grade:m.grade||'',start:m.kind==='PLANNED'?m.expectedJoining||'':m.employmentStart||'',channelId:ch.director.channelId,parent:m.parent||'',companyId:m.companyId,tl:!!isTl});
 const target=all.find(x=>x.director.channelId===f.channelId)||ch,parents=parentsOf(target),p=parents.find(x=>x.id===f.parent);
 const set=(k,v)=>setF(x=>({...x,[k]:v,...(k==='channelId'?{parent:''}:{})}));
 return <tr className="edit-row"><td colSpan={cols}><form className="form-grid" onSubmit={e=>{e.preventDefault();onSave(f,{isTl,teamChanged:f.parent!==m.parent});}}>
  <div className="field"><label htmlFor={'g-'+m.id}>{t('wf.grade')}</label><select id={'g-'+m.id} value={f.grade} onChange={e=>set('grade',e.target.value)}><option value="">{t('common.na')}</option>{(m.kind==='PLANNED'?GRADES_HIRE:GRADES_EXISTING).map(g=><option key={g} value={g}>{t('grade.'+g)}</option>)}</select></div>
  <div className="field"><label htmlFor={'s-'+m.id}>{m.kind==='PLANNED'?t('wf.joining'):t('wf.employmentStart')}</label><DateInput id={'s-'+m.id} value={f.start} onChange={v=>set('start',(v??''))}/>
   {m.employmentStartInferred?<small className="sub">{t(m.employmentStartSource==='FIRST_SALE'?'wf.inferredHint':'wf.inferredHintMonth')}</small>:null}</div>
  {isAdmin?<div className="field"><label htmlFor={'c-'+m.id}>{t('wf.channel')}</label><select id={'c-'+m.id} value={f.channelId} onChange={e=>set('channelId',e.target.value)}>{all.map(x=><option key={x.director.channelId} value={x.director.channelId}>{x.director.name}</option>)}</select></div>:null}
  <div className="field"><label htmlFor={'p-'+m.id}>{t('wf.reportsTo')}</label><select id={'p-'+m.id} required value={f.parent} onChange={e=>set('parent',e.target.value)}><option value=""/>{parents.map(x=><option key={x.id} value={x.id}>{label(x)}</option>)}</select></div>
  {p?.type==='DIRECTOR'?<div className="field"><label htmlFor={'co-'+m.id}>{t('wf.company')}</label><select id={'co-'+m.id} required value={f.companyId} onChange={e=>set('companyId',e.target.value)}>{companies.map(x=><option key={x} value={x}>{coName(x)}</option>)}</select></div>:null}
  {m.kind==='EXISTING'&&p?.type==='TEAM'?<div className="field check"><label><input type="checkbox" checked={f.tl} onChange={e=>set('tl',e.target.checked)}/> {t('wf.isTeamLeader')}</label></div>:null}
  <div className="actions"><button className="primary" disabled={busy}>{t('common.save')}</button><button type="button" className="ghost" onClick={onCancel}>{t('common.cancel')}</button></div>
 </form></td></tr>;
}

function Channel({api,c,ch,all,isAdmin,candidates,onChange}){
 const {t,date,company,num}=useT(),act=useAction();
 const [hire,setHire]=useState({title:'',parent:'',grade:'Junior',joiningDate:'',probationMonths:'',companyId:''}),[team,setTeam]=useState({name:'',parent:ch.director.id,companyId:''}),[reason,setReason]=useState('');
 const [editing,setEditing]=useState(null),[removing,setRemoving]=useState(null),[removeReason,setRemoveReason]=useState(''),[add,setAdd]=useState({employeeKey:'',parent:'',companyId:''});
 const editable=ch.canEdit,nodes=new Map(all.flatMap(x=>x.structure).map(n=>[n.id,n])),companies=[...new Set(all.flatMap(x=>x.members).map(m=>m.companyId))];
 const label=n=>n?`${t('node.'+n.type)} · ${n.name}`:t('common.na');
 const call=(path,data)=>api(`cycles/${c.id}/workforce/${path}`,{method:'POST',data});
 const post=(path,data,ok)=>act.run(async()=>{await call(path,data);onChange();},ok||t('common.saved'));
 const parents=parentsOf(ch);
 const coName=id=>company(all.flatMap(x=>x.members).find(m=>m.companyId===id)?.companyCode||'')||id;
 const existing=ch.members.filter(m=>m.kind==='EXISTING'),planned=ch.members.filter(m=>m.kind==='PLANNED'&&m.status!=='CANCELLED');
 const save=(m,f,{isTl,teamChanged})=>act.run(async()=>{
  if(isTl&&teamChanged)await call(`team-leader/${m.parent}`,{member:null,version:nodes.get(m.parent).version});
  const r=await call(`members/${m.id}`,{grade:f.grade||undefined,employmentStart:m.kind==='EXISTING'&&f.start&&f.start!==m.employmentStart?f.start:undefined,parent:f.parent,companyId:f.companyId,channelId:f.channelId,version:m.version});
  if(m.kind==='PLANNED'&&f.start&&f.start!==m.expectedJoining){const w=await api(`cycles/${c.id}/workforce`);const mm=w.channels.flatMap(x=>x.members).find(x=>x.id===m.id);await call(`hires/${m.id}`,{joiningDate:f.start,version:mm.version});}
  if(m.kind==='EXISTING'&&f.tl!==(isTl&&!teamChanged)){const w=await api(`cycles/${c.id}/workforce`);const tn=w.channels.flatMap(x=>x.structure).find(n=>n.id===f.parent);if(tn?.type==='TEAM')await call(`team-leader/${tn.id}`,{member:f.tl?m.id:null,version:tn.version});}
  setEditing(null);onChange();return r;},t('common.saved'));
 const cols=9;
 const row=m=>{const tlOf=nodes.get(m.parent);const tl=tlOf?.type==='TEAM'&&m.employee&&tlOf.teamLeader===m.employee;
  return [<tr key={m.id}><td>{m.name}{tl?<span className="chip chip-info">{t('wf.teamLeader')}</span>:null}</td><td>{m.grade?t('grade.'+m.grade):t('common.na')}</td><td>{m.category?t('cat.'+m.category):t('common.na')}</td>
   <td>{m.kind==='PLANNED'?date(m.expectedJoining):<>{date(m.employmentStart)}{m.employmentStartInferred?<span className="chip chip-warn" title={t(m.employmentStartSource==='FIRST_SALE'?'wf.inferredHint':'wf.inferredHintMonth')}>{t('wf.inferred')}</span>:null}</>}</td>
   <td>{m.targetStart?date(m.targetStart):'—'}</td><td className="num">{m.effectiveMonths}</td><td className="num">{num(m.strengthScore,4)}</td>
   <td>{label(nodes.get(m.parent))}</td>
   <td>{editable?<div className="actions">
    <button type="button" className="ghost" onClick={()=>{setRemoving(null);setEditing(editing===m.id?null:m.id);}}>{t('wf.edit')}</button>
    {m.kind==='PLANNED'?<ConfirmButton className="ghost" label={t('wf.cancelHire')} confirm={t('common.confirm')+'?'} disabled={act.busy} onConfirm={()=>post(`hires/${m.id}`,{cancel:true,version:m.version})}/>
     :<button type="button" className="ghost danger" onClick={()=>{setEditing(null);setRemoveReason('');setRemoving(removing===m.id?null:m.id);}}>{t('wf.remove')}</button>}
   </div>:null}</td></tr>,
   editing===m.id?<EditRow key={m.id+'-e'} m={m} ch={ch} all={all} isAdmin={isAdmin} companies={companies} coName={coName} label={label} busy={act.busy} cols={cols} onCancel={()=>setEditing(null)} onSave={(f,x)=>save(m,f,x)}/>:null,
   removing===m.id?<tr key={m.id+'-r'} className="edit-row"><td colSpan={cols}><form className="inline-form" onSubmit={e=>{e.preventDefault();post(`members/${m.id}/remove`,{reason:removeReason,version:m.version}).then(()=>setRemoving(null));}}>
    <span>{t('wf.removeConfirm',{name:m.name,year:c.planningYear})}</span>
    <input aria-label={t('wf.removeReason')} placeholder={t('wf.removeReason')} required value={removeReason} onChange={e=>setRemoveReason(e.target.value)}/>
    <button className="danger" disabled={act.busy||!removeReason.trim()}>{t('wf.remove')}</button><button type="button" className="ghost" onClick={()=>setRemoving(null)}>{t('common.cancel')}</button></form></td></tr>:null];};
 const head=<thead><tr><th>{t('col.name')}</th><th>{t('wf.grade')}</th><th>{t('wf.category')}</th><th>{t('wf.employmentStart')}</th><th>{t('wf.targetStart')}</th><th>{t('wf.effectiveMonths')}</th><th>{t('wf.strength')}</th><th>{t('wf.reportsTo')}</th><th>{t('wf.actions')}</th></tr></thead>;
 const body=list=>list.length?list.flatMap(row):<tr><td colSpan={cols} className="empty">{t('wf.empty')}</td></tr>;
 const problems=act.details?.problems||[];
 const why=!editable?(ch.completedAt?t('wf.readOnlyCompleted'):['ADMIN_SETUP','WORKFORCE_PLANNING'].includes(c.status)?t('wf.readOnlyRole'):t('wf.readOnlyStatus')):null;
 return <section className="panel"><div className="panel-head"><h2>{ch.director.name}</h2>{ch.completedAt?<span className="chip chip-good">{t('wf.completed',{date:date(ch.completedAt)})}</span>:null}</div><div className="panel-body stack">
  <Notice error={act.error} message={act.message}/>
  {why?<div className="notice">{why}</div>:<div className="notice success">{t('wf.nextStep')}</div>}
  {isAdmin&&editable?<div><ConfirmButton className="ghost" label={t('wf.refresh')} confirm={t('wf.refreshConfirm')} disabled={act.busy} onConfirm={()=>act.run(async()=>{const r=await call('refresh',{channelId:ch.director.channelId});onChange();return r;},t('wf.refreshed'))}/></div>:null}
  {problems.length?<div className="notice error"><strong>{t('wf.problems')}</strong><ul>{problems.map((p,i)=><li key={i}>{p.message}</li>)}</ul></div>:null}
  <h3>{t('wf.existing')} ({existing.length})</h3><div className="table-wrap"><table>{head}<tbody>{body(existing)}</tbody></table></div>
  {editable?<form className="form-grid" onSubmit={e=>{e.preventDefault();post('members',{employeeKey:Number(add.employeeKey),parent:add.parent,companyId:add.companyId||undefined}).then(()=>setAdd({employeeKey:'',parent:'',companyId:''}));}}>
   <h3>{t('wf.addExisting')}</h3>
   <div className="field"><label htmlFor={'ae-'+ch.director.id}>{t('wf.employee')}</label><select id={'ae-'+ch.director.id} required value={add.employeeKey} onChange={e=>setAdd({...add,employeeKey:e.target.value})}><option value=""/>{candidates.map(x=><option key={x.key} value={x.key}>{x.name}{x.status!=='Active'?` (${x.status})`:''}</option>)}</select></div>
   <div className="field"><label htmlFor={'ap-'+ch.director.id}>{t('wf.reportsTo')}</label><select id={'ap-'+ch.director.id} required value={add.parent} onChange={e=>setAdd({...add,parent:e.target.value})}><option value=""/>{parents.map(p=><option key={p.id} value={p.id}>{label(p)}</option>)}</select></div>
   {nodes.get(add.parent)?.type==='DIRECTOR'?<div className="field"><label htmlFor={'ac-'+ch.director.id}>{t('wf.company')}</label><select id={'ac-'+ch.director.id} required value={add.companyId} onChange={e=>setAdd({...add,companyId:e.target.value})}><option value=""/>{companies.map(x=><option key={x} value={x}>{coName(x)}</option>)}</select></div>:null}
   <button className="primary" disabled={act.busy||!candidates.length}>{t('wf.addExisting')}</button></form>:null}
  <h3>{t('wf.planned')} ({planned.length})</h3><div className="table-wrap"><table>{head}<tbody>{body(planned)}</tbody></table></div>
  {editable?<form className="form-grid" onSubmit={e=>{e.preventDefault();post('hires',{...hire,probationMonths:hire.probationMonths===''?null:Number(hire.probationMonths),companyId:hire.companyId||undefined});}}>
   <h3>{t('wf.addHire')}</h3>
   <div className="field"><label htmlFor={'h-title-'+ch.director.id}>{t('wf.title')}</label><input id={'h-title-'+ch.director.id} required value={hire.title} onChange={e=>setHire({...hire,title:e.target.value})}/></div>
   <div className="field"><label htmlFor={'h-parent-'+ch.director.id}>{t('wf.reportsTo')}</label><select id={'h-parent-'+ch.director.id} required value={hire.parent} onChange={e=>setHire({...hire,parent:e.target.value})}><option value=""/>{parents.map(p=><option key={p.id} value={p.id}>{label(p)}</option>)}</select></div>
   {nodes.get(hire.parent)?.type==='DIRECTOR'?<div className="field"><label htmlFor={'h-co-'+ch.director.id}>{t('wf.company')}</label><select id={'h-co-'+ch.director.id} required value={hire.companyId} onChange={e=>setHire({...hire,companyId:e.target.value})}><option value=""/>{companies.map(x=><option key={x} value={x}>{coName(x)}</option>)}</select></div>:null}
   <div className="field"><label htmlFor={'h-grade-'+ch.director.id}>{t('wf.grade')}</label><select id={'h-grade-'+ch.director.id} value={hire.grade} onChange={e=>setHire({...hire,grade:e.target.value})}>{GRADES_HIRE.map(g=><option key={g} value={g}>{t('grade.'+g)}</option>)}</select></div>
   <div className="field"><label htmlFor={'h-join-'+ch.director.id}>{t('wf.joining')}</label><DateInput id={'h-join-'+ch.director.id} required value={hire.joiningDate} onChange={v=>setHire({...hire,joiningDate:(v??'')})}/></div>
   <div className="field"><label htmlFor={'h-prob-'+ch.director.id}>{t('wf.probation')}</label><input id={'h-prob-'+ch.director.id} type="number" min="0" max="12" placeholder={String(c.config.probationMonths)} value={hire.probationMonths} onChange={e=>setHire({...hire,probationMonths:e.target.value})}/></div>
   <button className="primary" disabled={act.busy}>{t('wf.addHire')}</button></form>:null}
  {ch.removed?.length?<><h3>{t('wf.removed')} ({ch.removed.length})</h3><ul className="team-list">{ch.removed.map(m=><li key={m.id}><strong>{m.name}</strong> · {t('wf.removedOn',{date:date(m.removedAt),reason:m.removalReason||''})}
   {editable?<> <button type="button" disabled={act.busy} onClick={()=>post(`members/${m.id}/restore`,{version:m.version})}>{t('wf.restore')}</button></>:null}</li>)}</ul></>:null}
  <h3>{t('wf.teams')}</h3>
  <ul className="team-list">{ch.structure.filter(n=>n.type==='TEAM').map(n=>{const ms=ch.members.filter(m=>m.parent===n.id&&m.kind==='EXISTING'&&m.employee);
   return <li key={n.id}><strong>{n.name}</strong> · {label(nodes.get(n.parent))} · {t('wf.teamLeader')}: {editable?<select aria-label={t('wf.teamLeader')} value={ms.find(m=>m.employee===n.teamLeader)?.id||''} onChange={e=>post(`team-leader/${n.id}`,{member:e.target.value||null,version:n.version})}><option value="">{t('wf.none')}</option>{ms.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>:(ms.find(m=>m.employee===n.teamLeader)?.name||t('wf.none'))}</li>;})}</ul>
  {editable?<form className="inline-form" onSubmit={e=>{e.preventDefault();post('teams',{...team,companyId:team.companyId||undefined});}}>
   <input aria-label={t('wf.teamName')} placeholder={t('wf.teamName')} required value={team.name} onChange={e=>setTeam({...team,name:e.target.value})}/>
   <select aria-label={t('wf.reportsTo')} value={team.parent} onChange={e=>setTeam({...team,parent:e.target.value})}>{parents.filter(p=>p.type!=='TEAM').map(p=><option key={p.id} value={p.id}>{label(p)}</option>)}</select>
   {nodes.get(team.parent)?.type==='DIRECTOR'?<select aria-label={t('wf.company')} required value={team.companyId} onChange={e=>setTeam({...team,companyId:e.target.value})}><option value=""/>{companies.map(x=><option key={x} value={x}>{coName(x)}</option>)}</select>:null}
   <button disabled={act.busy}>{t('wf.addTeam')}</button></form>:null}
  {editable&&c.status==='WORKFORCE_PLANNING'?<div><ConfirmButton label={t('wf.complete')} confirm={t('wf.completeConfirm',{name:ch.director.name})} disabled={act.busy} onConfirm={()=>post('complete',{})}/></div>:null}
  {ch.completedAt&&ch.canReopen?<div className="inline-form"><input aria-label={t('wf.reopenReason')} placeholder={t('wf.reopenReason')} value={reason} onChange={e=>setReason(e.target.value)}/><button disabled={act.busy||!reason.trim()} onClick={()=>post('reopen',{comment:reason})}>{t('wf.reopen')}</button></div>:null}
 </div></section>;
}
export default function WorkforceTab({api,data,session,onChange}){
 const {t}=useT(),act=useAction(),[wf,setWf]=useState(null),c=data.cycle;
 const load=()=>act.run(async()=>setWf(await api(`cycles/${c.id}/workforce`)));
 useEffect(()=>{load();},[c.id,c.version]);
 if(!wf)return act.error?<Notice error={act.error}/>:<div className="notice" role="status">{t('common.loading')}</div>;
 const cells=data.cells,code=id=>cells.find(x=>x.companyId===id)?.company;
 const all=wf.channels.map(ch=>({...ch,members:ch.members.map(m=>({...m,companyCode:code(m.companyId)}))}));
 return <div className="stack">{all.map(ch=>{
  const withReopen={...ch,canReopen:session.role==='Director'&&['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)};
  return <Channel key={ch.director.id} api={api} c={c} ch={withReopen} all={all} isAdmin={session.role==='Admin'} candidates={wf.candidates||[]} onChange={()=>{load();onChange();}}/>;})}</div>;
}
