'use client';
// UX redesign slice 3 (D-86): My Team — the director's workforce planning as one list of people grouped by manager
// and team, a checklist from the server's workforce gate (green item by item; click a red item to see who causes
// it), plain actions that open a small side panel, and "My team is ready" (the gate). Effective months and strength
// come from the server. The Admin keeps the detailed page under "Advanced"; the server enforces every rule.
import {DateInput} from '../ux.js';
import {useEffect,useRef,useState} from 'react';
import {CheckCircle2,XCircle,UserPlus,Users,ArrowRightLeft,Crown,Pencil,Trash2,X,AlertTriangle,MoreHorizontal} from 'lucide-react';
import {useT} from '../i18n.js';
import {effectiveMonths} from '../../lib/engine/forecast.mjs';
import {dmyFromIso} from '../../lib/format.mjs';
import {Notice,useAction} from './common.js';
import '../flow.css';

const GRADES_EXISTING=['Junior','Mid','Senior','Lead'],GRADES_HIRE=['Junior','Mid','Senior'];
const CITIES=['Tripoli','Benghazi','Misrata','Zawiya','Sabha','Zliten','Khoms','Gharyan','Sirte','Tobruk','Bayda','Derna','Ajdabiya','Zuwara','Sabratha'];   // pick list; any other city may be typed
const CHECKS=['placed','hires','leaders','once'];

function Panel({title,onClose,children}){
 const {t}=useT();
 return <div className="side-panel-wrap" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <aside className="side-panel" role="dialog" aria-modal="true" aria-label={title} onKeyDown={e=>{if(e.key==='Escape')onClose();}}>
   <div className="sp-head"><h2>{title}</h2><button type="button" className="ghost icon" aria-label={t('common.cancel')} onClick={onClose}><X size={18}/></button></div>
   <div className="sp-body">{children}</div>
  </aside></div>;
}
function Field({id,label,children,hint}){return <div className="field"><label htmlFor={id}>{label}</label>{children}{hint?<small className="sub">{hint}</small>:null}</div>;}

