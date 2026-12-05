'use client';
// ADMIN_ONLY_STRUCTURE Part 2 (D-156): Admin › People & Teams — the only place teams and people are created or changed
// (the server refuses everyone else, D-154). Tabs: Teams (add, edit, close; delete only without history; "Created by
// a Director" filter, Part 1.5), People (search, add, edit, set Left; Reports to searchable), the tree (Director →
// leader → people; click a person to edit), Requests (a manager's request for a new position: Approve / Reject with a
// comment, D-155) and Logins (the accounts page). The server runs the same checks as the structure upload; a change
// that touches an open plan asks first and names the plans.
import {useEffect,useMemo,useState} from 'react';
import {X,Plus,Pencil} from 'lucide-react';
import {useT} from './i18n.js';
import {useConfirm} from './ux.js';
import {Notice,useAction} from './cycle/common.js';
import AccountsPanel from './accounts-panel.js';
import './flow.css';

const COMPANIES=['Majaal','Tika'],PERSON_COMPANIES=['Majaal','Tika','Group'],SEGMENTS=['B2B','B2C'];
const coLabel={MAJAAL:'Majaal',TIKA:'Tika',GROUP:'Group'};
function Side({title,onClose,children}){
 const {t}=useT();
 return <div className="side-panel-wrap" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <aside className="side-panel" role="dialog" aria-modal="true" aria-label={title} onKeyDown={e=>{if(e.key==='Escape')onClose();}}>
   <div className="sp-head"><h2>{title}</h2><button type="button" className="ghost icon" aria-label={t('common.cancel')} onClick={onClose}><X size={18}/></button></div>
   <div className="sp-body">{children}</div></aside></div>;
}
function F({id,label,children,hint}){return <div className="field"><label htmlFor={id}>{label}</label>{children}{hint?<small className="sub">{hint}</small>:null}</div>;}
const personText=(p)=>p?`${p.name} (${p.key})`:'';
const keyOf=v=>{const m=String(v||'').match(/\((\d+)\)\s*$/)||String(v||'').match(/^\s*(\d+)\s*$/);return m?Number(m[1]):null;};

