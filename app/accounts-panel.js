'use client';
// Admin: accounts for every role (D-77). Directors, Sales Managers, Team Leaders and Salespeople are added here with their scope
// picked from lists (the workbook import stays for bulk setup); a person is replaced (the new owner takes over the scope and the
// plan in progress; the old account is deactivated, not deleted), moved to another scope or loses a role. The CCO, CFO and CEO are
// added by name. Every change is in the activity log and the audit trail. The Admin types the email and issues a one-time
// password; it is shown here once and never stored, logged or emailed. The person must change it at first sign-in.
import {useCallback,useEffect,useRef,useState} from 'react';
const STATUS={no_password:['No password yet','neutral'],must_change:['One-time password issued · not yet changed','warm'],active:['Active',''],deactivated:['Deactivated','red']};
const when=v=>v?new Date(v).toLocaleString('en-GB',{timeZone:'Africa/Tripoli',dateStyle:'medium',timeStyle:'short'}):'Never';
const SCOPED=['Director','Sales Manager','Team Leader'];
// Scope pickers for a role: segment (Director); company, segment and region (Sales Manager); team (Team Leader).
function ScopeFields({role,opt,scope,set,id}){
 if(!opt||!SCOPED.includes(role))return null;
 const holder=h=>h?` · now ${h}`:' · vacant';
 const dirOf=seg=>opt.holders.find(h=>h.role==='Director'&&h.segment===seg)?.name;
 const mgrOf=(c,seg,r)=>opt.holders.find(h=>h.role==='Sales Manager'&&h.company===c&&h.segment===seg&&(h.region||'')===(r||''))?.name;
 return <>
  {role!=='Team Leader'?<div className="field"><label htmlFor={id+'-seg'}>Segment</label><select id={id+'-seg'} required value={scope.segment||''} onChange={e=>set({...scope,segment:e.target.value})}><option value="">Choose…</option>{opt.segments.map(g=><option key={g.id} value={g.code}>{g.code}{role==='Director'?holder(dirOf(g.code)):''}</option>)}</select></div>:null}
  {role==='Sales Manager'?<><div className="field"><label htmlFor={id+'-co'}>Company</label><select id={id+'-co'} required value={scope.company||''} onChange={e=>set({...scope,company:e.target.value})}><option value="">Choose…</option>{opt.companies.map(c=><option key={c.id} value={c.name}>{c.name}</option>)}</select></div>
   <div className="field"><label htmlFor={id+'-rg'}>Region</label><select id={id+'-rg'} value={scope.region||''} onChange={e=>set({...scope,region:e.target.value})}><option value="">Any region{scope.company&&scope.segment?holder(mgrOf(scope.company,scope.segment,null)):''}</option>{opt.regions.map(r=><option key={r} value={r}>{r}{scope.company&&scope.segment?holder(mgrOf(scope.company,scope.segment,r)):''}</option>)}</select></div></>:null}
  {role==='Team Leader'?<div className="field"><label htmlFor={id+'-tm'}>Team</label><select id={id+'-tm'} required value={scope.team||''} onChange={e=>set({...scope,team:e.target.value})}><option value="">Choose…</option>{opt.teams.map(t=><option key={t.key} value={t.key}>{t.company} {t.segment} · {t.name}{holder(t.leader)}</option>)}</select></div>:null}
 </>;
}
// An existing employee, or a new person typed by name.
function PersonField({opt,value,set,id,label='Person',exclude=null}){
 return <div className="field"><label htmlFor={id}>{label}</label>
  {value.mode==='new'?<input id={id} required maxLength={100} placeholder="Full name" value={value.name||''} onChange={e=>set({...value,name:e.target.value})}/>
   :<select id={id} required value={value.key||''} onChange={e=>e.target.value==='__new'?set({mode:'new',name:''}):set({mode:'existing',key:e.target.value})}><option value="">Choose a person…</option>{(opt?.people||[]).filter(p=>p.status==='Active'&&String(p.key)!==String(exclude)).map(p=><option key={p.key} value={p.key}>{p.name}</option>)}<option value="__new">+ New person (not in the list)…</option></select>}
  {value.mode==='new'?<button type="button" className="link small" onClick={()=>set({mode:'existing'})}>Choose from the list instead</button>:null}
 </div>;
}
const personData=v=>v.mode==='new'?{newPerson:{name:v.name}}:{employeeKey:Number(v.key)};
export default function AccountsPanel({api,self}){
 const [rows,setRows]=useState(null),[error,setError]=useState(''),[issue,setIssue]=useState(null),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false),[add,setAdd]=useState({name:'',role:'CCO'}),[sellers,setSellers]=useState([]),[seller,setSeller]=useState('');
 const [opt,setOpt]=useState(null),[role,setRole]=useState({role:'Team Leader',person:{mode:'existing'},scope:{}}),[act,setAct]=useState(null),[note,setNote]=useState('');
 const actDialog=useRef();
 const dialog=useRef();
 const load=useCallback(async()=>{try{setRows(await api('accounts'));setSellers(await api('accounts/salesperson-candidates'));setOpt(await api('accounts/options'));}catch(e){setError(e.message);}},[api]);
 useEffect(()=>{if(act&&!actDialog.current?.open)actDialog.current?.showModal();if(!act&&actDialog.current?.open)actDialog.current.close();},[act]);
 async function addRole(e){e.preventDefault();setError('');setNote('');setBusy(true);
  try{const r=await api('accounts/roles',{method:'POST',data:{role:role.role,...personData(role.person),scope:role.scope}});setNote(r.message);setRole(x=>({...x,person:{mode:'existing'},scope:{}}));await load();}catch(err){setError(err.message);}finally{setBusy(false);}}
 // Replace / change scope / remove role, in one dialog
 async function runAct(e){e.preventDefault();setBusy(true);
  try{const d=act.kind==='replace'?{role:act.role,from:act.key,...personData(act.person),date:act.date||undefined,leftCompany:!!act.left}
    :act.kind==='scope'?{role:act.role,employeeKey:act.key,scope:act.scope,from:act.date||undefined}:{role:act.role,employeeKey:act.key,from:act.date||undefined};
   const r=await api(act.kind==='replace'?'accounts/replace':act.kind==='scope'?'accounts/scope':'accounts/remove-role',{method:'POST',data:d});
   setAct(null);setNote(r.message);await load();}catch(err){setAct(x=>({...x,error:err.message}));}finally{setBusy(false);}}
 useEffect(()=>{load();},[load]);
 useEffect(()=>{if(issue&&!dialog.current?.open)dialog.current?.showModal();if(!issue&&dialog.current?.open)dialog.current.close();},[issue]);
 // The password lives only in this dialog's state; closing it forgets it.
 const close=()=>{setIssue(null);setCopied(false);load();};
 async function submit(e){e.preventDefault();setBusy(true);try{const r=await api(`accounts/${issue.user.id}/issue-password`,{method:'POST',data:{email:issue.email}});setIssue(x=>({...x,error:'',password:r.password}));}catch(err){setIssue(x=>({...x,error:err.message}));}finally{setBusy(false);}}
 async function addGroup(e){e.preventDefault();setError('');setBusy(true);try{await api('accounts',{method:'POST',data:add});setAdd({name:'',role:'CCO'});await load();}catch(err){setError(err.message);}finally{setBusy(false);}}
 async function addSeller(e){e.preventDefault();setError('');setBusy(true);try{await api('accounts',{method:'POST',data:{role:'Salesperson',employeeKey:Number(seller)}});setSeller('');await load();}catch(err){setError(err.message);}finally{setBusy(false);}}
 async function toggle(u){setError('');try{await api(`accounts/${u.id}/active`,{method:'POST',data:{active:!u.active}});await load();}catch(e){setError(e.message);}}
 return <section className="panel"><div className="panel-head"><h2>Accounts</h2></div>
  {error?<div className="notice error" role="alert">{error}</div>:null}
  <div className="table-wrap"><table><thead><tr><th>Person</th><th>Role · scope</th><th>Email</th><th>Status</th><th>Last sign-in</th><th>Actions</th></tr></thead><tbody>
   {(rows||[]).map(u=>{const [label,tone]=STATUS[u.status];const isAdmin=u.roles.some(r=>r.role==='Admin');return <tr key={u.id}>
    <td><strong>{u.display_name}</strong></td>
    <td>{u.roles.map(r=><div key={r.role}>{r.role}<small className="cell-note">{r.scope}</small>
     {u.active&&r.employeeKey&&u.id!==self?<div className="actions" style={{marginTop:4}}>
      {SCOPED.includes(r.role)?<><button className="link small" onClick={()=>setAct({kind:'replace',role:r.role,key:r.employeeKey,name:u.display_name,person:{mode:'existing'}})}>Replace…</button>
       <button className="link small" onClick={()=>setAct({kind:'scope',role:r.role,key:r.employeeKey,name:u.display_name,scope:{}})}>Change scope…</button></>:null}
      <button className="link small" onClick={()=>setAct({kind:'remove',role:r.role,key:r.employeeKey,name:u.display_name})}>Remove role…</button></div>:null}</div>)}</td>
    <td>{u.email||<span className="muted">Not set</span>}</td>
    <td><span className={'badge '+tone}>{label}</span></td><td className="nowrap">{when(u.last_seen)}</td>
    <td>{u.id===self||isAdmin?<span className="muted">—</span>:<div className="actions">
     {u.active?<button className={u.status==='no_password'?'primary':''} onClick={()=>setIssue({user:u,email:u.email||'',password:null,error:''})}>{u.status==='no_password'?'Issue one-time password':'Issue new one-time password'}</button>:null}
     <button className={u.active?'danger':''} onClick={()=>toggle(u)}>{u.active?'Deactivate':'Reactivate'}</button></div>}</td></tr>;})}
   {rows&&!rows.length?<tr><td colSpan={6} className="empty">No accounts.</td></tr>:null}
  </tbody></table></div>
  {note?<div className="notice" role="status">{note}</div>:null}
  <form className="actions" onSubmit={addRole} aria-label="Add an account with its role and scope" style={{marginTop:'var(--ps-space-4)',flexWrap:'wrap',alignItems:'flex-end',gap:'var(--ps-space-3)'}}>
   <div className="field"><label htmlFor="ra-role">Role</label><select id="ra-role" value={role.role} onChange={e=>setRole({role:e.target.value,person:{mode:'existing'},scope:{}})}>{['Director','Sales Manager','Team Leader'].map(r=><option key={r}>{r}</option>)}</select></div>
   <PersonField id="ra-person" opt={opt} value={role.person} set={v=>setRole(x=>({...x,person:v}))}/>
   <ScopeFields id="ra" role={role.role} opt={opt} scope={role.scope} set={v=>setRole(x=>({...x,scope:v}))}/>
   <button type="submit" className="primary" disabled={busy}>Add {role.role} account</button>
  </form>
  <form className="actions" onSubmit={addGroup} aria-label="Add a C-level account" style={{marginTop:'var(--ps-space-3)',flexWrap:'wrap',alignItems:'flex-end'}}>
   <div className="field"><label htmlFor="cl-name">Name</label><input id="cl-name" required maxLength={100} autoComplete="off" value={add.name} onChange={e=>setAdd(x=>({...x,name:e.target.value}))}/></div>
   <div className="field"><label htmlFor="cl-role">Role</label><select id="cl-role" value={add.role} onChange={e=>setAdd(x=>({...x,role:e.target.value}))}>{['CCO','CFO','CEO'].map(r=><option key={r}>{r}</option>)}</select></div>
   <button type="submit" disabled={busy}>Add C-level account</button>
  </form>
  <form className="actions" onSubmit={addSeller} aria-label="Add a Salesperson login" style={{marginTop:'var(--ps-space-3)',flexWrap:'wrap',alignItems:'flex-end'}}>
   <div className="field"><label htmlFor="sp-emp">Salesperson</label><select id="sp-emp" required value={seller} onChange={e=>setSeller(e.target.value)}><option value="">Choose an employee…</option>{sellers.map(s=><option key={s.key} value={s.key}>{s.name}</option>)}</select></div>
   <button type="submit" disabled={busy||!seller}>Add Salesperson login</button>
  </form>
  <div className="footnote">Add any role here with its scope; a scope someone already holds is handed over with Replace (the new person takes over the scope and any plan in progress; the old account is deactivated, never deleted, and its history stays). The workbook import remains for bulk setup. The CCO, CFO and CEO are added by name (one account per role); Salespeople are added from the employee records and only see their own targets. Then each gets a one-time password like everyone else. Issuing a password ends the person's open sessions. Every issue, change and deactivation is in the activity log; the password never is.</div>
  {act?<dialog ref={actDialog} aria-labelledby="act-title" onCancel={e=>{e.preventDefault();setAct(null);}}><form onSubmit={runAct}>
   <div className="dialog-head"><h2 id="act-title">{act.kind==='replace'?`Replace ${act.name}`:act.kind==='scope'?`Change ${act.name}'s scope`:`Remove ${act.role} from ${act.name}`}</h2><button type="button" onClick={()=>setAct(null)}>Close</button></div>
   <div className="dialog-body">
    {act.kind==='replace'?<><p className="sub">The new person takes over every {act.role} scope of {act.name} and any plan in progress in open cycles. {act.name}'s {act.role} role ends; the account is deactivated if it has no other role. Nothing is deleted.</p>
     <PersonField id="act-person" label="New person" opt={opt} exclude={act.key} value={act.person} set={v=>setAct(x=>({...x,person:v}))}/>
     <label className="menu-check"><input type="checkbox" checked={!!act.left} onChange={e=>setAct(x=>({...x,left:e.target.checked}))}/> {act.name} has left the company</label></>:null}
    {act.kind==='scope'?<><p className="sub">{act.name}'s current scope becomes vacant; open plans follow.</p><ScopeFields id="act" role={act.role} opt={opt} scope={act.scope} set={v=>setAct(x=>({...x,scope:v}))}/></>:null}
    {act.kind==='remove'?<p className="sub">{act.name}'s {act.role} scope becomes vacant (a superior can act for it). The account is deactivated if it has no other role.</p>:null}
    <div className="field"><label htmlFor="act-date">From (optional, default today)</label><input id="act-date" type="date" value={act.date||''} onChange={e=>setAct(x=>({...x,date:e.target.value}))}/></div>
    {act.error?<div className="notice error" role="alert">{act.error}</div>:null}
   </div>
   <div className="dialog-actions"><button type="button" onClick={()=>setAct(null)}>Cancel</button><button className={act.kind==='remove'?'danger':'primary'} type="submit" disabled={busy}>{act.kind==='replace'?'Replace':act.kind==='scope'?'Change scope':'Remove role'}</button></div>
  </form></dialog>:null}
  {issue?<dialog ref={dialog} aria-labelledby="otp-title" onCancel={e=>{e.preventDefault();close();}}><form onSubmit={submit}>
   <div className="dialog-head"><h2 id="otp-title">{issue.password?'One-time password':'Issue a one-time password'}</h2><button type="button" onClick={close}>Close</button></div>
   <div className="dialog-body">
    <p><strong>{issue.user.display_name}</strong> · {issue.user.roles.map(r=>r.role).join(', ')}</p>
    {!issue.password?<><div className="field"><label htmlFor="otp-email">Email this person signs in with</label><input id="otp-email" type="email" required autoComplete="off" value={issue.email} onChange={e=>setIssue(x=>({...x,email:e.target.value}))}/></div>
     <p className="sub">STAP creates a random password and shows it once. Any earlier password stops working.</p></>
    :<><div className="otp-box" aria-live="polite"><code style={{fontSize:'1.6rem',letterSpacing:'0.08em',userSelect:'all'}}>{issue.password}</code></div>
     <div className="actions"><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(issue.password);setCopied(true);}catch{setCopied(false);}}}>{copied?'Copied':'Copy'}</button></div>
     <div className="notice warning" role="status">Shown once only. It is not stored, logged or emailed. Give it to {issue.user.display_name} yourself. They sign in with <strong>{issue.email}</strong> and must choose their own password straight away.</div></>}
    {issue.error?<div className="notice error" role="alert">{issue.error}</div>:null}
   </div>
   <div className="dialog-actions">{!issue.password?<><button type="button" onClick={close}>Cancel</button><button className="primary" type="submit" disabled={busy}>{busy?'Issuing…':'Issue password'}</button></>:<button className="primary" type="button" onClick={close}>Done, I have handed it over</button>}</div>
  </form></dialog>:null}
 </section>;
}
