'use client';
// Admin: accounts for every role (D-77). Directors, Sales Managers, Team Leaders and Salespeople are added here with their scope
// picked from lists (the workbook import stays for bulk setup); a person is replaced (the new owner takes over the scope and the
// plan in progress; the old account is deactivated, not deleted), moved to another scope or loses a role. The CCO, CFO and CEO are
// added by name. Every change is in the activity log and the audit trail. The Admin types the email and issues a one-time
// password; it is shown here once and never stored, logged or emailed. The person must change it at first sign-in.
// Every visible string comes from lib/i18n/messages.mjs (English / Arabic, D-78).
import {useCallback,useEffect,useRef,useState} from 'react';
import {useT} from './i18n.js';
import './cycle/cycle.css';
const STATUS={no_password:'neutral',must_change:'warm',active:'',deactivated:'red'};
const SCOPED=['Director','Sales Manager','Team Leader'];
const roleKey=r=>'acc.role.'+r.replace(/\s/g,'');
// The scope and the result of an action, from structured server data (D-81).
function scopeText(t,company,d){
 if(!d)return '';
 const co=x=>x?company(x):'';
 if(d.kind==='SEGMENT')return t('acc.scope.SEGMENT',{segments:d.parts.join(', ')});
 if(d.kind==='MANAGER')return d.parts.map(p=>`${co(p.company)} ${p.segment} · ${p.region||t('acc.anyRegion')}`).join('; ');
 if(d.kind==='TEAM')return d.parts.map(p=>`${p.name} (${p.team})`).join(', ');
 return t('acc.scope.'+d.kind);
}
function summaryText(t,roleName,company,s){
 if(!s)return '';
 const sc=s.scope?(s.scope.team?(s.scope.teamName||s.scope.team):s.scope.company?`${s.scope.companyCode?company(s.scope.companyCode):s.scope.company} ${s.scope.segment} · ${s.scope.region||t('acc.anyRegion')}`:s.scope.segment||''):'';
 const extra=[s.created&&t('acc.sum.created'),s.keptStructure&&t('acc.sum.kept'),s.deactivated&&t('acc.sum.deactivated'),s.left&&t('acc.sum.left',{name:s.old||''})].filter(Boolean).join(' ');
 return t('acc.sum.'+s.kind,{name:s.name,old:s.old||'',role:roleName(s.role),scope:sc,date:s.date||''})+(extra?' '+extra:'');
}
// Scope pickers for a role: segment (Director); company, segment and region (Sales Manager); team (Team Leader).
function ScopeFields({role,opt,scope,set,id}){
 const {t,company}=useT();
 if(!opt||!SCOPED.includes(role))return null;
 const holder=h=>h?' · '+t('acc.heldBy',{name:h}):' · '+t('acc.vacant');
 const dirOf=seg=>opt.holders.find(h=>h.role==='Director'&&h.segment===seg)?.name;
 const mgrOf=(c,seg,r)=>opt.holders.find(h=>h.role==='Sales Manager'&&h.company===c&&h.segment===seg&&(h.region||'')===(r||''))?.name;
 const co=c=>c.code?company(c.code):c.name;
 return <>
  {role!=='Team Leader'?<div className="field"><label htmlFor={id+'-seg'}>{t('acc.segment')}</label><select id={id+'-seg'} required value={scope.segment||''} onChange={e=>set({...scope,segment:e.target.value})}><option value="">{t('acc.choose')}</option>{opt.segments.map(g=><option key={g.id} value={g.code}>{g.code}{role==='Director'?holder(dirOf(g.code)):''}</option>)}</select></div>:null}
  {role==='Sales Manager'?<><div className="field"><label htmlFor={id+'-co'}>{t('acc.company')}</label><select id={id+'-co'} required value={scope.company||''} onChange={e=>set({...scope,company:e.target.value})}><option value="">{t('acc.choose')}</option>{opt.companies.map(c=><option key={c.id} value={c.name}>{co(c)}</option>)}</select></div>
   <div className="field"><label htmlFor={id+'-rg'}>{t('acc.region')}</label><select id={id+'-rg'} value={scope.region||''} onChange={e=>set({...scope,region:e.target.value})}><option value="">{t('acc.anyRegion')}{scope.company&&scope.segment?holder(mgrOf(scope.company,scope.segment,null)):''}</option>{opt.regions.map(r=><option key={r} value={r}>{r}{scope.company&&scope.segment?holder(mgrOf(scope.company,scope.segment,r)):''}</option>)}</select></div></>:null}
  {role==='Team Leader'?<div className="field"><label htmlFor={id+'-tm'}>{t('acc.team')}</label><select id={id+'-tm'} required value={scope.team||''} onChange={e=>set({...scope,team:e.target.value})}><option value="">{t('acc.choose')}</option>{opt.teams.map(x=><option key={x.key} value={x.key}>{x.company} {x.segment} · {x.name}{holder(x.leader)}</option>)}</select></div>:null}
 </>;
}
// An existing employee, or a new person typed by name.
function PersonField({opt,value,set,id,label,exclude=null}){
 const {t}=useT();
 return <div className="field"><label htmlFor={id}>{label||t('acc.person')}</label>
  {value.mode==='new'?<input id={id} required maxLength={100} placeholder={t('acc.fullName')} value={value.name||''} onChange={e=>set({...value,name:e.target.value})}/>
   :<select id={id} required value={value.key||''} onChange={e=>e.target.value==='__new'?set({mode:'new',name:''}):set({mode:'existing',key:e.target.value})}><option value="">{t('acc.choosePerson')}</option>{(opt?.people||[]).filter(p=>p.status==='Active'&&String(p.key)!==String(exclude)).map(p=><option key={p.key} value={p.key}>{p.name}</option>)}<option value="__new">{t('acc.newPerson')}</option></select>}
  {value.mode==='new'?<button type="button" className="link small" onClick={()=>set({mode:'existing'})}>{t('acc.fromList')}</button>:null}
 </div>;
}
const personData=v=>v.mode==='new'?{newPerson:{name:v.name}}:{employeeKey:Number(v.key)};
export default function AccountsPanel({api,self}){
 const {t,locale,company}=useT();
 const when=v=>v?new Date(v).toLocaleString(locale==='ar'?'ar-LY':'en-GB',{timeZone:'Africa/Tripoli',dateStyle:'medium',timeStyle:'short'}):t('acc.never');
 const roleName=r=>t(roleKey(r));
 const [rows,setRows]=useState(null),[error,setError]=useState(''),[issue,setIssue]=useState(null),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false),[add,setAdd]=useState({name:'',role:'CCO'}),[sellers,setSellers]=useState([]),[seller,setSeller]=useState('');
 const [opt,setOpt]=useState(null),[role,setRole]=useState({role:'Team Leader',person:{mode:'existing'},scope:{}}),[act,setAct]=useState(null),[note,setNote]=useState('');
 const actDialog=useRef();
 const dialog=useRef();
 const load=useCallback(async()=>{try{setRows(await api('accounts'));setSellers(await api('accounts/salesperson-candidates'));setOpt(await api('accounts/options'));}catch(e){setError(e.message);}},[api]);
 useEffect(()=>{if(act&&!actDialog.current?.open)actDialog.current?.showModal();if(!act&&actDialog.current?.open)actDialog.current.close();},[act]);
 async function addRole(e){e.preventDefault();setError('');setNote('');setBusy(true);
  try{const r=await api('accounts/roles',{method:'POST',data:{role:role.role,...personData(role.person),scope:role.scope}});setNote(summaryText(t,roleName,company,r.summary)||r.message);setRole(x=>({...x,person:{mode:'existing'},scope:{}}));await load();}catch(err){setError(err.message);}finally{setBusy(false);}}
 // Replace / change scope / remove role, in one dialog
 async function runAct(e){e.preventDefault();setBusy(true);
  try{const d=act.kind==='replace'?{role:act.role,from:act.key,...personData(act.person),date:act.date||undefined,leftCompany:!!act.left}
    :act.kind==='scope'?{role:act.role,employeeKey:act.key,scope:act.scope,from:act.date||undefined}:{role:act.role,employeeKey:act.key,from:act.date||undefined};
   const r=await api(act.kind==='replace'?'accounts/replace':act.kind==='scope'?'accounts/scope':'accounts/remove-role',{method:'POST',data:d});
   setAct(null);setNote(summaryText(t,roleName,company,r.summary)||r.message);await load();}catch(err){setAct(x=>({...x,error:err.message}));}finally{setBusy(false);}}
 useEffect(()=>{load();},[load]);
 useEffect(()=>{if(issue&&!dialog.current?.open)dialog.current?.showModal();if(!issue&&dialog.current?.open)dialog.current.close();},[issue]);
 // The password lives only in this dialog's state; closing it forgets it.
 const close=()=>{setIssue(null);setCopied(false);load();};
 async function submit(e){e.preventDefault();setBusy(true);try{const r=await api(`accounts/${issue.user.id}/issue-password`,{method:'POST',data:{email:issue.email}});setIssue(x=>({...x,error:'',password:r.password}));}catch(err){setIssue(x=>({...x,error:err.message}));}finally{setBusy(false);}}
 async function addGroup(e){e.preventDefault();setError('');setBusy(true);try{await api('accounts',{method:'POST',data:add});setAdd({name:'',role:'CCO'});await load();}catch(err){setError(err.message);}finally{setBusy(false);}}
 async function addSeller(e){e.preventDefault();setError('');setBusy(true);try{await api('accounts',{method:'POST',data:{role:'Salesperson',employeeKey:Number(seller)}});setSeller('');await load();}catch(err){setError(err.message);}finally{setBusy(false);}}
 async function toggle(u){setError('');try{await api(`accounts/${u.id}/active`,{method:'POST',data:{active:!u.active}});await load();}catch(e){setError(e.message);}}
 const form={marginTop:'var(--ps-space-4)',flexWrap:'wrap',alignItems:'flex-end',gap:'var(--ps-space-3)'};
 return <section className="panel accounts-panel"><div className="panel-head"><h2>{t('acc.title')}</h2></div>
  {error?<div className="notice error" role="alert">{error}</div>:null}
  <div className="table-wrap"><table><thead><tr><th>{t('acc.person')}</th><th>{t('acc.roleScope')}</th><th>{t('acc.email')}</th><th>{t('acc.status')}</th><th>{t('acc.lastSignIn')}</th><th>{t('acc.actions')}</th></tr></thead><tbody>
   {(rows||[]).map(u=>{const tone=STATUS[u.status];const isAdmin=u.roles.some(r=>r.role==='Admin');return <tr key={u.id}>
    <td><strong><bdi>{u.display_name}</bdi></strong></td>
    <td>{u.roles.map(r=><div key={r.role}>{roleName(r.role)}<small className="cell-note"><bdi>{r.scopeData?scopeText(t,company,r.scopeData):r.scope}</bdi></small>
     {u.active&&r.employeeKey&&u.id!==self?<div className="actions" style={{marginTop:4}}>
      {SCOPED.includes(r.role)?<><button className="link small" onClick={()=>setAct({kind:'replace',role:r.role,key:r.employeeKey,name:u.display_name,person:{mode:'existing'}})}>{t('acc.replace')}…</button>
       <button className="link small" onClick={()=>setAct({kind:'scope',role:r.role,key:r.employeeKey,name:u.display_name,scope:{}})}>{t('acc.changeScope')}…</button></>:null}
      <button className="link small" onClick={()=>setAct({kind:'remove',role:r.role,key:r.employeeKey,name:u.display_name})}>{t('acc.removeRole')}…</button></div>:null}</div>)}</td>
    <td>{u.email||<span className="muted">{t('acc.notSet')}</span>}</td>
    <td><span className={'badge '+tone}>{t('acc.status.'+u.status)}</span></td><td className="nowrap">{when(u.last_seen)}</td>
    <td>{u.id===self||isAdmin?<span className="muted">—</span>:<div className="actions">
     {u.active?<button className={u.status==='no_password'?'primary':''} onClick={()=>setIssue({user:u,email:u.email||'',password:null,error:''})}>{u.status==='no_password'?t('acc.issue'):t('acc.issueNew')}</button>:null}
     <button className={u.active?'danger':''} onClick={()=>toggle(u)}>{u.active?t('acc.deactivate'):t('acc.reactivate')}</button></div>}</td></tr>;})}
   {rows&&!rows.length?<tr><td colSpan={6} className="empty">{t('acc.none')}</td></tr>:null}
  </tbody></table></div>
  {note?<div className="notice" role="status"><bdi>{note}</bdi></div>:null}
  <h3 style={{marginTop:'var(--ps-space-5)'}}>{t('acc.addTitle')}</h3>
  <form className="actions" onSubmit={addRole} aria-label={t('acc.addTitle')} style={form}>
   <div className="field"><label htmlFor="ra-role">{t('acc.role')}</label><select id="ra-role" value={role.role} onChange={e=>setRole({role:e.target.value,person:{mode:'existing'},scope:{}})}>{SCOPED.map(r=><option key={r} value={r}>{roleName(r)}</option>)}</select></div>
   <PersonField id="ra-person" opt={opt} value={role.person} set={v=>setRole(x=>({...x,person:v}))}/>
   <ScopeFields id="ra" role={role.role} opt={opt} scope={role.scope} set={v=>setRole(x=>({...x,scope:v}))}/>
   <button type="submit" className="primary" disabled={busy}>{t('acc.addRole',{role:roleName(role.role)})}</button>
  </form>
  <form className="actions" onSubmit={addGroup} aria-label={t('acc.addCLevel')} style={form}>
   <div className="field"><label htmlFor="cl-name">{t('acc.name')}</label><input id="cl-name" required maxLength={100} autoComplete="off" value={add.name} onChange={e=>setAdd(x=>({...x,name:e.target.value}))}/></div>
   <div className="field"><label htmlFor="cl-role">{t('acc.role')}</label><select id="cl-role" value={add.role} onChange={e=>setAdd(x=>({...x,role:e.target.value}))}>{['CCO','CFO','CEO'].map(r=><option key={r} value={r}>{r}</option>)}</select></div>
   <button type="submit" disabled={busy}>{t('acc.addCLevel')}</button>
  </form>
  <form className="actions" onSubmit={addSeller} aria-label={t('acc.addSeller')} style={form}>
   <div className="field"><label htmlFor="sp-emp">{t('acc.role.Salesperson')}</label><select id="sp-emp" required value={seller} onChange={e=>setSeller(e.target.value)}><option value="">{t('acc.choosePerson')}</option>{sellers.map(s=><option key={s.key} value={s.key}>{s.name}</option>)}</select></div>
   <button type="submit" disabled={busy||!seller}>{t('acc.addSeller')}</button>
  </form>
  <div className="footnote">{t('acc.footnote')}</div>
  {act?<dialog ref={actDialog} aria-labelledby="act-title" onCancel={e=>{e.preventDefault();setAct(null);}}><form onSubmit={runAct}>
   <div className="dialog-head"><h2 id="act-title">{t('acc.dlg.'+act.kind,{name:act.name,role:roleName(act.role)})}</h2><button type="button" onClick={()=>setAct(null)}>{t('common.close')}</button></div>
   <div className="dialog-body">
    {act.kind==='replace'?<><p className="sub">{t('acc.dlg.replaceNote',{name:act.name,role:roleName(act.role)})}</p>
     <PersonField id="act-person" label={t('acc.newPersonLabel')} opt={opt} exclude={act.key} value={act.person} set={v=>setAct(x=>({...x,person:v}))}/>
     <label className="menu-check"><input type="checkbox" checked={!!act.left} onChange={e=>setAct(x=>({...x,left:e.target.checked}))}/> {t('acc.dlg.left',{name:act.name})}</label></>:null}
    {act.kind==='scope'?<><p className="sub">{t('acc.dlg.scopeNote',{name:act.name})}</p><ScopeFields id="act" role={act.role} opt={opt} scope={act.scope} set={v=>setAct(x=>({...x,scope:v}))}/></>:null}
    {act.kind==='remove'?<p className="sub">{t('acc.dlg.removeNote',{name:act.name,role:roleName(act.role)})}</p>:null}
    <div className="field"><label htmlFor="act-date">{t('acc.dlg.from')}</label><input id="act-date" type="date" value={act.date||''} onChange={e=>setAct(x=>({...x,date:e.target.value}))}/></div>
    {act.error?<div className="notice error" role="alert">{act.error}</div>:null}
   </div>
   <div className="dialog-actions"><button type="button" onClick={()=>setAct(null)}>{t('common.cancel')}</button><button className={act.kind==='remove'?'danger':'primary'} type="submit" disabled={busy}>{t('acc.dlg.go.'+act.kind)}</button></div>
  </form></dialog>:null}
  {issue?<dialog ref={dialog} aria-labelledby="otp-title" onCancel={e=>{e.preventDefault();close();}}><form onSubmit={submit}>
   <div className="dialog-head"><h2 id="otp-title">{issue.password?t('acc.otp.title'):t('acc.otp.issueTitle')}</h2><button type="button" onClick={close}>{t('common.close')}</button></div>
   <div className="dialog-body">
    <p><strong><bdi>{issue.user.display_name}</bdi></strong> · {issue.user.roles.map(r=>roleName(r.role)).join(', ')}</p>
    {!issue.password?<><div className="field"><label htmlFor="otp-email">{t('acc.otp.email')}</label><input id="otp-email" type="email" required autoComplete="off" dir="ltr" value={issue.email} onChange={e=>setIssue(x=>({...x,email:e.target.value}))}/></div>
     <p className="sub">{t('acc.otp.note')}</p></>
    :<><div className="otp-box" aria-live="polite"><code dir="ltr" style={{fontSize:'1.6rem',letterSpacing:'0.08em',userSelect:'all'}}>{issue.password}</code></div>
     <div className="actions"><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(issue.password);setCopied(true);}catch{setCopied(false);}}}>{copied?t('acc.otp.copied'):t('acc.otp.copy')}</button></div>
     <div className="notice warning" role="status">{t('acc.otp.once',{name:issue.user.display_name,email:issue.email})}</div></>}
    {issue.error?<div className="notice error" role="alert">{issue.error}</div>:null}
   </div>
   <div className="dialog-actions">{!issue.password?<><button type="button" onClick={close}>{t('common.cancel')}</button><button className="primary" type="submit" disabled={busy}>{busy?t('acc.otp.issuing'):t('acc.otp.issue')}</button></>:<button className="primary" type="button" onClick={close}>{t('acc.otp.done')}</button>}</div>
  </form></dialog>:null}
 </section>;
}