export default function PeopleTeamsPage({api,self}){
 const {t,company,date}=useT(),act=useAction(),[confirmUi,confirm]=useConfirm();
 const [d,setD]=useState(null),[tab,setTab]=useState('teams'),[q,setQ]=useState(''),[form,setForm]=useState(null),[onlyDir,setOnlyDir]=useState(false),[peopleView,setPeopleView]=useState('list');
 const load=async()=>setD(await api('people-teams'));
 useEffect(()=>{act.run(load);},[api]);
 const by=useMemo(()=>new Map((d?.people||[]).map(p=>[p.key,p])),[d]);
 const active=(d?.people||[]).filter(p=>p.status==='Active');
 const pending=(d?.requests||[]).filter(r=>r.status==='PENDING').length;
 const problemText=p=>t('pt.problem.'+p.code,{key:p.key??'',name:p.name??'',to:p.reportsTo??p.leader??p.team??''});
 // save with the open-plan confirmation (409 CONFIRM_STRUCTURE names the plans)
 const save=async(path,data,okText)=>{act.setError('');act.setMessage('');
  const send=c=>api('people-teams/'+path,{method:'POST',data:{...data,confirm:c}});
  try{const r=await send(false);done(r,okText);}catch(e){
   if(e.details?.code==='CONFIRM_STRUCTURE'){
    const x=e.details,plans=x.plans.map(p=>p.name).join(t('sv.and'));
    const msg=x.from||x.to?t('pt.confirm.move',{name:x.person?.name||'',from:x.from?.name||t('pt.nobody'),to:x.to?.name||t('pt.nobody'),n:x.plans.length,plans}):t('pt.confirm.change',{n:x.plans.length,plans});
    if(!await confirm({title:t('pt.confirm.title'),message:msg+' '+t('pt.confirm.rule'),confirmLabel:t('pt.confirm.ok')}))return;
    try{done(await send(true),okText);}catch(e2){act.setError(e2.message+problems(e2));}return;}
   act.setError(e.message+problems(e));}};
 const problems=e=>e.details?.problems?.length?' — '+e.details.problems.map(problemText).join(' · '):'';
 const done=(r,okText)=>{setForm(null);act.setMessage(okText+(r?.plans?.rebuilt?.length?' '+t('pt.plansFollowed',{plans:r.plans.rebuilt.join(t('sv.and'))}):''));act.run(load);};
 const decide=(r,approve,comment='')=>act.run(async()=>{
  await api(`hire-requests/${r.id}/decide`,{method:'POST',data:{approve,comment,version:r.version}});setForm(null);await load();},approve?t('pt.req.approved'):t('pt.req.rejected'));
 if(!d)return act.error?<Notice error={act.error}/>:<p className="sub">{t('common.loading')}</p>;

 const teamRows=d.teams.filter(x=>!q||x.name.toLowerCase().includes(q.toLowerCase())||x.key.toLowerCase().includes(q.toLowerCase()));
 const peopleRows=d.people.filter(x=>!q||x.name.toLowerCase().includes(q.toLowerCase())||String(x.key)===q.trim());
 const tops=active.filter(p=>!p.reportsTo||!by.has(p.reportsTo));
 const kids=k=>active.filter(p=>p.reportsTo===k);
 const Tree=({p})=>{const ks=kids(p.key);return <li><button type="button" className={'link ps-node'+(ks.length?' ps-lead':'')} onClick={()=>setForm({kind:'person',p})}><bdi>{p.name}</bdi></button>
  <small className="sub"> {p.title||''}{p.company?` · ${company(p.company)||coLabel[p.company]}`:''} {p.segment||''}{p.team?` · ${d.teams.find(x=>x.key===p.team)?.name||p.team}`:''}{ks.length?' · '+t('ps.reports',{n:ks.length}):''}</small>
  {ks.length?<ul>{ks.map(c=><Tree key={c.key} p={c}/>)}</ul>:null}</li>;};

 return <section className="panel people-teams"><div className="panel-head"><h2>{t('pt.title')}</h2></div><div className="panel-body stack">
  <Notice error={act.error} message={act.message}/>{confirmUi}
  <p className="sub">{t('pt.note')}</p>
  {d.openPlans.length?<div className="notice" role="note">{t('pt.openPlans',{plans:d.openPlans.map(p=>p.name+(p.follows?' ('+t('pt.follows')+')':'')).join(', ')})}</div>:null}
  <div className="tabs" role="tablist">{[['teams','pt.tab.teams'],['people','pt.tab.people'],['requests','pt.tab.requests'],['logins','pt.tab.logins']].map(([k,l])=>
   <button key={k} role="tab" aria-selected={tab===k} className={tab===k?'active':''} onClick={()=>{setTab(k);setQ('');}}>{t(l)}{k==='requests'&&pending?<span className="badge">{pending}</span>:null}</button>)}</div>
  {tab==='logins'?<AccountsPanel api={api} self={self}/>:null}
  {tab==='teams'?<>
   <div className="actions"><button type="button" className="primary" onClick={()=>setForm({kind:'team'})}><Plus size={16} aria-hidden="true"/> {t('pt.team.add')}</button>
    <input type="search" className="search" aria-label={t('pt.find')} placeholder={t('pt.find')} value={q} onChange={e=>setQ(e.target.value)}/>
    <label className="check"><input type="checkbox" checked={onlyDir} onChange={e=>setOnlyDir(e.target.checked)}/> {t('pt.team.byDirector')} ({d.byDirector.length})</label></div>
   {onlyDir?(d.byDirector.length?<table className="mini"><thead><tr><th scope="col">{t('pt.col.team')}</th><th scope="col">{t('pt.col.plan')}</th><th scope="col">{t('pt.col.by')}</th><th scope="col">{t('pt.col.date')}</th><th scope="col">{t('pt.col.status')}</th></tr></thead>
     <tbody>{d.byDirector.map(x=><tr key={x.node}><td><bdi>{x.name}</bdi></td><td><bdi>{x.plan.name}</bdi></td><td><bdi>{x.by}</bdi></td><td>{date(x.at)}</td><td>{x.active?t('pt.status.Active'):t('pt.status.Closed')}</td></tr>)}</tbody></table>
    :<p className="sub">{t('pt.team.byDirectorNone')}</p>)
   :<table className="mini pt-table"><thead><tr><th scope="col">{t('pt.col.key')}</th><th scope="col">{t('pt.col.name')}</th><th scope="col">{t('pt.col.company')}</th><th scope="col">{t('pt.col.city')}</th><th scope="col">{t('pt.col.leader')}</th><th scope="col">{t('pt.col.people')}</th><th scope="col">{t('pt.col.status')}</th><th scope="col"/></tr></thead>
    <tbody>{teamRows.map(x=><tr key={x.key} className={x.status==='Closed'?'muted':undefined}><td><code>{x.key}</code></td><td><bdi>{x.name}</bdi></td><td>{company(x.company)||x.company} {x.segment}</td><td><bdi>{x.city||''}</bdi></td>
     <td><bdi>{x.leader?by.get(x.leader)?.name||x.leader:''}</bdi></td><td>{x.people}</td><td>{t('pt.status.'+x.status)}{x.validFrom?<small className="sub"> · {x.validFrom}</small>:null}</td>
     <td><button type="button" className="ghost small" onClick={()=>setForm({kind:'team',x})} aria-label={t('pt.edit',{name:x.name})}><Pencil size={14} aria-hidden="true"/> {t('wf.edit')}</button></td></tr>)}</tbody></table>}
  </>:null}
  {tab==='people'?<>
   <div className="actions"><button type="button" className="primary" onClick={()=>setForm({kind:'person'})}><Plus size={16} aria-hidden="true"/> {t('pt.person.add')}</button>
    <div className="seg" role="tablist">{['list','tree'].map(k=><button key={k} type="button" role="tab" aria-selected={peopleView===k} className={peopleView===k?'active':''} onClick={()=>setPeopleView(k)}>{t('pt.view.'+k)}</button>)}</div>
    {peopleView==='list'?<input type="search" className="search" aria-label={t('pt.find')} placeholder={t('pt.find')} value={q} onChange={e=>setQ(e.target.value)}/>:null}</div>
   {d.problems.filter(p=>p.level==='error').length?<details className="notice warn"><summary>{t('pt.problems',{n:d.problems.filter(p=>p.level==='error').length})}</summary><ul>{d.problems.filter(p=>p.level==='error').map((p,i)=><li key={i}>{problemText(p)}</li>)}</ul></details>:null}
   {peopleView==='tree'?<ul className="ps-tree pt-tree">{tops.map(p=><Tree key={p.key} p={p}/>)}</ul>
   :<table className="mini pt-table"><thead><tr><th scope="col">{t('pt.col.key')}</th><th scope="col">{t('pt.col.name')}</th><th scope="col">{t('pt.col.company')}</th><th scope="col">{t('pt.col.team')}</th><th scope="col">{t('pt.col.reportsTo')}</th><th scope="col">{t('pt.col.title')}</th><th scope="col">{t('pt.col.seller')}</th><th scope="col">{t('pt.col.status')}</th><th scope="col"/></tr></thead>
    <tbody>{peopleRows.map(x=><tr key={x.key} className={x.status!=='Active'?'muted':undefined}><td>{x.key}</td><td><bdi>{x.name}</bdi></td><td>{x.company?company(x.company)||coLabel[x.company]:''} {x.segment||''}</td><td><bdi>{x.team?d.teams.find(y=>y.key===x.team)?.name||x.team:''}</bdi></td>
     <td><bdi>{x.reportsTo?by.get(x.reportsTo)?.name||x.reportsTo:''}</bdi></td><td><bdi>{x.title||''}</bdi></td><td>{x.seller?t('pt.yes'):t('pt.no')}</td><td>{t('pt.pstatus.'+x.status)}{x.leftMonth?<small className="sub"> · {x.leftMonth}</small>:null}</td>
     <td><button type="button" className="ghost small" onClick={()=>setForm({kind:'person',p:x})} aria-label={t('pt.edit',{name:x.name})}><Pencil size={14} aria-hidden="true"/> {t('wf.edit')}</button></td></tr>)}</tbody></table>}
  </>:null}
  {tab==='requests'?(d.requests.length?<table className="mini"><thead><tr><th scope="col">{t('pt.req.position')}</th><th scope="col">{t('pt.col.plan')}</th><th scope="col">{t('pt.req.under')}</th><th scope="col">{t('pt.req.by')}</th><th scope="col">{t('pt.col.date')}</th><th scope="col">{t('pt.col.status')}</th><th scope="col"/></tr></thead>
   <tbody>{d.requests.map(r=><tr key={r.id}><td><strong><bdi>{r.details.title}</bdi></strong><small className="sub"> · <bdi>{r.details.city}</bdi> · {r.details.joiningDate}</small></td><td><bdi>{r.plan.name}</bdi></td><td><bdi>{r.parent.name}</bdi></td><td><bdi>{r.requestedBy}</bdi></td><td>{date(r.requestedAt)}</td>
    <td>{t('team.request.status.'+r.status)}{r.comment?<small className="sub"> · <bdi>{r.comment}</bdi></small>:null}</td>
    <td>{r.status==='PENDING'?<div className="actions"><button type="button" className="primary small" disabled={act.busy} onClick={()=>decide(r,true)}>{t('pt.req.approve')}</button><button type="button" className="ghost small" disabled={act.busy} onClick={()=>setForm({kind:'reject',r,comment:''})}>{t('pt.req.reject')}</button></div>:null}</td></tr>)}</tbody></table>
   :<p className="sub">{t('pt.req.none')}</p>):null}
  <datalist id="pt-people">{active.map(p=><option key={p.key} value={personText(p)}/>)}</datalist>
  {form?.kind==='team'?<Side title={form.x?t('pt.team.edit',{name:form.x.name}):t('pt.team.add')} onClose={()=>setForm(null)}><TeamForm x={form.x} by={by} busy={act.busy} onClose={()=>setForm(null)}
    onSave={f=>save(form.x?'teams/'+encodeURIComponent(form.x.key):'teams',f,t('common.saved'))} onDelete={form.x&&!form.x.history?()=>act.run(async()=>{await api(`people-teams/teams/${encodeURIComponent(form.x.key)}/delete`,{method:'POST',data:{}});setForm(null);await load();},t('pt.team.deleted')):null}/></Side>:null}
  {form?.kind==='reject'?<Side title={t('pt.req.rejectTitle',{title:form.r.details.title})} onClose={()=>setForm(null)}><form className="stack" onSubmit={e=>{e.preventDefault();decide(form.r,false,form.comment);}}>
    <F id="pt-rwhy" label={t('pt.req.rejectWhy')}><textarea id="pt-rwhy" required value={form.comment} onChange={e=>setForm({...form,comment:e.target.value})}/></F>
    <div className="actions"><button className="danger" disabled={act.busy||!form.comment.trim()}>{t('pt.req.reject')}</button><button type="button" className="ghost" onClick={()=>setForm(null)}>{t('common.cancel')}</button></div></form></Side>:null}
  {form?.kind==='person'?<Side title={form.p?t('pt.person.edit',{name:form.p.name}):t('pt.person.add')} onClose={()=>setForm(null)}><PersonForm p={form.p} by={by} teams={d.teams} busy={act.busy} onClose={()=>setForm(null)}
    onSave={f=>save(form.p?'people/'+form.p.key:'people',f,t('common.saved'))}/></Side>:null}
 </div></section>;
}

