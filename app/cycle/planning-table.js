'use client';
// Target allocation for one scope (§13, §16; layout D-71): full width, a breadcrumb scope switcher, one labelled input
// per row (Value by default, Volume on request, always at the scope's ASP), a sticky live summary and Total row,
// amber sanity warnings, Auto-fill with a preview, expandable read-only children and a sticky action bar.
// Every figure shown while typing is a preview from the same engine functions the server uses (lib/engine); saved
// and submitted values are always recomputed on the server.
import {Fragment,useEffect,useRef,useState} from 'react';
import {useT} from '../i18n.js';
import {useUnsavedChanges} from '../ux.js';
import {Chip,Flags,Notice,useAction,download,ConfirmButton} from './common.js';
import {D,fixed,cmp,absD} from '../../lib/engine/decimal.mjs';
import {variance,planFromInput,planWarnings} from '../../lib/engine/calc.mjs';
import {balance} from '../../lib/engine/reconcile.mjs';

const COLS=['actual2024','actual2025','ytd','closed','forecast'];
const colYear={actual2024:-3,actual2025:-2,ytd:-1,closed:-1,forecast:0};
const OPTIONAL=['actual2024','actual2025','ytd','closed'];
const AUTOFILL=['USE_FORECAST','PROPORTIONAL_FORECAST','PROPORTIONAL_HISTORY','EQUAL','CLEAR'];
const SHOWN_FLAGS=['PROVISIONAL','HIRE_DATE_INFERRED','EXTREME_GROWTH','FALLBACK_CMGR','CMGR_FALLBACK_FLAT'];
const dec=s=>s===null||s===undefined||s===''?null:typeof s==='bigint'?s:D(s);
// Typing: digits and one decimal point, at most dp decimals; shown with thousands separators (always LTR digits).
const clean=(s,dp)=>{let x=String(s).replace(/[^\d.]/g,'');const i=x.indexOf('.');if(i>=0)x=x.slice(0,i+1)+x.slice(i+1).replace(/\./g,'').slice(0,dp);return x;};
const group=s=>{if(s===''||s===null||s===undefined)return '';const [i,f]=String(s).split('.');const g=(i||'0').replace(/^0+(?=\d)/,'').replace(/\B(?=(\d{3})+(?!\d))/g,',');return f!==undefined?`${g}.${f}`:g;};
const defaultHidden=()=>{if(typeof window==='undefined')return [];const w=window.innerWidth;return w<1200?['actual2024','ytd','actual2025']:w<1500?['actual2024','ytd']:[];};