// The form inside the side panel: only the fields this action needs.
function ActionForm({kind,m,ch,c,busy,onSubmit,onClose,companies,coName,label}){
 const {t,num}=useT();
 const groups=ch.structure.filter(n=>['DIRECTOR','MANAGER','TEAM'].includes(n.type));
 const [f,setF]=useState(()=>kind==='moveTeam'?{parent:m.team.parent||''}:kind==='hire'||kind==='request'?{title:'',parent:'',grade:'Junior',joiningDate:'',companyId:'',city:'',country:'Libya',override:false,probationEnd:'',notes:''}
  :kind==='team'?{name:'',parent:ch.director.id,companyId:''}
  :kind==='move'?{parent:m.parent||'',companyId:m.companyId||''}
  :kind==='edit'?{grade:m.grade||'',start:m.kind==='PLANNED'?m.expectedJoining||'':m.employmentStart||'',city:m.city||'',country:m.country||'Libya',override:!!m.probationOverride,probationEnd:m.probationOverride?m.probationEnd||'':'',notes:m.notes||''}
  :kind==='remove'?{reason:''}:{});
 const set=(k,v)=>setF(x=>({...x,[k]:v}));
 const needsCompany=id=>groups.find(n=>n.id===id)?.type==='DIRECTOR';
 const company=<Field id="sp-co" label={t('wf.company')}><select id="sp-co" required value={f.companyId} onChange={e=>set('companyId',e.target.value)}><option value=""/>{companies.map(x=><option key={x} value={x}>{coName(x)}</option>)}</select></Field>;
 const parent=(types,hint)=><Field id="sp-parent" label={t('wf.reportsTo')} hint={hint}><select id="sp-parent" required value={f.parent} onChange={e=>set('parent',e.target.value)}><option value=""/>{groups.filter(n=>types.includes(n.type)).map(n=><option key={n.id} value={n.id}>{label(n)}</option>)}</select></Field>;
 const team=m&&groups.find(n=>n.id===m.parent);
 // VOLUME_PLAN Part 5 (D-125): the team pick list grouped by Senior Manager (company and segment come from the team);
 // the end of probation and the months with a target are previewed with the engine (the server recomputes)
 const teamPick=<Field id="sp-team" label={t('team.hire.team')}><select id="sp-team" required value={f.parent} onChange={e=>set('parent',e.target.value)}><option value=""/>
  {groups.filter(n=>n.type==='MANAGER'||n.type==='DIRECTOR').map(sm=>{const ts=groups.filter(x=>x.type==='TEAM'&&x.parent===sm.id);return ts.length?<optgroup key={sm.id} label={sm.type==='DIRECTOR'?t('team.group.directShort'):(sm.ownerName||sm.name)}>{ts.map(x=><option key={x.id} value={x.id}>{x.name}{x.companyId?' · '+coName(x.companyId):''}</option>)}</optgroup>:null;})}
  {c.config?.structure==='REPORTS_TO'&&groups.some(n=>n.type==='MANAGER')?<optgroup label={t('team.hire.reportsToManager')}>{groups.filter(n=>n.type==='MANAGER').map(x=><option key={x.id} value={x.id}>{x.ownerName||x.name}{x.companyId?' · '+coName(x.companyId):''}</option>)}</optgroup>:null}</select></Field>;   // D-155: Reports-to plans: also under a manager
 const calc=start=>{try{return start?effectiveMonths(start,c.config.probationMonths,c.config.effectiveMonthsPolicy,c.planningYear,c.period,f.override&&f.probationEnd?f.probationEnd:null):null;}catch{return null;}};
 const placeFields=<>
  <Field id="sp-city" label={t('team.hire.city')}><input id="sp-city" required list="sp-cities" value={f.city} onChange={e=>set('city',e.target.value)}/><datalist id="sp-cities">{CITIES.map(x=><option key={x} value={x}/>)}</datalist></Field>
  <Field id="sp-country" label={t('team.hire.country')}><input id="sp-country" required value={f.country} onChange={e=>set('country',e.target.value)}/></Field></>;
 const probationFields=start=>{const em=calc(start);return <>
  <div className="field"><span className="lbl">{t('team.hire.probationEnd')}</span>
   <p className="sub">{em?t(f.override&&f.probationEnd?'team.hire.probationSet':'team.hire.probationCalc',{date:dmyFromIso(em.probationEnd),p:c.config.probationMonths}):t('common.na')} · {em?t('team.months',{m:em.months}):''}</p>
   <label className="check"><input type="checkbox" checked={!!f.override} onChange={e=>set('override',e.target.checked)}/> {t('team.hire.override')}</label>
   {f.override?<DateInput id="sp-prob" label={t('team.hire.probationEnd')} value={f.probationEnd} onChange={v=>set('probationEnd',v??'')}/>:null}</div></>;};
 // VOLUME_PLAN Part 3: a team goes under the Director or a Senior Manager of the same company (the server checks it too)
 if(kind==='moveTeam')return <form className="stack" onSubmit={e=>{e.preventDefault();onSubmit(f);}}>
  <p>{t('team.moveTeam.lead',{name:m.team.name})}</p>
  <Field id="sp-parent" label={t('wf.reportsTo')}><select id="sp-parent" required value={f.parent} onChange={e=>set('parent',e.target.value)}><option value=""/>
   {groups.filter(n=>n.type==='DIRECTOR'||(n.type==='MANAGER'&&(!n.companyId||n.companyId===m.team.companyId))).map(n=><option key={n.id} value={n.id}>{label(n)}</option>)}</select></Field>
  <div className="actions"><button className="primary" disabled={busy||!f.parent||f.parent===m.team.parent}>{t('team.do.move')}</button><button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button></div></form>;
 return <form className="stack" onSubmit={e=>{e.preventDefault();onSubmit(f);}}>
  {kind==='request'?<p className="sub">{t('team.request.lead')}</p>:null}
  {kind==='hire'||kind==='request'?<>
   <Field id="sp-title" label={t('wf.title')}><input id="sp-title" required value={f.title} onChange={e=>set('title',e.target.value)} placeholder={t('team.hire.titleHint')}/></Field>
   {teamPick}{placeFields}
   <Field id="sp-join" label={t('team.hire.start')}><DateInput id="sp-join" required value={f.joiningDate} onChange={v=>set('joiningDate',(v??''))}/></Field>
   {probationFields(f.joiningDate)}
   <Field id="sp-grade" label={t('wf.grade')}><select id="sp-grade" value={f.grade} onChange={e=>set('grade',e.target.value)}>{GRADES_HIRE.map(g=><option key={g} value={g}>{t('grade.'+g)}</option>)}</select></Field>
   <Field id="sp-notes" label={t('team.hire.notes')}><input id="sp-notes" value={f.notes} onChange={e=>set('notes',e.target.value)}/></Field>
  </>:kind==='team'?<>
   <Field id="sp-name" label={t('wf.teamName')}><input id="sp-name" required value={f.name} onChange={e=>set('name',e.target.value)}/></Field>
   {parent(['DIRECTOR','MANAGER'])}{needsCompany(f.parent)?company:null}
  </>:kind==='move'?<>
   <p>{t('team.move.lead',{name:m.name})}</p>
   {parent(['DIRECTOR','MANAGER','TEAM'])}{needsCompany(f.parent)?company:null}
   {m.isLeader?<div className="notice warn">{t('team.move.leaderNote')}</div>:null}
  </>:kind==='leader'?<>
   <p>{t('team.leader.confirm',{name:m.name,team:team?.name||''})}</p>
   {team?.leaderName&&team.leaderName!==m.name?<div className="notice warn">{t('team.leader.replaces',{name:team.leaderName})}</div>:null}
  </>:kind==='unleader'?<p>{t('team.unleader.confirm',{name:m.name,team:team?.name||''})}</p>
  :kind==='edit'?<>
   <div className="notice"><strong>{t('team.strength',{s:num(m.strengthScore,2)})}</strong> · {t('team.months',{m:m.effectiveMonths})}<br/><small>{t('team.strength.explain')}</small></div>
   <Field id="sp-grade" label={t('wf.grade')}><select id="sp-grade" value={f.grade} onChange={e=>set('grade',e.target.value)}><option value="">{t('common.na')}</option>{(m.kind==='PLANNED'?GRADES_HIRE:GRADES_EXISTING).map(g=><option key={g} value={g}>{t('grade.'+g)}</option>)}</select></Field>
   <Field id="sp-start" label={m.kind==='PLANNED'?t('team.hire.start'):t('wf.employmentStart')} hint={m.employmentStartInferred?t(m.employmentStartSource==='FIRST_SALE'?'wf.inferredHint':'wf.inferredHintMonth'):null}><DateInput id="sp-start" value={f.start} onChange={v=>set('start',(v??''))}/></Field>
   {m.kind==='PLANNED'?<>{placeFields}{probationFields(f.start)}<Field id="sp-notes" label={t('team.hire.notes')}><input id="sp-notes" value={f.notes} onChange={e=>set('notes',e.target.value)}/></Field></>:null}
  </>:kind==='remove'?<>
   <p>{m.kind==='PLANNED'?t('team.cancelHire.confirm',{name:m.name}):t('wf.removeConfirm',{name:m.name,year:c.planningYear})}</p>
   {m.kind==='PLANNED'?null:<Field id="sp-reason" label={t('wf.removeReason')}><input id="sp-reason" required value={f.reason} onChange={e=>set('reason',e.target.value)}/></Field>}
  </>:null}
  <div className="actions"><button className={kind==='remove'?'danger':'primary'} disabled={busy}>{t('team.do.'+kind)}</button><button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button></div>
 </form>;
}

