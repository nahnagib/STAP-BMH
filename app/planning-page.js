'use client';
// 2027 planning: the plan tree of the signed-in role's scope and the split editor for one part of it.
// A child gets an annual amount spread by the parent's monthly pattern, editable per month. The gap
// (target − split) must be within the tolerance every month and for the year before release or submit.
import {Fragment,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {lydTable,toMilli} from '../lib/format.mjs';
import {gradeLabel} from '../lib/i18n/messages.mjs';
const rankName=r=>r&&r!=='No rank'?gradeLabel('en',r):r;   // D-89: rank display labels
import {total,SUGGEST_TYPES} from '../lib/cascade.mjs';
import {EVEN,spreadWhole,patternOf,formatPct} from '../lib/monthly.mjs';
import {AdminSend,StageDecision,segmentState} from './plan-send.js';
import {suggestBlocked,mergeSuggestion,suggestMessage,wholeRows,enterPct,leavePct,rowPct,rowYear,typePct,typeYear,applyPattern,patternWeights,PATTERN_LABELS} from '../lib/split-ui.mjs';
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const STAGE={building:'Being built',admin:'With the Admin',CCO:'With the CCO',CFO:'With the CFO',CEO:'With the CEO',approved:'Approved'};
const STATUS={not_started:['Not started','neutral'],draft:['Open','warm'],submitted:['Submitted','warm'],approved:['Approved',''],rejected:['Sent back','red'],sent:['Sent to CCO','warm'],final:['Approved by CEO','']};
const LEVEL={group:'Group',segment:'Segment',manager:'Sales manager',team:'Team'};
const mm=v=>toMilli(v===''||v===null||v===undefined?'0':v)??0n;
const lyd=m=>{const n=BigInt(m),a=n<0n?-n:n;return (n<0n?'-':'')+(a/1000n)+'.'+String(a%1000n).padStart(3,'0');};
const abs=n=>n<0n?-n:n;
// Forecast / Prognosis cells: the annual value (click: the working in the Reference row), and a flag for edge cases.
function RefCell({r,onOpen,open}){
 if(!r)return <td className="num muted">—</td>;
 const working=r.working||[],flags=r.flags||[];
 return <td className="num ref"><button className="link" aria-expanded={open} title={[...working,...flags.map(f=>'⚑ '+f.text)].join('\n')} onClick={onOpen}>{lydTable(r.annual)}</button>
  {flags.length?<span className="flag" role="img" aria-label={flags.map(f=>f.text).join(' ')} title={flags.map(f=>f.text).join('\n')}>⚑</span>:null}</td>;
}
// Target vs Forecast / Prognosis: + is a stretch target, − a sandbagged one.
function VsCell({year,r,what}){
 const ref=r?Number(toMilli(r.annual)??0n):0;if(!ref)return <td className="num muted">—</td>;
 const p=(Number(year)-ref)/ref*100,t=Math.abs(p)<0.05?'0.0%':(p>0?'+':'−')+Math.abs(p).toFixed(1)+'%';
 return <td className={'num vs '+(p>0.05?'stretch':p<-0.05?'below':'')} title={`The Year target is ${t} ${p>=0?'above':'below'} the ${what}${p>0.05?' (stretch)':p<-0.05?' (possibly sandbagged)':''}.`}>{t}</td>;
}
// A vacant seat's planned hire month and rank (unset: January; rank: the last occupant's, else Junior).
function SeatPlan({c,edit,save}){
 const [busy,setBusy]=useState(false),[err,setErr]=useState('');
 const set=async v=>{setBusy(true);setErr('');try{await save({hireMonth:c.hireMonth,rank:c.plannedRank,...v});}catch(e){setErr(e.message);}finally{setBusy(false);}};
 if(!edit)return <small className="cell-note">Planned hire {MONTHS[(c.hireMonth||1)-1]}{c.hireMonth?'':' (not set)'} · {c.plannedRank}</small>;
 return <div className="seat-plan"><select aria-label={`${c.name}: planned hire month`} disabled={busy} value={c.hireMonth||''} onChange={e=>set({hireMonth:e.target.value||null})}><option value="">Hire: Jan (not set)</option>{MONTHS.map((m,i)=><option key={m} value={i+1}>Hire: {m}</option>)}</select>
  <select aria-label={`${c.name}: planned rank`} disabled={busy} value={c.plannedRank||''} onChange={e=>set({rank:e.target.value})}>{['Junior','Mid','Senior','Lead'].map(r=><option key={r} value={r}>{rankName(r)}</option>)}</select>{err?<small className="cell-note cell-warn" role="alert">{err}</small>:null}</div>;
}
// The Reference row: how the Forecast and Prognosis were worked out, and their monthly values.
function RefRow({c,cols}){
 const part=(title,r)=>r?<div><strong>{title} {lydTable(r.annual)} LYD</strong><ul>{r.working.map((t,i)=><li key={i}><bdi dir="auto">{t}</bdi></li>)}{r.flags.map((f,i)=><li key={'f'+i}>⚑ {f.text}</li>)}</ul>
  <div className="ref-months">{r.months.map((v,i)=><span key={i}>{MONTHS[i]} {lydTable(v)}</span>)}</div></div>:null;
 return <tr className="ref-row"><td colSpan={cols}><div className="ref-grid">{part('Forecast',c.forecast)}{part('Prognosis',c.prognosis)}</div></td></tr>;
}
export function Status({s,stage}){const [l,t]=STATUS[s]||[s,'neutral'];return <span className={'badge '+t}>{s==='sent'&&stage?segmentState({status:s,stage}):l}</span>;}
const when=v=>new Date(v).toLocaleString('en-GB',{timeZone:'Africa/Tripoli',dateStyle:'medium',timeStyle:'short'});
const DECISION={release:'Handed down',submit:'Submitted',approve:'Approved',auto_approve:'Approved (same person splits and approves)',reject:'Sent back',reopen:'Reopened',admin_check:'Consistency check passed'};

export default function PlanningPage({api,session,focus,onFocus}){
 const [o,setO]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[checks,setChecks]=useState(null);
 const load=useCallback(async()=>{try{setO(await api('plan'));}catch(e){setError(e.message);}},[api]);
 useEffect(()=>{load();},[load]);
 async function run(fn){setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);if(e.details?.checks)setChecks(e.details.checks);}finally{setBusy(false);}}
 const tree=useMemo(()=>{if(!o?.nodes)return [];const by=new Map(),out=[],seen=new Set();for(const n of o.nodes)by.set(n.id,n);
  const kids=id=>o.nodes.filter(n=>n.parent===id).sort((a,b)=>a.name.localeCompare(b.name));
  const walk=(n,depth)=>{seen.add(n.id);out.push({...n,depth});kids(n.id).forEach(c=>walk(c,depth+1));};
  o.nodes.filter(n=>!by.has(n.parent)).sort((a,b)=>['group','segment','manager','team'].indexOf(a.level)-['group','segment','manager','team'].indexOf(b.level)||a.name.localeCompare(b.name)).forEach(n=>{if(!seen.has(n.id))walk(n,0);});
  return out;},[o]);
 if(!o)return <div className="skeleton-stack"><div className="ps-skeleton" style={{height:120}}/></div>;
 if(!o.plan)return <><div className="pagehead"><div><h1>2027 planning</h1><div className="sub">The 2027 plan has not been started.</div></div></div>
  {error?<div className="notice error" role="alert">{error}</div>:null}
  {o.canStart?<section className="panel"><div className="panel-body"><p>Starting the plan builds the cascade from the organisation: Group → B2B and B2C → the Sales Managers (B2B) → the active teams, with the seats of December 2026 plus Mohamed Eljhawi's own quota in مبيعات الإدارة. Inactive teams get no targets.</p><button className="primary" disabled={busy} onClick={()=>run(async()=>{await api('plan/start',{method:'POST',data:{}});await load();})}>Start the 2027 plan</button></div></section>:<div className="notice">The Admin starts the plan.</div>}</>;
 const p=o.plan,isC=['CCO','CFO','CEO'].includes(session.role);
 return <>
  <div className="pagehead"><div><h1>{p.name}</h1><div className="sub">{STAGE[p.stage]} · tolerance {lydTable(o.tolerance)} LYD · seat lines total {lydTable(o.seatTotalAnnual)} LYD</div></div></div>
  {error?<div className="notice error" role="alert">{error}</div>:null}
  {session.role==='Admin'?<AdminSend o={o} api={api} busy={busy} run={run} checks={checks} setChecks={setChecks} onFocus={onFocus} reload={load}/>:null}
  {isC?<StageDecision o={o} role={session.role} api={api} busy={busy} run={run} reload={load}/>:null}
  <section className="panel"><div className="panel-head"><h2>Plan · your scope</h2></div><div className="table-wrap"><table><thead><tr><th>Part</th><th>Splits</th><th>Status</th><th className="num">Target · LYD</th><th className="num">Split · LYD</th><th className="num">Gap · LYD</th><th/></tr></thead><tbody>
   {tree.map(n=><tr key={n.id} className={focus===n.id?'selected':''}><td style={{paddingLeft:12+n.depth*20}}><strong>{n.name}</strong><small className="cell-note">{LEVEL[n.level]}{n.level==='team'?` · ${n.seats} seat${n.seats===1?'':'s'}`:''}</small></td>
    <td>{n.splitter.name}<small className="cell-note">{n.splitter.role}{n.approver?` → approves: ${n.approver.name}`:''}</small></td><td><Status s={n.status} stage={n.stage}/></td>
    <td className="num">{n.assignedAnnual?lydTable(n.assignedAnnual):<span className="muted">—</span>}</td><td className="num">{lydTable(n.split)}</td>
    <td className="num">{n.assignedAnnual?(n.problems.length?<span className="badge red">{lydTable(n.gapAnnual)}</span>:lydTable(n.gapAnnual)):''}</td>
    <td><button className={n.rights.edit||n.rights.approve?'primary':''} onClick={()=>onFocus(n.id)}>{n.rights.edit?'Split':n.rights.approve?'Review':'Open'}</button></td></tr>)}
  </tbody></table></div><div className="footnote">Targets handed down are accountability numbers. Only the seat lines add up; every total is their sum.</div></section>
  {focus&&o.nodes.some(n=>n.id===focus)?<SplitEditor key={focus} api={api} id={focus} onChanged={load} onClose={()=>onFocus(null)} onOpen={onFocus}/>:null}
 </>;
}