function TeamForm({x,by,busy,onSave,onClose,onDelete}){
 const {t}=useT();
 const [f,setF]=useState(()=>({key:x?.key||'',name:x?.name||'',company:x?coLabel[x.company]||'Majaal':'Majaal',segment:x?.segment||'B2B',city:x?.city||'',leader:x?.leader?personText(by.get(x.leader)||{name:'',key:x.leader}):'',status:x?.status||'Active',validFrom:x?.validFrom||''}));
 const set=(k,v)=>setF(o=>({...o,[k]:v}));
 return <form className="stack" onSubmit={e=>{e.preventDefault();onSave({...f,leader:keyOf(f.leader),version:x?.version});}}>
  <F id="pt-tkey" label={t('pt.col.key')} hint={t('pt.team.keyHint')}><input id="pt-tkey" required disabled={!!x} value={f.key} onChange={e=>set('key',e.target.value.toUpperCase())}/></F>
  <F id="pt-tname" label={t('pt.col.name')}><input id="pt-tname" required value={f.name} onChange={e=>set('name',e.target.value)}/></F>
  <F id="pt-tco" label={t('pt.col.company')}><select id="pt-tco" value={f.company} onChange={e=>set('company',e.target.value)}>{COMPANIES.map(c=><option key={c} value={c}>{c}</option>)}</select></F>
  <F id="pt-tseg" label={t('pt.col.segment')}><select id="pt-tseg" value={f.segment} onChange={e=>set('segment',e.target.value)}>{SEGMENTS.map(c=><option key={c}>{c}</option>)}</select></F>
  <F id="pt-tcity" label={t('pt.col.city')}><input id="pt-tcity" value={f.city} onChange={e=>set('city',e.target.value)}/></F>
  <F id="pt-tlead" label={t('pt.col.leader')} hint={t('pt.searchHint')}><input id="pt-tlead" list="pt-people" value={f.leader} onChange={e=>set('leader',e.target.value)}/></F>
  <F id="pt-tstat" label={t('pt.col.status')} hint={t('pt.team.closeHint')}><select id="pt-tstat" value={f.status} onChange={e=>set('status',e.target.value)}>{['Active','Closed'].map(s=><option key={s} value={s}>{t('pt.status.'+s)}</option>)}</select></F>
  <F id="pt-tfrom" label={t('pt.col.validFrom')} hint="YYYY-MM"><input id="pt-tfrom" pattern="\d{4}-\d{2}" value={f.validFrom} onChange={e=>set('validFrom',e.target.value)}/></F>
  <div className="actions"><button className="primary" disabled={busy}>{t('common.save')}</button><button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button>
   {onDelete?<button type="button" className="danger" disabled={busy} onClick={onDelete}>{t('pt.team.delete')}</button>:null}</div>
 </form>;
}
function PersonForm({p,by,teams,busy,onSave,onClose}){
 const {t}=useT();
 const [f,setF]=useState(()=>({key:p?.key??'',name:p?.name||'',email:p?.email||'',company:p?.company?coLabel[p.company]:'Majaal',segment:p?.segment||'B2B',team:p?.team||'',reportsTo:p?.reportsTo?personText(by.get(p.reportsTo)||{name:'',key:p.reportsTo}):'',
  title:p?.title||'',seller:p?p.seller:true,status:p?.status||'Active',joining:p?.joining||'',leftMonth:p?.leftMonth||'',odoo:p?.odoo||''}));
 const set=(k,v)=>setF(o=>({...o,[k]:v}));
 return <form className="stack" onSubmit={e=>{e.preventDefault();onSave({...f,key:p?undefined:Number(f.key),reportsTo:keyOf(f.reportsTo),team:f.team||null,version:p?.version});}}>
  <F id="pt-pkey" label={t('pt.col.key')}><input id="pt-pkey" required disabled={!!p} inputMode="numeric" value={f.key} onChange={e=>set('key',e.target.value.replace(/\D/g,''))}/></F>
  <F id="pt-pname" label={t('pt.col.name')}><input id="pt-pname" required value={f.name} onChange={e=>set('name',e.target.value)}/></F>
  <F id="pt-pmail" label={t('pt.col.email')}><input id="pt-pmail" type="email" value={f.email} onChange={e=>set('email',e.target.value)}/></F>
  <F id="pt-pco" label={t('pt.col.company')} hint={t('pt.person.groupHint')}><select id="pt-pco" value={f.company} onChange={e=>set('company',e.target.value)}>{PERSON_COMPANIES.map(c=><option key={c} value={c}>{c}</option>)}</select></F>
  <F id="pt-pseg" label={t('pt.col.segment')}><select id="pt-pseg" value={f.segment} onChange={e=>set('segment',e.target.value)}>{SEGMENTS.map(c=><option key={c}>{c}</option>)}</select></F>
  <F id="pt-pteam" label={t('pt.col.team')}><select id="pt-pteam" value={f.team} onChange={e=>set('team',e.target.value)}><option value="">—</option>{teams.filter(x=>x.status==='Active'||x.key===f.team).map(x=><option key={x.key} value={x.key}>{x.name} · {x.key}</option>)}</select></F>
  <F id="pt-prep" label={t('pt.col.reportsTo')} hint={t('pt.searchHint')}><input id="pt-prep" list="pt-people" value={f.reportsTo} onChange={e=>set('reportsTo',e.target.value)}/></F>
  <F id="pt-ptitle" label={t('pt.col.title')}><input id="pt-ptitle" list="pt-titles" value={f.title} onChange={e=>set('title',e.target.value)}/><datalist id="pt-titles">{['Director','Manager','Team Leader','Salesperson'].map(x=><option key={x} value={x}/>)}</datalist></F>
  <label className="check"><input type="checkbox" checked={!!f.seller} onChange={e=>set('seller',e.target.checked)}/> {t('pt.col.sellerLong')}</label>
  <F id="pt-pstat" label={t('pt.col.status')}><select id="pt-pstat" value={f.status} onChange={e=>set('status',e.target.value)}>{['Active','Left','Inactive'].map(s=><option key={s} value={s}>{t('pt.pstatus.'+s)}</option>)}</select></F>
  {f.status==='Left'?<F id="pt-pleft" label={t('pt.col.leftMonth')} hint="YYYY-MM"><input id="pt-pleft" required pattern="\d{4}-\d{2}" value={f.leftMonth} onChange={e=>set('leftMonth',e.target.value)}/></F>:null}
  <F id="pt-pjoin" label={t('pt.col.joining')} hint="YYYY-MM-DD"><input id="pt-pjoin" pattern="\d{4}-\d{2}-\d{2}" value={f.joining} onChange={e=>set('joining',e.target.value)}/></F>
  <F id="pt-podoo" label={t('pt.col.odoo')}><input id="pt-podoo" value={f.odoo} onChange={e=>set('odoo',e.target.value)}/></F>
  <div className="actions"><button className="primary" disabled={busy}>{t('common.save')}</button><button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button></div>
 </form>;
}