function NumberInput({value,onChange,dp,label,changed,warn}){
 const ref=useRef(null),caret=useRef(null);
 // keep the caret after the same digit while separators are inserted
 useEffect(()=>{const el=ref.current;if(caret.current===null||!el||document.activeElement!==el)return;let n=0,pos=0;const s=el.value;while(pos<s.length&&n<caret.current){if(/[\d.]/.test(s[pos]))n++;pos++;}el.setSelectionRange(pos,pos);caret.current=null;});
 return <input ref={ref} dir="ltr" inputMode="decimal" aria-label={label} className={'num-input'+(changed?' changed':'')+(warn?' warn':'')} value={group(value)}
  onChange={e=>{const el=e.target;caret.current=el.value.slice(0,el.selectionStart).replace(/[^\d.]/g,'').length;onChange(clean(el.value,dp));}}/>;
}
function Explain({api,cycleId,member,onClose}){
 const {t,date,num}=useT(),act=useAction(),[d,setD]=useState(null);
 useEffect(()=>{act.run(async()=>setD(await api(`cycles/${cycleId}/forecasts/${member}`)));},[member]);
 const e=d?.line?.explanation;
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
export default function PlanningTable({api,cycleId,nodeId,onOpen,roots=[]}){
 const {t,num,date,company}=useT(),act=useAction();
 const [d,setD]=useState(null),[cell,setCell]=useState(null),[draft,setDraft]=useState({}),[mode,setMode]=useState('value'),[q,setQ]=useState('');
 const [expanded,setExpanded]=useState({}),[preview,setPreview]=useState(null),[explain,setExplain]=useState(null),[hidden,setHidden]=useState([]);
 const load=async(cellId=cell)=>{const r=await api(`cycles/${cycleId}/scopes/${nodeId}${cellId?'?cell='+cellId:''}`);setD(r);setCell(r.cell);setDraft({});setPreview(null);setExpanded({});return r;};
 useEffect(()=>{act.run(()=>load(null));setMode('value');},[nodeId]);
 useEffect(()=>{setHidden(defaultHidden());},[]);
 const changed=Object.keys(draft).length,dirty=changed>0;useUnsavedChanges(dirty);
 if(!d)return <Notice error={act.error}/>;
 const cy=d.cycle,dp=cy.moneyDecimals??2,vdp=cy.volumeDecimals??2,asp=dec(d.scopeAsp),cur=cy.currency,unit=d.balance?.unit||d.cells.find(x=>x.id===cell)?.unit||'';
 const year=n=>Number((cy.effectiveCutoff||'2026').slice(0,4))+1+n;
 const cellRef=d.cells.find(x=>x.id===cell)||d.cells[0],cellLabel=`${company(cellRef.company)} ${cellRef.channel}`;
 const fmt=(x,p=dp)=>x===null||x===undefined?'—':num(fixed(dec(x),p),p);
 const pctTxt=x=>x===null||x===undefined?'—':`${cmp(x,0n)>0?'+':''}${num(fixed(x,1),1)}%`;
 // Live figures of a row: the draft (typed value, or volume at the scope ASP) else the saved plan.
 const live=x=>{const r=draft[x.id];
  if(!r||r.raw===undefined)return {value:dec(x.plan?.value),volume:dec(x.plan?.volume),typed:null,changed:!!r};
  if(r.raw==='')return {value:null,volume:null,typed:r.typed,changed:true};
  try{const p=planFromInput(r.typed==='volume'?{volume:r.raw}:{value:r.raw},asp,{moneyDecimals:dp});return {value:p.value,volume:p.volume,typed:r.typed,changed:true};}
  catch{return {value:null,volume:null,typed:r.typed,changed:true,error:true};}};
 const bal=d.balance?balance({assigned:d.balance.assigned===null?null:{value:dec(d.balance.assigned),volume:dec(d.balance.volume?.assigned??null)},
  children:d.rows.map(x=>{const l=live(x);return {value:l.value,volume:l.volume,unit};}),referenceAsp:asp,tolerance:cy.tolerance?.value??'0.01',volumeTolerance:cy.tolerance?.volume??'0'}):null;
 const warnsOf=(x,l)=>planWarnings({value:l.value,volume:l.volume,typed:l.typed||'value',forecast:x.columns.forecast.value,closed:x.columns.closed.value,lastVolume:x.columns.closed.volume??x.columns.actual2025.volume},d.planWarning);
 const needsJust=(x,l)=>{const v=variance(l.value,dec(x.columns.forecast.value)).pct;return v!==null&&cmp(absD(v),D(cy.varianceJustificationPct))>0;};
 const inputOf=x=>{const r=draft[x.id];if(r&&r.raw!==undefined&&r.typed===mode)return r.raw;const l=live(x);const v=mode==='volume'?l.volume:l.value;return v===null?'':fixed(v,mode==='volume'?vdp:dp);};
 const edit=(id,patch)=>setDraft(x=>({...x,[id]:{...(x[id]||{}),...patch}}));
 const save=()=>act.run(async()=>{
  const rows=Object.entries(draft).map(([child,r])=>{const row=d.rows.find(y=>y.id===child),j=r.justification??row.plan?.justification??null;
   if(r.raw===undefined)return {child,value:row.plan?.value??null,justification:j};
   if(r.raw==='')return {child,value:null};
   return r.typed==='volume'?{child,volume:r.raw,justification:j}:{child,value:r.raw,justification:j};});
  await api(`cycles/${cycleId}/scopes/${nodeId}/allocations`,{method:'POST',data:{cell,version:d.scope?.version??1,rows}});await load();},t('common.saved'));
 const submit=()=>act.run(async()=>{await api(`cycles/${cycleId}/scopes/${nodeId}/submit`,{method:'POST',data:{version:d.scope?.version}});await load();},t('rev.submitted'));
 const runAssist=method=>act.run(async()=>setPreview(await api(`cycles/${cycleId}/scopes/${nodeId}/assist`,{method:'POST',data:{cell,method}})));
 const applyPreview=()=>{const nd={...draft};for(const r of preview.rows)nd[r.child]={...(nd[r.child]||{}),raw:r.value===null?'':fixed(D(r.value),dp),typed:'value'};setDraft(nd);setMode('value');setPreview(null);};
 const fetchKids=async id=>(await api(`cycles/${cycleId}/scopes/${id}?cell=${cell}`)).rows;
 const toggle=id=>act.run(async()=>{if(expanded[id]){setExpanded(x=>{const y={...x};delete y[id];return y;});return;}const k=await fetchKids(id);setExpanded(x=>({...x,[id]:k}));});
 const expandable=d.rows.filter(x=>x.hasChildren),allOpen=expandable.length>0&&expandable.every(x=>expanded[x.id]);
 const toggleAll=()=>act.run(async()=>{if(allOpen){setExpanded({});return;}const out={};for(const x of expandable)out[x.id]=expanded[x.id]||await fetchKids(x.id);setExpanded(out);});
 const exportCsv=()=>download(`plan-${d.node.name}.csv`,[[t('col.name'),...COLS.flatMap(k=>[t('col.'+k,{y:year(colYear[k])})+' '+t('mode.value'),t('mode.volume')]),t('col.plan',{y:year(0)}),t('mode.volume'),t('mode.asp'),t('col.variance')],
  ...d.rows.map(x=>[x.name,...COLS.flatMap(k=>[x.columns[k].value,x.columns[k].volume]),x.plan?.value,x.plan?.volume,x.plan?.asp,x.variance.vsForecast])]);
 const shown=COLS.filter(k=>!hidden.includes(k)),span=1+shown.length+4;
 const rows=d.rows.filter(x=>!q||x.name.toLowerCase().includes(q.toLowerCase()));
 const kind=d.summary.childType||'EMPLOYEE_ASSIGNMENT',leafScope=kind==='EMPLOYEE_ASSIGNMENT';
 const metric=x=>mode==='volume'?x?.volume:x?.value,mp=mode==='volume'?vdp:0;
 const hint=!d.editable?t('alloc.hint.readOnly'):t(leafScope?'alloc.hint.leaf':'alloc.hint.parent',{cell:cellLabel});
 const canSubmit=d.editable&&!dirty&&bal?.ok&&d.scope&&['NOT_STARTED','IN_PROGRESS','READY_FOR_SUBMISSION','RETURNED_FOR_REVISION'].includes(d.scope.status);
 const over=bal&&bal.status==='OVER_ALLOCATED',pctW=bal?.completion===null||bal?.completion===undefined?0:Math.min(100,Number(fixed(bal.completion,2)));
 const anyPlan=d.rows.some(x=>live(x).value!==null),totalPlan=bal&&anyPlan?bal.distributed:null,totalVar=variance(totalPlan,dec(d.node.columns.forecast.value)).pct,totalGrowth=variance(totalPlan,dec(d.node.columns.closed.value)).pct;
 const warnText=(w,x)=>w.code==='VOLUME_LOOKS_LIKE_VALUE'?t('warn.VOLUME_LOOKS_LIKE_VALUE',{volume:num(fixed(live(x).volume,0),0),unit,ratio:num(fixed(w.ratio,0),0),last:num(fixed(w.lastVolume,0),0)})
  :t('warn.'+w.code,{pct:num(fixed(absD(w.pct),1),1),basis:w.basis==='FORECAST'?t('warn.basis.FORECAST'):t('col.closed',{y:year(-1)}),base:num(fixed(dec(w.base),0),0)});

 const line=(x,child=false)=>{
  const l=child?{value:dec(x.plan?.value),volume:dec(x.plan?.volume)}:live(x),warns=child?[]:warnsOf(x,l),flags=(x.member?.warnings||[]).filter(f=>SHOWN_FLAGS.includes(f));
  const vf=variance(l.value,dec(x.columns.forecast.value)).pct,vc=variance(l.value,dec(x.columns.closed.value)).pct;
  const editing=!child&&d.editable,childOver=!child&&x.childBalance?.status==='OVER_ALLOCATED';
  const sub=x.people!==null&&x.people!==undefined?(x.people?t('alloc.people',{n:x.people}):t('alloc.noPeople')):[x.member?.grade&&t('grade.'+x.member.grade),x.member?.category&&t('cat.'+x.member.category)].filter(Boolean).join(' · ');
  return <Fragment key={x.id+(child?'-c':'')}>
   <tr className={(child?'child-row':'')+(warns.length||childOver?' has-warn':'')}>
    <th scope="row" className="name-col"><div className="name-cell">
     {!child&&x.hasChildren?<button className="expander" aria-expanded={!!expanded[x.id]} aria-label={x.name} onClick={()=>toggle(x.id)}>{expanded[x.id]?'▾':'▸'}</button>:<span className="expander-space"/>}
     <div className="name-text">{x.hasChildren&&onOpen?<button className="link" onClick={()=>onOpen(x.id)}><bdi>{x.name}</bdi></button>:<bdi>{x.name}</bdi>}{sub?<small className="sub">{sub}</small>:null}</div>
     {flags.length?<span className="info-icon" tabIndex={0} role="img" aria-label={flags.map(f=>t('flag.'+f)).join(', ')} title={flags.map(f=>t('flag.'+f)).join(' · ')}>ⓘ</span>:null}
     {x.member?<button className="link small" onClick={()=>setExplain(x.member.id)}>{t('alloc.why')}</button>:null}
    </div></th>
    {shown.map(k=><td key={k} className={'n col-'+k} title={x.columns[k]?.value??''}>{fmt(metric(x.columns[k]),mp)}</td>)}
    <td className="col-plan">{editing?<>
      <NumberInput value={inputOf(x)} dp={mode==='volume'?vdp:dp} changed={l.changed} warn={warns.length>0} label={`${t('alloc.planCol',{y:year(0),unit:mode==='volume'?unit:cur})} · ${x.name}`} onChange={v=>edit(x.id,{raw:v,typed:mode})}/>
      <small className="derived">{mode==='volume'?t('alloc.derivedValue',{v:fmt(l.value),cur}):t('alloc.derivedVolume',{v:fmt(l.volume,vdp),unit})}</small></>
     :<><span className="n">{fmt(mode==='volume'?l.volume:l.value,mode==='volume'?vdp:dp)}</span>{l.value!==null?<small className="derived">{mode==='volume'?t('alloc.derivedValue',{v:fmt(l.value),cur}):t('alloc.derivedVolume',{v:fmt(l.volume,vdp),unit})}</small>:null}</>}</td>
    <td className={'n'+(warns.some(w=>w.code!=='VOLUME_LOOKS_LIKE_VALUE')?' amber':'')}>{pctTxt(vf)}</td>
    <td className="n">{pctTxt(vc)}</td>
    <td className="col-status">{x.isScope?<Chip kind="scope" value={x.scopeStatus||'NOT_STARTED'}/>:null}{childOver?<span className="chip chip-warn">{t('balance.OVER_ALLOCATED')}</span>:null}</td>
   </tr>
   {warns.length||childOver?<tr className="warn-row"><td colSpan={span}><div className="warn-text">
    {warns.map((w,i)=><span key={i}>⚠ {warnText(w,x)}{w.code==='VOLUME_LOOKS_LIKE_VALUE'?<button className="link small" onClick={()=>{edit(x.id,{raw:draft[x.id]?.raw??'',typed:'value'});setMode('value');}}>{t('warn.switchToValue')}</button>:null}</span>)}
    {childOver?<span>⚠ {t('warn.childOver',{distributed:fmt(x.childBalance.distributed),over:fmt(-dec(x.childBalance.remaining))})} {onOpen?<button className="link small" onClick={()=>onOpen(x.id)}>{t('warn.childOpen')} ›</button>:null}</span>:null}
   </div></td></tr>:null}
   {editing&&(x.justificationRequired||draft[x.id]?.justification!==undefined||(l.changed&&needsJust(x,l)))?<tr className="just-row"><td colSpan={span}><label>{t('alloc.justification')} — <bdi>{x.name}</bdi>
    <input value={draft[x.id]?.justification??x.plan?.justification??''} onChange={e=>edit(x.id,{justification:e.target.value})} placeholder={t('alloc.justificationNeeded',{pct:cy.varianceJustificationPct})}/></label></td></tr>:null}
   {!child&&expanded[x.id]?<>{expanded[x.id].map(c=>line(c,true))}<tr className="child-note"><td colSpan={span}><small className="sub">{t('alloc.readOnlyRows')}</small></td></tr></>:null}
  </Fragment>;};

 return <section className="alloc">
  <header className="alloc-head">
   <nav className="crumbs" aria-label={t('alloc.scopePath')}>
    {roots.length>1?<><select aria-label={t('alloc.scopePath')} value={roots.find(r=>r.id===nodeId||d.path.some(p=>p.id===r.id))?.id||''} onChange={e=>e.target.value&&onOpen?.(e.target.value)}>{roots.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select><span className="sep" aria-hidden="true">▸</span></>:null}
    {d.cells.length>1?<select aria-label={t('alloc.cell')} value={cell} onChange={e=>{const v=e.target.value;act.run(()=>load(v));}}>{d.cells.map(x=><option key={x.id} value={x.id}>{company(x.company)} {x.channel}</option>)}</select>:<span className="crumb">{cellLabel}</span>}
    {d.path.map(p=><Fragment key={p.id}><span className="sep" aria-hidden="true">▸</span><button className="link crumb" onClick={()=>onOpen?.(p.id)}><bdi>{p.name}</bdi> <small>({t('alloc.rowKind.'+p.type)})</small></button></Fragment>)}
    {roots.length>1&&roots.some(r=>r.id===nodeId)?null:<><span className="sep" aria-hidden="true">▸</span><span className="crumb current" aria-current="page"><bdi>{d.node.name}</bdi> <small>({t('alloc.rowKind.'+d.node.type)})</small></span></>}
    {d.rows.some(x=>x.hasChildren)?<><span className="sep" aria-hidden="true">▸</span><select aria-label={t('alloc.jump')} value="" onChange={e=>e.target.value&&onOpen?.(e.target.value)}><option value="">{t('alloc.jump')}</option>{d.rows.filter(x=>x.hasChildren).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></>:null}
   </nav>
   <div className="alloc-title"><h2><bdi>{d.node.name}</bdi></h2>{d.scope?<Chip kind="scope" value={d.scope.status}/>:null}
    {d.summary.scopes?<span className="sub">{t('alloc.submittedOf',{n:d.summary.submitted,total:d.summary.scopes,kind:t('alloc.kind.'+kind)})}</span>:null}</div>
   <p className="sub">{t('alloc.titleRole',{role:t('alloc.rowKind.'+d.node.type),cell:cellLabel})}{d.node.owner?.name?` · ${d.node.owner.name}`:''}{d.node.owner?.delegated?` · ${t('alloc.delegatedTeam')}`:''}</p>
   <p className="hint">{hint}</p>
  </header>
  <Notice error={act.error} message={act.message}/>
  {cy.provisional?<div className="notice warn">{t('common.provisional')}: {t('col.ytdThrough',{date:date(cy.effectiveCutoff)})}</div>:null}

  <div className="alloc-summary" role="status" aria-live="polite">
   {d.noTarget?<div className="no-target">⚠ {d.noTarget.parent?<>{t('alloc.noTarget',{parent:d.noTarget.parent.name})} <button className="link" onClick={()=>onOpen?.(d.noTarget.parent.id)}>{t('alloc.openName',{name:d.noTarget.parent.name})} ›</button></>:t('alloc.noTargetNoParent')}</div>
   :bal?<div className="summary-figures">
    <div className="fig"><span>{t('balance.assigned')}</span><strong className="n">{fmt(bal.assigned)}</strong></div>
    <div className="fig"><span>{t('balance.distributed')}</span><strong className="n">{fmt(bal.distributed)}</strong></div>
    <div className={'fig'+(over?' bad':bal.ok?' good':'')}><span>{t('balance.remaining')}</span><strong className="n">{fmt(bal.remaining)}</strong></div>
    <div className="fig"><span>{t('balance.completion')}</span><strong className="n">{bal.completion===null?'—':`${num(fixed(bal.completion,1),1)}%`}</strong></div>
    <div className={'alloc-progress'+(over?' over':'')} aria-hidden="true"><span style={{width:pctW+'%'}}/></div>
    <Chip kind="balance" value={bal.status}/>
   </div>:null}
   <div className="summary-controls">
    <div className="segmented" role="radiogroup" aria-label={t('alloc.enter')}><span className="sub">{t('alloc.enter')}:</span>
     {['value','volume'].map(m=><button key={m} role="radio" aria-checked={mode===m} className={mode===m?'active':''} disabled={m==='volume'&&asp===null} onClick={()=>setMode(m)}>{m==='value'?t('alloc.enterValue',{cur}):t('alloc.enterVolume',{unit})}</button>)}</div>
    {asp!==null?<span className="sub" dir="auto">{t('alloc.asp',{asp:num(fixed(asp,2),2),cur,unit})}</span>:null}
    <span className="grow"/>
    {d.editable?<Menu label={t('alloc.autofill')}><p className="sub">{t('alloc.autofillFor',{n:d.rows.length})}</p>
     {AUTOFILL.map(m=><button key={m} data-close className="menu-item" disabled={act.busy} onClick={()=>runAssist(m)}><strong>{t('assist.'+m)}</strong><small>{t('autofill.'+m,{y:year(-1)})}</small></button>)}</Menu>:null}
    <Menu label={t('alloc.columns')}>{OPTIONAL.map(k=><label key={k} className="menu-check"><input type="checkbox" checked={!hidden.includes(k)} onChange={e=>setHidden(h=>e.target.checked?h.filter(x=>x!==k):[...h,k])}/> {t('col.'+k,{y:year(colYear[k])})}</label>)}</Menu>
    {expandable.length?<button className="ghost" onClick={toggleAll}>{allOpen?t('alloc.collapseAll'):t('alloc.expandAll')}</button>:null}
    <input type="search" className="search" aria-label={t('common.search')} placeholder={t('common.search')} value={q} onChange={e=>setQ(e.target.value)}/>
    <button className="ghost" onClick={exportCsv}>{t('common.export')}</button>
   </div>
  </div>

  {preview?<div className="panel autofill-preview"><div className="panel-head"><h3>{t('autofill.previewTitle',{name:t('assist.'+preview.method)})}</h3></div><div className="panel-body">
   <p className="sub">{t('assist.preview')}</p>
   <table className="mini"><thead><tr><th>{t('col.name')}</th><th className="n">{t('autofill.current')}</th><th className="n">{t('autofill.new')}</th></tr></thead>
    <tbody>{preview.rows.map(r=><tr key={r.child}><td><bdi>{r.name}</bdi></td><td className="n">{fmt(r.current)}</td><td className="n"><strong>{fmt(r.value)}</strong></td></tr>)}</tbody></table>
   <div className="actions"><button className="primary" onClick={applyPreview}>{t('assist.apply')}</button><button className="ghost" onClick={()=>setPreview(null)}>{t('common.cancel')}</button></div>
  </div></div>:null}

  <div className="alloc-table-wrap"><table className="alloc-table">
   <thead><tr><th scope="col" className="name-col">{t('alloc.rowKind.'+kind)}</th>
    {shown.map(k=><th key={k} scope="col" className="n">{t('col.'+k,{y:year(colYear[k])})}{k==='ytd'?<small className="sub"> {t('col.ytdThrough',{date:date(cy.effectiveCutoff)})}</small>:null}</th>)}
    <th scope="col" className="col-plan">{t('alloc.planCol',{y:year(0),unit:mode==='volume'?unit:cur})}</th><th scope="col" className="n">{t('alloc.vsForecast')}</th><th scope="col" className="n">{t('alloc.vsClosed',{y:year(-1)})}</th><th scope="col">{t('col.status')}</th></tr></thead>
   <tbody>
    <tr className="total-row"><th scope="row" className="name-col">{t('alloc.total')} · {d.rows.length}</th>
     {shown.map(k=><td key={k} className="n">{fmt(metric(d.node.columns[k]),mp)}</td>)}
     <td className="col-plan n">{mode==='volume'?fmt(anyPlan?bal?.volume?.distributed??null:null,vdp):fmt(totalPlan)}</td><td className="n">{pctTxt(totalVar)}</td><td className="n">{pctTxt(totalGrowth)}</td><td/></tr>
    {rows.map(x=>line(x))}
   </tbody></table></div>
  <p className="sub">{t('alloc.liveNote')}</p>

  {d.editable?<div className="alloc-actions">
   <span className="grow">{dirty?<span className="chip chip-warn">{t('alloc.unsavedN',{n:changed})}</span>:<span className="sub">{t('alloc.allSaved')}</span>}{!canSubmit&&!dirty?<small className="sub"> · {t('alloc.submitHint')}</small>:null}</span>
   <button className="ghost" disabled={!dirty||act.busy} onClick={()=>setDraft({})}>{t('common.cancel')}</button>
   <button disabled={!dirty||act.busy} onClick={save}>{t('alloc.saveDraft')}</button>
   <ConfirmButton label={t('rev.submit')} confirm={t('rev.confirmSubmit',{name:d.node.name})} disabled={!canSubmit||act.busy} onConfirm={submit}/>
  </div>:null}
  {explain?<Explain api={api} cycleId={cycleId} member={explain} onClose={()=>setExplain(null)}/>:null}
 </section>;
}