function SplitEditor({api,id,onChanged,onClose,onOpen}){
 const [d,setD]=useState(null),[rows,setRows]=useState([]),[group,setGroup]=useState(null),[dirty,setDirty]=useState(false),[groupDirty,setGroupDirty]=useState(false);
 const [error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[reject,setReject]=useState(null),[comment,setComment]=useState(''),[method,setMethod]=useState(''),[toast,setToast]=useState(null),[mode,setMode]=useState('lyd'),[pat,setPat]=useState('received'),[refOpen,setRefOpen]=useState(null);
 const modeRef=useRef('lyd');modeRef.current=mode;
 useEffect(()=>{if(toast?.tone!=='success')return;const t=setTimeout(()=>setToast(null),5000);return ()=>clearTimeout(t);},[toast]);
 // Rows are whole LYD; a draft saved with decimals is rounded (keeping each row's total) and marked unsaved.
 const load=useCallback(async()=>{const x=await api('plan/nodes/'+id);const w=wholeRows(x.children);setD(x);setRows(modeRef.current==='pct'?w.rows.map(enterPct):w.rows);
  setGroup(x.node.level==='group'?wholeRows([{months:x.node.assigned||Array(12).fill('0')}]).rows[0].months:null);setDirty(w.changed);setGroupDirty(false);return x;},[api,id]);
 useEffect(()=>{load().catch(e=>setError(e.message));},[load]);
 useEffect(()=>{const h=e=>{if(dirty||groupDirty)e.preventDefault();};window.addEventListener('stap-before-leave',h);return ()=>window.removeEventListener('stap-before-leave',h);},[dirty,groupDirty]);
 if(!d)return <section className="panel"><div className="panel-body">Loading…</div></section>;
 const n=d.node,r=n.rights,tol=mm(d.tolerance),edit=r.edit;
 const assigned=(group||n.assigned||Array(12).fill('0')).map(mm);
 const split=Array.from({length:12},(_,i)=>rows.reduce((a,c)=>a+mm(c.months[i]),0n)),gap=assigned.map((v,i)=>v-split[i]),gapYear=total(gap);
 const bad=i=>abs(gap[i])>tol,badYear=abs(gapYear)>tol,ok=!gap.some((_,i)=>bad(i))&&!badYear;
 const setRow=(i,f)=>{setRows(rs=>rs.map((c,j)=>j!==i?c:f(c)));setDirty(true);};
 const setCell=(i,m,v)=>setRow(i,c=>mode==='pct'?typePct(c,m,v):{...c,months:c.months.map((x,k)=>k===m?v:x)});
 const received=assigned.some(x=>x>0n)?assigned:EVEN;   // a Year typed in LYD mode follows the target received
 const blocked=suggestBlocked({busy,level:n.level,hasTarget:assigned.some(x=>x>0n),rows:rows.length});
 const setAnnual=(i,v)=>{const next=typeYear(rows[i],(v||'0').replace(/,/g,''),mode,received);if(!next){setError('Enter whole LYD, 0 or more.');return;}setRow(i,()=>next);};
 const closeGap=i=>{const next=rows[i].months.map((v,m)=>(mm(v)+gap[m]+500n)/1000n);if(next.some(x=>x<0n)){setError('That line would go below zero in some month. Reduce another line first.');return;}setRow(i,c=>{const r={...c,months:next.map(String)};return mode==='pct'?enterPct(leavePct(r)):r;});};
 // After a vacant seat's plan changes: new Forecast/Prognosis, the draft numbers stay as they are.
 async function refreshReference(){const x=await api('plan/nodes/'+id);setD(x);const keep=['forecast','prognosis','hireMonth','plannedRank','index','active','mix'];
  setRows(rs=>rs.map(r=>{const k=x.children.find(c=>c.key===r.key);return k?{...r,...Object.fromEntries(keep.map(f=>[f,k[f]]))}:r;}));}
 const switchMode=m=>{if(m===mode)return;setRows(rs=>rs.map(m==='pct'?enterPct:leavePct));setMode(m);};
 const nodePattern=patternWeights(pat,{node:d.patterns});
 function applyRows(which){
  const missing=[],next=rows.map((c,i)=>{if(which!==null&&i!==which)return c;const w=patternWeights(pat,{node:d.patterns,row:c});if(!w){missing.push(c.name);return c;}return applyPattern(c,w,mode);});
  setRows(next);setDirty(true);
  const label=pat.startsWith('custom:')?`“${pat.slice(7)}”`:PATTERN_LABELS[pat];
  setToast(missing.length?{tone:'warning',text:`${label} applied, except where there is no history.`,notes:[`No ${label} for ${missing.join(', ')}; left as they were.`]}:{tone:'success',text:`${label} applied to ${which===null?'every row':rows[which].name}. Not saved yet.`,notes:[]});
 }
 // reload:false keeps the draft on screen (Suggest split fills the draft; reloading would replace it with the saved numbers).
 async function run(fn,done,{reload=true}={}){setBusy(true);setError('');setMessage('');try{await fn();if(done)setMessage(done);if(reload){await load();await onChanged();}}catch(e){setError(e.message);if(!reload)setToast({tone:'error',text:e.message,notes:[]});}finally{setBusy(false);}}
 async function save(){
  let version=n.version;
  if(groupDirty){await api('plan/group-target',{method:'POST',data:{months:group,version}});version=(await api('plan/nodes/'+id)).node.version;}
  if(dirty)await api(`plan/nodes/${id}/split`,{method:'POST',data:{children:rows.map(c=>({key:c.key,months:c.months})),version}});
 }
 const action=(what,data={},done)=>run(async()=>{if(edit&&(dirty||groupDirty))await save();await api(`plan/nodes/${id}/${what}`,{method:'POST',data});},done);
 return <section className="panel split-editor">
  <div className="panel-head"><h2>{n.name} <Status s={n.status}/></h2><div className="actions">{d.parent?<button onClick={()=>onOpen(d.parent.id)}>Up to {d.parent.name}</button>:null}<button onClick={onClose}>Close</button></div></div>
  <div className="panel-body">
   <p className="sub">{LEVEL[n.level]} · split by <strong>{n.splitter.name}</strong> ({n.splitter.role}){n.approver?<> · approved by <strong>{n.approver.name}</strong></>:''}</p>
   {d.note?<div className="notice warning" role="note">{d.note}</div>:null}
   {n.status==='rejected'?<div className="notice error" role="status">Sent back: {[...d.timeline].reverse().find(t=>t.decision==='reject'&&t.node_id===n.id)?.comment||''}</div>:null}
   {!n.assigned&&n.level!=='group'?<div className="notice">This part has not received its target yet.</div>:null}
   {r.locked?<div className="notice warning" role="note">This part is in a segment sent to the CCO, so it is locked until the C-level decides.</div>:null}
   {error?<div className="notice error" role="alert">{error}</div>:null}{message?<div className="notice success" role="status">{message}</div>:null}
   {rows.length?<div className="mode-toggle" role="group" aria-label="Enter the months in"><span className="sub">Enter months in</span>{[['lyd','LYD'],['pct','%']].map(([k,l])=><button key={k} aria-pressed={mode===k} className={mode===k?'primary':''} onClick={()=>switchMode(k)}>{l}</button>)}
    {mode==='pct'?<span className="sub">Each month is a % of the row's Year; LYD = Year × %. Whole LYD, the rounding remainder on the largest month. Release and submit still check the LYD.</span>:null}</div>:null}
  </div>
  <div className="table-wrap"><table className="grid split-grid"><thead><tr><th>{n.level==='team'?'Seat · person':'Part'}</th><th className="num">2026 target</th><th className="num">Forecast</th><th className="num">Prognosis</th><th className="num">Year</th>{MONTHS.map(m=><th key={m} className="num">{m}{mode==='pct'?' %':''}</th>)}{mode==='pct'?<th className="num">Σ %</th>:null}<th className="num" title="Year target vs Forecast">vs F</th><th className="num" title="Year target vs Prognosis">vs P</th>{edit?<th/>:null}</tr></thead><tbody>
   <tr className="total-row"><td><strong>{n.level==='group'?'Group target':'Target received'}</strong>{d.reference?.mix!=null?<small className="cell-note">Seniority mix {d.reference.mix.toFixed(2)}</small>:null}</td><td/><RefCell r={d.reference?.forecast}/><RefCell r={d.reference?.prognosis}/><td className="num"><strong>{lydTable(lyd(total(assigned)))}</strong>
    {group&&edit?<input aria-label="Group target for the year" className="annual" placeholder="Year" onKeyDown={e=>{if(e.key==='Enter'){const a=toMilli((e.target.value||'0').replace(/,/g,''));if(a!==null&&a>=0n){setGroup(spreadWhole((a+500n)/1000n,EVEN).map(String));setGroupDirty(true);}}}}/>:null}</td>
    {assigned.map((v,i)=><td key={i} className="num">{group&&edit?<input aria-label={`Group target ${MONTHS[i]}`} inputMode="numeric" value={group[i]} onChange={e=>{setGroup(g=>g.map((x,k)=>k===i?e.target.value:x));setGroupDirty(true);}}/>:lydTable(lyd(v))}</td>)}{mode==='pct'?<td/>:null}<VsCell year={total(assigned)} r={d.reference?.forecast} what="Forecast"/><VsCell year={total(assigned)} r={d.reference?.prognosis} what="Prognosis"/>{edit?<td/>:null}</tr>
   {edit&&rows.length?<tr className="pattern-row"><td><label htmlFor="pattern"><strong>Monthly pattern</strong></label>
     <select id="pattern" value={pat} onChange={e=>setPat(e.target.value)}>{Object.entries(PATTERN_LABELS).map(([k,l])=><option key={k} value={k}>{l}</option>)}{(d.patterns.custom||[]).map(p=><option key={p.name} value={'custom:'+p.name}>Saved: {p.name}</option>)}</select></td>
    <td/><td/><td/><td><button title="Spread every row's Year by this pattern" onClick={()=>applyRows(null)}>Apply to all rows</button></td>
    {MONTHS.map((m,i)=><td key={m} className="num muted">{nodePattern?formatPct((patternOf(nodePattern)||[])[i]??0n)+'%':'—'}</td>)}{mode==='pct'?<td className="num muted">100.00%</td>:null}<td/><td/><td/></tr>:null}
   {rows.map((c,i)=><Fragment key={c.key}><tr><td>{c.kind==='seat'?<>{c.name}<small className="cell-note">{c.key}{c.rank?` · ${rankName(c.rank)}${c.rankAssumed?' (assumed)':''}`:''}</small>
     {c.vacant?<SeatPlan c={c} edit={edit} save={async v=>{await api(`plan/nodes/${id}/seat-plan`,{method:'POST',data:{seat:c.key,...v}});await refreshReference();}}/>:null}</>
     :<><button className="link" onClick={()=>onOpen(c.key)}>{c.name}</button> <Status s={c.status} stage={c.stage}/>{c.mix!=null?<small className="cell-note">Seniority mix {c.mix.toFixed(2)}</small>:null}</>}</td>
    <td className="num">{lydTable(c.lastYear)}</td><RefCell r={c.forecast} open={refOpen===c.key} onOpen={()=>setRefOpen(k=>k===c.key?null:c.key)}/><RefCell r={c.prognosis} open={refOpen===c.key} onOpen={()=>setRefOpen(k=>k===c.key?null:c.key)}/>
    <td className="num">{mode==='pct'&&edit?<input aria-label={`${c.name}: Year · LYD`} inputMode="numeric" value={c.year} onChange={e=>setAnnual(i,e.target.value)}/>
     :<><strong>{lydTable(lyd(rowYear(c,mode)*1000n))}</strong>{edit?<input aria-label={`${c.name}: amount for the year`} className="annual" placeholder="Year" onKeyDown={e=>{if(e.key==='Enter')setAnnual(i,e.target.value);}} onBlur={e=>{if(e.target.value){setAnnual(i,e.target.value);e.target.value='';}}}/>:null}</>}</td>
    {c.months.map((v,m)=>{const rp=mode==='pct'?rowPct(c):null;return <td key={m} className="num" title={(mode==='pct'?lydTable(v)+' LYD · ':'')+(c.forecast?`Forecast ${lydTable(c.forecast.months[m])} · Prognosis ${lydTable(c.prognosis.months[m])}`:'')}>{edit?<input aria-label={`${c.name} ${MONTHS[m]}${mode==='pct'?' %':''}`} inputMode="decimal" className={mode==='pct'?'pct':undefined} value={mode==='pct'?(c.pctText?.[m]??''):v} onChange={e=>setCell(i,m,e.target.value)}/>:mode==='pct'?(rp.bp[m]===null?'—':formatPct(rp.bp[m])):lydTable(v)}</td>;})}
    {mode==='pct'?(()=>{const rp=rowPct(c);return <td className={'num'+(rp.ok?'':' cell-warn')} title={rp.ok?'The months add up to 100%':'The months must add up to 100% (± 0.01%)'}><strong>{rp.total===null?'—':formatPct(rp.total)+'%'}</strong></td>;})():null}
    <VsCell year={rowYear(c,mode)*1000n} r={c.forecast} what="Forecast"/><VsCell year={rowYear(c,mode)*1000n} r={c.prognosis} what="Prognosis"/>
    {edit?<td><div className="actions"><button title="Put the remaining gap of every month on this line" onClick={()=>closeGap(i)}>To close gap</button><button title="Spread this row's Year by the monthly pattern" onClick={()=>applyRows(i)}>Apply pattern</button></div></td>:null}</tr>
    {refOpen===c.key?<RefRow c={c} cols={19+(mode==='pct'?1:0)+(edit?1:0)}/>:null}</Fragment>)}
   {!rows.length?<tr><td colSpan={21} className="empty">{n.level==='team'?'No seats in this team. Add a seat to give it a target.':'Nothing below this part.'}</td></tr>:null}
   <tr className="total-row"><td><strong>Split</strong></td><td/><td/><td/><td className="num"><strong>{lydTable(lyd(total(split)))}</strong></td>{split.map((v,i)=><td key={i} className="num">{lydTable(lyd(v))}</td>)}{mode==='pct'?<td/>:null}<td/><td/>{edit?<td/>:null}</tr>
   <tr className="total-row"><td><strong>Gap</strong><small className="cell-note">target − split, within ±{lydTable(d.tolerance)}</small></td><td/><td/><td/><td className={'num'+(badYear?' cell-warn':'')}><strong>{lydTable(lyd(gapYear))}</strong></td>{gap.map((v,i)=><td key={i} className={'num'+(bad(i)?' cell-warn':'')}>{lydTable(lyd(v))}</td>)}{mode==='pct'?<td/>:null}<td/><td/>{edit?<td/>:null}</tr>
  </tbody></table></div>
  <div className="panel-body"><div className="actions">
   {edit?<><select aria-label="Suggest type" value={method} onChange={e=>setMethod(e.target.value)}><option value="">Suggest: default (Planning rules)</option>{Object.entries(SUGGEST_TYPES).map(([k,l])=><option key={k} value={k}>Suggest: {l}</option>)}</select>
    <span title={blocked||undefined}><button aria-describedby={blocked?'suggest-why':undefined} disabled={!!blocked} onClick={()=>run(async()=>{
     const s=await api(`plan/nodes/${id}/suggest`,{method:'POST',data:{method:method||'default',pattern:pat,...(group&&groupDirty?{assigned:group}:{})}});
     setRows(rs=>mergeSuggestion(rs.map(leavePct),wholeRows(s.children).rows).map(mode==='pct'?enterPct:c=>c));setDirty(true);setToast(suggestMessage(s));},null,{reload:false})}>Suggest split</button></span></>:null}
   {edit?<button disabled={busy||!(dirty||groupDirty)} onClick={()=>run(save,'Draft saved.')}>Save draft</button>:null}
   {r.addSeat?<button disabled={busy} onClick={()=>action('seats',{},'Vacant seat added.')}>Add a vacant seat</button>:null}
   {r.release?<button className="primary" disabled={busy||!ok} title={ok?'':'Close the gap first'} onClick={()=>action('release',{},'Released to the level below.')}>Release to the level below</button>:null}
   {r.submit?<button className="primary" disabled={busy||!ok||dirty} title={dirty?'Save first':ok?'':'Close the gap first'} onClick={()=>action('submit',{},'Submitted.')}>Submit for approval</button>:null}
   {r.approve?<button className="primary" disabled={busy} onClick={()=>action('approve',{comment},'Approved.')}>Approve</button>:null}
   {r.reject?<button className="danger" disabled={busy} onClick={()=>setReject({comment:'',items:{}})}>Reject…</button>:null}
   {r.reopen?<button disabled={busy} onClick={()=>action('reopen',{comment},'Reopened. Only this branch needs approval again.')}>Reopen to change</button>:null}
  </div>
  {edit&&blocked&&!busy?<p className="sub" id="suggest-why">Suggest split: {blocked}</p>:null}
  {edit&&!ok?<p className="sub">Release and submit need the gap within ±{lydTable(d.tolerance)} LYD in every month and for the year.</p>:null}
  {reject?<div className="notice warning"><div className="field"><label htmlFor="rej">Why is it sent back? (required)</label><textarea id="rej" value={reject.comment} onChange={e=>setReject(x=>({...x,comment:e.target.value}))}/></div>
   {rows.length?<><p className="sub">Optional: mark the lines to fix{n.level!=='team'?' (marked parts go back to their own splitter too)':''}.</p>{rows.map(c=><div key={c.key} className="checkrow"><label><input type="checkbox" checked={c.key in reject.items} onChange={e=>setReject(x=>{const items={...x.items};if(e.target.checked)items[c.key]='';else delete items[c.key];return {...x,items};})}/> {c.name}</label>{c.key in reject.items?<input aria-label={`Reason for ${c.name}`} placeholder="What to change" value={reject.items[c.key]} onChange={e=>setReject(x=>({...x,items:{...x.items,[c.key]:e.target.value}}))}/>:null}</div>)}</>:null}
   <div className="actions"><button onClick={()=>setReject(null)}>Cancel</button><button className="danger" disabled={busy||!reject.comment.trim()} onClick={()=>action('reject',{comment:reject.comment,items:Object.entries(reject.items).map(([key,reason])=>({key,reason}))},'Sent back one level.').then(()=>setReject(null))}>Send back</button></div></div>:null}
  {r.approve||r.reopen?<div className="field"><label htmlFor="cmt">Comment (optional)</label><input id="cmt" value={comment} onChange={e=>setComment(e.target.value)}/></div>:null}
  </div>
  {toast?<div className={'toast '+toast.tone} role={toast.tone==='error'?'alert':'status'}><div><strong>{toast.text}</strong>{toast.notes.length?<ul>{toast.notes.map((t,i)=><li key={i}>{t}</li>)}</ul>:null}</div><button aria-label="Dismiss" onClick={()=>setToast(null)}>×</button></div>:null}
  <div className="panel-head"><h2>Timeline</h2></div>
  <ol className="timeline">{d.timeline.length?[...d.timeline].reverse().map(t=><li key={t.id}><strong>{DECISION[t.decision]||t.decision}{t.node_id!==n.id&&t.node_name?` · ${t.node_name}`:''}{t.stage?` → ${t.stage}`:''}</strong><span>{t.actor_name} · {t.actor_role} · {when(t.created_at)}</span>{t.comment?<p className="comment">“{t.comment}”</p>:null}
   {t.items?.length?<ul className="changes">{t.items.map((it,k)=><li key={k}><strong>{it.name||it.key}</strong>{it.reason?': '+it.reason:''}</li>)}</ul>:null}</li>):<li className="empty">No steps yet.</li>}</ol>
 </section>;
}