export default function TeamTab({api,data,session,onChange,onGo,focus=null}){
 const {t,num,company,date}=useT(),act=useAction(),c=data.cycle;
 const [reqs,setReqs]=useState([]);   // D-155: my requests for a new position
 const [wf,setWf]=useState(null),[panel,setPanel]=useState(null),[filter,setFilter]=useState(null),[reason,setReason]=useState('');
 const load=()=>act.run(async()=>{const w=await api(`cycles/${c.id}/workforce`);setWf(w);if(w.channels[0]?.canRequest)setReqs(await api(`cycles/${c.id}/hire-requests`));});
 useEffect(()=>{load();},[c.id,c.version]);
 // D-90: opened from "Fix it" on Submit — scroll to the person, mark them and open their edit panel
 const focusDone=useRef(null);
 useEffect(()=>{if(!wf||!focus?.member||focusDone.current===focus.n)return;focusDone.current=focus.n;setFilter(null);
  requestAnimationFrame(()=>document.querySelector(`[data-member="${focus.member}"]`)?.scrollIntoView({block:'center'}));
  const ch=wf.channels[0],m=ch?.members.find(x=>x.id===focus.member);if(m&&ch.canEdit)setPanel({kind:'edit',m});},[wf,focus?.n]);
 if(!wf)return act.error?<Notice error={act.error}/>:<div className="notice" role="status">{t('common.loading')}</div>;
 const ch=wf.channels[0];if(!ch)return <p>{t('cycle.none')}</p>;
 const editable=ch.canEdit,nodes=new Map(ch.structure.map(n=>[n.id,n]));
 const code=id=>data.cells.find(x=>x.companyId===id)?.company,coName=id=>company(code(id)||'')||id;
 const companies=[...new Set(data.cells.filter(x=>x.channelId===ch.director.channelId).map(x=>x.companyId))];
 const label=n=>n.type==='DIRECTOR'?t('team.group.directShort'):`${t('node.'+n.type)} · ${n.name}`;
 const people=ch.members.filter(m=>m.status!=='CANCELLED').map(m=>{const p=nodes.get(m.parent);return {...m,isLeader:p?.type==='TEAM'&&!!m.employee&&p.teamLeader===m.employee};});
 for(const n of ch.structure)if(n.type==='TEAM')n.leaderName=people.find(m=>m.parent===n.id&&m.isLeader)?.name||null;
 const call=(path,body)=>api(`cycles/${c.id}/workforce/${path}`,{method:'POST',data:body});
 const done=()=>{setPanel(null);load();onChange?.();};
 const submit=f=>{const {kind,m}=panel;act.run(async()=>{
  if(kind==='moveTeam')await call(`teams/${m.team.id}/move`,{parent:f.parent,version:m.team.version});
  else if(kind==='request')await api(`cycles/${c.id}/hire-requests`,{method:'POST',data:{title:f.title,parent:f.parent,grade:f.grade,joiningDate:f.joiningDate,city:f.city,country:f.country,notes:f.notes,probationEnd:f.override&&f.probationEnd?f.probationEnd:null}});
  else if(kind==='hire')await call('hires',{title:f.title,parent:f.parent,grade:f.grade,joiningDate:f.joiningDate,city:f.city,country:f.country,notes:f.notes,probationEnd:f.override&&f.probationEnd?f.probationEnd:null});
  else if(kind==='team')await call('teams',{...f,companyId:f.companyId||undefined});
  else if(kind==='move'){if(m.isLeader&&f.parent!==m.parent)await call(`team-leader/${m.parent}`,{member:null,version:nodes.get(m.parent).version});   // the server moves no Team Leader out of their team
   await call(`members/${m.id}`,{parent:f.parent,companyId:f.companyId||undefined,channelId:ch.director.channelId,version:(m.isLeader&&f.parent!==m.parent?(await api(`cycles/${c.id}/workforce`)).channels[0].members.find(x=>x.id===m.id).version:m.version)});}
  else if(kind==='leader')await call(`team-leader/${m.parent}`,{member:m.id,version:nodes.get(m.parent).version});
  else if(kind==='unleader')await call(`team-leader/${m.parent}`,{member:null,version:nodes.get(m.parent).version});
  else if(kind==='edit'){await call(`members/${m.id}`,{grade:f.grade||undefined,employmentStart:m.kind==='EXISTING'&&f.start&&f.start!==m.employmentStart?f.start:undefined,parent:m.parent,companyId:m.companyId,channelId:ch.director.channelId,version:m.version});
   if(m.kind==='PLANNED'){const w=await api(`cycles/${c.id}/workforce`);const mm=w.channels[0].members.find(x=>x.id===m.id);
    await call(`hires/${m.id}`,{joiningDate:f.start&&f.start!==m.expectedJoining?f.start:undefined,city:f.city,country:f.country,notes:f.notes,probationEnd:f.override&&f.probationEnd?f.probationEnd:null,version:mm.version});}}
  else if(kind==='remove')await(m.kind==='PLANNED'?call(`hires/${m.id}`,{cancel:true,version:m.version}):call(`members/${m.id}/remove`,{reason:f.reason,version:m.version}));
  done();},kind==='request'?t('team.request.sent'):t('common.saved'));};
 const checklist=ch.checklist||[],bad=checklist.filter(x=>!x.ok),warnings=ch.warnings||[];
 // a red item that names no person (e.g. a team) still shows its explanation; the list then stays complete
 const fm=checklist.find(x=>x.key===filter)?.members||[],shown=filter&&fm.length?people.filter(m=>fm.includes(m.id)):people;
 // VOLUME_PLAN Part 3: the tree as it is — people not placed, the director's direct reports, then each Senior Manager
 // with his own people and his teams INSIDE his block (counts of everything under him), teams directly under the
 // director last. A team without a Manager is worked by the nearest Senior Manager (or the director): "(acting Manager)".
 const kids=id=>ch.structure.filter(x=>x.parent===id);
 const under=id=>{const ids=[id];for(let i=0;i<ids.length;i++)ids.push(...kids(ids[i]).map(k=>k.id));return ids;};
 const actingFor=n=>{let p=nodes.get(n.parent);while(p&&!p.ownerName)p=nodes.get(p.parent);return p?.ownerName||null;};
 const smName=n=>n.ownerName||n.name;
 const teamSub=n=>n.leaderName?t('team.group.leader',{name:n.leaderName}):actingFor(n)?t('team.group.acting',{name:actingFor(n)}):t('team.group.noLeader');
 const groupOf=n=>{const list=shown.filter(m=>m.placed&&m.parent===n.id);
  if(n.type==='MANAGER'){const ids=new Set(under(n.id)),teams=kids(n.id).filter(k=>k.type==='TEAM');
   return {id:n.id,node:n,title:`${t('node.MANAGER')} · ${n.name}`,sm:true,list,teams:teams.map(groupOf),
    count:t('team.sm.count',{teams:teams.length,n:people.filter(m=>m.placed&&ids.has(m.parent)).length})};}
  return {id:n.id,node:n,title:n.type==='DIRECTOR'?t('team.group.direct'):`${t('node.'+n.type)} · ${n.name}`,sub:n.type==='TEAM'?teamSub(n):null,list};};
 const top=kids(ch.director.id),visible=g=>g.list.length||(g.teams||[]).some(visible)||(!filter&&g.node&&g.node.type!=='DIRECTOR');
 const groups=[{id:'_none',title:t('team.group.unplaced'),bad:true,list:shown.filter(m=>!m.placed)},groupOf(nodes.get(ch.director.id)),
  ...top.filter(n=>n.type==='MANAGER').map(groupOf),...top.filter(n=>n.type!=='MANAGER').map(groupOf)].filter(g=>g.node||g.list.length).filter(visible)
  .map(g=>g.teams?{...g,teams:g.teams.filter(visible)}:g);
 const ready=!!ch.completedAt,open=['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status);   // D-124: per channel
 const gate=()=>act.run(async()=>{await call('complete',{});load();onChange?.();},t('team.ready.done'));
 const problems=act.details?.checklist?act.details.checklist.filter(x=>!x.ok):null;
 const why=!editable&&!ready&&session.role==='Admin'?t('wf.readOnlyStatus'):null;
 const adminOnly=session.role!=='Admin'?t('team.adminOnly',{name:wf.admin?.name||t('team.theAdmin')}):null;   // D-154: teams and people are the Admin's
 const open_=(kind,m=null)=>{act.setError('');setPanel({kind,m});};
 // one group: its people, and for a Senior Manager his teams inside it (collapsible)
 function Group({g}){return <details open className={'team-group'+(g.bad?' bad':'')+(g.sm?' tg-sm':'')+(g.node?.type==='TEAM'?' tg-team':'')}>
   <summary><span className="tg-title">{g.title}</span>{g.sub?<small className="sub"> · {g.sub}</small>:null}<span className="tg-count">{g.count||t('team.members',{n:g.list.length})}</span>
   {editable&&g.node?.type==='TEAM'?<button type="button" className="ghost small tg-move" onClick={e=>{e.preventDefault();open_('moveTeam',{team:g.node});}}><ArrowRightLeft size={14} aria-hidden="true"/> {t('team.act.moveTeam')}</button>:null}</summary>
   {g.list.length?<ul className="team-people">{g.list.map(m=><li key={m.id} data-member={m.id} className={focus?.member===m.id?'tp-focus':undefined}>
    <span className="tp-name"><strong>{m.name}</strong>{m.kind==='PLANNED'?<span className="badge b-hire">{t('team.badge.hire')}</span>:null}{m.isLeader?<span className="badge b-leader"><Crown size={12} aria-hidden="true"/> {t('team.badge.leader')}</span>:null}
     {m.kind==='PLANNED'?<small className="sub tp-hire">{[nodes.get(m.parent)?.type==='TEAM'?nodes.get(m.parent).name:null,m.city,m.startDate?t('team.row.start',{date:dmyFromIso(m.startDate)}):null,m.probationEnd?t('team.row.probation',{date:dmyFromIso(m.probationEnd)}):null].filter(Boolean).join(' · ')}</small>:null}</span>
    <span className="tp-col">{m.grade?t('grade.'+m.grade):<span className="na">{t('team.noGrade')}</span>}</span>
    <span className="tp-col">{coName(m.companyId)}</span>
    <span className="tp-col tp-months" title={m.kind==='PLANNED'?t('team.joins',{date:date(m.expectedJoining)}):undefined}>{t('team.months',{m:m.effectiveMonths})}</span>
    {editable?<details className="row-menu"><summary aria-label={t('team.more',{name:m.name})}><MoreHorizontal size={18} aria-hidden="true"/></summary>
     <div className="rm-list" role="menu">
      <button type="button" role="menuitem" onClick={e=>{e.currentTarget.closest('details').open=false;open_('move',m);}}><ArrowRightLeft size={14} aria-hidden="true"/> {t('team.act.move')}</button>
      {m.kind==='EXISTING'&&nodes.get(m.parent)?.type==='TEAM'?<button type="button" role="menuitem" onClick={e=>{e.currentTarget.closest('details').open=false;open_(m.isLeader?'unleader':'leader',m);}}><Crown size={14} aria-hidden="true"/> {t(m.isLeader?'team.act.unleader':'team.act.leader')}</button>:null}
      <button type="button" role="menuitem" onClick={e=>{e.currentTarget.closest('details').open=false;open_('edit',m);}}><Pencil size={14} aria-hidden="true"/> {t('wf.edit')}</button>
      <button type="button" role="menuitem" className="danger" onClick={e=>{e.currentTarget.closest('details').open=false;open_('remove',m);}}><Trash2 size={14} aria-hidden="true"/> {t(m.kind==='PLANNED'?'wf.cancelHire':'wf.remove')}</button>
     </div></details>:null}
   </li>)}</ul>:(g.teams?.length?null:<p className="sub">{t('team.group.empty')}</p>)}
   {g.teams?.length?<div className="tg-teams">{g.teams.map(x=><Group key={x.id+(filter||'')} g={x}/>)}</div>:null}
  </details>;}
 return <div className="team stack">
  <Notice error={problems?null:act.error} message={act.message}/>
  {ready?<div className="notice success team-ready" role="status"><CheckCircle2 size={18} aria-hidden="true"/> <span>{t('team.ready.is',{date:date(ch.completedAt)})}</span>
   {['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)||open?<button type="button" className="primary small" onClick={()=>onGo?.('split')} disabled={!['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)} title={open?t('lock.splitOpens'):undefined}>{t('home.act.split')}</button>:null}</div>
   :why?<div className="notice">{why}</div>:null}
  {adminOnly?<div className="notice team-admin-only" role="note">{adminOnly}</div>:null}
  <section className="home-card team-checklist" aria-labelledby="team-check">
   <div className="tc-head"><h2 id="team-check">{t('team.check.title')}</h2>
    {ch.canGate&&open&&!ready?<div className="tc-go">{bad.length?<span className="tc-why"><AlertTriangle size={16} aria-hidden="true"/> {t('team.ready.fixFirst',{n:bad.length})}</span>:null}
     <button type="button" className="primary" disabled={act.busy||bad.length>0} onClick={gate}>{t('team.ready.button')}</button></div>:null}</div>
   <ul className="tc-list">{CHECKS.map(k=>{const x=checklist.find(y=>y.key===k)||{ok:true,members:[]};const Icon=x.ok?CheckCircle2:XCircle;
    return <li key={k} className={x.ok?'ok':'bad'}>{x.ok?<span className="tc-item"><Icon size={18} aria-hidden="true"/> {t('team.check.'+k)}</span>
     :<button type="button" className={'tc-item link'+(filter===k?' on':'')} aria-pressed={filter===k} onClick={()=>setFilter(filter===k?null:k)}><Icon size={18} aria-hidden="true"/> {t('team.check.'+k)} <small>· {t('team.check.count',{n:x.items.length})}</small></button>}
     {!x.ok&&filter===k&&x.items?.length?<ul className="tc-msgs">{x.items.map((p,i)=><li key={i}>{t('team.prob.'+p.code,{name:p.name})}</li>)}</ul>:null}</li>;})}</ul>
   {problems?.length?<div className="notice error" role="alert">{t('team.ready.failed')}</div>:null}
   {warnings.length?<details className="tc-warn"><summary>{t('team.check.warnings',{n:warnings.length})}</summary><ul>{warnings.map((w,i)=><li key={i}>{t('team.warn.'+w.code,{name:w.name})}</li>)}</ul></details>:null}
  </section>
  <div className="team-bar">
   {filter?<button type="button" className="ghost small" onClick={()=>setFilter(null)}>{t('team.filter.clear')}</button>:<span className="sub">{t('team.count',{n:people.length,h:people.filter(m=>m.kind==='PLANNED').length})}</span>}
   {editable?<div className="actions"><button type="button" className="primary" onClick={()=>open_('hire')}><UserPlus size={16} aria-hidden="true"/> {t('team.act.hire')}</button>
    <button type="button" className="ghost" onClick={()=>open_('team')}><Users size={16} aria-hidden="true"/> {t('team.act.team')}</button></div>
    :ch.canRequest?<div className="actions"><button type="button" className="ghost" onClick={()=>open_('request')}><UserPlus size={16} aria-hidden="true"/> {t('team.act.request')}</button></div>:null}
  </div>
  {reqs.length?<details className="team-requests" open={reqs.some(r=>r.status==='PENDING')}><summary>{t('team.request.mine',{n:reqs.length})}</summary>
   <ul>{reqs.map(r=><li key={r.id}><strong><bdi>{r.details.title}</bdi></strong> · <bdi>{r.parent.name}</bdi> · {date(r.requestedAt)} · <span className={'badge b-req-'+r.status.toLowerCase()}>{t('team.request.status.'+r.status)}</span>{r.comment?<small className="sub"> · <bdi>{r.comment}</bdi></small>:null}</li>)}</ul></details>:null}
  {groups.map(g=><Group key={g.id+(filter||'')} g={g}/>)}
  {ready&&session.role==='Director'&&['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)?<details className="team-more"><summary>{t('team.reopen.title')}</summary>
   <form className="inline-form" onSubmit={e=>{e.preventDefault();act.run(async()=>{await call('reopen',{comment:reason});setReason('');load();onChange?.();},t('common.saved'));}}>
    <input aria-label={t('wf.reopenReason')} placeholder={t('wf.reopenReason')} value={reason} onChange={e=>setReason(e.target.value)}/><button disabled={act.busy||!reason.trim()}>{t('wf.reopen')}</button></form></details>:null}
  {panel?<Panel title={t('team.panel.'+panel.kind)} onClose={()=>setPanel(null)}><Notice error={act.error}/>
   <ActionForm kind={panel.kind} m={panel.m} ch={ch} c={c} busy={act.busy} onSubmit={submit} onClose={()=>setPanel(null)} companies={companies} coName={coName} label={label}/></Panel>:null}
 </div>;
}
