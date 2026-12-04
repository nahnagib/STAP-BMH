'use client';
// Split Target in the Excel style (UX slice 4, D-88; layout of the 2026 plan workbook): one pinned balance bar per
// company-channel, an info block and the read-only seasonality, the people grid (direct children of the scope, one row
// each; ▸ shows the people under a row read-only), a monthly split under it and the totals row always visible.
// Excel conventions: blue text = you can edit (white cell), black = calculated, grey = locked. Type Target Volume or
// Target Value; the other comes from the locked ASP. Keyboard like Excel: arrows, Enter/Tab confirm and move, Esc
// cancels, Ctrl+Z undoes (this session), a column pasted from Excel fills consecutive rows. Drafts save themselves.
// Every figure shown while typing is a preview from the same engine functions the server uses (lib/engine); saved and
// submitted values are always recomputed on the server; seasonality and months come from the server's engines.
// Earlier rules kept: rows are the scope's direct children (D-72); an empty manager / Team Leader slot is edited only
// while acting for it (D-73); Value is the only hard rule (D-75); a reason on far rows is optional (D-98); top-down (D-76).
import {apiUrl,fileName} from '../net.js';
import {Fragment,useEffect,useRef,useState} from 'react';
import {useT} from '../i18n.js';
import {useUnsavedChanges} from '../ux.js';
import {Chip,Flags,Notice,useAction,ConfirmButton,py} from './common.js';
import {KvTable,MonthTable} from './xl-blocks.js';
import {D,fixed,cmp,absD,mul,div} from '../../lib/engine/decimal.mjs';
import {variance,planFromInput,planWarnings} from '../../lib/engine/calc.mjs';
import {balance,proportional} from '../../lib/engine/reconcile.mjs';
import {barState,sendReadiness,splitState} from '../../lib/ux/flow.mjs';

const AUTOFILL=['ACCEPT_PROGNOSIS','HISTORY','EQUAL'];   // D-128 (MANUAL is the Split screen's)   // "Fill for me" (spec page 4)
const EDIT_COLS=['volume','value','reason'];   // the grid's editable columns, in order
const SHOWN_FLAGS=['PROVISIONAL','HIRE_DATE_INFERRED','EXTREME_GROWTH','FALLBACK_CMGR','CMGR_FALLBACK_FLAT'];
const dec=s=>s===null||s===undefined||s===''?null:typeof s==='bigint'?s:D(s);
// Typing: digits and one decimal point, at most dp decimals; shown with thousands separators (always LTR digits).
const clean=(s,dp)=>{let x=String(s).replace(/[^\d.]/g,'');const i=x.indexOf('.');if(i>=0)x=x.slice(0,i+1)+x.slice(i+1).replace(/\./g,'').slice(0,dp);return x;};
const group=s=>{if(s===''||s===null||s===undefined)return '';const [i,f]=String(s).split('.');const g=(i||'0').replace(/^0+(?=\d)/,'').replace(/\B(?=(\d{3})+(?!\d))/g,',');return f!==undefined?`${g}.${f}`:g;};

