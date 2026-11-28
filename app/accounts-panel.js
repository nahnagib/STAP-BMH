'use client';
// Admin: accounts for Directors, Managers and Team Leaders (from the workbook import), Salespeople (added here from the employee records, scope: self only) and the CCO, CFO and CEO (added here by name). The Admin types the email and issues a one-time
// password; it is shown here once and never stored, logged or emailed. The person must change it at first sign-in.
import {useCallback,useEffect,useRef,useState} from 'react';
const STATUS={no_password:['No password yet','neutral'],must_change:['One-time password issued · not yet changed','warm'],active:['Active',''],deactivated:['Deactivated','red']};
const when=v=>v?new Date(v).toLocaleString('en-GB',{timeZone:'Africa/Tripoli',dateStyle:'medium',timeStyle:'short'}):'Never';
export default function AccountsPanel({api,self}){
 const [rows,setRows]=useState(null),[error,setError]=useState(''),[issue,setIssue]=useState(null),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false),[add,setAdd]=useState({name:'',role:'CCO'}),[sellers,setSellers]=useState([]),[seller,setSeller]=useState('');
 const dialog=useRef();
 const load=useCallback(async()=>{try{setRows(await api('accounts'));setSellers(await api('accounts/salesperson-candidates'));}catch(e){setError(e.message);}},[api]);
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
    <td>{u.roles.map(r=><div key={r.role}>{r.role}<small className="cell-note">{r.scope}</small></div>)}</td>
    <td>{u.email||<span className="muted">Not set</span>}</td>
    <td><span className={'badge '+tone}>{label}</span></td><td className="nowrap">{when(u.last_seen)}</td>
    <td>{u.id===self||isAdmin?<span className="muted">—</span>:<div className="actions">
     {u.active?<button className={u.status==='no_password'?'primary':''} onClick={()=>setIssue({user:u,email:u.email||'',password:null,error:''})}>{u.status==='no_password'?'Issue one-time password':'Issue new one-time password'}</button>:null}
     <button className={u.active?'danger':''} onClick={()=>toggle(u)}>{u.active?'Deactivate':'Reactivate'}</button></div>}</td></tr>;})}
   {rows&&!rows.length?<tr><td colSpan={6} className="empty">No accounts.</td></tr>:null}
  </tbody></table></div>
  <form className="actions" onSubmit={addGroup} aria-label="Add a C-level account" style={{marginTop:'var(--ps-space-3)',flexWrap:'wrap',alignItems:'flex-end'}}>
   <div className="field"><label htmlFor="cl-name">Name</label><input id="cl-name" required maxLength={100} autoComplete="off" value={add.name} onChange={e=>setAdd(x=>({...x,name:e.target.value}))}/></div>
   <div className="field"><label htmlFor="cl-role">Role</label><select id="cl-role" value={add.role} onChange={e=>setAdd(x=>({...x,role:e.target.value}))}>{['CCO','CFO','CEO'].map(r=><option key={r}>{r}</option>)}</select></div>
   <button type="submit" disabled={busy}>Add C-level account</button>
  </form>
  <form className="actions" onSubmit={addSeller} aria-label="Add a Salesperson login" style={{marginTop:'var(--ps-space-3)',flexWrap:'wrap',alignItems:'flex-end'}}>
   <div className="field"><label htmlFor="sp-emp">Salesperson</label><select id="sp-emp" required value={seller} onChange={e=>setSeller(e.target.value)}><option value="">Choose an employee…</option>{sellers.map(s=><option key={s.key} value={s.key}>{s.name}</option>)}</select></div>
   <button type="submit" disabled={busy||!seller}>Add Salesperson login</button>
  </form>
  <div className="footnote">Logins for Directors, Managers and Team Leaders come from the workbook import. The CCO, CFO and CEO are added here by name (one account per role); Salespeople are added from the employee records and only see their own targets. Then each gets a one-time password like everyone else. Issuing a password ends the person's open sessions. Every issue, change and deactivation is in the activity log; the password never is.</div>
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