function NumberInput({value,onChange,dp,label,warn,grid,onKeyDown,onPaste,onFocus,onNegative}){
 const ref=useRef(null),caret=useRef(null);
 // keep the caret after the same digit while separators are inserted
 useEffect(()=>{const el=ref.current;if(caret.current===null||!el||document.activeElement!==el)return;let n=0,pos=0;const s=el.value;while(pos<s.length&&n<caret.current){if(/[\d.]/.test(s[pos]))n++;pos++;}el.setSelectionRange(pos,pos);caret.current=null;});
 return <input ref={ref} dir="ltr" inputMode="decimal" aria-label={label} className={'xl-in'+(warn?' warn':'')} value={group(value)} {...grid}
  onKeyDown={onKeyDown} onPaste={onPaste} onFocus={e=>{e.target.select();onFocus?.();}}
  onChange={e=>{const el=e.target;if(/[-−]/.test(el.value))onNegative?.();caret.current=el.value.slice(0,el.selectionStart).replace(/[^\d.]/g,'').length;onChange(clean(el.value,dp));}}/>;
}
// Top-down Closed 2026 / Prognosis 2027 (D-105…D-111): the person's steps, then the panel of their company-segment.
// Every number is the server's stored run; nothing is recalculated here.
const pct=(num,x)=>x===null||x===undefined?null:`${num(Number(x)*100,2)}%`;
function TopDownSteps({e,d,cell,t,num,date}){
 const row=(k,v,p)=>v===undefined||v===null||v===''?null:<><dt>{t(k,p)}</dt><dd>{v}</dd></>;
 const c=e.cell||{},y=Number(d.year)||2027;
 return <>
  <h4>{t('explain.td.person')}</h4>
  <dl className="facts">
   {row('explain.joining',e.joining&&date(e.joining))}{row('explain.td.joiningSource',e.joiningSource&&t('explain.td.src.'+e.joiningSource))}
   {row('explain.td.group',e.joiningGroup&&t('explain.td.group.'+e.joiningGroup,{y1:y-3,y2:y-2,y3:y-1}))}
   {row('explain.td.ownYtd',e.ownYtd&&num(e.ownYtd),{y:y-1})}
   {row('explain.td.decRule',e.decRule&&t('explain.td.dec.'+e.decRule,{a:num(e.decY3??0),b:num(e.decY2??0),avg:num(e.peerDecAverage??0),n:e.peerCount??0,y1:y-3,y2:y-2}))}
   {row('explain.td.dec',e.dec&&num(e.dec),{y:y-1})}
   {row('explain.td.ownClosed',e.ownClosed&&num(e.ownClosed))}
   {row('explain.td.share',c.share&&`${num(c.unassigned)} ÷ ${c.people} = ${num(c.share)}`)}
   {row('explain.closed',e.closed&&num(e.closed))}
   {row('explain.td.growth',c.growth!==undefined&&c.growth!==null?`${pct(num,c.growth)} (${t('explain.td.trend.'+c.formula)})`:t('common.na'))}
   {row('explain.td.prognosis',e.prognosis&&num(e.prognosis),{y})}
   {row('explain.td.asp',e.asp26&&`${num(e.asp26)} × (1 + ${pct(num,e.uplift)}) = ${num(e.asp27)}`,{y0:y-1,y})}
   {row('explain.td.volume',e.volume27&&`${num(e.prognosis)} ÷ ${num(e.asp27)} = ${num(e.volume27)}`,{y})}
  </dl>
  {cell?<CellPanel cell={cell} t={t} num={num} y={y}/>:null}
 </>;
}
export function CellPanel({cell:c,t,num,y}){
 const row=(k,v,p)=>v===undefined||v===null?null:<><dt>{t(k,p)}</dt><dd>{v}</dd></>;
 const n=x=>x===null||x===undefined?t('common.na'):num(x);
 return <section aria-label={t('explain.td.cell')}>
  <h4>{t('explain.td.cell')}: {c.company} {c.channel}</h4>
  <dl className="facts">
   {row('explain.td.actual',n(c.actualY3),{y:y-3})}{row('explain.td.actual',n(c.actualY2),{y:y-2})}{row('explain.td.ownYtd',n(c.ytd),{y:y-1})}
   {row('explain.td.decOf',n(c.decY3),{y:y-3})}{row('explain.td.decOf',n(c.decY2),{y:y-2})}
   {row('explain.td.dec',`${n(c.dec)}${c.closedDecember==='ACTUAL'?' ('+t('explain.td.actualDec')+')':''}`,{y:y-1})}
   {row('explain.td.closedCell',n(c.closed),{y:y-1})}
   {row('explain.td.d25',n(c.d25))}{row('explain.td.d26',n(c.d26))}
   {row('explain.td.trend',c.formula&&`${t('explain.td.trend.'+c.formula)} — ${t('explain.td.formula.'+c.formula)}`)}
   {row('explain.td.prognosis',n(c.prognosis),{y})}{row('explain.td.growth',c.growth===null?t('common.na'):pct(num,c.growth))}
   {row('explain.td.asp26',n(c.asp26),{y:y-1})}{row('explain.td.asp26up',n(c.asp27Uplift),{y:y-1})}
   {row('explain.td.aspSigma',n(c.asp27),{y})}{row('explain.td.volume',n(c.volume27),{y})}
   {c.flags?.length?<><dt>{t('explain.warnings')}</dt><dd><Flags list={c.flags}/></dd></>:null}
  </dl>
 </section>;
}
export function Explain({api,cycleId,member,onClose}){
 const {t,date,num}=useT(),act=useAction(),[d,setD]=useState(null);
 useEffect(()=>{act.run(async()=>setD(await api(`cycles/${cycleId}/forecasts/${member}`)));},[member]);
 const e=d?.line?.explanation;
 if(e?.method==='TOP_DOWN_TREND_2027')return <aside className="explain" role="dialog" aria-label={t('explain.title')}><div className="explain-head"><h3>{t('explain.title')}</h3><button className="ghost" onClick={onClose}>{t('common.close')}</button></div>
  <Notice error={act.error}/><TopDownSteps e={e} d={{year:Number(String(d.run.effectiveCutoff).slice(0,4))+1}} cell={d.cell} t={t} num={num} date={date}/>
  {d.line.warnings?.length?<dl className="facts"><dt>{t('explain.warnings')}</dt><dd><Flags list={d.line.warnings}/></dd></dl>:null}
 </aside>;
 const row=(k,v)=>v===undefined||v===null||v===''?null:<><dt>{t(k)}</dt><dd>{v}</dd></>;
 return <aside className="explain" role="dialog" aria-label={t('explain.title')}><div className="explain-head"><h3>{t('explain.title')}</h3><button className="ghost" onClick={onClose}>{t('common.close')}</button></div>
  <Notice error={act.error}/>
  {e?<dl className="facts">
   {row('explain.category',t('cat.'+e.category))}{row('explain.method',e.method)}{row('explain.cutoff',date(e.effectiveCutoff))}
   {e.lookback?row('explain.lookback',`${date(e.lookback.start)} – ${date(e.lookback.end)} (${e.lookback.days})`):null}
   {row('explain.daily',e.dailyAverage?.value&&num(e.dailyAverage.value))}{row('explain.decIndex',e.decIndex&&num(e.decIndex,4))}{row('explain.remainingDays',e.remainingDays)}
   {row('explain.closed',e.closed?.value&&num(e.closed.value))}{row('explain.baseYear',e.baseYear)}{row('explain.cagr',e.cagr&&`${num(Number(e.cagr)*100,4)}%`)}{row('explain.cmgr',e.cmgr&&`${num(Number(e.cmgr)*100,4)}%`)}
   {row('explain.grade',e.grade)}{row('explain.gradeWeight',e.gradeWeight&&num(e.gradeWeight,2))}{row('explain.joining',e.joining&&date(e.joining))}{row('explain.probationEnd',e.probationEnd&&date(e.probationEnd))}
   {row('explain.targetStart',e.targetStart&&date(e.targetStart))}{row('explain.effectiveMonths',e.effectiveMonths)}{row('explain.strength',e.strengthScore&&num(e.strengthScore,4))}
   {row('explain.remainingTarget',e.cell?.remaining&&num(e.cell.remaining))}
   {row('explain.seasonality',e.seasonality&&`${e.seasonality.level}${e.seasonality.lowConfidence?' ⚠':''}`)}{row('explain.config',e.configVersion)}
   {d.line.warnings?.length?<><dt>{t('explain.warnings')}</dt><dd><Flags list={d.line.warnings}/></dd></>:null}
  </dl>:null}
 </aside>;
}
function Menu({label,children}){
 const ref=useRef(null);
 return <details className="menu" ref={ref}><summary>{label} ▾</summary><div className="menu-pop" onClick={e=>{if(e.target.closest('[data-close]'))ref.current.open=false;}}>{children}</div></details>;
}
// The info block (key / value) and the read-only seasonality of the company-channel, side by side.
function TopBlocks({d,t,num,date,company,cy}){
 const i=d.info,s=d.seasonality;if(!i)return null;
 const notes=[cy.period&&(cy.period.from!==1||cy.period.to!==12)?py(t,cy.period,i.year):null,i.notes?.provisional?`${t('common.provisional')}: ${t('col.ytdThrough',{date:date(i.notes.cutoff)})}`:null,
  i.notes?.sentAt?t('split.send.sentAt',{date:date(i.notes.sentAt)}):null].filter(Boolean).join(' · ');
 const kv=[['plan',<bdi>{i.plan}</bdi>],['year',<bdi dir="ltr">{i.year}</bdi>],['company',company(i.company)],['channel',i.channel],['level',t('node.'+i.level)],['owner',i.owner?<bdi>{i.owner}</bdi>:'—'],['status',<Chip kind="scope" value={i.status}/>],['notes',notes||'—']];
 return <div className="xl-top">
  <KvTable rows={kv} label={t('split.info.title')}/>
  {s?<table className="xl-mini xl-season"><caption>{t('split.season.title')}{s.level&&s.level!=='COMPANY_CHANNEL'?<small className="sub"> · {t('split.season.level.'+s.level)}</small>:null}</caption>
   <thead><tr><th scope="col">{t('split.col.month')}</th><th scope="col" className="n">{t('split.col.pct')}</th></tr></thead>
   <tbody>{s.months.map(m=><tr key={m.month}><th scope="row">{t('month.'+m.month)}</th><td className="n">{num(fixed(D(m.pct),2),2)}</td></tr>)}</tbody>
   <tfoot><tr><th scope="row">{t('alloc.total')}</th><td className="n">{s.total?num(fixed(D(s.total),2),2):'—'} {s.ok?<span className="xl-ok">{t('split.season.ok')}</span>:<span className="xl-bad">⚠</span>}</td></tr></tfoot></table>:null}
 </div>;
}
// D-91: the same grid read-only for Reviews (`readOnly`): no editing, no Fill / Send / Submit / Act as; `marks`
// (reviewMarks of the server's problems: rowId → red | amber | path) colour the problem rows and the path to them,
// and a "Problems only" filter shows just those rows.
export default function PlanningTable({api,cycleId,nodeId,onOpen,onTab,onGo,roots=[],role,focus=null,readOnly=false,marks=null,hideHead=false}){
 const {t,num,date,company,locale,grade}=useT(),act=useAction(),rtl=locale==='ar';
 const [d,setD]=useState(null),[cell,setCell]=useState(null),[draft,setDraft]=useState({}),[q,setQ]=useState('');
 const [saving,setSaving]=useState(null),[open,setOpen]=useState({}),autosaveRef=useRef(null);   // autosave state, expanded rows
 const [preview,setPreview]=useState(null),[explain,setExplain]=useState(null),[take,setTake]=useState('');
 const [sel,setSel]=useState(null),[filter,setFilter]=useState({grade:'',company:'',far:'',problems:false});
 const noAct=x=>x&&{...x,canAct:false};
 const ro=r=>readOnly?{...r,editable:false,submit:null,send:null,node:{...r.node,slot:noAct(r.node.slot)},rows:r.rows.map(x=>x.slot?{...x,slot:noAct(x.slot)}:x)}:r;
 const undo=useRef([]),focusSnap=useRef(null),gridRef=useRef(null);   // Ctrl+Z history (this session), the draft when a cell got focus
 const load=async(cellId=cell)=>{const r=ro(await api(`cycles/${cycleId}/scopes/${nodeId}${cellId?'?cell='+cellId:''}`));setD(r);setCell(r.cell);setDraft({});setPreview(null);setTake('');setSel(null);undo.current=[];return r;};
 useEffect(()=>{act.run(()=>load(focus?.cell||null));},[nodeId]);
 // D-90: opened from "Fix it" on Submit — select the row, scroll to it and put the cursor in the column to fix
 const focused=useRef(false);
 useEffect(()=>{if(!d||!focus?.row||focused.current)return;focused.current=true;setSel(focus.row);
  requestAnimationFrame(()=>{const tr=gridRef.current?.querySelector(`[data-row="${focus.row}"]`);if(!tr)return;tr.scrollIntoView({block:'center'});
   const el=tr.querySelector(`[data-c="${focus.col==='reason'?2:focus.col==='volume'?0:1}"]`);el?.focus();});},[d]);
 const changed=Object.keys(draft).length,dirty=changed>0;useUnsavedChanges(dirty);
 // drafts save themselves 1.5 s after the last change (the server recomputes everything)
 useEffect(()=>{if(!dirty)return;const h=setTimeout(()=>autosaveRef.current?.(),1500);return ()=>clearTimeout(h);},[draft]);
 if(!d)return <Notice error={act.error}/>;
 const cy=d.cycle,dp=cy.moneyDecimals??2,vdp=cy.volumeDecimals??2,asp=dec(d.scopeAsp),cur=cy.currency,unit=d.balance?.unit||d.cells.find(x=>x.id===cell)?.unit||'';
 const year=n=>Number((cy.effectiveCutoff||'2026').slice(0,4))+1+n;
 const yl=n=>py(t,cy.period,year(n));   // labels carry the plan period (D-82)
 const cellRef=d.cells.find(x=>x.id===cell)||d.cells[0],cellLabel=`${company(cellRef.company)} ${cellRef.channel}`;
 const fmt=(x,p=dp)=>x===null||x===undefined?'—':num(fixed(dec(x),p),p);
 const fmt0=x=>x===null||x===undefined?'—':num(fixed(dec(x),0),0);
 const pctTxt=x=>x===null||x===undefined?'—':`${cmp(x,0n)>0?'+':''}${num(fixed(x,1),1)}%`;
 // Live figures of a row: the draft (typed value, or volume at the scope ASP) else the saved plan.
 const live=x=>{const r=draft[x.id];
  if(!r||r.raw===undefined)return {value:dec(x.plan?.value),volume:dec(x.plan?.volume),typed:null,changed:!!r};
  if(r.raw==='')return {value:null,volume:null,typed:r.typed,changed:true};
  try{const p=planFromInput(r.typed==='volume'?{volume:r.raw}:{value:r.raw},asp,{moneyDecimals:dp});return {value:p.value,volume:p.volume,typed:r.typed,changed:true};}
  catch{return {value:null,volume:null,typed:r.typed,changed:true,error:true};}};
 const balOf=dr=>d.balance?balance({assigned:d.balance.assigned===null?null:{value:dec(d.balance.assigned),volume:dec(d.balance.volume?.assigned??null)},
  children:d.rows.map(x=>{const l=dr(x);return {value:l.value,volume:l.volume,unit};}),referenceAsp:asp,tolerance:cy.tolerance?.value??'0.01',volumeTolerance:cy.tolerance?.volume??'0'}):null;
 const bal=balOf(live);
 // one bar per company-channel; this cell's bar follows the typing
 const bars=(d.balances||[]).map(b=>b.cell===cell&&bal?{cell,assigned:bal.assigned,distributed:bal.distributed,remaining:bal.remaining,ok:bal.ok}:b);
 const barCell=id=>{const x=d.cells.find(y=>y.id===id);return x?`${company(x.company)} ${x.channel} (${cur})`:'';};
 const barText=(st,b,id)=>t('split.bar.'+st,{cell:barCell(id),assigned:fmt(b.assigned),split:fmt(b.distributed),left:fmt(b.remaining===null||b.remaining===undefined?null:absD(dec(b.remaining)))});
 const ready=sendReadiness(bars,{dirty});
 const warnsOf=(x,l)=>planWarnings({value:l.value,volume:l.volume,typed:l.typed||'value',forecast:x.columns.forecast.value,closed:x.columns.closed.value,lastVolume:x.columns.closed.volume??x.columns.actual2025.volume},d.planWarning);
 const farOf=x=>warnsOf(x,live(x)).filter(w=>w.code==='ABOVE'||w.code==='BELOW');
 const noteOf=x=>draft[x.id]?.justification??x.plan?.justification??'';
 // what an editable cell shows: the text being typed in that column, else the live figure
 const inputOf=(x,col)=>{const r=draft[x.id];if(r&&r.raw!==undefined&&r.typed===col)return r.raw;const v=col==='volume'?live(x).volume:live(x).value;return v===null?'':fixed(v,col==='volume'?vdp:dp);};
 const edit=(id,patch)=>setDraft(x=>({...x,[id]:{...(x[id]||{}),...patch}}));
 // Ctrl+Z: one step per cell visit (the draft as it was when the cell got focus), per paste and per Fill for me
 const remember=()=>{if(focusSnap.current){undo.current.push(focusSnap.current);focusSnap.current=null;}};
 const pushUndo=()=>{undo.current.push(draft);focusSnap.current=null;};
 const doUndo=()=>{const prev=undo.current.pop();if(prev!==undefined){setDraft(prev);act.setMessage(t('split.undone'));}};
 const rowsOf=dr=>Object.entries(dr).map(([child,r])=>{const row=d.rows.find(y=>y.id===child),j=r.justification??row.plan?.justification??null;
   if(r.raw===undefined)return {child,value:row.plan?.value??null,justification:j};
   if(r.raw==='')return {child,value:null};
   return r.typed==='volume'?{child,volume:r.raw,justification:j}:{child,value:r.raw,justification:j};});
 // Save the draft quietly; what was typed while saving stays as the new draft.
 const save=async()=>{const snap=draft;if(!Object.keys(snap).length||!d.editable||saving==='saving'||d.rows.some(x=>live(x).error))return;
  setSaving('saving');act.setError('');
  try{const r=await api(`cycles/${cycleId}/scopes/${nodeId}/allocations`,{method:'POST',data:{cell,version:d.scope?.version??1,rows:rowsOf(snap)}});
   setD(await api(`cycles/${cycleId}/scopes/${nodeId}?cell=${cell}`));setDraft(cur=>Object.fromEntries(Object.entries(cur).filter(([k,v])=>v!==snap[k])));setSaving('saved');
   if(r?.absorbed)act.setMessage(t('alloc.rounding.done',{amount:fmt(r.absorbed.amount),cur,name:r.absorbed.name}));}
  catch(e){setSaving(null);act.setError(e.message);}};
 autosaveRef.current=save;
 const send=()=>act.run(async()=>{const r=await api(`cycles/${cycleId}/scopes/${nodeId}/send`,{method:'POST',data:{}});await load();act.setMessage(t('split.send.sent',{names:r.sentTo.join(', ')}));});
 const toggle=x=>{if(open[x.id]){setOpen(o=>({...o,[x.id]:null}));return;}setOpen(o=>({...o,[x.id]:'loading'}));
  api(`cycles/${cycleId}/scopes/${x.id}?cell=${cell}`).then(r=>setOpen(o=>({...o,[x.id]:r.rows}))).catch(e=>{setOpen(o=>({...o,[x.id]:null}));act.setError(e.message);});};
 const acting=(id,action,name,roleN)=>act.run(async()=>{await api(`cycles/${cycleId}/scopes/${id}/acting`,{method:'POST',data:{action}});
  if(action==='start'&&id!==nodeId)onOpen?.(id);else await load();},action==='start'?t('alloc.acting.started',{role:roleN,name}):t('alloc.acting.stopped',{name}));
 const runAssist=method=>act.run(async()=>setPreview(await api(`cycles/${cycleId}/scopes/${nodeId}/assist`,{method:'POST',data:{cell,method}})));
 // Apply drafted values and say right away how they compare with the target (no surprise "over-allocated").
 const applyValues=(values,label)=>{pushUndo();const nd={...draft};for(const [id,v] of Object.entries(values))nd[id]={...(nd[id]||{}),raw:v===null?'':fixed(v,dp),typed:'value'};
  setDraft(nd);setPreview(null);setTake('');
  const b=balOf(x=>nd[x.id]?.raw!==undefined?{value:dec(nd[x.id].raw||null),volume:null}:{value:dec(x.plan?.value),volume:null});
  if(b?.assigned!==null&&b?.assigned!==undefined&&label){const diff=absD(b.remaining);act.setMessage(t(b.ok?'autofill.after.ok':cmp(b.remaining,0n)<0?'autofill.after.over':'autofill.after.under',{name:label,total:fmt(b.distributed),diff:fmt(diff)}));}
  else act.setMessage(t('alloc.fix.done'));};
 const previewName=m=>m==='SCALE'?t('alloc.fix.scale'):t('assist.'+m);
 const applyPreview=()=>applyValues(Object.fromEntries(preview.rows.map(r=>[r.child,dec(r.value)])),previewName(preview.method));
 // One-click fixes: scale every filled row so the total matches the target, or move the difference onto one row.
 const scaleToFit=()=>{const filled=d.rows.filter(x=>live(x).value!==null);const p=proportional(bal.assigned,filled.map(x=>live(x).value),dp);
  setPreview({method:'SCALE',rows:filled.map((x,i)=>({child:x.id,name:x.name,value:p.values[i],current:live(x).value}))});};   // preview first (D-78)
 const takeFrom=id=>{const x=d.rows.find(r=>r.id===id),v=(live(x).value??0n)+bal.remaining;
  if(v<0n){act.setError(t('alloc.fix.negative',{name:x.name}));return;}applyValues({[id]:v},null);};
 // Export to Excel: the server writes the workbook (this scope and the scopes below it, one sheet each)
 const exportXlsx=()=>act.run(async()=>{const res=await fetch(apiUrl(`cycles/${cycleId}/scopes/${nodeId}/export?lang=${locale}`),{headers:role?{'x-stap-role':role}:{}});
  if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||res.statusText);
  const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download=fileName(`STAP-split-${d.node.name}.xlsx`);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
 const kind=d.summary.childType||'EMPLOYEE_ASSIGNMENT',leafScope=kind==='EMPLOYEE_ASSIGNMENT';
 const slot=d.node.slot||{},roleName=s=>t('alloc.role.'+s.actingAs);
 const hint=!d.editable?(slot.empty&&!slot.acting?t('alloc.acting.readOnly',{slot:t('alloc.slot.'+slot.actingAs)}):t('alloc.hint.readOnly')):t(leafScope?'alloc.hint.leaf':'alloc.hint.teams',{cell:cellLabel});
 const absorbLimit=dec(cy.tolerance?.absorb??'1');
 // D-75: nothing to split → no gap line; a leftover within the absorb limit is rounding, put on the largest row on save
 const rounding=bal&&bal.remaining!==null&&!bal.ok&&cmp(absD(bal.remaining),absorbLimit)<=0,gap=bal&&!bal.ok&&!rounding;
 const over=bal&&bal.status==='OVER_ALLOCATED';
 const anyPlan=d.rows.some(x=>live(x).value!==null),totalPlan=bal&&anyPlan?bal.distributed:null,totalVar=variance(totalPlan,dec(d.node.columns.forecast.value)).pct;
 const totalVol=anyPlan?bal?.volume?.distributed??null:null;
 const gapPct=bal&&bal.assigned?fixed(absD(mul(div(bal.remaining,bal.assigned),D('100'))),1):null;
 const vlText=(w,x)=>t('warn.VOLUME_LOOKS_LIKE_VALUE',{volume:num(fixed(live(x).volume,0),0),unit,ratio:num(fixed(w.ratio,0),0),last:num(fixed(w.lastVolume,0),0)});

 // Column filters (grade, company, far from forecast) and the person search; no pagination (a scope is small).
 const gradeOf=x=>x.member?.grade?grade(x.member.grade):t('alloc.rowKind.'+x.type);
 const grades=[...new Set(d.rows.map(gradeOf))];
 const rows=d.rows.filter(x=>(!q||x.name.toLowerCase().includes(q.toLowerCase()))&&(!filter.grade||gradeOf(x)===filter.grade)
  &&(!filter.far||(filter.far==='far'?farOf(x).length>0:farOf(x).length>0&&!String(noteOf(x)).trim()))&&(!filter.problems||!!marks?.[x.id]));
 const markOf=id=>marks?.[id]||null,nMarked=marks?d.rows.filter(x=>marks[x.id]).length:0;
 const markDot=id=>{const m=markOf(id);return m?<span className={'rv-dot rv-'+m} role="img" aria-label={t('split.mark.'+m)} title={t('split.mark.'+m)}/>:null;};
 const filtered=rows.length!==d.rows.length;
 const focusCell=(r,c)=>{const el=gridRef.current?.querySelector(`[data-r="${r}"][data-c="${c}"]`);if(el){el.focus();return true;}return false;};

 // Why Submit is not possible yet (D-74): every reason at once, from the server (same check as Submit), plus unsaved
 // changes; reasons inside a level submitted with this one are grouped per level. Each line offers its fix.
 const blockersRaw=act.details?.problems||d.submit?.blockers||[];
 const cellName=b=>b.company?`${company(b.company)} ${b.channel}`:'';
 const pctOf=b=>b.pct===null||b.pct===undefined?'—':num(fixed(D(b.pct),1),1);
 const reasonText=b=>{switch(b.code){
  case 'NOT_RECONCILED':return t('block.'+b.direction,{cell:cellName(b),amount:fmt(b.amount),cur,pct:pctOf(b)});
  case 'NO_ASSIGNED_TARGET':return t('block.NO_ASSIGNED_TARGET',{cell:cellName(b),parent:b.parent?.name||''});
  case 'MISSING_ALLOCATION':return t('block.MISSING_ALLOCATION',{cell:cellName(b),name:b.name||''});
  case 'ACT_AS_FIRST':return t('block.ACT_AS_FIRST',{name:b.name||''});
  case 'STAGE':return t('block.STAGE',{status:t('status.'+b.status)});
  case 'ALREADY_SUBMITTED':return t('block.ALREADY_SUBMITTED',{status:t('scope.'+b.status)});
  case 'CHILDREN_WAITING':return t('split.block.children',{n:b.n,names:b.names});
  default:return b.messages?.[locale]||(t('block.'+b.code)!=='block.'+b.code?t('block.'+b.code):b.message);}};
 const fixBtn=(label,fn)=><button className="ghost small" disabled={act.busy} onClick={fn}>{label}</button>;
 const fixOf=b=>{
  if(b.code==='NOT_RECONCILED'&&b.cell===cell&&d.editable&&anyPlan)return fixBtn(t('block.fix.scale'),scaleToFit);
  if(b.cell&&b.cell!==cell&&b.code==='NOT_RECONCILED')return fixBtn(t('block.fix.openCell',{cell:cellName(b)}),()=>act.run(()=>load(b.cell)));
  if(b.code==='NO_ASSIGNED_TARGET'&&b.parent?.id)return fixBtn(t('alloc.openName',{name:b.parent.name}),()=>onOpen?.(b.parent.id));
  if(b.code==='ACT_AS_FIRST'&&slot.canAct)return fixBtn(t('alloc.slot.act.'+slot.actingAs),()=>acting(nodeId,'start',d.node.name,roleName(slot)));
  return null;};
 // Things to check (D-75): never blocking, shown apart from the blockers; far rows are amber in the grid instead.
 const flagList=(d.submit?.flags||[]).filter(f=>f.code!=='FAR_FROM_FORECAST');
 const flagText=f=>t('flag2.'+f.code,{name:f.name||'',cell:cellName(f),amount:f.code==='VOLUME_DIFFERS'||f.code==='ROUNDING_LEFTOVER'?fmt(f.amount,vdp):fmt(f.amount),cur,unit:f.unit||'',worth:fmt(f.worth),given:fmt(f.given),pct:f.pct===null||f.pct===undefined?'—':pctTxt(D(f.pct)).replace('%',''),basis:f.basis?t('flag2.basis.'+f.basis):''});
 const groups=new Map(),top=[];
 for(const b of blockersRaw){if(b.within){if(!groups.has(b.within.id))groups.set(b.within.id,{id:b.within.id,name:b.within.name,items:[]});groups.get(b.within.id).items.push(b);}else top.push(b);}
 const groupText=g=>{const p=[],miss=g.items.filter(b=>b.code==='MISSING_ALLOCATION').length;if(miss)p.push(t('block.g.missing',{n:miss}));
  for(const b of g.items.filter(b=>b.code==='NOT_RECONCILED'))p.push(t(b.direction==='OVER'?'block.g.over':'block.g.under',{amount:fmt(b.amount),cur}));
  if(g.items.some(b=>b.code==='NO_ASSIGNED_TARGET'))p.push(t('block.g.noTarget'));
  return t('block.group',{name:g.name,items:p.join(' · ')});};
 const groupFix=g=>{const s=d.rows.find(r=>r.id===g.id)?.slot;
  if(g.items.some(b=>b.code==='NO_ASSIGNED_TARGET'))return null;   // fill that team's row on this page
  if(s?.empty&&s.canAct&&!s.acting)return fixBtn(t('alloc.slot.act.'+s.actingAs),()=>acting(g.id,'start',g.name,roleName(s)));
  return fixBtn(t('block.fix.open'),()=>onOpen?.(g.id));};
 // live version of the one check the page can see while typing: this cell's gap (D-98: a reason is optional)
 const liveGap=dirty&&gap?[{code:'NOT_RECONCILED',direction:over?'OVER':'UNDER',amount:absD(bal.remaining),pct:gapPct,cell}]:[];
 // levels below that are not approved yet: one line with their names, not one line each
 const waitingKids=top.filter(b=>b.code==='CHILD_NOT_APPROVED'),topRest=top.filter(b=>b.code!=='CHILD_NOT_APPROVED');
 const waitLine=waitingKids.length?[{code:'CHILDREN_WAITING',n:waitingKids.length,names:waitingKids.map(b=>b.name).join(locale==='ar'?'، ':', ')}]:[];
 const items=[...(dirty?[{code:'UNSAVED'}]:[]),...liveGap,...waitLine,...topRest.filter(b=>!(liveGap.length&&b.code==='NOT_RECONCILED'&&b.cell===cell))],nBlock=items.length+groups.size;
 const showCheck=!!d.submit&&!(blockersRaw.length===1&&blockersRaw[0].code==='NOT_OWNER');
 const steps=d.steps&&d.steps.below.total>0?d.steps:null;
 const byRole=s=>t('node.'+(s?.by||'DIRECTOR'));
 // Who splits a row and where it stands, under its name (D-78); an empty slot offers "Plan it myself" as a button.
 const rowStatus=x=>{const s=x.slot;if(!x.isScope)return null;const st=x.scopeStatus||'NOT_STARTED';
  if(s?.empty&&st==='APPROVED')return <small className="row-status ok">✓ {t('alloc.autoApproved',{role:byRole(s)})}</small>;
  if(s?.empty&&s.acting)return <small className="row-status">{t('alloc.slot.actingBy',{name:s.acting.name||'',role:roleName(s)})} · {t('scope.'+st)}</small>;
  if(s?.empty)return <small className="row-status">{t('alloc.slot.'+s.actingAs)}{s.canAct?<button className="small act-btn" disabled={act.busy} onClick={e=>{e.stopPropagation();acting(x.id,'start',x.name,roleName(s));}}>{t('alloc.slot.act.'+s.actingAs)}</button>:null}</small>;
  return <small className="row-status">{s?.holder?<bdi>{s.holder}</bdi>:null}{s?.holder?' · ':''}{t('scope.'+st)}{['SUBMITTED','APPROVED'].includes(st)?' ✓':''}</small>;};
 const flagReason=w=>w.basis==='FORECAST'?t('flag.reasonForecast',{pct:pctTxt(w.pct),y:yl(0)}):t('flag.reasonClosed',{pct:pctTxt(w.pct),y:yl(-1)});

 // Excel keys on an editable cell: arrows / Enter / Tab move (and confirm), Esc cancels the cell, Ctrl+Z undoes.
 const keyOf=(ri,ci)=>e=>{
  if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'){e.preventDefault();doUndo();return;}
  if(e.key==='Escape'){e.preventDefault();const id=rows[ri].id,snap=focusSnap.current??draft;setDraft(cur=>{const n={...cur};if(snap[id])n[id]=snap[id];else delete n[id];return n;});focusSnap.current=null;e.target.blur();return;}
  const el=e.target,all=el.selectionStart===0&&el.selectionEnd===el.value.length,atStart=el.selectionStart===0&&el.selectionEnd===0,atEnd=el.selectionStart===el.value.length;
  const fwd=rtl?'ArrowLeft':'ArrowRight',back=rtl?'ArrowRight':'ArrowLeft',last=EDIT_COLS.length-1;
  let to=null;
  if(e.key==='ArrowDown'||(e.key==='Enter'&&!e.shiftKey))to=[ri+1,ci];
  else if(e.key==='ArrowUp'||(e.key==='Enter'&&e.shiftKey))to=[ri-1,ci];
  else if(e.key==='Tab')to=e.shiftKey?(ci>0?[ri,ci-1]:[ri-1,last]):(ci<last?[ri,ci+1]:[ri+1,0]);
  else if(e.key===fwd&&(all||atEnd))to=[ri,ci+1];
  else if(e.key===back&&(all||atStart))to=[ri,ci-1];
  if(to&&focusCell(to[0],to[1]))e.preventDefault();
  else if(e.key==='Enter')e.preventDefault();
 };
 const changeOf=(x,col)=>v=>{remember();edit(x.id,col==='reason'?{justification:v}:{raw:v,typed:col});};
 // A column copied from Excel (one number per line) fills this row and the ones below it, in this column.
 const pasteOf=(ri,col)=>e=>{const text=e.clipboardData?.getData('text')??'';const lines=text.replace(/\r/g,'').split('\n');while(lines.length&&lines.at(-1).trim()==='')lines.pop();
  if(lines.length<=1&&!text.includes('\t'))return;   // one value: the browser pastes it
  e.preventDefault();pushUndo();
  const p=col==='volume'?vdp:dp,nd={...draft};let n=0;
  let neg=0;lines.forEach((ln,k)=>{const x=rows[ri+k];if(!x)return;const v=ln.split('\t')[0];if(/^\s*[-−(]/.test(v)){neg++;return;}   // D-98: a negative is refused, never turned positive
   nd[x.id]={...(nd[x.id]||{}),raw:clean(v.replace(/,/g,''),p),typed:col};n++;});
  setDraft(nd);act.setMessage(t('split.pasted',{n}));if(neg)act.setError(t('split.negative.pasted',{n:neg}));};
 const negTyped=()=>act.setError(t('split.negative.typed'));   // D-98: input hygiene only — a target cannot be negative
 const cellProps=(ri,ci)=>({'data-r':ri,'data-c':ci});
 const onCellFocus=x=>()=>{focusSnap.current=draft;setSel(x.id);};
 const line=(x,ri)=>{
  const l=live(x),warns=warnsOf(x,l),far=warns.filter(w=>w.code==='ABOVE'||w.code==='BELOW'),vlike=warns.find(w=>w.code==='VOLUME_LOOKS_LIKE_VALUE');
  const flags=(x.member?.warnings||[]).filter(f=>SHOWN_FLAGS.includes(f)),vf=variance(l.value,dec(x.columns.forecast.value)).pct;
  const childOver=x.childBalance?.status==='OVER_ALLOCATED',note=noteOf(x),farRow=far.length>0;
  const c=x.columns,ed=d.editable,cls=['xl-row',far.length?'far':'',sel===x.id?'sel':'',l.changed?'changed':'',markOf(x.id)?'mark-'+markOf(x.id):''].filter(Boolean).join(' ');
  return <Fragment key={x.id}>
   <tr className={cls} data-row={x.id}>
    <th scope="row" className="xl-person" onClick={()=>setSel(s=>s===x.id?null:x.id)}><div className="name-cell">{markDot(x.id)}
     {x.hasChildren?<button type="button" className="link expand" aria-expanded={!!open[x.id]} aria-label={t(open[x.id]?'split.collapse':'split.expand',{name:x.name})} onClick={e=>{e.stopPropagation();toggle(x);}}>{open[x.id]?'▾':'▸'}</button>:<span className="expand"/>}
     <div className="name-text">{x.hasChildren&&onOpen?<button className="link" onClick={e=>{e.stopPropagation();onOpen(x.id);}}><bdi>{x.name}</bdi> ›</button>:<bdi>{x.name}</bdi>}{rowStatus(x)}</div>
     {x.member?<button className="link small" onClick={e=>{e.stopPropagation();setExplain(x.member.id);}}>{t('alloc.why')}</button>:null}
     {flags.length?<span className="info-icon" tabIndex={0} role="img" aria-label={flags.map(f=>t('flag.'+f)).join(', ')} data-tip={flags.map(f=>t('flag.'+f)).join(' · ')}>ⓘ</span>:null}
    </div></th>
    <td className="xl-calc">{gradeOf(x)}</td>
    <td className="xl-calc">{company(cellRef.company)}</td>
    <td className="xl-calc n">{fmt0(c.actual2025.volume)}</td><td className="xl-calc n">{fmt0(c.actual2025.value)}</td>
    <td className="xl-calc n">{fmt0(c.closed.volume)}</td><td className="xl-calc n">{fmt0(c.closed.value)}</td>
    <td className="xl-calc n">{fmt0(c.forecast.value)}</td>
    {ed?<td className="xl-edit"><NumberInput value={inputOf(x,'volume')} dp={vdp} warn={!!vlike} label={`${t('split.col.tVol')} · ${x.name}`} grid={cellProps(ri,0)} onFocus={onCellFocus(x)} onKeyDown={keyOf(ri,0)} onPaste={pasteOf(ri,'volume')} onNegative={negTyped} onChange={changeOf(x,'volume')}/></td>
     :<td className="xl-lock n">{fmt(l.volume,vdp)}</td>}
    <td className="xl-lock n" title={t('split.aspLocked')}>{fmt(x.plan?.asp??d.scopeAsp,2)}</td>
    {ed?<td className="xl-edit"><NumberInput value={inputOf(x,'value')} dp={dp} label={`${t('split.col.tVal')} · ${x.name}`} grid={cellProps(ri,1)} onFocus={onCellFocus(x)} onKeyDown={keyOf(ri,1)} onPaste={pasteOf(ri,'value')} onNegative={negTyped} onChange={changeOf(x,'value')}/></td>
     :<td className="xl-lock n">{fmt(l.value)}</td>}
    <td className={'xl-calc n'+(far.length?' xl-amber':'')}>{pctTxt(vf)}{far.map((w,i)=><span key={i} className="flag-icon" tabIndex={0} role="img" aria-label={flagReason(w)} data-tip={flagReason(w)}> ⚠</span>)}
     {vlike?<span className="flag-icon" tabIndex={0} role="img" aria-label={vlText(vlike,x)} data-tip={vlText(vlike,x)}> ⚠</span>:null}
     {childOver?<span className="flag-icon" tabIndex={0} role="img" aria-label={t('balance.OVER_ALLOCATED')} data-tip={t('warn.childOver',{distributed:fmt(x.childBalance.distributed),over:fmt(-dec(x.childBalance.remaining))})}> ⚠</span>:null}</td>
    {ed?<td className={'xl-edit xl-reason'+(farRow&&!String(note).trim()?' xl-amber need':'')}><input className="xl-in xl-text" value={note} aria-label={`${t('split.col.reason')} · ${x.name}`} placeholder={farRow?t('split.reason.optional'):''}
      {...cellProps(ri,2)} onFocus={e=>{e.target.select();onCellFocus(x)();}} onKeyDown={keyOf(ri,2)} onChange={e=>changeOf(x,'reason')(e.target.value)}/></td>
     :<td className={'xl-lock xl-reason'+(far.length?' xl-amber':'')}>{note?<bdi>{note}</bdi>:''}</td>}
   </tr>
   {open[x.id]==='loading'?<tr className="sub-row"><td colSpan={13} className="sub">{t('split.loading')}</td></tr>
    :Array.isArray(open[x.id])?open[x.id].map(y=><tr key={y.id} className={'sub-row'+(markOf(y.id)?' mark-'+markOf(y.id):'')}><th scope="row" className="xl-person"><span className="sub-name">{markDot(y.id)}↳ <bdi>{y.name}</bdi></span></th>
     <td>{gradeOf(y)}</td><td>{company(cellRef.company)}</td>
     <td className="n">{fmt0(y.columns.actual2025.volume)}</td><td className="n">{fmt0(y.columns.actual2025.value)}</td><td className="n">{fmt0(y.columns.closed.volume)}</td><td className="n">{fmt0(y.columns.closed.value)}</td><td className="n">{fmt0(y.columns.forecast.value)}</td>
     <td className="n">{fmt(y.plan?.volume,vdp)}</td><td className="n">{fmt(y.plan?.asp,2)}</td><td className="n">{fmt(y.plan?.value)}</td><td className="n">{pctTxt(variance(dec(y.plan?.value),dec(y.columns.forecast.value)).pct)}</td><td>{y.plan?.justification?<bdi>{y.plan.justification}</bdi>:''}</td></tr>):null}
   {vlike&&ed?<tr className="warn-row"><td colSpan={13}><div className="warn-text"><span>⚠ {vlText(vlike,x)}</span></div></td></tr>:null}
  </Fragment>;};

 // One scope selector (D-78): the top scopes, the path, this scope and the levels below it that have their own split.
 const scopeOpts=[],seenOpt=new Set(),addOpt=(id,name,depth)=>{if(!seenOpt.has(id)){seenOpt.add(id);scopeOpts.push({id,name,depth});}};
 roots.filter(r=>r.id!==nodeId&&!d.path.some(p=>p.id===r.id)).forEach(r=>addOpt(r.id,r.name,0));
 d.path.forEach((p,i)=>addOpt(p.id,p.name,i));addOpt(nodeId,d.node.name,d.path.length);
 d.rows.filter(x=>x.hasChildren).forEach(x=>addOpt(x.id,x.name,d.path.length+1));
 const sent=['SUBMITTED','UNDER_REVIEW','APPROVED','LOCKED'].includes(d.scope?.status),autoOk=slot.empty&&d.scope?.status==='APPROVED';
 const todo=d.editable&&bal?.assigned!==null&&bal?.assigned!==undefined?t('alloc.todo',{amount:fmt(bal.assigned),cur,n:d.rows.length,kind:t('alloc.kind.'+kind)}):autoOk?null:sent?t('alloc.todo.sent.'+d.scope.status):hint;
 // the monthly split under the grid: the selected row, else the whole scope (server figures of the saved values)
 const selRow=sel&&d.rows.find(x=>x.id===sel),mon=selRow?d.monthly?.rows?.[sel]:d.monthly?.scope;
 const selDirty=selRow?!!draft[sel]:dirty;
 const state=splitState({editable:d.editable,noTarget:!!d.noTarget,bar:bars.find(b=>b.cell===cell),sentAt:d.send?.sentAt});
 return <section className="alloc xl" data-state={state}>
  {slot.empty&&slot.acting?.mine?<div className="acting-banner" role="status">
   <span>ⓘ {t('alloc.acting.banner',{role:roleName(slot),name:d.node.name,date:date(slot.acting.since)})}</span>
   <span className="grow"/>
   <ConfirmButton className="ghost" label={t('alloc.acting.stop',{role:roleName(slot)})} confirm={t('alloc.acting.stopConfirm',{name:d.node.name})} disabled={act.busy||dirty} onConfirm={()=>acting(nodeId,'stop',d.node.name,roleName(slot))}/>
  </div>:null}
  <header className="alloc-head">
   <div className="alloc-nav">
    {d.path.at(-1)&&!hideHead?<button className="link back" onClick={()=>onOpen?.(d.path.at(-1).id)}>← {t('alloc.backTo',{name:d.path.at(-1).name})}</button>:null}
    {hideHead?null:<h2 className="xl-title"><bdi>{d.node.name}</bdi></h2>}
    <span className="grow"/>
    {scopeOpts.length>1?<label className="scope-pick">{t('alloc.scopePath')}
     <select value={nodeId} onChange={e=>e.target.value&&e.target.value!==nodeId&&onOpen?.(e.target.value)}>{scopeOpts.map(o=><option key={o.id} value={o.id}>{'  '.repeat(o.depth)+o.name}</option>)}</select></label>:null}
   </div>
   <p className="todo">{todo??''}{slot.empty&&!slot.acting&&slot.canAct?<button className="small act-btn" disabled={act.busy} onClick={()=>acting(nodeId,'start',d.node.name,roleName(slot))}>{t('alloc.slot.act.'+slot.actingAs)}</button>:null}
    {steps?<small className="sub"> · {t('steps.below',{kind:t('alloc.kind.'+(steps.below.childType||kind)),done:steps.below.done,total:steps.below.total})}</small>:null}</p>
  </header>
  <TopBlocks d={d} t={t} num={num} date={date} company={company} cy={cy}/>
  <Notice error={act.error} message={act.message}/>

  {bars.length?<div className="split-bars" role="status" aria-live="polite" aria-label={t('split.bars')}>{bars.map(b=>{const st=barState(b),mark=st==='ok'?'✓':st==='none'?'•':'⚠';
   const pc=b.assigned&&dec(b.assigned)!==0n?Math.min(100,Number(fixed(mul(div(dec(b.distributed)??0n,dec(b.assigned)),D('100')),1))):0;
   return <button key={b.cell} type="button" className={'split-bar sb-'+st+(b.cell===cell?' current':'')} aria-pressed={b.cell===cell} disabled={dirty&&b.cell!==cell} onClick={()=>b.cell!==cell&&act.run(()=>load(b.cell))}>
    <span className="sb-text"><span aria-hidden="true">{mark}</span> {barText(st,b,b.cell)}</span><span className="sb-progress" aria-hidden="true"><span style={{width:pc+'%'}}/></span></button>;})}</div>:null}

  {d.noTarget?<div className="no-target">⚠ {d.noTarget.parent?<>{t('alloc.noTarget',{parent:d.noTarget.parent.name})} <button className="link" onClick={()=>onOpen?.(d.noTarget.parent.id)}>{t('alloc.openName',{name:d.noTarget.parent.name})} ›</button></>:t('alloc.noTargetNoParent')}</div>
  :gap&&d.editable&&anyPlan?<div className={'gap-line '+(over?'over':'under')}>
   <span>{`${over?'⚠':'ⓘ'} ${t(over?'alloc.sum.over':'alloc.sum.under',{amount:fmt(absD(bal.remaining)),cur,pct:gapPct===null?'—':num(gapPct,1)})}`}</span>
   <span className="fixes"><button className="ghost small" disabled={act.busy} onClick={scaleToFit}>{t('alloc.fix.scale')}</button>
    <label className="take">{over?t('alloc.fix.takeFrom'):t('alloc.fix.putOn')} <select value={take} onChange={e=>{const v=e.target.value;setTake(v);if(v)takeFrom(v);}}><option value="">{t('alloc.fix.choose')}</option>{d.rows.filter(x=>live(x).value!==null||!over).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label></span>
  </div>:rounding?<div className="gap-line ok"><small className="sub">{t('alloc.rounding.pending',{amount:fmt(bal.remaining),cur})}</small></div>:null}

  <div className="xl-toolbar">
   {d.editable&&!d.noTarget?<Menu label={t('alloc.autofill')}><p className="sub">{t('alloc.autofillFor',{n:d.rows.length})}</p>
    {AUTOFILL.map(m=><button key={m} data-close className="menu-item" disabled={act.busy} onClick={()=>runAssist(m)}><strong>{t('assist.'+m)}</strong><small>{t('autofill.'+m,{y:yl(-1)})}</small></button>)}</Menu>:null}
   {marks?<label className={'rv-filter'+(filter.problems?' on':'')}><input type="checkbox" checked={filter.problems} onChange={e=>setFilter(f=>({...f,problems:e.target.checked}))}/> {t('split.filter.problems')} ({nMarked})</label>:null}
   <input type="search" className="search" aria-label={t('split.searchPerson')} placeholder={t('split.searchPerson')} value={q} onChange={e=>setQ(e.target.value)}/>
   {filtered?<span className="sub">{t('split.filtered',{n:rows.length,total:d.rows.length})} <button className="link small" onClick={()=>{setQ('');setFilter({grade:'',company:'',far:'',problems:false});}}>{t('split.clearFilters')}</button></span>:null}
   <span className="grow"/>
   {d.editable?<span className="xl-save" role="status">{saving==='saving'?t('split.saving'):dirty?t('alloc.unsavedN',{n:changed}):'✓ '+t('split.saved')}</span>:<span className="xl-save">🔒 {t('split.state.locked')}</span>}
   <span className="xl-legend">{readOnly?null:<span className="lg-edit">{t('split.legend.edit')}</span>}<span className="lg-calc">{t('split.legend.calc')}</span><span className="lg-lock">{t('split.legend.lock')}</span></span>
   <button className="ghost" disabled={act.busy} onClick={exportXlsx}>{t('split.export')}</button>
  </div>

  {preview?<div className="panel autofill-preview"><div className="panel-head"><h3>{t('autofill.previewTitle',{name:previewName(preview.method)})}</h3></div><div className="panel-body">
   <p className="sub">{t('assist.preview')}</p>
   {(()=>{const pb=balOf(x=>{const r=preview.rows.find(p=>p.child===x.id);return r?{value:dec(r.value),volume:null}:live(x);});if(!pb)return null;const st=barState(pb);
    return <p className={'split-bar sb-'+st+' sb-static'}><strong>{t('split.preview.after')}</strong> {barText(st,pb,cell)}</p>;})()}
   <table className="mini"><thead><tr><th>{t('col.name')}</th><th className="n">{t('autofill.current')}</th><th className="n">{t('autofill.new')}</th></tr></thead>
    <tbody>{preview.rows.map(r=><tr key={r.child}><td><bdi>{r.name}</bdi></td><td className="n">{fmt(r.current)}</td><td className="n"><strong>{fmt(r.value)}</strong></td></tr>)}</tbody></table>
   <div className="actions"><button className="primary" onClick={applyPreview}>{t('assist.apply')}</button><button className="ghost" onClick={()=>setPreview(null)}>{t('common.cancel')}</button></div>
  </div></div>:null}

  <div className="xl-wrap" ref={gridRef}><table className="xl-grid" aria-label={t('split.grid.title')}>
   <thead><tr>
    <th scope="col" className="xl-person">{t('split.col.person')}</th>
    <th scope="col"><label className="xl-filter">{t('split.col.grade')}<select aria-label={t('split.filter.grade')} value={filter.grade} onChange={e=>setFilter(f=>({...f,grade:e.target.value}))}><option value="">{t('split.filter.all')}</option>{grades.map(g=><option key={g} value={g}>{g}</option>)}</select></label></th>
    <th scope="col"><label className="xl-filter">{t('split.col.company')}<select aria-label={t('split.filter.company')} value={filter.company} onChange={e=>setFilter(f=>({...f,company:e.target.value}))}><option value="">{t('split.filter.all')}</option><option value={cellRef.company}>{company(cellRef.company)}</option></select></label></th>
    <th scope="col" className="n">{t('split.col.volY',{y:yl(-2)})}</th><th scope="col" className="n">{t('split.col.valY',{y:yl(-2)})}</th>
    <th scope="col" className="n">{t('split.col.volY',{y:yl(-1)})}</th><th scope="col" className="n">{t('split.col.valY',{y:yl(-1)})}</th>
    <th scope="col" className="n">{t('split.col.forecastY',{y:yl(0)})}</th>
    <th scope="col" className="n xl-h-edit">{t('split.col.tVol')}<small>{unit}</small></th>
    <th scope="col" className="n">{t('split.col.asp')}<small>🔒 {cur}/{unit}</small></th>
    <th scope="col" className="n xl-h-edit">{t('split.col.tVal')}<small>{cur}</small></th>
    <th scope="col" className="n"><label className="xl-filter">{t('split.col.vsF')}<select aria-label={t('split.filter.far')} value={filter.far} onChange={e=>setFilter(f=>({...f,far:e.target.value}))}><option value="">{t('split.filter.all')}</option><option value="far">{t('split.filter.farOnly')}</option><option value="missing">{t('split.filter.noReason')}</option></select></label></th>
    <th scope="col" className="xl-reason">{t('split.col.reason')}</th>
   </tr></thead>
   <tbody>{rows.map((x,i)=>line(x,i))}{!rows.length?<tr><td colSpan={13} className="sub">{t('split.noRows')}</td></tr>:null}</tbody>
   <tfoot><tr className="xl-total">
    <th scope="row" className="xl-person">{t('alloc.total')} · {d.rows.length}</th><td/><td/>
    <td className="n">{fmt0(d.node.columns.actual2025.volume)}</td><td className="n">{fmt0(d.node.columns.actual2025.value)}</td>
    <td className="n">{fmt0(d.node.columns.closed.volume)}</td><td className="n">{fmt0(d.node.columns.closed.value)}</td><td className="n">{fmt0(d.node.columns.forecast.value)}</td>
    <td className="n">{fmt(totalVol,vdp)}</td><td className="n">{fmt(d.scopeAsp,2)}</td><td className="n">{fmt(totalPlan)}</td><td className="n">{pctTxt(totalVar)}</td>
    <td>{bal?<Chip kind="balance" value={bal.status}/>:null}</td></tr></tfoot>
  </table></div>

  <section className="xl-months" aria-live="polite">
   <h3>{selRow?<>{t('split.month.of')} <bdi>{selRow.name}</bdi></>:<>{t('split.month.scope')} <bdi>{d.node.name}</bdi></>}{selRow?<button className="link small" onClick={()=>setSel(null)}>{t('split.month.whole')}</button>:null}</h3>
   {selDirty?<p className="sub">{t('split.month.saved')}</p>:null}
   {mon?.months?<MonthTable months={mon.months} total={mon.total} unit={unit} cur={cur} fmt={fmt} vdp={vdp}/>
   :<p className="sub">{t('split.month.none.'+(mon?.note||'NO_TARGET'))}</p>}
  </section>

  {showCheck?<section className={'submit-check '+(nBlock?'blocked':'ready')} aria-live="polite">
   {nBlock?<><h3>{act.details?.problems?t('block.refused'):t('block.title',{n:nBlock})}</h3><ul>
    {items.map((b,i)=><li key={'t'+i}><span>{b.code==='UNSAVED'?t('block.UNSAVED'):reasonText(b)}</span>{b.code==='UNSAVED'?fixBtn(t('block.fix.save'),()=>save()):fixOf(b)}</li>)}
    {[...groups.values()].map(g=><li key={g.id}><span><bdi>{groupText(g)}</bdi></span>{groupFix(g)}</li>)}
   </ul></>:<p>✓ {t('block.ready')}</p>}
  </section>:null}
  {flagList.length?<details className="flags-check"><summary>ⓘ {t('flags.title',{n:flagList.length})}</summary><p className="sub">{t('flags.note')}</p>
   <ul>{flagList.map((f,i)=><li key={i}><bdi>{flagText(f)}</bdi></li>)}</ul></details>:null}
  {d.editable?<div className="alloc-actions">
   <span className="grow">{d.send?.sentAt?<small className="sub">{t('split.send.sentAt',{date:date(d.send.sentAt)})}</small>:null}</span>
   <button className="ghost" disabled={!dirty||act.busy} onClick={()=>{pushUndo();setDraft({});}}>{t('common.cancel')}</button>
   {d.send?<>{!ready.ok?<small className="send-why">{t(ready.reason,{n:ready.n})}</small>:null}<button className="primary" disabled={!ready.ok||act.busy} onClick={send}>{t('split.send')}</button></>:null}
   {/* D-90: one place to submit — the Submit page (final check, then Submit) */}
   {onGo?<button className={d.send?'ghost':'primary'} title={t('submit.gotoHint')} disabled={dirty||act.busy} onClick={()=>onGo('submit')}>{t('submit.goto')} {rtl?'←':'→'}</button>:null}
  </div>:null}
  {explain?<Explain api={api} cycleId={cycleId} member={explain} onClose={()=>setExplain(null)}/>:null}
 </section>;
}
